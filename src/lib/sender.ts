import type { Campaign, Contact, Prisma, Sender, SequenceStep, User } from "@prisma/client";
import { brandIdentity } from "./brand";
import { sheetDataFor } from "./sheet-source";
import { viewWhere } from "./contact-filter";
import { prisma } from "./db";
import {
  CAMPAIGN_STATUS,
  CONTACT_STATUS,
  EVENT_TYPE,
  RECIPIENT_STATUS,
  SEQUENCE_CONDITION,
  TRANSPORT,
} from "./constants";
import { GoogleAuthError, describeError } from "./google";
import { classifyGmailError } from "./gmail";
import { ResendError, classifyResendError } from "./resend";
import { buildMergeContext, htmlToPlainText, renderTemplate, withSignature } from "./merge";
import { oneClickUnsubscribeUrl, prepareHtmlForSend } from "./tracking";
import { openTransport, transportOf, transportReadiness, type SenderWithUser } from "./transport";
import { getCapacity, recordSenderSend } from "./quota";
import { getMailIdentity, getTrackingBaseUrl } from "./settings";
import {
  INITIAL_STEP_KEY,
  allowanceForThisPass,
  finalizeIfComplete,
  messageIdFor,
  pause,
  pickSlot,
  renderForContact,
  sendWindow,
  type ProcessResult,
  type QueuedMessage,
  type Slot,
} from "./campaign-core";
import { processResendCampaign, settleLeftoverBatches } from "./resend-campaign";
import { CONSENT_FILTER, SKIP_REASON, canReceive, hasConsent } from "./consent";
import { withWorkerLock } from "./lock";
import { formatDateTime } from "./utils";
import { VERIFICATION } from "./verify";
import { env } from "./env";

/**
 * Motor de envío.
 *
 * El envío no ocurre en la petición HTTP que pulsa «Enviar»: ahí sólo se
 * materializa la cola y se marca la campaña como SENDING. Un worker
 * (/api/cron, Vercel Cron o `npm run worker`) va vaciando esa cola en lotes.
 *
 * La cola es uniforme: cada fila `Recipient` es **un mensaje** a un contacto, ya
 * sea el envío inicial de la campaña o uno de sus seguimientos. Así el ritmo,
 * la cuota, el seguimiento de aperturas y las estadísticas funcionan igual para
 * los dos sin duplicar lógica.
 *
 * Una campaña puede repartirse entre **varios remitentes**. El límite de los
 * proveedores es por cuenta, así que el techo de una campaña es la suma de la
 * capacidad de todos sus remitentes.
 */

const MAX_ATTEMPTS = 3;

// --- Materialización de la cola ---------------------------------------------

export type BuildQueueResult = {
  added: number;
  skippedUnsubscribed: number;
  skippedBounced: number;
  skippedInvalid: number;
  /** Sin origen o fecha de permiso. */
  skippedNoConsent: number;
  alreadyQueued: number;
  total: number;
};

const INSERT_CHUNK = 1000;

/**
 * Crea el envío inicial para cada contacto de las listas y las vistas de la campaña.
 *
 * Es idempotente. Además de añadir los que faltan, **retira** de la cola a quien
 * ya no está en las listas elegidas: si no, quitar una lista de un borrador
 * seguiría enviando a sus contactos.
 */
export async function buildQueue(campaignId: string): Promise<BuildQueueResult> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { lists: true, views: { include: { view: true } } },
  });
  if (!campaign) throw new Error("La campaña no existe.");

  // Quien pidió la baja de una lista no cuenta como miembro de ella.
  // Los destinatarios son quienes están en alguna de las listas o cumplen los
  // filtros de alguna de las vistas (segmentos) en este momento. Sin listas ni
  // vistas no es nadie: un OR vacío no casa con ningún contacto.
  const inLists: Prisma.ContactWhereInput = {
    OR: [
      ...(campaign.lists.length > 0
        ? [{ memberships: { some: { listId: { in: campaign.lists.map((entry) => entry.listId) }, optedOutAt: null } } }]
        : []),
      ...campaign.views.map((entry) => viewWhere(entry.view.query)),
    ],
  };

  await prisma.recipient.deleteMany({
    where: { campaignId, stepKey: INITIAL_STEP_KEY, status: RECIPIENT_STATUS.PENDING, NOT: { contact: inLists } },
  });

  // Un contacto que esté en varias listas recibe un solo correo: se buscan
  // contactos, no pertenencias.
  const contacts = await prisma.contact.findMany({
    where: inLists,
    select: { id: true, status: true, verification: true, consentSource: true, consentAt: true },
  });

  const existing = await prisma.recipient.findMany({
    where: { campaignId, stepKey: INITIAL_STEP_KEY },
    select: { contactId: true },
  });
  const alreadyQueuedIds = new Set(existing.map((entry) => entry.contactId));

  const result: BuildQueueResult = {
    added: 0,
    skippedUnsubscribed: 0,
    skippedBounced: 0,
    skippedInvalid: 0,
    skippedNoConsent: 0,
    alreadyQueued: 0,
    total: 0,
  };
  const toCreate: string[] = [];

  for (const contact of contacts) {
    if (alreadyQueuedIds.has(contact.id)) result.alreadyQueued += 1;
    else if (contact.status === CONTACT_STATUS.BOUNCED) result.skippedBounced += 1;
    else if (contact.status !== CONTACT_STATUS.SUBSCRIBED) result.skippedUnsubscribed += 1;
    else if (!hasConsent(contact)) result.skippedNoConsent += 1;
    // Enviar a una dirección que ya se sabe mala sólo produce rebotes, y cada
    // rebote daña la reputación del dominio para todos los demás.
    else if (contact.verification === VERIFICATION.INVALID) result.skippedInvalid += 1;
    else toCreate.push(contact.id);
  }

  for (let start = 0; start < toCreate.length; start += INSERT_CHUNK) {
    const { count } = await prisma.recipient.createMany({
      data: toCreate
        .slice(start, start + INSERT_CHUNK)
        .map((contactId) => ({ campaignId, contactId, stepKey: INITIAL_STEP_KEY })),
      skipDuplicates: true,
    });
    result.added += count;
  }

  result.total = await prisma.recipient.count({ where: { campaignId, stepKey: INITIAL_STEP_KEY } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { totalRecipients: result.total } });

  return result;
}

// --- Secuencias de seguimiento ----------------------------------------------

export type FollowUpResult = { campaignId: string; stepId: string; created: number };

/**
 * Encola los seguimientos que ya toca enviar.
 *
 * Se evalúa contra el **envío inicial** de cada contacto: si lo abrió, si pulsó
 * algún enlace y cuándo se envió. Nunca se encola a quien se dio de baja, rebotó
 * o marcó el correo como spam después del primer mensaje: la condición se
 * comprueba en el momento de encolar, no cuando se creó la campaña.
 */
export async function scheduleFollowUps(campaignId?: string): Promise<FollowUpResult[]> {
  const steps = await prisma.sequenceStep.findMany({
    where: { isActive: true, ...(campaignId ? { campaignId } : {}) },
    orderBy: [{ campaignId: "asc" }, { position: "asc" }],
  });

  const results: FollowUpResult[] = [];

  for (const step of steps) {
    const dueBefore = new Date(Date.now() - step.delayHours * 3_600_000);

    // Candidatos: envíos iniciales entregados hace suficiente tiempo cuyo
    // contacto sigue siendo apto y que aún no tienen este seguimiento.
    const roots = await prisma.recipient.findMany({
      where: {
        campaignId: step.campaignId,
        stepKey: INITIAL_STEP_KEY,
        status: RECIPIENT_STATUS.SENT,
        sentAt: { lte: dueBefore },
        unsubscribedAt: null,
        bouncedAt: null,
        contact: { status: CONTACT_STATUS.SUBSCRIBED, ...CONSENT_FILTER },
        follow: { none: { stepId: step.id } },
        ...conditionFilter(step.condition),
      },
      select: { id: true, contactId: true, senderId: true },
      take: 5000,
    });

    if (roots.length === 0) {
      results.push({ campaignId: step.campaignId, stepId: step.id, created: 0 });
      continue;
    }

    await prisma.recipient.createMany({
      data: roots.map((root) => ({
        campaignId: step.campaignId,
        contactId: root.contactId,
        stepId: step.id,
        stepKey: step.id,
        rootId: root.id,
        // El seguimiento sale del mismo remitente que el mensaje original,
        // salvo que el paso fuerce otro: recibir la continuación de una
        // conversación desde otra dirección resulta desconcertante.
        senderId: step.senderId ?? root.senderId,
        availableAt: new Date(),
      })),
      skipDuplicates: true,
    });

    results.push({ campaignId: step.campaignId, stepId: step.id, created: roots.length });
  }

  return results;
}

function conditionFilter(condition: string): { firstOpenedAt?: null; clickCount?: number } {
  if (condition === SEQUENCE_CONDITION.NO_OPEN) return { firstOpenedAt: null };
  if (condition === SEQUENCE_CONDITION.NO_CLICK) return { clickCount: 0 };
  return {};
}

// --- Grupo de remitentes -----------------------------------------------------

/**
 * Remitentes que se reparten una campaña.
 *
 * Si no se ha elegido ninguno explícitamente, envía el remitente por defecto de
 * la campaña, que es el comportamiento esperado para un envío pequeño.
 */
export async function getCampaignSenders(campaignId: string): Promise<SenderWithUser[]> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: {
      senders: { include: { sender: { include: { user: true } } } },
      sender: { include: { user: true } },
    },
  });
  if (!campaign) return [];

  const pool = campaign.senders.map((entry) => entry.sender).filter((sender) => sender.isActive);

  return pool.length > 0 ? pool : [campaign.sender];
}

export type PoolCapacity = {
  senders: Array<{
    id: string;
    fromEmail: string;
    label: string;
    transport: string;
    used: number;
    limit: number;
    remaining: number;
    ready: boolean;
    reason?: string;
  }>;
  totalRemaining: number;
  totalLimit: number;
};

/** Capacidad conjunta de los remitentes de una campaña, para mostrarla antes de enviar. */
export async function getPoolCapacity(campaignId: string): Promise<PoolCapacity> {
  const senders = await getCampaignSenders(campaignId);
  const capacity = await getCapacity(senders);

  const rows = capacity.map((entry, index) => {
    const readiness = transportReadiness(senders[index]);
    return {
      id: entry.sender.id,
      fromEmail: entry.sender.fromEmail,
      label: entry.sender.label,
      transport: entry.sender.transport,
      used: entry.used,
      limit: entry.limit,
      remaining: readiness.ready ? entry.remaining : 0,
      ready: readiness.ready,
      reason: readiness.reason,
    };
  });

  return {
    senders: rows,
    totalRemaining: rows.reduce((total, entry) => total + entry.remaining, 0),
    totalLimit: rows.reduce((total, entry) => total + (entry.ready ? entry.limit : 0), 0),
  };
}

export const MISSING_ADDRESS_MESSAGE =
  "Falta la dirección postal del pie, obligatoria en Estados Unidos. Añádela en Ajustes.";

export const MIXED_SENDERS_MESSAGE =
  "Una campaña no puede mezclar remitentes de Google y de Resend. Deja sólo los de una vía.";

// --- Procesado de la cola ----------------------------------------------------

/**
 * ¿Sigue esta campaña necesitando pasadas del worker?
 *
 * Una campaña marcada como enviada puede tener seguimientos pendientes días
 * después, así que el estado por sí solo no basta.
 */
const UNFINISHED = [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING];

async function shouldProcess(campaign: Campaign): Promise<boolean> {
  if (campaign.status === CAMPAIGN_STATUS.SENDING) return true;
  if (campaign.status !== CAMPAIGN_STATUS.SENT) return false;

  const pending = await prisma.recipient.count({
    where: { campaignId: campaign.id, status: { in: UNFINISHED } },
  });
  return pending > 0;
}

/** Tiempo de envío de una acción del panel (su función dura 60 s como mucho). */
const ACTION_BUDGET_MS = 25_000;
/** Tiempo de envío de una pasada del cron (su función dura 300 s como mucho). */
const PASS_BUDGET_MS = 220_000;

/** Primera tanda al pulsar «Enviar». Si ya hay una pasada en marcha, lo recoge la siguiente. */
export async function processCampaign(campaignId: string, batchSize = env.cronBatchSize): Promise<ProcessResult> {
  const result = await withWorkerLock(ACTION_BUDGET_MS, (deadline) => processLocked(campaignId, batchSize, deadline));
  return (
    result ?? {
      campaignId,
      processed: 0,
      sent: 0,
      failed: 0,
      stopped: "busy",
      message: "Hay otro envío en marcha. Esta campaña empezará en la próxima pasada, en unos minutos.",
    }
  );
}

/** Vacía la cola de una campaña dentro de una pasada que ya tiene el cerrojo. */
async function processLocked(campaignId: string, batchSize: number, deadline: number): Promise<ProcessResult> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });

  if (!campaign) throw new Error("La campaña no existe.");
  if (!(await shouldProcess(campaign))) {
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "done", message: "La campaña no está enviando." };
  }

  const senders = await getCampaignSenders(campaignId);
  if (senders.length === 0) {
    await pause(campaignId, "La campaña no tiene ningún remitente disponible.");
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "auth" };
  }

  const resendCount = senders.filter((sender) => transportOf(sender) === TRANSPORT.RESEND).length;
  if (resendCount === 0) {
    const leftover = await settleLeftoverBatches(campaign, deadline);
    if (leftover) return leftover;
  }
  if (resendCount > 0 && resendCount < senders.length) {
    await pause(campaignId, MIXED_SENDERS_MESSAGE);
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "auth", message: MIXED_SENDERS_MESSAGE };
  }

  const window = await sendWindow(campaign);
  const closed = window.open ? null : window.message;
  if (resendCount > 0) return processResendCampaign(campaign, senders, { deadline, closed });

  if (closed) return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "window", message: closed };

  const identity = await getMailIdentity();
  if (!identity.address) {
    await pause(campaignId, MISSING_ADDRESS_MESSAGE);
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "auth", message: MISSING_ADDRESS_MESSAGE };
  }

  const capacities = await getCapacity(senders);

  // Sólo entran al reparto los remitentes listos para enviar y con cuota.
  const slots: Slot[] = [];
  const notReady: string[] = [];

  for (const [index, capacity] of capacities.entries()) {
    const sender = senders[index];
    const readiness = transportReadiness(sender);

    if (!readiness.ready) {
      notReady.push(readiness.reason ?? sender.fromEmail);
      continue;
    }
    if (capacity.remaining <= 0) continue;

    slots.push({ capacity, sender, remaining: capacity.remaining, context: null, disabled: false, sent: 0 });
  }

  if (slots.length === 0) {
    const message =
      notReady.length > 0
        ? notReady.join(" ")
        : "Todos los remitentes han agotado su cuota de las últimas 24 h. El envío se reanudará solo según se libere.";

    await prisma.campaign.update({ where: { id: campaignId }, data: { lastError: message } });
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: notReady.length > 0 ? "auth" : "quota", message };
  }

  const rateAllowance = await allowanceForThisPass(campaign, batchSize);
  if (rateAllowance <= 0) {
    return {
      campaignId,
      processed: 0,
      sent: 0,
      failed: 0,
      stopped: "rate",
      message: `Alcanzado el ritmo de ${campaign.sendRatePerHour} correos/hora.`,
    };
  }

  const poolRemaining = slots.reduce((total, slot) => total + slot.remaining, 0);
  const limit = Math.min(rateAllowance, poolRemaining);

  const pending = (await prisma.recipient.findMany({
    where: {
      campaignId,
      status: RECIPIENT_STATUS.PENDING,
      OR: [{ availableAt: null }, { availableAt: { lte: new Date() } }],
    },
    include: {
      contact: true,
      step: true,
      root: { select: { id: true, gmailThreadId: true } },
    },
    // Los envíos iniciales primero: un seguimiento nunca debe adelantar al
    // mensaje que lo origina.
    orderBy: [{ rootId: { sort: "asc", nulls: "first" } }, { sendOrder: "asc" }, { id: "asc" }],
    take: limit,
  })) as QueuedMessage[];

  if (pending.length === 0) {
    await finalizeIfComplete(campaignId);
    return { campaignId, processed: 0, sent: 0, failed: 0, stopped: "empty" };
  }

  // La base de los enlaces se resuelve una vez por lote, no por correo: es una
  // consulta a los ajustes y no cambia a mitad de pasada.
  const bases = new Map<string, string>();
  const baseFor = async (brand: string) => {
    if (!bases.has(brand)) bases.set(brand, await getTrackingBaseUrl(brand));
    return bases.get(brand)!;
  };
  const sheetData = await sheetDataFor(campaignId, pending.map((message) => message.contact.email));

  let sent = 0;
  let failed = 0;
  let cursor = 0;

  try {
    for (const message of pending) {
      if (Date.now() >= deadline) break;
      const contact = message.contact;

      // El contacto pudo darse de baja entre que se encoló y ahora.
      if (!canReceive(contact) || message.step?.isActive === false) {
        await prisma.recipient.update({
          where: { id: message.id },
          data: { status: RECIPIENT_STATUS.SKIPPED, error: SKIP_REASON },
        });
        continue;
      }

      const picked = pickSlot(slots, cursor, message.senderId);
      if (!picked) break; // todos los remitentes agotados o caídos en esta pasada
      cursor = picked.index + 1;

      const slot = picked.slot;
      const sender = slot.sender;

      // La conexión se abre en el primer correo de cada remitente y se reutiliza
      // para el resto del lote.
      if (!slot.context) {
        try {
          slot.context = await openTransport(sender);
        } catch (error) {
          slot.disabled = true;
          await prisma.campaign.update({
            where: { id: campaignId },
            data: { lastError: describeError(error) },
          });
          continue;
        }
      }

      // Los enlaces y la página de baja salen del dominio de la marca del remitente.
      const trackingBase = await baseFor(sender.brand);
      const fromName = sender.fromName || campaign.fromName || sender.label;
      const replyTo = sender.replyTo || campaign.replyTo || null;
      const rendered = renderForContact(campaign, contact, message.trackingId, fromName, message.step, {
        trackingBase,
        identity: brandIdentity(identity, sender.brand),
        threaded: true,
        sheetData: sheetData.get(contact.email),
        signature: sender.signatureHtml,
      });

      try {
        const result = await slot.context.send(
          {
            from: sender.fromEmail,
            fromName,
            to: contact.email,
            toName: [contact.firstName, contact.lastName].filter(Boolean).join(" ") || null,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            replyTo,
            messageId: messageIdFor(message.id),
            inReplyTo: message.rootId ? messageIdFor(message.rootId) : null,
            gmailThreadId: message.root?.gmailThreadId ?? null,
            listUnsubscribeUrl: campaign.includeUnsubscribe
              ? oneClickUnsubscribeUrl(contact.unsubscribeToken, campaign.id, trackingBase)
              : null,
          },
          // Clave estable por mensaje: si un fallo de red obliga a reintentar,
          // Resend lo reconoce y no lo duplica.
          message.id,
        );

        await prisma.$transaction([
          prisma.recipient.update({
            where: { id: message.id },
            data: {
              status: RECIPIENT_STATUS.SENT,
              sentAt: new Date(),
              senderId: sender.id,
              gmailMessageId: result.messageId || null,
              gmailThreadId: result.threadId || message.root?.gmailThreadId || null,
              attempts: { increment: 1 },
              error: null,
            },
          }),
          prisma.contact.update({ where: { id: contact.id }, data: { lastSentAt: new Date() } }),
          prisma.campaign.update({ where: { id: campaignId }, data: { sentCount: { increment: 1 } } }),
          prisma.event.create({
            data: { type: EVENT_TYPE.SENT, campaignId, contactId: contact.id, recipientId: message.id },
          }),
        ]);

        await recordSenderSend(sender);
        slot.remaining -= 1;
        slot.sent += 1;
        sent += 1;
      } catch (error) {
        // Cada proveedor devuelve los errores a su manera; la cola necesita la
        // misma respuesta a la misma pregunta: ¿merece la pena reintentar?
        const classified = error instanceof ResendError ? classifyResendError(error) : classifyGmailError(error);
        const attempts = message.attempts + 1;
        const giveUp = !classified.retryable || attempts >= MAX_ATTEMPTS;

        await prisma.recipient.update({
          where: { id: message.id },
          data: {
            status: giveUp ? RECIPIENT_STATUS.FAILED : RECIPIENT_STATUS.PENDING,
            attempts,
            error: `[${sender.fromEmail}] ${classified.message}`,
          },
        });

        if (giveUp) {
          failed += 1;
          await prisma.$transaction([
            prisma.campaign.update({ where: { id: campaignId }, data: { failedCount: { increment: 1 } } }),
            prisma.event.create({
              data: {
                type: EVENT_TYPE.FAILED,
                campaignId,
                contactId: contact.id,
                recipientId: message.id,
                meta: classified.message,
              },
            }),
          ]);
        }

        // Si el proveedor limita o revoca **este** remitente, se aparta y el
        // lote sigue con los demás: con varios remitentes, que uno se caiga no
        // debe detener la campaña entera.
        if (classified.status === 429 || classified.status === 403 || classified.status === 401) {
          slot.disabled = true;
          await prisma.campaign.update({
            where: { id: campaignId },
            data: { lastError: `[${sender.fromEmail}] ${classified.message}` },
          });
        }
      }
    }
  } finally {
    await Promise.all(
      slots.map(async (slot) => {
        try {
          await slot.context?.close();
        } catch {
          // Cerrar la conexión nunca debe tumbar la pasada.
        }
      }),
    );
  }

  if (slots.every((slot) => slot.disabled) && sent === 0) {
    await pause(campaignId, "Todos los remitentes han fallado. Revisa sus credenciales en Remitentes.");
    return { campaignId, processed: pending.length, sent, failed, stopped: "auth" };
  }

  await finalizeIfComplete(campaignId);

  return {
    campaignId,
    processed: pending.length,
    sent,
    failed,
    perSender: Object.fromEntries(
      slots.filter((slot) => slot.sent > 0).map((slot) => [slot.sender.fromEmail, slot.sent]),
    ),
  };
}

// --- Entrada del worker ------------------------------------------------------

export type CronResult = {
  /** Otra pasada seguía en marcha y ésta no ha hecho nada. */
  busy: boolean;
  activated: string[];
  followUps: FollowUpResult[];
  processed: ProcessResult[];
};

/**
 * Una pasada del worker: activa las campañas programadas cuya hora ya llegó,
 * encola los seguimientos que tocan y procesa un lote de cada campaña con
 * mensajes pendientes.
 */
export async function runQueue(batchSize = env.cronBatchSize): Promise<CronResult> {
  const result = await withWorkerLock(PASS_BUDGET_MS, (deadline) => runPass(batchSize, deadline));
  return result ?? { busy: true, activated: [], followUps: [], processed: [] };
}

async function runPass(batchSize: number, deadline: number): Promise<CronResult> {
  const now = new Date();

  const due = await prisma.campaign.findMany({
    where: { status: CAMPAIGN_STATUS.SCHEDULED, scheduledAt: { lte: now } },
    select: { id: true },
  });

  const activated: string[] = [];
  for (const campaign of due) {
    await buildQueue(campaign.id);
    // Preparar la cola lleva su tiempo: si mientras tanto la han cancelado o han
    // cambiado la hora, no se activa.
    const { count } = await prisma.campaign.updateMany({
      where: { id: campaign.id, status: CAMPAIGN_STATUS.SCHEDULED, scheduledAt: { lte: now } },
      data: { status: CAMPAIGN_STATUS.SENDING, startedAt: new Date(), lastError: null },
    });
    if (count > 0) activated.push(campaign.id);
  }

  // Las pausadas con fecha de vuelta se reanudan solas; el freno de seguridad
  // de cada pasada las vuelve a pausar si hay motivo.
  const { count: resumed } = await prisma.campaign.updateMany({
    where: { status: CAMPAIGN_STATUS.PAUSED, resumeAt: { lte: now } },
    data: { status: CAMPAIGN_STATUS.SENDING, resumeAt: null, lastError: null },
  });
  if (resumed > 0) console.log(`[cron] ${resumed} campaña(s) reanudada(s) a su hora`);

  // Los seguimientos se encolan antes de procesar, para que entren en esta
  // misma pasada si les toca.
  let followUps: FollowUpResult[] = [];
  try {
    followUps = (await scheduleFollowUps()).filter((entry) => entry.created > 0);
  } catch (error) {
    console.error("[worker] al encolar seguimientos:", describeError(error));
  }

  // Se procesan tanto las campañas en curso como las ya enviadas que tengan
  // seguimientos pendientes.
  const candidates = await prisma.campaign.findMany({
    where: {
      OR: [
        { status: CAMPAIGN_STATUS.SENDING },
        { status: CAMPAIGN_STATUS.SENT, recipients: { some: { status: { in: UNFINISHED } } } },
      ],
    },
    select: { id: true },
    orderBy: { startedAt: "asc" },
  });

  const processed: ProcessResult[] = [];
  for (const campaign of candidates) {
    if (Date.now() >= deadline) break;
    try {
      processed.push(await processLocked(campaign.id, batchSize, deadline));
    } catch (error) {
      const message = describeError(error);
      console.error(`[worker] campaña ${campaign.id}:`, message);
      await prisma.campaign.update({ where: { id: campaign.id }, data: { lastError: message } });
      processed.push({ campaignId: campaign.id, processed: 0, sent: 0, failed: 0, message });
    }
  }

  return { busy: false, activated, followUps, processed };
}

// --- Envío de prueba ---------------------------------------------------------

/** Manda una previsualización a una dirección concreta, sin tocar la cola. */
export async function sendTestEmail(
  campaign: Campaign & { sender: Sender & { user: User | null } },
  toEmail: string,
  sampleContact: Contact | null,
  step?: SequenceStep | null,
  /** Datos de la hoja enlazada para esa persona de muestra. */
  sheetData?: Record<string, string>,
): Promise<number> {
  const sender = campaign.sender;
  const context = await openTransport(sender);
  const fromName = sender.fromName || campaign.fromName || sender.label;

  const contact: Contact =
    sampleContact ??
    ({
      id: "preview",
      email: toEmail,
      firstName: "Nombre",
      lastName: "Apellido",
      company: "Eture Sports",
      jobTitle: null,
      phone: null,
      country: null,
      language: null,
      customFields: "{}",
      status: CONTACT_STATUS.SUBSCRIBED,
      source: "manual",
      consentSource: null,
      consentAt: null,
      unsubscribeToken: "preview",
      notes: null,
      lastSentAt: null,
      bouncedAt: null,
      unsubscribedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Contact);

  const mergeContext = buildMergeContext(contact, sheetData);
  const rawSubject = step ? step.subject.trim() || campaign.subject : campaign.subject;
  const subject = `[PRUEBA] ${renderTemplate(rawSubject, mergeContext)}`;
  // Ni píxel ni enlaces reescritos: una prueba no debe contaminar las
  // estadísticas. El pie sí va, para verlo como llegará, pero con un token que no
  // existe: si llevara el de un contacto real, pulsar «baja» lo daría de baja.
  const [base, identity] = await Promise.all([getTrackingBaseUrl(sender.brand), getMailIdentity()]);
  const html = prepareHtmlForSend({
    html: renderTemplate(withSignature(step ? step.html : campaign.html, campaign.includeSignature ? sender.signatureHtml : null), mergeContext, { escape: true }),
    trackingId: "",
    campaignId: campaign.id,
    unsubscribeToken: "prueba",
    senderName: fromName,
    trackOpens: false,
    trackClicks: false,
    includeUnsubscribe: campaign.includeUnsubscribe || transportOf(sender) === TRANSPORT.RESEND,
    identity: brandIdentity(identity, sender.brand),
    language: contact.language,
    previewText: step ? null : renderTemplate(campaign.previewText ?? "", mergeContext),
    base,
  });

  try {
    await context.send({
      from: sender.fromEmail,
      fromName,
      to: toEmail,
      subject,
      html,
      text: htmlToPlainText(html),
      replyTo: sender.replyTo || campaign.replyTo || null,
    });
  } finally {
    await context.close();
  }

  // La prueba también consume cuota del proveedor, así que se contabiliza.
  await recordSenderSend(sender);
  return Buffer.byteLength(html);
}

export { GoogleAuthError };
export { getRemainingQuota, getSentInWindow } from "./quota";

export { messageIdFor, pickSlot, renderForContact } from "./campaign-core";
export type { ProcessResult, RenderedEmail, Slot } from "./campaign-core";
