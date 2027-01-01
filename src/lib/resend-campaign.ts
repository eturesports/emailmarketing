import type { Campaign, Prisma, SendBatch } from "@prisma/client";
import { brandIdentity } from "./brand";
import { prisma } from "./db";
import { CONTACT_STATUS, EVENT_TYPE, RECIPIENT_STATUS } from "./constants";
import { sheetDataFor } from "./sheet-source";
import {
  allowanceForThisPass,
  finalizeIfComplete,
  messageIdFor,
  pause,
  pickSlot,
  renderForContact,
  type ProcessResult,
  type QueuedMessage,
  type Slot,
  RATE_REACHED,
  pacing,
} from "./campaign-core";
import { CONSENT_FILTER, SKIP_REASON, canReceive } from "./consent";
import { getCapacity, recordSenderSend } from "./quota";
import {
  RESEND_BATCH_SIZE,
  RESEND_RATE_LIMIT_PER_SECOND,
  ResendError,
  sendBatchViaResend,
  toPayload,
  type ResendPayload,
} from "./resend";
import { MAILBOX_CHECKS_PER_ROUND, MailboxServiceError, holdKnownBadMailboxes, holdUncheckedMailboxes } from "./mailbox";
import { parseAutopilot } from "./autopilot";
import { getCampaignSafety } from "./safety";
import { getMailIdentity, getResendApiKey, getTrackingBaseUrl } from "./settings";
import { oneClickUnsubscribeUrl } from "./tracking";
import { transportReadiness, type SenderWithUser } from "./transport";
import { formatDateTime } from "./utils";

/**
 * Envío por lotes con Resend.
 *
 * Cada lote se guarda entero **antes** de pedir nada. Lo que pasa después
 * depende de lo que se sepa:
 *
 *   - Aceptado: sus correos quedan enviados.
 *   - Rechazado por su contenido: se parte en dos hasta aislar el correo malo,
 *     y los demás salen.
 *   - Rechazado por límite o credenciales: seguro que no salió nada, así que los
 *     correos vuelven a la cola.
 *   - Sin respuesta (corte, tiempo agotado, error 5xx): puede haber salido. Se
 *     reintenta **el mismo cuerpo con la misma clave** y Resend no lo repite.
 *     Pasada la vida de la clave ya no hay garantía, y no se reenvía.
 */

/** Resend recuerda una clave 24 h; se deja un margen. */
const KEY_LIFETIME_MS = 23 * 3_600_000;

/** Rechazos seguidos sin un solo acierto: el fallo no es de las direcciones. */
const MAX_CONSECUTIVE_REJECTIONS = 10;

const MIN_INTERVAL_MS = Math.ceil(1000 / RESEND_RATE_LIMIT_PER_SECOND) * 2;

type BatchStatus = "OPEN" | "DONE" | "SPLIT" | "RELEASED" | "FAILED" | "UNCERTAIN";

/** Qué hacer después de intentar un lote. */
type Outcome =
  | { kind: "next" }
  | { kind: "stop"; stopped: NonNullable<ProcessResult["stopped"]>; message: string; pause?: boolean };

class Pass {
  sent = 0;
  failed = 0;
  rejections = 0;
  private lastRequestAt = 0;

  constructor(
    readonly campaign: Campaign,
    readonly apiKey: string,
    readonly deadline: number,
  ) {}

  get expired(): boolean {
    return Date.now() >= this.deadline;
  }

  /** Resend limita las peticiones por segundo de toda la cuenta, CRM incluido. */
  async throttle(): Promise<void> {
    const wait = MIN_INTERVAL_MS - (Date.now() - this.lastRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.lastRequestAt = Date.now();
  }
}

export async function processResendCampaign(
  campaign: Campaign,
  senders: SenderWithUser[],
  options: { deadline: number; closed: string | null },
): Promise<ProcessResult> {
  const campaignId = campaign.id;
  const empty = { campaignId, processed: 0, sent: 0, failed: 0 };

  const apiKey = await getResendApiKey();
  if (!apiKey) {
    const message = "No hay ninguna clave de Resend guardada. Añádela en Ajustes y reanuda la campaña.";
    await pause(campaignId, message);
    return { ...empty, stopped: "auth", message };
  }

  const pass = new Pass(campaign, apiKey, options.deadline);

  const finish = async (outcome?: Extract<Outcome, { kind: "stop" }>): Promise<ProcessResult> => {
    if (outcome?.pause) await pause(campaignId, outcome.message);
    else {
      await prisma.campaign.update({ where: { id: campaignId }, data: { lastError: outcome?.message ?? null } });
      await finalizeIfComplete(campaignId);
    }
    return {
      campaignId,
      processed: pass.sent + pass.failed,
      sent: pass.sent,
      failed: pass.failed,
      stopped: outcome?.stopped,
      message: outcome?.message,
    };
  };

  const brake = async (): Promise<Extract<Outcome, { kind: "stop" }> | null> => {
    const safety = await getCampaignSafety(campaign);
    return safety.tripped
      ? { kind: "stop", stopped: "safety", message: safety.reason ?? "Freno de seguridad.", pause: true }
      : null;
  };

  const stopped = await brake();
  if (stopped) return finish(stopped);

  // Primero, lo que quedó sin respuesta en una pasada anterior.
  const settled = await settleOpenBatches(pass);
  if (settled.kind === "stop") return finish(settled);

  if (options.closed) return finish({ kind: "stop", stopped: "window", message: options.closed });

  const identity = await getMailIdentity();
  const bases = new Map<string, string>();
  const baseFor = async (brand: string) => {
    if (!bases.has(brand)) bases.set(brand, await getTrackingBaseUrl(brand));
    return bases.get(brand)!;
  };
  if (!identity.address) {
    return finish({
      kind: "stop",
      stopped: "auth",
      message: "Falta la dirección postal del pie, obligatoria en Estados Unidos. Añádela en Ajustes.",
      pause: true,
    });
  }

  const checkMailbox = parseAutopilot(campaign.autopilot)?.checkMailbox ?? false;

  // Con espera entre correos, lo que toca en esta pasada sale de uno en uno.
  let oneByOne: { left: number; gapMs: number } | null = null;
  let measured = false;

  while (!pass.expired) {
    const [current, tripped] = await Promise.all([
      prisma.campaign.findUnique({ where: { id: campaignId }, select: { status: true } }),
      brake(),
    ]);
    // Alguien ha pulsado «Pausar» o ha borrado la campaña mientras tanto.
    if (!current || current.status !== campaign.status) break;
    if (tripped) return finish(tripped);

    const capacities = await getCapacity(senders);
    const readiness = senders.map(transportReadiness);
    if (!readiness.some((entry) => entry.ready)) {
      const message = readiness.map((entry) => entry.reason).join(" ");
      return finish({ kind: "stop", stopped: "auth", message, pause: true });
    }
    const slots: Slot[] = senders.flatMap((sender, index) =>
      readiness[index].ready && capacities[index].remaining > 0
        ? [{ capacity: capacities[index], sender, remaining: capacities[index].remaining, context: null, disabled: false, sent: 0 }]
        : [],
    );
    const room = slots.reduce((total, slot) => total + slot.remaining, 0);
    if (room <= 0) {
      return finish({
        kind: "stop",
        stopped: "quota",
        message: `Tope de hoy alcanzado (${capacities[0]?.limit ?? 0} correos cada 24 h). El envío sigue solo según se libere.`,
      });
    }

    const allowance: number = oneByOne ? oneByOne.left : await allowanceForThisPass(campaign, RESEND_BATCH_SIZE);
    if (!measured && pacing.spread) {
      measured = true;
      // La espera es la del ritmo elegido. Si en la pasada no cabe lo que toca se aprieta,
      // pero nunca por debajo de unos segundos: lo que no quepa sale en la siguiente.
      const nominal = 3_600_000 / campaign.sendRatePerHour;
      const available = Math.max(0, options.deadline - Date.now() - GAP_MARGIN_MS);
      const gapMs = Math.max(Math.min(nominal, available / Math.max(1, allowance)), Math.min(nominal, TIGHTEST_GAP_MS));
      if (allowance > 0 && nominal >= MIN_GAP_MS) oneByOne = { left: Math.min(allowance, Math.floor(available / gapMs) + 1), gapMs };
    }
    if (allowance <= 0) {
      return finish({
        kind: "stop",
        stopped: "rate",
        message: `${RATE_REACHED} ${campaign.sendRatePerHour} correos por hora. El envío sigue solo.`,
      });
    }

    const pending = (await prisma.recipient.findMany({
      where: {
        campaignId,
        status: RECIPIENT_STATUS.PENDING,
        OR: [{ availableAt: null }, { availableAt: { lte: new Date() } }],
      },
      include: { contact: true, step: true, root: { select: { id: true, gmailThreadId: true } } },
      // Los envíos iniciales primero: un seguimiento nunca adelanta a otro contacto
      // que todavía espera su primer correo.
      orderBy: [{ rootId: { sort: "asc", nulls: "first" } }, { sendOrder: "asc" }, { id: "asc" }],
      take: oneByOne ? 1 : Math.min(allowance, room, checkMailbox ? MAILBOX_CHECKS_PER_ROUND : RESEND_BATCH_SIZE),
    })) as QueuedMessage[];
    if (pending.length === 0) break;

    // La baja puede haber llegado después de entrar en la cola.
    const blocked = pending.filter(
      ({ contact, step }) => !canReceive(contact) || step?.isActive === false,
    );
    if (blocked.length > 0) {
      await prisma.recipient.updateMany({
        where: { id: { in: blocked.map((entry) => entry.id) }, status: RECIPIENT_STATUS.PENDING },
        data: { status: RECIPIENT_STATUS.SKIPPED, error: SKIP_REASON },
      });
    }
    const blockedIds = new Set(blocked.map((entry) => entry.id));

    if (checkMailbox) {
      try {
        // Los apartados dejan su hueco a otros, así que se vuelve a leer la cola.
        const checked = await holdUncheckedMailboxes(pending.filter((message) => !blockedIds.has(message.id)));
        if (checked) continue;
      } catch (error) {
        if (!(error instanceof MailboxServiceError)) throw error;
        // Sin comprobar no se envía: se pausa si hay que arreglar algo, o se espera a la próxima pasada.
        return finish({ kind: "stop", stopped: error.fatal ? "auth" : "rate", message: error.message, pause: error.fatal });
      }
    }

    // Aunque la campaña no compruebe buzones, a quien ya consta como dudoso o inexistente no se le envía.
    if (!checkMailbox && (await holdKnownBadMailboxes(pending.filter((message) => !blockedIds.has(message.id))))) continue;

    const sheetData = await sheetDataFor(campaignId, pending.map((message) => message.contact.email));

    let cursor = 0;
    const items: BatchItem[] = [];
    for (const message of pending) {
      if (blockedIds.has(message.id)) continue;
      const picked = pickSlot(slots, cursor, message.senderId);
      if (!picked) break;
      cursor = picked.index + 1;
      picked.slot.remaining -= 1;

      const { sender } = picked.slot;
      // Los enlaces y la página de baja salen del dominio de la marca del remitente.
      const trackingBase = await baseFor(sender.brand);
      const fromName = sender.fromName || campaign.fromName || sender.label;
      const rendered = renderForContact(
        // Por Resend la baja no es opcional, diga lo que diga la campaña.
        { ...campaign, includeUnsubscribe: true },
        message.contact,
        message.trackingId,
        fromName,
        message.step,
        { trackingBase, identity: brandIdentity(identity, sender.brand), threaded: false, sheetData: sheetData.get(message.contact.email), signature: sender.signatureHtml },
      );

      items.push({
        recipientId: message.id,
        senderId: sender.id,
        payload: toPayload(
          {
            from: sender.fromEmail,
            fromName,
            to: message.contact.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            replyTo: sender.replyTo || campaign.replyTo || null,
            messageId: messageIdFor(message.id),
            listUnsubscribeUrl: oneClickUnsubscribeUrl(message.contact.unsubscribeToken, campaignId, trackingBase),
          },
          message.id,
        ),
      });
    }
    if (items.length === 0) continue;

    const outcome = await deliver(pass, await claim(campaignId, items));
    if (outcome.kind === "stop") return finish(outcome);
    if (oneByOne) {
      oneByOne.left -= items.length;
      if (oneByOne.left <= 0) break;
      await pacing.wait(oneByOne.gapMs);
    }
  }

  return finish(pass.expired ? { kind: "stop", stopped: "time", message: "El envío sigue en la próxima pasada." } : undefined);
}

/** Por debajo de un segundo no merece ir de uno en uno: sale en lotes. */
const MIN_GAP_MS = 1_000;
/** Lo más que se aprieta la espera cuando una pasada va con retraso. */
const TIGHTEST_GAP_MS = 5_000;
/** Lo que se reserva de la pasada para cerrar el último envío. */
const GAP_MARGIN_MS = 15_000;

type BatchItem = { recipientId: string; senderId: string; payload: ResendPayload };

/** Reserva los destinatarios y guarda el cuerpo exacto que se va a enviar. */
async function claim(campaignId: string, items: BatchItem[]): Promise<SendBatch> {
  return prisma.$transaction(async (tx) => {
    const batch = await createBatch(
      tx,
      campaignId,
      items.map((item) => item.payload),
      items.map((item) => item.recipientId),
    );

    for (const senderId of new Set(items.map((item) => item.senderId))) {
      const ids = items.filter((item) => item.senderId === senderId).map((item) => item.recipientId);
      const { count } = await tx.recipient.updateMany({
        where: { id: { in: ids }, status: RECIPIENT_STATUS.PENDING },
        data: { status: RECIPIENT_STATUS.SENDING, batchId: batch.id, senderId, error: null },
      });
      // Si otro proceso ha tocado alguno, se deshace todo: mejor no enviar que
      // enviar dos veces.
      if (count !== ids.length) throw new Error("La cola ha cambiado mientras se preparaba un lote.");
    }
    return batch;
  });
}

function createBatch(
  tx: Prisma.TransactionClient,
  campaignId: string,
  payloads: ResendPayload[],
  recipientIds: string[],
): Promise<SendBatch> {
  return tx.sendBatch.create({
    data: { campaignId, payload: JSON.stringify(payloads), recipientIds: JSON.stringify(recipientIds) },
  });
}

async function settleOpenBatches(pass: Pass): Promise<Outcome> {
  const open = await prisma.sendBatch.findMany({
    where: { campaignId: pass.campaign.id, status: "OPEN" },
    orderBy: { createdAt: "asc" },
  });

  for (const batch of open) {
    if (pass.expired) return { kind: "stop", stopped: "time", message: "El envío sigue en la próxima pasada." };

    // Se reservó pero nunca llegó a pedirse: vuelve a la cola, donde se comprueba
    // otra vez si el contacto se ha dado de baja.
    if (batch.attempts === 0) {
      await release([batch], "La pasada terminó antes de enviarlo.");
      continue;
    }
    if (Date.now() - batch.createdAt.getTime() > KEY_LIFETIME_MS) {
      await close(batch, "UNCERTAIN", {
        status: RECIPIENT_STATUS.UNCERTAIN,
        error: "Resend no confirmó este envío. Puede haber salido, así que no se repite.",
      });
      continue;
    }
    // Quitar a alguien del lote cambiaría el cuerpo, y sin el mismo cuerpo la
    // clave no protege a los demás de recibirlo dos veces. Se deja sin confirmar.
    if (!(await stillEligible(batch))) {
      await close(batch, "UNCERTAIN", {
        status: RECIPIENT_STATUS.UNCERTAIN,
        error: "Resend no confirmó este envío y alguien del lote se dio de baja después, así que no se repite.",
      });
      continue;
    }
    const outcome = await deliver(pass, batch);
    if (outcome.kind === "stop") return outcome;
  }
  return { kind: "next" };
}

async function stillEligible(batch: SendBatch): Promise<boolean> {
  const ids = parseIds(batch);
  const eligible = await prisma.recipient.count({
    where: { id: { in: ids }, contact: { status: CONTACT_STATUS.SUBSCRIBED, ...CONSENT_FILTER } },
  });
  return eligible === ids.length;
}

/** Resuelve los lotes de Resend abiertos de una campaña que ahora sale por otra vía. */
export async function settleLeftoverBatches(campaign: Campaign, deadline: number): Promise<ProcessResult | null> {
  if ((await prisma.sendBatch.count({ where: { campaignId: campaign.id, status: "OPEN" } })) === 0) return null;

  const apiKey = await getResendApiKey();
  const pass = new Pass(campaign, apiKey ?? "", deadline);
  const outcome: Outcome = apiKey
    ? await settleOpenBatches(pass)
    : { kind: "stop", stopped: "auth", message: "Quedan envíos de Resend por confirmar y no hay clave.", pause: true };
  if (outcome.kind === "next") return null;

  if (outcome.pause) await pause(campaign.id, outcome.message);
  return {
    campaignId: campaign.id,
    processed: pass.sent + pass.failed,
    sent: pass.sent,
    failed: pass.failed,
    stopped: outcome.stopped,
    message: outcome.message,
  };
}

/** Envía un lote y, si Resend rechaza su contenido, sus mitades. */
async function deliver(pass: Pass, first: SendBatch): Promise<Outcome> {
  const queue = [first];

  for (let batch = queue.shift(); batch; batch = queue.shift()) {
    // Los que queden siguen OPEN y se retoman en la próxima pasada.
    if (pass.expired) return { kind: "stop", stopped: "time", message: "El envío sigue en la próxima pasada." };
    await pass.throttle();
    // Antes de pedir, no después: si el servidor muere a mitad, tiene que constar
    // que este lote pudo salir.
    // Por lo mismo se descuenta ya del cupo, y sólo se devuelve si seguro que no salió.
    const { id, attempts } = batch;
    await prisma.$transaction(async (tx) => {
      await tx.sendBatch.update({ where: { id }, data: { attempts: { increment: 1 } } });
      if (attempts === 0) await account(batch, 1, tx);
    });

    let messageIds: string[];
    try {
      messageIds = await sendBatchViaResend(pass.apiKey, batch.payload, batch.id);
    } catch (error) {
      const outcome = await handleFailure(pass, batch, error, queue);
      if (outcome.kind === "stop") return outcome;
      continue;
    }

    await commit(pass, batch, messageIds);
  }
  return { kind: "next" };
}

async function commit(pass: Pass, batch: SendBatch, messageIds: string[]): Promise<void> {
  const ids = parseIds(batch);
  const sentAt = new Date();

  await prisma.$transaction(
    async (tx) => {
      const recipients = await tx.recipient.findMany({
        where: { id: { in: ids } },
        select: { id: true, contactId: true },
      });

      for (const [index, id] of ids.entries()) {
        await tx.recipient.updateMany({
          where: { id },
          data: {
            status: RECIPIENT_STATUS.SENT,
            sentAt,
            gmailMessageId: messageIds[index] || null,
            attempts: { increment: 1 },
            batchId: null,
            error: null,
          },
        });
      }
      await tx.contact.updateMany({
        where: { id: { in: recipients.map((entry) => entry.contactId) } },
        data: { lastSentAt: sentAt },
      });
      await tx.event.createMany({
        data: recipients.map((entry) => ({
          type: EVENT_TYPE.SENT,
          campaignId: batch.campaignId,
          contactId: entry.contactId,
          recipientId: entry.id,
        })),
      });
      await tx.campaign.update({
        where: { id: batch.campaignId },
        data: { sentCount: { increment: ids.length }, lastError: null },
      });
      await tx.sendBatch.update({ where: { id: batch.id }, data: { status: "DONE", payload: "", lastError: null } });
    },
    { timeout: 30_000 },
  );

  pass.sent += ids.length;
  pass.rejections = 0;
}

async function handleFailure(pass: Pass, batch: SendBatch, error: unknown, queue: SendBatch[]): Promise<Outcome> {
  const message = error instanceof Error ? error.message : "Error desconocido al enviar por Resend";
  const status = error instanceof ResendError ? error.status : 0;

  // Estos rechazos hablan de esta petición, no de las anteriores: si ya se intentó
  // y no hubo respuesta, aquella pudo salir. El lote sigue OPEN, con su clave.
  const giveBack = async () => {
    if (batch.attempts === 0) await refund(batch);
    await release(batch.attempts === 0 ? [batch, ...queue] : queue, message);
  };

  // Límite de peticiones o del plan: esta petición no se ha aceptado.
  if (status === 429) {
    await giveBack();
    return { kind: "stop", stopped: "quota", message: `Límite de Resend alcanzado: ${message}. Se reintenta solo.` };
  }

  // Clave revocada o dominio sin verificar: insistir no arregla nada.
  if (status === 401 || status === 403) {
    await giveBack();
    return { kind: "stop", stopped: "auth", message: `Resend ha rechazado el envío: ${message}`, pause: true };
  }

  // Contenido no válido o demasiado grande. Aquí un intento anterior tampoco pudo
  // salir: Resend habría contestado con el resultado guardado para esa clave.
  if (status === 400 || status === 413 || status === 422) {
    await refund(batch);
    const ids = parseIds(batch);
    if (ids.length > 1) {
      queue.unshift(...(await split(batch, ids, message)));
      return { kind: "next" };
    }

    await reject(batch, ids[0], message);
    pass.failed += 1;
    pass.rejections += 1;
    if (pass.rejections >= MAX_CONSECUTIVE_REJECTIONS) {
      await release(queue, message);
      return {
        kind: "stop",
        stopped: "auth",
        message: `Resend rechaza todos los correos: ${message}. Revisa el contenido y el remitente.`,
        pause: true,
      };
    }
    return { kind: "next" };
  }

  // La clave ya se usó con otro cuerpo. No debería ocurrir; no se arriesga un duplicado.
  if (status === 409 && error instanceof ResendError && error.name_ === "invalid_idempotent_request") {
    await close(batch, "UNCERTAIN", { status: RECIPIENT_STATUS.UNCERTAIN, error: message });
    return { kind: "next" };
  }

  // Todo lo demás es «no se sabe»: el lote sigue OPEN y se reintenta igual.
  await prisma.sendBatch.update({
    where: { id: batch.id },
    data: { lastError: message },
  });
  return { kind: "stop", stopped: "retry", message: `Resend no responde bien: ${message}. Se reintenta solo.` };
}

async function split(batch: SendBatch, ids: string[], message: string): Promise<SendBatch[]> {
  const payloads = JSON.parse(batch.payload) as ResendPayload[];
  const middle = Math.ceil(ids.length / 2);

  return prisma.$transaction(async (tx) => {
    await tx.sendBatch.update({
      where: { id: batch.id },
      data: { status: "SPLIT", payload: "", lastError: message },
    });

    const halves: SendBatch[] = [];
    for (const [start, end] of [
      [0, middle],
      [middle, ids.length],
    ]) {
      const half = await createBatch(tx, batch.campaignId, payloads.slice(start, end), ids.slice(start, end));
      await tx.recipient.updateMany({ where: { id: { in: ids.slice(start, end) } }, data: { batchId: half.id } });
      halves.push(half);
    }
    return halves;
  });
}

async function reject(batch: SendBatch, recipientId: string, message: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const recipient = await tx.recipient.update({
      where: { id: recipientId },
      data: { status: RECIPIENT_STATUS.FAILED, attempts: { increment: 1 }, batchId: null, error: message },
    });
    await tx.campaign.update({ where: { id: batch.campaignId }, data: { failedCount: { increment: 1 } } });
    await tx.event.create({
      data: {
        type: EVENT_TYPE.FAILED,
        campaignId: batch.campaignId,
        contactId: recipient.contactId,
        recipientId,
        meta: message,
      },
    });
    await tx.sendBatch.update({ where: { id: batch.id }, data: { status: "FAILED", payload: "", lastError: message } });
  });
}

/** Devuelve al cupo un lote que con seguridad no salió. */
async function refund(batch: SendBatch): Promise<void> {
  await account(batch, -1, prisma);
}

/** Anota (o devuelve) un lote en el cupo de cada remitente que lleva dentro. */
async function account(
  batch: SendBatch,
  sign: 1 | -1,
  client: Pick<typeof prisma, "sendLog" | "recipient" | "sender">,
): Promise<void> {
  const groups = await client.recipient.groupBy({
    by: ["senderId"],
    where: { id: { in: parseIds(batch) }, senderId: { not: null } },
    _count: { _all: true },
  });
  const senders = await client.sender.findMany({ where: { id: { in: groups.map((group) => group.senderId as string) } } });
  for (const group of groups) {
    const sender = senders.find((entry) => entry.id === group.senderId);
    if (sender) await recordSenderSend(sender, sign * group._count._all, client, batch.createdAt);
  }
}

/** Devuelve a la cola lotes que con seguridad no han salido. */
async function release(batches: SendBatch[], message: string): Promise<void> {
  for (const batch of batches) {
    await close(batch, "RELEASED", { status: RECIPIENT_STATUS.PENDING, error: null }, message);
  }
}

async function close(
  batch: SendBatch,
  status: BatchStatus,
  recipient: { status: string; error: string | null },
  lastError = recipient.error,
): Promise<void> {
  await prisma.$transaction([
    prisma.recipient.updateMany({
      where: { batchId: batch.id, status: RECIPIENT_STATUS.SENDING },
      data: { ...recipient, batchId: null },
    }),
    prisma.sendBatch.update({ where: { id: batch.id }, data: { status, payload: "", lastError } }),
  ]);
}

function parseIds(batch: SendBatch): string[] {
  return JSON.parse(batch.recipientIds) as string[];
}
