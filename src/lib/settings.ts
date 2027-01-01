import { prisma } from "./db";
import { encrypt, tryDecrypt } from "./crypto";
import { MAILBOX_SERVICES, RESEND_DEFAULT_DAILY_LIMIT, RESEND_DEFAULT_MONTHLY_LIMIT, SETTING_KEYS, type MailboxServiceId } from "./constants";
import { env } from "./env";
import { BRANDS, BRAND_KEYS, type BrandKey, brandKey } from "./brand";
import { verifyTrackingDomain } from "./tracking-domain";
import { parseTrackingMode, type TrackingMode } from "./tracking-filter";

/**
 * Configuración a nivel de organización (tabla `Setting`).
 *
 * A diferencia de los ajustes de usuario, esto es común a toda la instalación:
 * la clave de API de Resend, por ejemplo, es una sola para todo el equipo
 * porque en Resend el dominio se verifica una vez y el plan es del equipo, no
 * de cada persona.
 *
 * Los valores sensibles se guardan cifrados con la misma clave que los tokens
 * de Gmail (ver lib/crypto.ts) y nunca se devuelven en claro al cliente.
 */

async function readRaw(key: string): Promise<string | null> {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row?.value ?? null;
}

async function write(key: string, value: string): Promise<void> {
  await prisma.setting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

async function remove(key: string): Promise<void> {
  await prisma.setting.deleteMany({ where: { key } });
}

// --- Resend ------------------------------------------------------------------

export async function getResendApiKey(): Promise<string | null> {
  const stored = await readRaw(SETTING_KEYS.RESEND_API_KEY);
  return tryDecrypt(stored);
}

export async function setResendApiKey(apiKey: string | null): Promise<void> {
  if (!apiKey) return remove(SETTING_KEYS.RESEND_API_KEY);
  await write(SETTING_KEYS.RESEND_API_KEY, encrypt(apiKey));
}

export async function hasResendApiKey(): Promise<boolean> {
  return (await readRaw(SETTING_KEYS.RESEND_API_KEY)) !== null;
}

// --- Comprobar si un buzón existe: Kickbox, DeBounce ---------------------------

const MAILBOX_KEYS: Record<MailboxServiceId, string> = {
  kickbox: SETTING_KEYS.KICKBOX_API_KEY,
  debounce: SETTING_KEYS.DEBOUNCE_API_KEY,
  emailable: SETTING_KEYS.EMAILABLE_API_KEY,
};

export type MailboxAccess = { service: MailboxServiceId; apiKey: string };

export async function getMailboxKey(service: MailboxServiceId): Promise<string | null> {
  return tryDecrypt(await readRaw(MAILBOX_KEYS[service]));
}

export async function setMailboxKey(service: MailboxServiceId, apiKey: string | null): Promise<void> {
  if (!apiKey) return remove(MAILBOX_KEYS[service]);
  await write(MAILBOX_KEYS[service], encrypt(apiKey));
}

/** Todos los servicios con clave guardada. */
export async function getConnectedMailboxServices(): Promise<MailboxAccess[]> {
  const keys = await Promise.all(MAILBOX_SERVICES.map(getMailboxKey));
  return MAILBOX_SERVICES.flatMap((service, index) => (keys[index] ? [{ service, apiKey: keys[index] }] : []));
}

/** El que comprueba los buzones: el elegido si sigue conectado; si no, el primero que lo esté. */
export async function getMailboxService(): Promise<MailboxAccess | null> {
  const [connected, chosen] = await Promise.all([getConnectedMailboxServices(), readRaw(SETTING_KEYS.MAILBOX_SERVICE)]);
  return connected.find((entry) => entry.service === chosen) ?? connected[0] ?? null;
}

export async function setMailboxService(service: MailboxServiceId): Promise<void> {
  await write(SETTING_KEYS.MAILBOX_SERVICE, service);
}

/**
 * Tope diario que la instalación se autoimpone con Resend.
 *
 * Resend no limita por dirección de envío; el techo real lo marca el plan
 * contratado. Guardarlo aquí permite que la plataforma avise antes de lanzar
 * una campaña que se saldría del plan, en vez de descubrirlo con un 429.
 */
export async function getResendDailyLimit(): Promise<number> {
  const stored = await readRaw(SETTING_KEYS.RESEND_DAILY_LIMIT);
  const parsed = stored ? Number.parseInt(stored, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : RESEND_DEFAULT_DAILY_LIMIT;
}

export async function setResendDailyLimit(limit: number): Promise<void> {
  await write(SETTING_KEYS.RESEND_DAILY_LIMIT, String(Math.max(1, Math.floor(limit))));
}

export async function getResendWebhookSecret(): Promise<string | null> {
  return tryDecrypt(await readRaw(SETTING_KEYS.RESEND_WEBHOOK_SECRET));
}

export async function setResendWebhookSecret(secret: string | null): Promise<void> {
  if (!secret) return remove(SETTING_KEYS.RESEND_WEBHOOK_SECRET);
  await write(SETTING_KEYS.RESEND_WEBHOOK_SECRET, encrypt(secret));
}

export type ResendConfig = {
  configured: boolean;
  dailyLimit: number;
  /** Tope de campañas cada 30 días. */
  monthlyLimit: number;
  rampEnabled: boolean;
  hasWebhookSecret: boolean;
};

/** Estado de la configuración de Resend, sin exponer secretos. */
export async function getResendConfig(): Promise<ResendConfig> {
  const [configured, dailyLimit, monthlyLimit, rampEnabled, webhookSecret] = await Promise.all([
    hasResendApiKey(),
    getResendDailyLimit(),
    getResendMonthlyLimit(),
    isRampEnabled(),
    readRaw(SETTING_KEYS.RESEND_WEBHOOK_SECRET),
  ]);

  return { configured, dailyLimit, monthlyLimit, rampEnabled, hasWebhookSecret: webhookSecret !== null };
}

// --- Dominio de seguimiento --------------------------------------------------

/**
 * Dominio propio desde el que se sirven el píxel, los enlaces rastreados y la
 * página de baja.
 *
 * Por qué importa: sin él, cada enlace de una campaña apunta al dominio de la
 * aplicación. Los filtros antispam miran si el dominio de los enlaces concuerda
 * con el del remitente, y cuando no concuerdan la puntuación empeora. Con un
 * subdominio del propio dominio de envío (`link.eturesports.com`), enlaces y
 * remitente quedan alineados.
 */
export async function getTrackingDomain(): Promise<string | null> {
  const stored = await readRaw(SETTING_KEYS.TRACKING_DOMAIN);
  return stored?.trim() || null;
}

export async function setTrackingDomain(domain: string | null): Promise<void> {
  if (!domain) {
    await remove(SETTING_KEYS.TRACKING_DOMAIN);
    await remove(SETTING_KEYS.TRACKING_VERIFIED_AT);
    return;
  }
  await write(SETTING_KEYS.TRACKING_DOMAIN, domain.trim().toLowerCase());
}

export async function markTrackingVerified(at = new Date()): Promise<void> {
  await write(SETTING_KEYS.TRACKING_VERIFIED_AT, at.toISOString());
}

export async function getTrackingVerifiedAt(): Promise<Date | null> {
  const stored = await readRaw(SETTING_KEYS.TRACKING_VERIFIED_AT);
  if (!stored) return null;
  const parsed = new Date(stored);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Base de las URL de seguimiento.
 *
 * Sólo se usa el dominio propio si además está **verificado**: un CNAME mal
 * configurado dejaría enlaces rotos en correos ya enviados, que es peor que no
 * tener dominio propio. Mientras no lo esté, se sigue usando APP_URL.
 */
export async function getTrackingBaseUrl(brand?: string | null): Promise<string> {
  const key = brandKey(brand);
  const host = BRANDS[key].host;
  if (host && (await brandHostReady(key, host))) return `https://${host}`;

  const [domain, verifiedAt] = await Promise.all([getTrackingDomain(), getTrackingVerifiedAt()]);
  if (!domain || !verifiedAt) return env.appUrl;
  return `https://${domain}`;
}

/** Cada cuánto se vuelve a mirar si el dominio de una marca ya apunta aquí. */
const BRAND_HOST_RETRY_MS = 10 * 60_000;

/**
 * Si el dominio de una marca ya sirve esta aplicación. Se comprueba solo, sin
 * que nadie lo configure: en cuanto responde bien se da por bueno y no se
 * vuelve a mirar; mientras no, los enlaces siguen saliendo del dominio general.
 */
export async function brandHostReady(brand: string, host: string): Promise<boolean> {
  if (await readRaw(`tracking.brand.${brand}.verifiedAt`)) return true;

  const appHost = new URL(env.appUrl).hostname;
  // En local y en las pruebas no hay dominio que comprobar.
  if (appHost === "localhost" || appHost === "127.0.0.1") return false;

  const triedAt = Date.parse((await readRaw(`tracking.brand.${brand}.triedAt`)) ?? "");
  if (Number.isFinite(triedAt) && Date.now() - triedAt < BRAND_HOST_RETRY_MS) return false;
  await write(`tracking.brand.${brand}.triedAt`, new Date().toISOString());

  const result = await verifyTrackingDomain(host, new URL(env.appUrl).host).catch(() => ({ ok: false }));
  if (result.ok) await write(`tracking.brand.${brand}.verifiedAt`, new Date().toISOString());
  return result.ok;
}

export type TrackingConfig = {
  domain: string | null;
  verifiedAt: string | null;
  /** La base que se está usando ahora mismo para los enlaces. */
  baseUrl: string;
  /** Host al que debe apuntar el CNAME. */
  cnameTarget: string;
};

export async function getTrackingConfig(): Promise<TrackingConfig> {
  const [domain, verifiedAt, baseUrl] = await Promise.all([
    getTrackingDomain(),
    getTrackingVerifiedAt(),
    getTrackingBaseUrl(),
  ]);

  return {
    domain,
    verifiedAt: verifiedAt?.toISOString() ?? null,
    baseUrl,
    cnameTarget: new URL(env.appUrl).host,
  };
}

// --- Identidad en el pie de los correos --------------------------------------

/**
 * Empresa y dirección postal que cierran cada correo. La ley de Estados Unidos
 * (CAN-SPAM) exige la dirección, así que sin ella no se envía ninguna campaña.
 */
export async function getMailIdentity(): Promise<{ company: string; address: string; reasons: Record<BrandKey, string> }> {
  const [company, address, ...reasons] = await Promise.all([
    readRaw(SETTING_KEYS.MAIL_COMPANY),
    readRaw(SETTING_KEYS.MAIL_ADDRESS),
    ...BRAND_KEYS.map((brand) => readRaw(reasonKey(brand))),
  ]);
  return {
    company: company?.trim() || "Eture Sports",
    address: address?.trim() ?? "",
    reasons: Object.fromEntries(BRAND_KEYS.map((brand, index) => [brand, reasons[index]?.trim() ?? ""])) as Record<BrandKey, string>,
  };
}

/** La frase con la que cada marca explica en el pie por qué llega el correo. */
const reasonKey = (brand: BrandKey) => `mail.reason.${brand}`;

export async function setMailIdentity(identity: {
  company: string;
  address: string;
  reasons?: Partial<Record<BrandKey, string>>;
}): Promise<void> {
  await write(SETTING_KEYS.MAIL_COMPANY, identity.company.trim());
  await write(SETTING_KEYS.MAIL_ADDRESS, identity.address.trim());
  for (const brand of BRAND_KEYS) {
    const reason = identity.reasons?.[brand];
    if (reason !== undefined) await write(reasonKey(brand), reason.trim());
  }
}

/**
 * Tope de campañas cada 30 días. El plan de Resend se comparte con el CRM: si las
 * campañas lo agotaran, dejarían de salir los correos del CRM.
 */
export async function getResendMonthlyLimit(): Promise<number> {
  const parsed = Number.parseInt((await readRaw(SETTING_KEYS.RESEND_MONTHLY_LIMIT)) ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : RESEND_DEFAULT_MONTHLY_LIMIT;
}

export async function setResendMonthlyLimit(limit: number): Promise<void> {
  await write(SETTING_KEYS.RESEND_MONTHLY_LIMIT, String(Math.max(1, Math.trunc(limit))));
}

// --- Arranque gradual y freno ------------------------------------------------

export async function isRampEnabled(): Promise<boolean> {
  return (await readRaw(SETTING_KEYS.RAMP_ENABLED)) !== "false";
}

export async function setRampEnabled(enabled: boolean): Promise<void> {
  await write(SETTING_KEYS.RAMP_ENABLED, String(enabled));
}

/** Desde cuándo cuenta el freno, tras reanudar a conciencia. */
export async function getSafetyResetAt(): Promise<Date | null> {
  const stored = await readRaw(SETTING_KEYS.SAFETY_RESET_AT);
  const parsed = stored ? new Date(stored) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

export async function resetSafety(at = new Date()): Promise<void> {
  await write(SETTING_KEYS.SAFETY_RESET_AT, at.toISOString());
}

// --- Qué aperturas y clics cuentan --------------------------------------------

export async function getTrackingMode(): Promise<TrackingMode> {
  return parseTrackingMode(await readRaw(SETTING_KEYS.TRACKING_MODE));
}

export async function setTrackingMode(mode: TrackingMode): Promise<void> {
  await write(SETTING_KEYS.TRACKING_MODE, mode);
}
