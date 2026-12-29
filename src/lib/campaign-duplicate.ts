import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { CAMPAIGN_STATUS } from "./constants";

const NAME_MAX = 160;

/** «Nombre (copia)», «Nombre (copia 2)»…: el primero que no esté cogido. */
export function copyName(name: string, taken: Set<string>): string {
  const base = name.replace(/ \(copia(?: \d+)?\)$/, "");
  for (let count = 1; ; count += 1) {
    const suffix = count === 1 ? " (copia)" : ` (copia ${count})`;
    const candidate = base.slice(0, NAME_MAX - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Copia una campaña como borrador nuevo: contenido, remitentes, listas,
 * segmentos, ajustes de envío y seguimientos. No se lleva nada de lo ocurrido
 * (destinatarios, estadísticas, programación) ni la hoja de Google, que queda
 * ligada a la campaña original.
 */
export async function duplicateCampaign(id: string, userId: string | null): Promise<{ id: string; name: string } | null> {
  const source = await prisma.campaign.findUnique({
    where: { id },
    include: { lists: true, views: true, senders: true, steps: { orderBy: { position: "asc" } } },
  });
  if (!source) return null;

  const names = await prisma.campaign.findMany({ select: { name: true } });
  const name = copyName(source.name, new Set(names.map((entry) => entry.name)));

  return prisma.campaign.create({
    data: {
      name,
      subject: source.subject,
      html: source.html,
      previewText: source.previewText,
      status: CAMPAIGN_STATUS.DRAFT,
      senderId: source.senderId,
      createdById: userId,
      templateId: source.templateId,
      fromName: source.fromName,
      replyTo: source.replyTo,
      trackOpens: source.trackOpens,
      trackClicks: source.trackClicks,
      includeUnsubscribe: source.includeUnsubscribe,
      includeSignature: source.includeSignature,
      businessHoursOnly: source.businessHoursOnly,
      autopilot: source.autopilot === null ? Prisma.DbNull : (source.autopilot as Prisma.InputJsonValue),
      sendRatePerHour: source.sendRatePerHour,
      lists: { create: source.lists.map(({ listId }) => ({ listId })) },
      views: { create: source.views.map(({ viewId }) => ({ viewId })) },
      senders: { create: source.senders.map(({ senderId }) => ({ senderId })) },
      steps: {
        create: source.steps.map((step) => ({
          position: step.position,
          delayHours: step.delayHours,
          condition: step.condition,
          subject: step.subject,
          html: step.html,
          senderId: step.senderId,
          isActive: step.isActive,
        })),
      },
    },
    select: { id: true, name: true },
  });
}
