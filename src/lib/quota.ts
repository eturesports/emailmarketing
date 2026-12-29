import type { Sender } from "@prisma/client";
import { prisma } from "./db";
import { QUOTA_WINDOW_HOURS, TRANSPORT } from "./constants";
import { transportLimit, transportOf } from "./transport";
import { getResendDailyLimit, getResendMonthlyLimit, isRampEnabled } from "./settings";
import { rampLimit } from "./ramp";

/**
 * Contabilidad de cuota.
 *
 * Dos ideas sostienen este módulo:
 *
 * 1. **Ventana móvil de 24 horas.** Los proveedores no liberan cuota a
 *    medianoche: quien envía 2.000 correos a las 23:00 no recupera capacidad
 *    hasta las 23:00 del día siguiente. Por eso el consumo se guarda en cubos
 *    de una hora (UTC) y la cuota disponible suma los últimos 24.
 *
 * 2. **El sujeto de la cuota no es el remitente.** Dos alias de la misma cuenta
 *    de Google son dos remitentes distintos, pero comparten un único límite de
 *    2.000 mensajes; y todos los remitentes de Resend comparten el plan del
 *    equipo. Contar por remitente daría por buena una capacidad que no existe,
 *    y la campaña chocaría con el proveedor a mitad de envío.
 *
 * La granularidad horaria hace que en la hora en curso se cuente de más (nunca
 * de menos), lo que deja el cálculo del lado conservador.
 */

/** Cubo horario en UTC: `YYYY-MM-DDTHH`. */
export function hourBucket(date = new Date()): string {
  return date.toISOString().slice(0, 13);
}

/** Los cubos que caen dentro de la ventana móvil, del más reciente al más antiguo. */
export function windowBuckets(now = new Date()): string[] {
  const buckets: string[] = [];
  for (let offset = 0; offset < QUOTA_WINDOW_HOURS; offset += 1) {
    buckets.push(hourBucket(new Date(now.getTime() - offset * 3_600_000)));
  }
  return buckets;
}

/**
 * Contra qué límite consume este remitente.
 *
 *   - GMAIL_API  → la cuenta de Google: su límite de 2.000 es de la cuenta, no
 *                  de la dirección, así que todos sus alias comparten cubo.
 *   - SMTP_RELAY → la cuenta que se autentica en el relay, que puede no ser la
 *                  misma que autorizó OAuth.
 *   - RESEND     → el dominio desde el que escribe: la reputación, y con ella
 *                  el arranque gradual, es de cada dominio. El plan contratado
 *                  es del equipo y se cuenta aparte, en `RESEND_KEY`.
 */
export function quotaKeyFor(sender: Pick<Sender, "transport" | "userId" | "smtpUser" | "fromEmail">): string {
  switch (transportOf(sender)) {
    case TRANSPORT.RESEND:
      return resendDomainKey(domainOf(sender.fromEmail));
    case TRANSPORT.SMTP_RELAY:
      return `smtp:${(sender.smtpUser ?? sender.fromEmail).toLowerCase()}`;
    default:
      return `google:${sender.userId ?? sender.fromEmail.toLowerCase()}`;
  }
}

/** Correos enviados contra una clave de cuota en las últimas 24 horas. */
export async function getSentInWindow(quotaKey: string): Promise<number> {
  const result = await prisma.sendLog.aggregate({
    where: { quotaKey, hour: { in: windowBuckets() } },
    _sum: { count: true },
  });
  return result._sum.count ?? 0;
}

/** Igual que `getSentInWindow`, pero para varias claves de una sola consulta. */
export async function getSentInWindowFor(quotaKeys: string[]): Promise<Map<string, number>> {
  const unique = [...new Set(quotaKeys)];
  if (unique.length === 0) return new Map();

  const rows = await prisma.sendLog.groupBy({
    by: ["quotaKey"],
    where: { quotaKey: { in: unique }, hour: { in: windowBuckets() } },
    _sum: { count: true },
  });

  const totals = new Map<string, number>(unique.map((key) => [key, 0]));
  for (const row of rows) totals.set(row.quotaKey, row._sum.count ?? 0);
  return totals;
}

/**
 * Techo efectivo de un remitente: el menor entre lo que permite el proveedor
 * para su transporte y el tope propio configurado.
 *
 * `resendLimit` es el plan contratado, que vive en los ajustes de la
 * organización. Se pasa como parámetro para que esta función siga siendo
 * síncrona y poder usarla al pintar; `resolveLimit` es la versión que lo lee.
 */
export function effectiveLimit(sender: Pick<Sender, "transport" | "dailyQuota">, resendLimit?: number): number {
  const ceiling =
    transportOf(sender) === TRANSPORT.RESEND && resendLimit !== undefined ? resendLimit : transportLimit(sender);
  return Math.min(ceiling, sender.dailyQuota);
}

/** Todo lo que sale por Resend, de cualquier dominio: contra esto va el plan. */
export const RESEND_KEY = "resend";

/** Dominio de una dirección, en minúsculas. */
export function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase();
}

/** Clave de lo enviado por Resend desde un dominio: contra esto va su arranque gradual. */
export function resendDomainKey(domain: string): string {
  return `${RESEND_KEY}:${domain}`;
}
/** Rebotes y quejas, en los mismos cubos horarios que los envíos. */
export const RESEND_BOUNCED_KEY = "resend-bounced";
export const RESEND_COMPLAINED_KEY = "resend-complained";

export type ResendLimits = {
  /** Lo que deja el plan en 24 h: el menor entre el diario y lo que queda del mensual. */
  plan: number;
  /** Lo ya enviado por Resend en las últimas 24 h, entre todos los dominios. */
  planUsed: number;
  /** Tope de hoy de un dominio por su arranque gradual; Infinity si no lo limita. */
  rampFor: (domain: string) => number;
  /** Envíos de un dominio por día (`YYYY-MM-DD` → cantidad). */
  byDayFor: (domain: string) => Map<string, number>;
};

/**
 * Los topes de Resend. El plan (diario y mensual) es uno para todo el equipo;
 * el arranque gradual se lleva por dominio, porque es la reputación de cada
 * dominio la que hay que ganarse: lo que envía uno no gasta el tope de otro.
 */
export async function getResendLimits(now = new Date()): Promise<ResendLimits> {
  const [daily, monthly, ramping, rows] = await Promise.all([
    getResendDailyLimit(),
    getResendMonthlyLimit(),
    isRampEnabled(),
    prisma.sendLog.findMany({
      where: { OR: [{ quotaKey: RESEND_KEY }, { quotaKey: { startsWith: `${RESEND_KEY}:` } }] },
      select: { quotaKey: true, hour: true, count: true },
    }),
  ]);

  const recent = new Set(windowBuckets(now));
  const monthAgo = hourBucket(new Date(now.getTime() - 30 * 24 * 3_600_000));
  const byDomain = new Map<string, Map<string, number>>();
  let planUsed = 0;
  let earlierThisMonth = 0;

  for (const row of rows) {
    if (row.quotaKey === RESEND_KEY) {
      if (recent.has(row.hour)) planUsed += row.count;
      else if (row.hour >= monthAgo) earlierThisMonth += row.count;
      continue;
    }
    const domain = row.quotaKey.slice(RESEND_KEY.length + 1);
    const byDay = byDomain.get(domain) ?? new Map<string, number>();
    const day = row.hour.slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + row.count);
    byDomain.set(domain, byDay);
  }

  const today = now.toISOString().slice(0, 10);
  const byDayFor = (domain: string) => byDomain.get(domain) ?? new Map<string, number>();
  return {
    plan: Math.max(0, Math.min(daily, monthly - earlierThisMonth)),
    planUsed,
    rampFor: (domain) => (ramping ? rampLimit(byDayFor(domain), today) : Infinity),
    byDayFor,
  };
}

/** Tope del plan de Resend para la ventana de 24 h, sin contar el arranque gradual. */
export async function getResendCeiling(now = new Date()): Promise<number> {
  return (await getResendLimits(now)).plan;
}

/**
 * Tope y consumo de un remitente de Resend. El tope es el menor entre el de su
 * dominio y lo que deja el plan compartido, expresado de forma que
 * `limit - used` sea lo que de verdad puede salir.
 */
function resendAllowance(
  sender: Pick<Sender, "transport" | "dailyQuota" | "fromEmail">,
  limits: ResendLimits,
  domainUsed: number,
): number {
  const own = effectiveLimit(sender, Math.min(limits.plan, limits.rampFor(domainOf(sender.fromEmail))));
  return Math.min(own, domainUsed + Math.max(0, limits.plan - limits.planUsed));
}

/** Envíos que le quedan a un remitente en la ventana actual. */
export async function getRemainingQuota(sender: Sender): Promise<number> {
  const [capacity] = await getCapacity([sender]);
  return capacity.remaining;
}

/**
 * Totales de Resend posteriores a `since`. Salen de estos cubos y no de los
 * destinatarios, que se borran con el contacto o con la campaña: borrar a los
 * que rebotaron no debe apagar el freno.
 */
export async function getResendTotals(since: Date): Promise<{ sent: number; bounced: number; complained: number }> {
  const rows = await prisma.sendLog.groupBy({
    by: ["quotaKey"],
    where: { quotaKey: { in: [RESEND_KEY, RESEND_BOUNCED_KEY, RESEND_COMPLAINED_KEY] }, hour: { gt: hourBucket(since) } },
    _sum: { count: true },
  });
  const total = (key: string) => rows.find((row) => row.quotaKey === key)?._sum.count ?? 0;
  return { sent: total(RESEND_KEY), bounced: total(RESEND_BOUNCED_KEY), complained: total(RESEND_COMPLAINED_KEY) };
}

/**
 * Anota envíos de un remitente: en su clave y, si sale por Resend, también en
 * la del plan compartido. Un número negativo los devuelve.
 */
export async function recordSenderSend(
  sender: Pick<Sender, "transport" | "userId" | "smtpUser" | "fromEmail">,
  count = 1,
  client: Pick<typeof prisma, "sendLog"> = prisma,
  at = new Date(),
): Promise<void> {
  await recordSend(quotaKeyFor(sender), count, client, at);
  if (transportOf(sender) === TRANSPORT.RESEND) await recordSend(RESEND_KEY, count, client, at);
}

/** Anota envíos en el cubo horario correspondiente. Un número negativo los devuelve. */
export async function recordSend(
  quotaKey: string,
  count = 1,
  client: Pick<typeof prisma, "sendLog"> = prisma,
  at = new Date(),
): Promise<void> {
  const hour = hourBucket(at);
  await client.sendLog.upsert({
    where: { quotaKey_hour: { quotaKey, hour } },
    create: { quotaKey, hour, count },
    update: { count: { increment: count } },
  });
}

/** Borra cubos fuera de la ventana; el worker lo llama de vez en cuando. */
export async function pruneOldBuckets(): Promise<number> {
  const daysAgo = (days: number) => hourBucket(new Date(Date.now() - days * 24 * 3_600_000));
  const { count } = await prisma.sendLog.deleteMany({
    where: {
      OR: [
        { hour: { lt: daysAgo(7) }, NOT: { quotaKey: { startsWith: RESEND_KEY } } },
        // El arranque gradual y el freno se calculan con el histórico de Resend.
        { hour: { lt: daysAgo(120) } },
      ],
    },
  });
  return count;
}

export type SenderCapacity = {
  sender: Sender;
  quotaKey: string;
  used: number;
  limit: number;
  remaining: number;
};

/**
 * Capacidad restante de un conjunto de remitentes.
 *
 * Cuando varios comparten clave de cuota (dos alias de la misma cuenta de
 * Google, por ejemplo), el hueco disponible se **reparte** entre ellos en lugar
 * de contarse entero para cada uno: sumar sus «remaining» anunciaría el doble
 * de capacidad de la que existe.
 */
export async function getCapacity(senders: Sender[]): Promise<SenderCapacity[]> {
  const keys = senders.map(quotaKeyFor);
  const used = await getSentInWindowFor(keys);

  // Los topes de Resend se leen una sola vez, y sólo si alguien los usa.
  const needsResend = senders.some((sender) => transportOf(sender) === TRANSPORT.RESEND);
  const resend = needsResend ? await getResendLimits() : undefined;

  const sharing = new Map<string, number>();
  for (const key of keys) sharing.set(key, (sharing.get(key) ?? 0) + 1);

  return senders.map((sender, index) => {
    const quotaKey = keys[index];
    const consumed = used.get(quotaKey) ?? 0;
    const limit =
      resend && transportOf(sender) === TRANSPORT.RESEND ? resendAllowance(sender, resend, consumed) : effectiveLimit(sender);
    const shares = sharing.get(quotaKey) ?? 1;

    return {
      sender,
      quotaKey,
      used: consumed,
      limit,
      remaining: Math.max(0, Math.floor((limit - consumed) / shares)),
    };
  });
}

/**
 * Totales de un conjunto de remitentes, **sin contar dos veces** la cuota
 * compartida.
 *
 * Sumar los campos de cada remitente daría cifras infladas cuando varios
 * comparten límite: dos alias de la misma cuenta de Google anunciarían 4.000
 * correos donde sólo hay 2.000. Aquí se agrupa por clave de cuota y cada una
 * aporta una sola vez.
 */
export function aggregateCapacity(capacities: SenderCapacity[]): {
  used: number;
  limit: number;
  remaining: number;
} {
  const seen = new Map<string, { used: number; limit: number }>();

  for (const entry of capacities) {
    // Si dos remitentes comparten clave con topes propios distintos, manda el
    // menor: es el que de verdad va a frenar los envíos.
    const previous = seen.get(entry.quotaKey);
    seen.set(entry.quotaKey, {
      used: entry.used,
      limit: previous ? Math.min(previous.limit, entry.limit) : entry.limit,
    });
  }

  let used = 0;
  let limit = 0;
  for (const entry of seen.values()) {
    used += entry.used;
    limit += entry.limit;
  }

  return { used, limit, remaining: Math.max(0, limit - used) };
}
