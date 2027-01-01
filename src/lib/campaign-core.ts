import type { Campaign, Contact, Recipient, SequenceStep } from "@prisma/client";
import { prisma } from "./db";
import { CAMPAIGN_STATUS, RECIPIENT_STATUS } from "./constants";
import { withSignature, buildMergeContext, htmlToPlainText, renderTemplate } from "./merge";
import { prepareHtmlForSend, type MailIdentity } from "./tracking";
import type { SendContext, SenderWithUser } from "./transport";
import type { SenderCapacity } from "./quota";
import { env } from "./env";
import { dayStart, isOpen, nextOpening, parseAutopilot } from "./autopilot";
import { isWithinWindow, nextWindowStart } from "./send-window";
import { formatDateTime } from "./utils";

/** Cómo empieza el aviso de «aún no toca»: no es un fallo, y el informe no lo enseña. */
export const OUTSIDE_SCHEDULE = "Fuera del horario de la campaña.";
/** Lo mismo para el ritmo por hora: la campaña va a su paso, no pasa nada. */
export const RATE_REACHED = "Alcanzado el ritmo de";

/**
 * Piezas comunes a las dos formas de vaciar la cola: de uno en uno por Google
 * (lib/sender.ts) y por lotes con Resend (lib/resend-campaign.ts).
 */

export const INITIAL_STEP_KEY = "initial";

/** Dominio con el que se firman los Message-ID que generamos. */
function messageDomain(): string {
  try {
    return new URL(env.appUrl).hostname;
  } catch {
    return "eturesports.com";
  }
}

/**
 * Message-ID determinista de un envío.
 *
 * Al derivarse del identificador de la fila no hace falta guardarlo: un
 * seguimiento puede reconstruir el del mensaje original para responder en el
 * mismo hilo, y eso funciona con cualquier transporte, no sólo con Gmail.
 */
export function messageIdFor(recipientId: string): string {
  return `<${recipientId}@${messageDomain()}>`;
}

// --- Ritmo de envío ----------------------------------------------------------

/**
 * Cuántos correos caben en esta pasada sin superar el ritmo por hora de la
 * campaña. Enviar 2.000 correos en dos minutos es la forma más rápida de que el
 * proveedor limite las cuentas, aunque quede cuota de sobra.
 */
/** Lo que separa dos pasadas del envío en horario normal. */
const PASS_MS = 5 * 60_000;

/** Las pruebas del motor apagan el reparto para encadenar pasadas sin esperar. */
export const pacing = { spread: true, wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

export async function allowanceForThisPass(campaign: Campaign, batchSize: number): Promise<number> {
  const oneHourAgo = new Date(Date.now() - 3_600_000);

  const sentLastHour = await prisma.recipient.count({
    where: { campaignId: campaign.id, status: RECIPIENT_STATUS.SENT, sentAt: { gte: oneHourAgo } },
  });

  // Repartido: en cada pasada sale sólo lo que toca por el tiempo pasado desde
  // el último envío, no la hora entera de golpe. Al empezar, lo de una pasada.
  const last = await prisma.recipient.aggregate({ where: { campaignId: campaign.id, status: RECIPIENT_STATUS.SENT }, _max: { sentAt: true } });
  const lastSentAt = last._max.sentAt?.getTime() ?? 0;
  const elapsed = Math.min(3_600_000, lastSentAt > oneHourAgo.getTime() ? Date.now() - lastSentAt : PASS_MS);
  const bySpread = pacing.spread ? Math.floor((campaign.sendRatePerHour * elapsed) / 3_600_000) : batchSize;

  const byRate = Math.min(batchSize, campaign.sendRatePerHour - sentLastHour, bySpread);
  const today = await leftToday(campaign);
  return Math.max(0, today === null ? byRate : Math.min(byRate, today));
}

/** Correos que le quedan hoy a la campaña según su tope diario; null si no tiene. */
export async function leftToday(campaign: Campaign): Promise<number | null> {
  const schedule = parseAutopilot(campaign.autopilot);
  if (!schedule?.maxPerDay) return null;
  const sentToday = await prisma.recipient.count({
    where: { campaignId: campaign.id, sentAt: { gte: dayStart(schedule) } },
  });
  return Math.max(0, schedule.maxPerDay - sentToday);
}

/**
 * Si la campaña puede enviar ahora según su horario, y si no, por qué y hasta
 * cuándo espera. El piloto automático manda sobre el horario fijo.
 */
export async function sendWindow(campaign: Campaign): Promise<{ open: true } | { open: false; message: string }> {
  const schedule = parseAutopilot(campaign.autopilot);
  if (!schedule) {
    if (!campaign.businessHoursOnly || isWithinWindow()) return { open: true };
    return { open: false, message: `Fuera del horario de Estados Unidos. Sigue el ${formatDateTime(nextWindowStart())}.` };
  }
  if (!isOpen(schedule)) {
    return { open: false, message: `${OUTSIDE_SCHEDULE} Sigue el ${formatDateTime(nextOpening(schedule))}.` };
  }
  if ((await leftToday(campaign)) === 0) {
    const tomorrow = nextOpening(schedule, new Date(dayStart(schedule).getTime() + 25 * 3_600_000));
    return {
      open: false,
      message: `Tope de ${schedule.maxPerDay} correos al día de la campaña alcanzado. Sigue el ${formatDateTime(tomorrow)}.`,
    };
  }
  return { open: true };
}

// --- Renderizado -------------------------------------------------------------

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

/**
 * Aplica etiquetas de combinación, pie de baja y seguimiento a un mensaje.
 *
 * Un paso de secuencia sin asunto propio hereda el de la campaña. El «Re:» sólo
 * se añade si el correo sale de verdad en el mismo hilo (Google); por Resend
 * sería anunciar una respuesta que no existe.
 */
export function renderForContact(
  campaign: Pick<
    Campaign,
    "id" | "subject" | "html" | "previewText" | "trackOpens" | "trackClicks" | "includeUnsubscribe" | "includeSignature"
  >,
  contact: Contact,
  trackingId: string,
  senderName: string,
  step: Pick<SequenceStep, "subject" | "html"> | null,
  options: {
    trackingBase: string;
    identity: MailIdentity;
    threaded: boolean;
    /** Datos de su fila en la hoja enlazada: mandan sobre los de la ficha. */
    sheetData?: Record<string, string>;
    /** Firma del remitente por el que sale este correo. */
    signature?: string | null;
  },
): RenderedEmail {
  const context = buildMergeContext(contact, options.sheetData);

  const rawSubject = step
    ? step.subject.trim() || (options.threaded ? `Re: ${campaign.subject}` : campaign.subject)
    : campaign.subject;
  const rawHtml = withSignature(step ? step.html : campaign.html, campaign.includeSignature ? options.signature : null);

  // El asunto es texto plano, así que no se escapa; el HTML sí, para que el
  // valor de un campo no pueda inyectar marcado.
  const subject = renderTemplate(rawSubject, context);
  const bodyHtml = renderTemplate(rawHtml, context, { escape: true });

  const html = prepareHtmlForSend({
    html: bodyHtml,
    trackingId,
    campaignId: campaign.id,
    unsubscribeToken: contact.unsubscribeToken,
    senderName,
    trackOpens: campaign.trackOpens,
    trackClicks: campaign.trackClicks,
    includeUnsubscribe: campaign.includeUnsubscribe,
    base: options.trackingBase,
    identity: options.identity,
    language: contact.language,
    previewText: step ? null : renderTemplate(campaign.previewText ?? "", context),
  });

  return { subject, html, text: htmlToPlainText(html) };
}

// --- Resultado y reparto -----------------------------------------------------

export type ProcessResult = {
  campaignId: string;
  processed: number;
  sent: number;
  failed: number;
  stopped?: "quota" | "rate" | "empty" | "auth" | "done" | "busy" | "window" | "safety" | "retry" | "time";
  message?: string;
  /** Cuántos correos ha puesto cada remitente en esta pasada. */
  perSender?: Record<string, number>;
};

/** Estado de un remitente durante una pasada. */
export type Slot = {
  capacity: SenderCapacity;
  sender: SenderWithUser;
  remaining: number;
  context: SendContext | null;
  disabled: boolean;
  sent: number;
};

export type QueuedMessage = Recipient & {
  contact: Contact;
  step: SequenceStep | null;
  root: { id: string; gmailThreadId: string | null } | null;
};

/**
 * Elige el remitente del siguiente mensaje.
 *
 * `preferred` es el remitente que ya tenía asignado el mensaje: los
 * seguimientos lo heredan del envío original para no cambiar de dirección a
 * mitad de conversación. Si ese remitente no está disponible ahora mismo, se
 * pasa al turno rotatorio antes que dejar el mensaje sin enviar.
 *
 * El reparto es circular para que todos los remitentes envíen a un ritmo
 * parecido: concentrar los envíos en uno y pasar al siguiente al agotarlo haría
 * que el dominio muestre un patrón mucho menos natural.
 */
export function pickSlot(
  slots: Slot[],
  cursor: number,
  preferredSenderId?: string | null,
): { slot: Slot; index: number } | null {
  if (preferredSenderId) {
    const index = slots.findIndex(
      (slot) => slot.sender.id === preferredSenderId && !slot.disabled && slot.remaining > 0,
    );
    if (index !== -1) return { slot: slots[index], index };
  }

  for (let step = 0; step < slots.length; step += 1) {
    const index = (cursor + step) % slots.length;
    const slot = slots[index];
    if (!slot.disabled && slot.remaining > 0) return { slot, index };
  }
  return null;
}

export async function pause(campaignId: string, message: string): Promise<void> {
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: CAMPAIGN_STATUS.PAUSED, lastError: message },
  });
}

/**
 * Marca la campaña como enviada cuando no queda nada pendiente.
 *
 * Los seguimientos futuros no lo impiden: una campaña con una secuencia de dos
 * semanas se da por enviada en cuanto sale el mensaje inicial, y el worker la
 * sigue procesando después según se vayan encolando los pasos.
 */
export async function finalizeIfComplete(campaignId: string): Promise<void> {
  const pending = await prisma.recipient.count({
    where: { campaignId, status: { in: [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING] } },
  });
  if (pending > 0) return;

  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign || campaign.status !== CAMPAIGN_STATUS.SENDING) return;

  // Condicionado: alguien puede haberla pausado entre la lectura y esta línea.
  await prisma.campaign.updateMany({
    where: { id: campaignId, status: CAMPAIGN_STATUS.SENDING },
    data: { status: CAMPAIGN_STATUS.SENT, completedAt: campaign.completedAt ?? new Date() },
  });
}

