/**
 * Constantes de dominio. El esquema no usa enums nativos: los estados
 * viven aquí como uniones de TypeScript y se guardan como texto.
 */

export const CONTACT_STATUS = {
  SUBSCRIBED: "SUBSCRIBED",
  UNSUBSCRIBED: "UNSUBSCRIBED",
  BOUNCED: "BOUNCED",
  COMPLAINED: "COMPLAINED",
} as const;
export type ContactStatus = (typeof CONTACT_STATUS)[keyof typeof CONTACT_STATUS];

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  SUBSCRIBED: "Suscrito",
  UNSUBSCRIBED: "Baja",
  BOUNCED: "Rebotado",
  COMPLAINED: "Spam",
};

export const CAMPAIGN_STATUS = {
  DRAFT: "DRAFT",
  SCHEDULED: "SCHEDULED",
  SENDING: "SENDING",
  PAUSED: "PAUSED",
  SENT: "SENT",
  FAILED: "FAILED",
} as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUS)[keyof typeof CAMPAIGN_STATUS];

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  DRAFT: "Borrador",
  SCHEDULED: "Programada",
  SENDING: "Enviando",
  PAUSED: "Pausada",
  SENT: "Enviada",
  FAILED: "Fallida",
};

export const RECIPIENT_STATUS = {
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
  SKIPPED: "SKIPPED",
  /** Se pidió a Resend y nunca se supo la respuesta. No se reenvía. */
  UNCERTAIN: "UNCERTAIN",
} as const;
export type RecipientStatus = (typeof RECIPIENT_STATUS)[keyof typeof RECIPIENT_STATUS];

export const RECIPIENT_STATUS_LABELS: Record<RecipientStatus, string> = {
  PENDING: "En cola",
  SENDING: "Enviando",
  SENT: "Enviado",
  FAILED: "Error",
  SKIPPED: "Omitido",
  UNCERTAIN: "Sin confirmar",
};

export const EVENT_TYPE = {
  SENT: "SENT",
  OPEN: "OPEN",
  CLICK: "CLICK",
  UNSUBSCRIBE: "UNSUBSCRIBE",
  BOUNCE: "BOUNCE",
  FAILED: "FAILED",
} as const;
export type EventType = (typeof EVENT_TYPE)[keyof typeof EVENT_TYPE];

// ---------------------------------------------------------------------------
// Secuencias de seguimiento
// ---------------------------------------------------------------------------

export const SEQUENCE_CONDITION = {
  /** A todo el que recibió el mensaje inicial. */
  ALWAYS: "ALWAYS",
  /** Sólo a quien no lo abrió. */
  NO_OPEN: "NO_OPEN",
  /** Sólo a quien no pulsó ningún enlace. */
  NO_CLICK: "NO_CLICK",
} as const;
export type SequenceCondition = (typeof SEQUENCE_CONDITION)[keyof typeof SEQUENCE_CONDITION];

export const SEQUENCE_CONDITION_LABELS: Record<SequenceCondition, string> = {
  ALWAYS: "A todos",
  NO_OPEN: "A quien no lo abrió",
  NO_CLICK: "A quien no hizo clic",
};

export const SEQUENCE_CONDITION_HINTS: Record<SequenceCondition, string> = {
  ALWAYS: "Se envía a todo el que recibió el mensaje inicial.",
  NO_OPEN: "Ojo: las aperturas dependen de un píxel que muchos clientes bloquean, así que algunos que sí lo leyeron contarán como no abierto.",
  NO_CLICK: "Más fiable que la apertura, porque un clic sí deja rastro seguro.",
};

/** Esperas habituales para un seguimiento, en horas. */
export const SEQUENCE_DELAYS = [
  { hours: 24, label: "1 día después" },
  { hours: 48, label: "2 días después" },
  { hours: 72, label: "3 días después" },
  { hours: 120, label: "5 días después" },
  { hours: 168, label: "1 semana después" },
  { hours: 336, label: "2 semanas después" },
] as const;

/** Tope de pasos por campaña, para que una secuencia no se vuelva spam. */
export const MAX_SEQUENCE_STEPS = 5;

// ---------------------------------------------------------------------------
// Comprobación de direcciones
// ---------------------------------------------------------------------------

/**
 * Resultado de comprobar una dirección. Vive aquí, y no en lib/verify, porque
 * lo usa la tabla de contactos en el cliente y lib/verify arrastra el
 * resolvedor DNS de Node.
 */
export const VERIFICATION = {
  /** Sin comprobar todavía. */
  UNKNOWN: "UNKNOWN",
  /** El dominio acepta correo y no hay nada sospechoso. */
  VALID: "VALID",
  /** Se puede enviar, pero con más probabilidad de rebote o queja. */
  RISKY: "RISKY",
  /** No tiene sentido enviar: rebotaría casi con seguridad. */
  INVALID: "INVALID",
} as const;

/** Lo que dice el servicio externo sobre si el buzón existe. */
export const MAILBOX = { EXISTS: "EXISTS", MISSING: "MISSING", DOUBTFUL: "DOUBTFUL" } as const;
export type Mailbox = (typeof MAILBOX)[keyof typeof MAILBOX];

/**
 * Servicios externos que dicen si un buzón existe. Se usa uno; los demás pueden
 * estar conectados para compararlos. El primero es el de Eture: manda si está
 * conectado y nadie ha elegido otro.
 */
export const MAILBOX_SERVICES = ["emailable", "kickbox", "debounce"] as const;
/** La etiqueta de un buzón comprobado: siempre dice quién lo comprobó. */
export function mailboxBadge(result: string | null | undefined, service: string | null | undefined): { label: string; tone: "success" | "warning" | "danger" } | null {
  if (!result) return null;
  const by = `Comprobado por ${mailboxServiceLabel(service)}`;
  if (result === MAILBOX.EXISTS) return { label: by, tone: "success" };
  return result === MAILBOX.DOUBTFUL ? { label: `${by}: dudoso`, tone: "warning" } : { label: `${by}: no existe`, tone: "danger" };
}

export const MAIN_MAILBOX_SERVICE: MailboxServiceId = "emailable";
export type MailboxServiceId = (typeof MAILBOX_SERVICES)[number];
export const MAILBOX_SERVICE_LABELS: Record<MailboxServiceId, string> = { kickbox: "Kickbox", debounce: "DeBounce", emailable: "Emailable" };
export const mailboxServiceLabel = (id: string | null | undefined): string =>
  MAILBOX_SERVICE_LABELS[id as MailboxServiceId] ?? MAILBOX_SERVICE_LABELS.kickbox;
export const MAILBOX_LABELS: Record<Mailbox | "UNCHECKED", string> = {
  EXISTS: "Existen",
  MISSING: "No existen",
  DOUBTFUL: "Dudosos",
  UNCHECKED: "Sin comprobar",
};

export type Verification = (typeof VERIFICATION)[keyof typeof VERIFICATION];

/** Filtro de contactos: los que Kickbox ha comprobado, con cualquier resultado. */
export const VERIFIED_BY_KICKBOX = "KICKBOX";

export const VERIFICATION_LABELS: Record<Verification, string> = {
  UNKNOWN: "Sin comprobar",
  VALID: "Válida",
  RISKY: "Dudosa",
  INVALID: "No válida",
};

export const ROLE = {
  OWNER: "OWNER",
  ADMIN: "ADMIN",
  MEMBER: "MEMBER",
} as const;
export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Propietario",
  ADMIN: "Administrador",
  MEMBER: "Miembro",
};

/**
 * Campos fijos del contacto disponibles como etiquetas de combinación.
 * Cualquier otra clave se resuelve contra `customFields`.
 */
export const MERGE_FIELDS = [
  { key: "email", label: "Email" },
  { key: "firstName", label: "Nombre" },
  { key: "lastName", label: "Apellidos" },
  { key: "fullName", label: "Nombre completo" },
  { key: "company", label: "Universidad" },
  { key: "jobTitle", label: "Rol" },
  { key: "team", label: "Equipo" },
  { key: "league", label: "Liga" },
  { key: "phone", label: "Teléfono" },
  { key: "country", label: "País" },
] as const;

/**
 * Campos fijos del contacto a los que se puede mapear una columna del fichero
 * importado. Vive aquí, y no en lib/import, porque lo usa el asistente de
 * importación en el cliente y lib/import arrastra Prisma y el lector de Excel.
 */
export const MAPPABLE_FIELDS = [
  { key: "email", label: "Email", required: true },
  { key: "firstName", label: "Nombre", required: false },
  { key: "lastName", label: "Apellidos", required: false },
  { key: "kind", label: "Tipo (coach, player, parent)", required: false },
  { key: "company", label: "Universidad", required: false },
  { key: "jobTitle", label: "Rol", required: false },
  { key: "team", label: "Equipo", required: false },
  { key: "league", label: "Liga", required: false },
  { key: "phone", label: "Teléfono", required: false },
  { key: "country", label: "País", required: false },
  { key: "language", label: "Idioma", required: false },
  { key: "notes", label: "Notas", required: false },
  { key: "consentSource", label: "Origen del permiso", required: false },
  { key: "consentAt", label: "Fecha del permiso", required: false },
] as const;

export type MappableField = (typeof MAPPABLE_FIELDS)[number]["key"];

/** Alias aceptados al mapear columnas de un CSV/Excel a campos del contacto. */
export const IMPORT_FIELD_ALIASES: Record<string, string[]> = {
  email: ["email", "e-mail", "correo", "correo electronico", "correo electrónico", "mail", "email address"],
  firstName: ["firstname", "first name", "nombre", "name", "nombres"],
  lastName: ["lastname", "last name", "apellido", "apellidos", "surname"],
  kind: ["tipo de contacto", "contact type", "tipo"],
  company: ["university", "universidad", "college", "school", "institution", "company", "empresa", "organizacion", "organización", "organization"],
  team: ["team", "equipo", "club", "program", "programa"],
  league: ["league", "liga", "division", "división", "conference", "conferencia"],
  jobTitle: ["jobtitle", "job title", "cargo", "puesto", "role", "rol", "position", "title", "coach role", "coaching role"],
  phone: ["phone", "telefono", "teléfono", "movil", "móvil", "mobile", "tel"],
  country: ["country", "pais", "país"],
  language: ["language", "idioma", "lang", "locale"],
  notes: ["notes", "notas", "comentarios", "observaciones"],
  consentSource: [
    "consent source",
    "origen del permiso",
    "origen permiso",
    "origen del consentimiento",
    "origen consentimiento",
    "opt-in source",
  ],
  consentAt: [
    "consent date",
    "fecha del permiso",
    "fecha permiso",
    "fecha del consentimiento",
    "fecha de consentimiento",
    "fecha consentimiento",
    "opt-in date",
  ],
};

// ---------------------------------------------------------------------------
// Transportes de envío
// ---------------------------------------------------------------------------

export const TRANSPORT = {
  GMAIL_API: "GMAIL_API",
  SMTP_RELAY: "SMTP_RELAY",
  RESEND: "RESEND",
} as const;
export type Transport = (typeof TRANSPORT)[keyof typeof TRANSPORT];

/**
 * Techos que impone Google a cada cuenta, sobre una **ventana móvil de 24 h**
 * (no sobre el día natural).
 *
 * El relay SMTP de Workspace multiplica por cinco el límite de la API de Gmail
 * para la misma cuenta, a cambio de que un administrador lo habilite en la
 * consola de administración y de usar una contraseña de aplicación.
 *
 * Fuente: «Gmail sending limits in Google Workspace» y «Route outgoing SMTP
 * relay messages through Google» (Ayuda de Google Workspace).
 */
export const TRANSPORT_LIMITS: Record<Transport, { messagesPer24h: number; label: string; hint: string }> = {
  GMAIL_API: {
    messagesPer24h: 2000,
    label: "API de Gmail",
    hint: "2.000 mensajes cada 24 h por cuenta. No requiere configuración adicional.",
  },
  SMTP_RELAY: {
    messagesPer24h: 10000,
    label: "Relay SMTP de Workspace",
    hint: "10.000 mensajes cada 24 h por cuenta. Requiere habilitar el relay en la consola de administración.",
  },
  RESEND: {
    // Resend no impone un techo por dirección: el límite lo marca el plan
    // contratado, que se configura en Ajustes (RESEND_DEFAULT_DAILY_LIMIT es
    // sólo el valor de partida).
    messagesPer24h: 100000,
    label: "Resend",
    hint: "Sin límite por cuenta: manda el plan contratado. Requiere verificar el dominio en Resend.",
  },
};

/** Punto de partida del tope diario de Resend, ajustable en Ajustes. */
export const RESEND_DEFAULT_DAILY_LIMIT = 50000;

/** El plan Pro son 50.000 al mes; se reservan 5.000 para los correos del CRM. */
export const RESEND_DEFAULT_MONTHLY_LIMIT = 45_000;

/**
 * Claves de configuración de la organización (tabla Setting).
 * Los valores marcados como secretos se guardan cifrados.
 */
export const SETTING_KEYS = {
  RESEND_API_KEY: "resend.apiKey",
  RESEND_DAILY_LIMIT: "resend.dailyLimit",
  RESEND_WEBHOOK_SECRET: "resend.webhookSecret",
  RESEND_MONTHLY_LIMIT: "resend.monthlyLimit",
  RAMP_ENABLED: "resend.rampEnabled",
  SAFETY_RESET_AT: "resend.safetyResetAt",
  MAIL_COMPANY: "mail.company",
  MAIL_ADDRESS: "mail.address",
  TRACKING_DOMAIN: "tracking.domain",
  TRACKING_VERIFIED_AT: "tracking.verifiedAt",
  TRACKING_MODE: "tracking.mode",
  /** Altas de la web: hasta qué envío se ha leído, cuándo, en qué lista entran y el último fallo. */
  WEB_LEADS_CURSOR: "web.leadsCursor",
  WEB_LEADS_AT: "web.leadsAt",
  WEB_LEADS_LIST: "web.leadsList",
  WEB_LEADS_ERROR: "web.leadsError",
  KICKBOX_API_KEY: "kickbox.apiKey",
  DEBOUNCE_API_KEY: "debounce.apiKey",
  EMAILABLE_API_KEY: "emailable.apiKey",
  /** Cuál de los servicios conectados comprueba los buzones. */
  MAILBOX_SERVICE: "mailbox.service",
} as const;

/**
 * Marca que devuelve /api/track/health.
 *
 * Sirve para comprobar que un dominio de seguimiento apunta de verdad a esta
 * instalación: si la respuesta no la lleva, el CNAME está mal o hay otro
 * servicio delante, y los enlaces de las campañas se romperían.
 */
export const TRACKING_HEALTH_MARKER = "eture-mailer-tracking";

/** Cuota diaria de Gmail según el tipo de cuenta (referencia informativa). */
export const GMAIL_DAILY_LIMITS = {
  workspace: 2000,
  workspaceRelay: 10000,
  personal: 500,
} as const;

/** Ventana sobre la que Google contabiliza los límites. */
export const QUOTA_WINDOW_HOURS = 24;

export const SMTP_RELAY_HOST = "smtp-relay.gmail.com";
export const SMTP_RELAY_PORT = 587;
