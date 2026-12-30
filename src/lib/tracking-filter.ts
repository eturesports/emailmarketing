/**
 * Qué aperturas y clics cuentan.
 *
 * Los filtros de seguridad de muchas empresas abren el correo y pulsan sus
 * enlaces nada más recibirlo, antes de que lo vea nadie. Contarlos infla las
 * cifras y hace creer que alguien ha leído lo que no ha leído.
 */

export const TRACKING_MODE = {
  /** Se cuenta todo, también lo que hacen las máquinas. */
  ALL: "all",
  /** Se descartan los robots conocidos. */
  FLEXIBLE: "flexible",
  /** Además, se descarta lo que no puede atribuirse a una persona. */
  STRICT: "strict",
} as const;
export type TrackingMode = (typeof TRACKING_MODE)[keyof typeof TRACKING_MODE];

export const TRACKING_MODE_LABELS: Record<TrackingMode, { title: string; description: string }> = {
  all: { title: "Todo", description: "Cuenta todas las aperturas y clics, también los de programas automáticos." },
  flexible: {
    title: "Flexible",
    description:
      "Descarta los robots conocidos, lo que ocurre en los cinco minutos siguientes al envío (salvo quien lo abre en Gmail, que se reconoce) y las ráfagas de clics en varios enlaces a la vez: eso lo hacen los filtros de seguridad. Es lo recomendado.",
  },
  strict: {
    title: "Estricto",
    description:
      "Cuenta sólo lo que hace una persona con seguridad: además descarta lo que ocurre en el primer cuarto de hora y lo que llega sin identificar.",
  },
};

export function parseTrackingMode(value: string | null | undefined): TrackingMode {
  return value === "all" || value === "strict" ? value : "flexible";
}

const BOTS =
  /bot\b|crawler|spider|scanner|barracuda|proofpoint|mimecast|symantec|trendmicro|forcepoint|sophos|fortinet|cisco|ironport|zscaler|headlesschrome|phantomjs|python|curl|wget|java\/|go-http|okhttp|axios|node-fetch|libwww|urlscan|safelinks|linkcheck|preview/i;

/**
 * Segundos tras el envío en los que un filtro de correo suele hacer su pasada.
 * Muchos se presentan como un navegador corriente, así que solo el momento los
 * delata: abren el correo y pulsan todos sus enlaces nada más recibirlo.
 */
const SCAN_SECONDS = 300;
const STRICT_SCAN_SECONDS = 900;

/**
 * Proxy de imágenes de Gmail: pide el píxel cuando alguien abre el correo, así
 * que cuenta desde el primer segundo. La carga anticipada que hace Google sin
 * que nadie lo abra no lleva esta marca (se presenta como «Edge/12.246»).
 */
const GMAIL_OPEN = /GoogleImageProxy/i;

/** Dos enlaces distintos pulsados en menos de esto no los pulsa una persona. */
export const BURST_SECONDS = 10;

/**
 * ¿Cuenta esta apertura o este clic?
 *
 * @param secondsSinceSent Tiempo desde que salió el correo; null si no se sabe.
 * @param alreadyOpened Ya consta una apertura suya: un clic justo después de abrir es de la misma persona.
 */
export function countsAsHuman(
  mode: TrackingMode,
  userAgent: string | null,
  secondsSinceSent: number | null,
  alreadyOpened = false,
): boolean {
  if (mode === TRACKING_MODE.ALL) return true;
  if (userAgent && BOTS.test(userAgent)) return false;
  if (mode === TRACKING_MODE.FLEXIBLE && (alreadyOpened || (userAgent && GMAIL_OPEN.test(userAgent)))) return true;
  if (secondsSinceSent !== null && secondsSinceSent < SCAN_SECONDS) return false;
  if (mode === TRACKING_MODE.FLEXIBLE) return true;

  if (!userAgent || userAgent.trim().length < 10) return false;
  if (secondsSinceSent !== null && secondsSinceSent < STRICT_SCAN_SECONDS) return false;
  return true;
}

/** Deja en el registro del servidor lo que no se cuenta, para poder explicar una apertura que falta. */
export function logDiscarded(kind: "open" | "click", recipientId: string, reason: string, userAgent: string | null, secondsSinceSent: number | null): void {
  const seconds = secondsSinceSent === null ? "?" : Math.round(secondsSinceSent);
  console.info(`[track/${kind}] descartado (${reason}) ${recipientId} a los ${seconds} s: ${userAgent?.slice(0, 200) ?? "sin identificar"}`);
}
