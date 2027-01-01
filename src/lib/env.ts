/**
 * Acceso centralizado y validado a la configuración de entorno.
 *
 * Las variables se leen de forma perezosa para que `next build` no falle en un
 * entorno de CI sin credenciales: sólo revientan cuando alguien intenta usar de
 * verdad la funcionalidad que las necesita.
 */

function required(name: string): string {
  // Sin espacios ni saltos de línea: al pegar una clave en un panel se cuelan, y
  // Google la rechaza como cliente desconocido.
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Falta la variable de entorno ${name}. Revisa tu fichero .env (tienes una plantilla en .env.example).`,
    );
  }
  return value;
}

function optional(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

function list(name: string): string[] {
  return optional(name)
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export const env = {
  get appUrl(): string {
    return optional("APP_URL", "http://localhost:3000").replace(/\/$/, "");
  },
  get googleClientId(): string {
    return required("GOOGLE_CLIENT_ID");
  },
  get googleClientSecret(): string {
    return required("GOOGLE_CLIENT_SECRET");
  },
  get sessionSecret(): string {
    return required("SESSION_SECRET");
  },
  get encryptionKey(): string {
    return required("ENCRYPTION_KEY");
  },
  get allowedDomains(): string[] {
    return list("ALLOWED_DOMAINS");
  },
  get allowedEmails(): string[] {
    return list("ALLOWED_EMAILS");
  },
  get ownerEmail(): string {
    return optional("OWNER_EMAIL").toLowerCase();
  },
  get timezone(): string {
    return optional("TIMEZONE", "Europe/Madrid");
  },
  get cronSecret(): string {
    return optional("CRON_SECRET");
  },
  /** Dónde lee la web de Eture sus altas de formulario, y la clave para pedirlas. */
  get webLeadsUrl(): string {
    return optional("WEB_LEADS_URL");
  },
  get webLeadsKey(): string {
    return optional("WEB_LEADS_KEY");
  },
  get cronBatchSize(): number {
    const parsed = Number.parseInt(optional("CRON_BATCH_SIZE", "40"), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 40;
  },
  get isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
};

/** URL absoluta a partir de una ruta relativa, usando APP_URL. */
export function absoluteUrl(path: string): string {
  return `${env.appUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
