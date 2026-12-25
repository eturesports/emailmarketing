import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { RESEND_KEY, getResendCeiling } from "@/lib/quota";
import { RAMP_STEPS, rampLimit } from "@/lib/ramp";
import { getResendDailyLimit, isRampEnabled } from "@/lib/settings";
import { formatNumber } from "@/lib/utils";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, ProgressBar, Table, Td, Th } from "@/components/ui";
import { latestScores } from "@/lib/sender-health";
import { warmupStatus } from "@/lib/warmup-status";

export const metadata: Metadata = { title: "Calentamiento" };
export const dynamic = "force-dynamic";

const DAYS = 21;

export default async function WarmupPage() {
  await requireUser();

  const senders = await prisma.sender.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, label: true, fromEmail: true, transport: true, isActive: true } });
  const scores = await latestScores(senders.map((sender) => sender.id));

  const [enabled, daily, ceiling, rows] = await Promise.all([
    isRampEnabled(),
    getResendDailyLimit(),
    getResendCeiling(),
    prisma.sendLog.findMany({ where: { quotaKey: RESEND_KEY }, select: { hour: true, count: true } }),
  ]);

  const byDay = new Map<string, number>();
  for (const row of rows) byDay.set(row.hour.slice(0, 10), (byDay.get(row.hour.slice(0, 10)) ?? 0) + row.count);

  const today = new Date().toISOString().slice(0, 10);
  const limit = rampLimit(byDay, today);
  const finished = !Number.isFinite(limit);
  const level = finished ? RAMP_STEPS.length : RAMP_STEPS.indexOf(limit as (typeof RAMP_STEPS)[number]);
  const sentToday = byDay.get(today) ?? 0;

  const recent = Array.from({ length: DAYS }, (_, index) => {
    const day = new Date(Date.now() - (DAYS - 1 - index) * 86_400_000).toISOString().slice(0, 10);
    return { day, sent: byDay.get(day) ?? 0 };
  });
  const peak = Math.max(1, ...recent.map((entry) => entry.sent));

  return (
    <>
      <PageHeader
        title="Calentamiento"
        description="Un dominio nuevo que envía miles de correos de golpe acaba en spam. Aquí el volumen sube poco a poco, solo."
      />

      <Card>
        {senders.length === 0 ? (
          <EmptyState
            title="Todavía no hay cuentas"
            description="Crea un remitente y aparecerá aquí con su reputación."
            action={<LinkButton href="/remitentes">Crear un remitente</LinkButton>}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Cuenta</Th>
                <Th>Estado</Th>
                <Th>Reputación</Th>
              </tr>
            </thead>
            <tbody>
              {senders.map((sender) => {
                const status = warmupStatus(sender, enabled, finished);
                const score = scores.get(sender.id);
                return (
                  <tr key={sender.id} className="hover:bg-surface-2">
                    <Td>
                      <Link href={`/calentamiento/${sender.id}`} className="font-medium text-ink hover:text-brand">
                        {sender.fromEmail}
                      </Link>
                      <span className="block text-xs text-ink-faint">{sender.label}</span>
                    </Td>
                    <Td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </Td>
                    <Td className="tabular-nums">
                      {score === undefined ? (
                        <Link href={`/calentamiento/${sender.id}`} className="text-brand hover:underline">
                          Calcular
                        </Link>
                      ) : (
                        <>
                          <span className="font-medium">{score}</span>
                          <span className="text-ink-faint"> de 100</span>
                        </>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <h2 className="mb-3 mt-8 text-base font-medium">Subida gradual del envío por Resend</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-ink-muted">Estado</p>
          <p className="mt-2">
            {!enabled ? <Badge tone="neutral">Desactivado</Badge> : finished ? <Badge tone="success">Terminado</Badge> : <Badge tone="brand">En marcha</Badge>}
          </p>
          <p className="mt-3 text-sm text-ink-muted">
            {!enabled
              ? "El volumen no está limitado por el calentamiento."
              : finished
                ? "El dominio ya ha pasado por todos los escalones."
                : `Escalón ${level + 1} de ${RAMP_STEPS.length}.`}{" "}
            Se activa y desactiva en{" "}
            <Link href="/ajustes" className="text-brand hover:underline">
              Ajustes
            </Link>
            .
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-ink-muted">Tope de hoy por calentamiento</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{enabled && !finished ? formatNumber(limit) : "Sin tope"}</p>
          <p className="mt-3 text-sm text-ink-muted">
            Con el límite diario ({formatNumber(daily)}) y el mensual, hoy pueden salir {formatNumber(ceiling)} correos.
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-ink-muted">Enviados hoy</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(sentToday)}</p>
          {enabled && !finished ? (
            <div className="mt-4">
              <ProgressBar value={sentToday} max={limit} label="Enviados hoy sobre el tope" />
              <p className="mt-2 text-xs text-ink-faint">
                El escalón sube mañana si hoy salen al menos {formatNumber(Math.ceil(limit / 2))}.
              </p>
            </div>
          ) : null}
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Escalones" description="Cada día de envío real sube uno. Tras 30 días sin enviar se vuelve a empezar." />
        <ol className="grid grid-cols-2 gap-2 p-5 sm:grid-cols-5">
          {RAMP_STEPS.map((step, index) => {
            const done = finished || index < level;
            const current = enabled && !finished && index === level;
            return (
              <li
                key={step}
                className={`rounded-xl border p-3 ${current ? "border-brand-soft bg-brand-tint" : done ? "border-success-line bg-success-soft" : "border-line"}`}
              >
                <p className="text-xs text-ink-muted">Día {index + 1}</p>
                <p className={`text-base font-medium tabular-nums ${current ? "text-brand" : done ? "text-success" : "text-ink"}`}>{formatNumber(step)}</p>
                <p className="text-xs text-ink-faint">{current ? "Hoy" : done ? "Superado" : "Pendiente"}</p>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card className="mt-4">
        <CardHeader title={`Enviado por Resend en los últimos ${DAYS} días`} />
        <div className="flex h-40 items-end gap-1.5 p-5" role="img" aria-label="Correos enviados por día">
          {recent.map((entry) => (
            <div key={entry.day} className="flex h-full flex-1 flex-col justify-end" title={`${entry.day}: ${formatNumber(entry.sent)}`}>
              <div className={`rounded-t ${entry.sent > 0 ? "bg-brand" : "bg-surface-3"}`} style={{ height: `${Math.max(3, (entry.sent / peak) * 100)}%` }} />
            </div>
          ))}
        </div>
        <div className="flex justify-between px-5 pb-4 text-xs text-ink-faint">
          <span>{recent[0].day}</span>
          <span>Hoy</span>
        </div>
      </Card>

      <Card className="mt-4 p-5 text-sm text-ink-muted">
        <h2 className="font-medium text-ink">Cómo funciona, y en qué se diferencia de otras herramientas</h2>
        <p className="mt-2">
          Otras plataformas calientan un buzón intercambiando correos automáticos con una red de cuentas que los abren y responden.
          Eso sirve para buzones de Gmail o Outlook, no para un dominio que envía por Resend, y los proveedores lo detectan cada vez
          mejor. Aquí el calentamiento se hace con vuestros correos de verdad: se empieza por pocos, a los contactos que dieron su
          permiso, y el tope sube cada día que se usa.
        </p>
        <p className="mt-2">
          Lo que más ayuda en las primeras semanas: empezar por los contactos que mejor os conocen, mantener los rebotes por debajo
          del 2 % (la verificación ayuda) y no saltarse días.
        </p>
      </Card>
    </>
  );
}
