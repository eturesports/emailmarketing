import { type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { autopilotSchema } from "@/lib/autopilot";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { buildQueue, processCampaign } from "@/lib/sender";
import { hostInlineImages } from "@/lib/mail-images";

export const dynamic = "force-dynamic";
// Cambiar el horario de una campaña en marcha da una pasada de envío.
export const maxDuration = 60;

const schema = z.object({
  name: z.string().min(1).max(160).optional(),
  subject: z.string().max(300).optional(),
  html: z.string().max(500_000).optional(),
  previewText: z.string().max(300).nullable().optional(),
  fromName: z.string().max(120).nullable().optional(),
  replyTo: z.string().max(200).nullable().optional(),
  trackOpens: z.boolean().optional(),
  trackClicks: z.boolean().optional(),
  includeUnsubscribe: z.boolean().optional(),
  includeSignature: z.boolean().optional(),
  businessHoursOnly: z.boolean().optional(),
  sendRatePerHour: z.number().int().min(10).max(20000).optional(),
  /** Horario propio; null lo quita y vuelve al horario fijo. */
  autopilot: autopilotSchema.nullable().optional(),
  listIds: z.array(z.string()).optional(),
  /** Vistas guardadas de contactos que hacen de segmento. */
  viewIds: z.array(z.string()).optional(),
  /** Cuentas que se reparten el envío. Vacío = sólo quien creó la campaña. */
  senderIds: z.array(z.string()).optional(),
});

type Params = { params: Promise<{ id: string }> };

/** Estados en los que el contenido de la campaña todavía se puede editar. */
const EDITABLE = new Set<string>([CAMPAIGN_STATUS.DRAFT, CAMPAIGN_STATUS.SCHEDULED, CAMPAIGN_STATUS.PAUSED]);

/** Lo que se puede cambiar en cualquier estado. */
const ALWAYS = new Set(["name", "autopilot", "businessHoursOnly", "sendRatePerHour"]);

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new ApiError(404, "La campaña no existe.");

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, parsed.error.issues.find((issue) => issue.path[0] === "autopilot")?.message ?? "Datos no válidos.");

    const { listIds, viewIds, senderIds, ...fields } = parsed.data;

    // Cambiar el contenido de una campaña ya enviada falsearía el histórico:
    // lo que quedó en los buzones no se puede reescribir.
    // El nombre es interno y se puede cambiar siempre. El horario y el ritmo
    // también: solo afectan a lo que queda por salir.
    const touchesContent = Object.keys(fields).some((key) => !ALWAYS.has(key)) || listIds !== undefined || viewIds !== undefined || senderIds !== undefined;
    if (touchesContent && !EDITABLE.has(campaign.status)) {
      throw new ApiError(409, "Esta campaña ya se está enviando o se ha enviado, así que no se puede editar.");
    }

    if (senderIds) {
      // Sólo entran remitentes activos; si no se filtrase, uno desactivado
      // bloquearía su turno en el reparto.
      const usable = await prisma.sender.findMany({
        where: { id: { in: senderIds }, isActive: true },
        select: { id: true },
      });

      // El primero pasa a ser el remitente principal: de él salen la prueba, la
      // firma y la marca del pie.
      if (usable.length > 0) await prisma.campaign.update({ where: { id }, data: { senderId: usable[0].id } });
      await prisma.campaignSender.deleteMany({ where: { campaignId: id } });
      if (usable.length > 0) {
        await prisma.campaignSender.createMany({
          data: usable.map((sender) => ({ campaignId: id, senderId: sender.id })),
        });
      }
    }

    if (viewIds) {
      const known = await prisma.savedView.findMany({ where: { id: { in: viewIds } }, select: { id: true } });
      await prisma.campaignView.deleteMany({ where: { campaignId: id } });
      if (known.length > 0) {
        await prisma.campaignView.createMany({ data: known.map((view) => ({ campaignId: id, viewId: view.id })) });
      }
    }

    if (listIds || viewIds) {
      if (listIds) {
        await prisma.campaignList.deleteMany({ where: { campaignId: id } });
        // La lista interna de la hoja enlazada no la elige el editor: se conserva siempre.
        const sheetList = await prisma.contactList.findUnique({ where: { sheetCampaignId: id }, select: { id: true } });
        const chosen = await prisma.contactList.findMany({
          where: { id: { in: listIds }, sheetCampaignId: null },
          select: { id: true },
        });
        const all = [...chosen.map((list) => list.id), ...(sheetList ? [sheetList.id] : [])];
        if (all.length > 0) {
          await prisma.campaignList.createMany({ data: all.map((listId) => ({ campaignId: id, listId })) });
        }
      }
      // Recalcular la cola mantiene actualizado el recuento de destinatarios
      // que se muestra antes de enviar.
      await buildQueue(id);
    }

    const { autopilot, ...rest } = fields;
    if (rest.html !== undefined) rest.html = await hostInlineImages(rest.html);
    const updated = await prisma.campaign.update({
      where: { id },
      data: { ...rest, ...(autopilot === undefined ? {} : { autopilot: autopilot ?? Prisma.DbNull }) },
    });

    // Con la campaña en marcha, un horario nuevo se aplica al momento: se da una
    // pasada ya, que envía si ahora toca o deja anotado hasta cuándo espera. Sin
    // ella, el aviso del horario anterior seguiría a la vista hasta la siguiente.
    const scheduleChanged = fields.autopilot !== undefined || fields.businessHoursOnly !== undefined || fields.sendRatePerHour !== undefined;
    if (scheduleChanged && updated.status === CAMPAIGN_STATUS.SENDING) {
      try {
        await processCampaign(id);
      } catch (error) {
        // El horario ya está guardado; la siguiente pasada lo recoge.
        console.error("[campaña] pasada tras cambiar el horario:", error);
      }
      return { campaign: await prisma.campaign.findUniqueOrThrow({ where: { id } }) };
    }

    return { campaign: updated };
  });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new ApiError(404, "La campaña no existe.");

    if (campaign.status === CAMPAIGN_STATUS.SENDING) {
      throw new ApiError(409, "Pausa la campaña antes de borrarla.");
    }

    await prisma.campaign.delete({ where: { id } });
    return { ok: true };
  });
}
