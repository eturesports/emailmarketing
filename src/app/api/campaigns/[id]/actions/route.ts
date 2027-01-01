import { type NextRequest } from "next/server";
import { sheetDataFor } from "@/lib/sheet-source";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, isAdmin, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { isValidEmail, normalizeEmail } from "@/lib/utils";
import { CAMPAIGN_STATUS, RECIPIENT_STATUS, TRANSPORT } from "@/lib/constants";
import {
  MISSING_ADDRESS_MESSAGE,
  MIXED_SENDERS_MESSAGE,
  buildQueue,
  getCampaignSenders,
  getPoolCapacity,
  processCampaign,
  sendTestEmail,
  type BuildQueueResult,
} from "@/lib/sender";
import { acknowledgeSafety, getCampaignSafety } from "@/lib/safety";
import { getMailIdentity, getResendConfig } from "@/lib/settings";
import { GMAIL_CLIP_BYTES, hostCampaignImages } from "@/lib/mail-images";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send") }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume"), acknowledgeSafety: z.boolean().optional() }),
  z.object({ action: z.literal("cancelSchedule") }),
  z.object({ action: z.literal("pauseUntil"), resumeAt: z.string().nullable() }),
  z.object({ action: z.literal("schedule"), scheduledAt: z.string() }),
  z.object({ action: z.literal("test"), email: z.string() }),
  z.object({ action: z.literal("retryFailed") }),
]);

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;

    // Las campañas guardadas antes de que las imágenes se alojasen solas.
    await hostCampaignImages(id);

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { sender: { include: { user: true } }, lists: true, views: true },
    });
    if (!campaign) throw new ApiError(404, "La campaña no existe.");

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Acción no reconocida.");
    const body = parsed.data;

    switch (body.action) {
      case "test": {
        const email = normalizeEmail(body.email);
        if (!isValidEmail(email)) throw new ApiError(400, "Escribe una dirección de correo válida.");
        if (!campaign.subject.trim()) throw new ApiError(400, "La campaña necesita un asunto.");

        // Se usa un contacto real de la campaña para que las etiquetas de
        // combinación se vean con datos de verdad, no con marcadores.
        const sample = await prisma.recipient.findFirst({
          where: { campaignId: id },
          include: { contact: true },
        });

        const sheetData = sample ? (await sheetDataFor(id, [sample.contact.email])).get(sample.contact.email) : undefined;
        // Sale del remitente elegido para la campaña, igual que saldrá el envío real.
        const [sender] = await getCampaignSenders(id);
        const bytes = await sendTestEmail({ ...campaign, sender: sender ?? campaign.sender }, email, sample?.contact ?? null, null, sheetData);
        const heavy =
          bytes > GMAIL_CLIP_BYTES
            ? ` Aviso: el correo pesa ${Math.round(bytes / 1000)} KB y Gmail recorta los mensajes a partir de 102 KB.`
            : "";
        return { ok: true, message: `Prueba enviada a ${email} desde ${(sender ?? campaign.sender).fromEmail}.${heavy}` };
      }

      case "send": {
        assertReadyToSend(campaign);
        await assertDeliverable(id);
        const queue = await queueOrFail(id);

        const capacity = await getPoolCapacity(id);
        const unusable = capacity.senders.filter((sender) => !sender.ready);

        // Si ninguna cuenta del grupo puede enviar, mejor decirlo ahora que
        // dejar la campaña en SENDING sin que salga un solo correo.
        if (capacity.senders.length > 0 && unusable.length === capacity.senders.length) {
          throw new ApiError(409, unusable.map((sender) => sender.reason).filter(Boolean).join(" "));
        }

        await prisma.campaign.update({
          where: { id },
          data: { status: CAMPAIGN_STATUS.SENDING, startedAt: new Date(), scheduledAt: null, lastError: null },
        });

        // Se procesa un primer lote de inmediato para que el usuario vea
        // movimiento al instante; el worker se encarga del resto.
        const result = await processCampaign(id);

        return {
          ok: true,
          queue,
          result,
          capacity,
          warning:
            capacity.totalRemaining < queue.total
              ? `La capacidad actual (${capacity.totalRemaining} envíos entre ${capacity.senders.length} cuenta(s)) no cubre los ${queue.total} destinatarios. El resto saldrá solo según se libere cuota.`
              : null,
        };
      }

      case "schedule": {
        assertReadyToSend(campaign);

        const scheduledAt = new Date(body.scheduledAt);
        if (Number.isNaN(scheduledAt.getTime())) throw new ApiError(400, "La fecha programada no es válida.");
        if (scheduledAt.getTime() < Date.now() - 60_000) {
          throw new ApiError(400, "La fecha programada tiene que estar en el futuro.");
        }

        await assertDeliverable(id);
        const queue = await queueOrFail(id);

        await prisma.campaign.update({
          where: { id },
          data: { status: CAMPAIGN_STATUS.SCHEDULED, scheduledAt, lastError: null },
        });
        return { ok: true, queue, scheduledAt };
      }

      case "cancelSchedule": {
        // Condicionado: el worker puede estar activándola en este mismo momento.
        const { count } = await prisma.campaign.updateMany({
          where: { id, status: CAMPAIGN_STATUS.SCHEDULED },
          data: { status: CAMPAIGN_STATUS.DRAFT, scheduledAt: null },
        });
        if (count === 0) {
          throw new ApiError(409, "Esta campaña ya no está programada. Si ha empezado a enviarse, páusala.");
        }
        return { ok: true };
      }

      case "pause": {
        // Una campaña enviada puede tener seguimientos por salir durante días.
        const { count } = await prisma.campaign.updateMany({
          where: {
            id,
            OR: [
              { status: CAMPAIGN_STATUS.SENDING },
              {
                status: CAMPAIGN_STATUS.SENT,
                OR: [
                  { steps: { some: { isActive: true } } },
                  { recipients: { some: { status: { in: [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING] } } } },
                ],
              },
            ],
          },
          data: { status: CAMPAIGN_STATUS.PAUSED, resumeAt: null },
        });
        if (count === 0) throw new ApiError(409, "Esta campaña no tiene nada pendiente de enviar.");
        return { ok: true };
      }

      case "pauseUntil": {
        // Pausa (si no lo está ya) y deja dicho cuándo vuelve sola. Con null, se queda pausada sin fecha.
        const resumeAt = body.resumeAt === null ? null : new Date(body.resumeAt);
        if (resumeAt && Number.isNaN(resumeAt.getTime())) throw new ApiError(400, "La fecha no es válida.");
        if (resumeAt && resumeAt.getTime() < Date.now() + 60_000) throw new ApiError(400, "Elige una fecha y una hora que aún no hayan pasado.");
        const { count } = await prisma.campaign.updateMany({
          where: { id, status: { in: [CAMPAIGN_STATUS.SENDING, CAMPAIGN_STATUS.PAUSED] } },
          data: { status: CAMPAIGN_STATUS.PAUSED, resumeAt },
        });
        if (count === 0) throw new ApiError(409, "Esta campaña no está en marcha ni pausada.");
        return { ok: true };
      }

      case "resume": {
        if (campaign.status !== CAMPAIGN_STATUS.PAUSED) {
          throw new ApiError(409, "Esta campaña no está pausada.");
        }

        await assertDeliverable(id);
        if (await usesResend(id)) {
          const safety = await getCampaignSafety(campaign);
          if (safety.tripped) {
            if (!isAdmin(user)) {
              throw new ApiError(403, `${safety.reason} Sólo un administrador puede reanudar el envío.`);
            }
            if (!body.acknowledgeSafety) return { ok: false, needsAcknowledgement: safety.reason };
            await acknowledgeSafety(campaign);
          }
        }

        await prisma.campaign.update({
          where: { id },
          data: { status: CAMPAIGN_STATUS.SENDING, resumeAt: null, lastError: null },
        });
        const result = await processCampaign(id);
        return { ok: true, result };
      }

      case "retryFailed": {
        await assertDeliverable(id);
        const { count } = await prisma.recipient.updateMany({
          where: { campaignId: id, status: RECIPIENT_STATUS.FAILED },
          data: { status: RECIPIENT_STATUS.PENDING, attempts: 0, error: null },
        });
        if (count === 0) throw new ApiError(400, "No hay envíos fallidos que reintentar.");

        await prisma.campaign.update({
          where: { id },
          data: {
            status: CAMPAIGN_STATUS.SENDING,
            // El contador se recalcula desde cero al reintentar para que no
            // sume dos veces el mismo fallo si vuelve a fallar.
            failedCount: { decrement: count },
            completedAt: null,
            lastError: null,
          },
        });

        const result = await processCampaign(id);
        return { ok: true, retried: count, result };
      }
    }
  });
}

async function usesResend(campaignId: string): Promise<boolean> {
  const senders = await getCampaignSenders(campaignId);
  return senders.some((sender) => sender.transport === TRANSPORT.RESEND);
}

/** Lo que haría pausarse la campaña nada más empezar, dicho antes de lanzarla. */
async function assertDeliverable(campaignId: string): Promise<void> {
  if (!(await getMailIdentity()).address) throw new ApiError(400, MISSING_ADDRESS_MESSAGE);

  const senders = await getCampaignSenders(campaignId);
  const resend = senders.filter((sender) => sender.transport === TRANSPORT.RESEND).length;
  if (resend === 0) return;

  if (resend < senders.length) throw new ApiError(400, MIXED_SENDERS_MESSAGE);

  const { configured, hasWebhookSecret } = await getResendConfig();
  if (!configured) throw new ApiError(400, "Falta la clave de Resend. Añádela en Ajustes.");
  if (!hasWebhookSecret) {
    throw new ApiError(
      400,
      "Falta el secreto del webhook de Resend. Sin él no llegan los rebotes ni las quejas, y el freno no funcionaría. Añádelo en Ajustes.",
    );
  }
}

async function queueOrFail(campaignId: string): Promise<BuildQueueResult> {
  const queue = await buildQueue(campaignId);
  if (queue.total > 0) return queue;

  throw new ApiError(
    400,
    queue.skippedNoConsent > 0
      ? `No se puede enviar a nadie: a ${queue.skippedNoConsent} contacto(s) les falta el origen o la fecha del permiso.`
      : "No hay destinatarios: las listas y vistas seleccionadas están vacías o todos están de baja.",
  );
}

function assertReadyToSend(campaign: { status: string; subject: string; html: string; lists: unknown[]; views: unknown[] }): void {
  if (campaign.status === CAMPAIGN_STATUS.SENDING) throw new ApiError(409, "La campaña ya se está enviando.");
  if (campaign.status === CAMPAIGN_STATUS.SENT) throw new ApiError(409, "Esta campaña ya se envió.");
  if (!campaign.subject.trim()) throw new ApiError(400, "La campaña necesita un asunto.");
  if (!campaign.html.trim()) throw new ApiError(400, "La campaña necesita un contenido.");
  if (campaign.lists.length === 0 && campaign.views.length === 0) {
    throw new ApiError(400, "Selecciona al menos una lista o una vista de contactos.");
  }
}
