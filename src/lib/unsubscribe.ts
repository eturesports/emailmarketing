import { prisma } from "./db";
import { CONTACT_STATUS, EVENT_TYPE } from "./constants";

export type UnsubscribeOutcome = {
  ok: boolean;
  alreadyUnsubscribed: boolean;
  email?: string;
};

/**
 * Da de baja a un contacto a partir de su token público.
 *
 * Es idempotente: pulsar dos veces el enlace, o que el cliente de correo
 * pre-cargue el enlace de un clic, no debe contar la baja dos veces ni fallar.
 */
export async function unsubscribeByToken(token: string, campaignId?: string | null): Promise<UnsubscribeOutcome> {
  const contact = await prisma.contact.findUnique({ where: { unsubscribeToken: token } });
  if (!contact) return { ok: false, alreadyUnsubscribed: false };

  if (contact.status === CONTACT_STATUS.UNSUBSCRIBED || contact.status === CONTACT_STATUS.COMPLAINED) {
    return { ok: true, alreadyUnsubscribed: true, email: contact.email };
  }

  await prisma.contact.update({
    where: { id: contact.id },
    data: { status: CONTACT_STATUS.UNSUBSCRIBED, unsubscribedAt: new Date() },
  });

  // Se busca el envío inicial de esa campaña: es el que representa la relación
  // del contacto con ella, y del que cuelgan los seguimientos.
  const recipient = campaignId
    ? await prisma.recipient.findUnique({
        where: { campaignId_contactId_stepKey: { campaignId, contactId: contact.id, stepKey: "initial" } },
      })
    : null;

  if (recipient) {
    await prisma.recipient.update({
      where: { id: recipient.id },
      data: { unsubscribedAt: new Date() },
    });

    // Cancela los seguimientos que aún no han salido: seguir escribiendo a
    // quien acaba de darse de baja es justo lo que no debe pasar.
    await prisma.recipient.updateMany({
      where: { rootId: recipient.id, status: "PENDING" },
      data: { status: "SKIPPED", error: "El contacto se dio de baja antes del seguimiento." },
    });
    await prisma.campaign.update({
      where: { id: campaignId! },
      data: { unsubCount: { increment: 1 } },
    });
  }

  await prisma.event.create({
    data: {
      type: EVENT_TYPE.UNSUBSCRIBE,
      contactId: contact.id,
      campaignId: recipient ? campaignId : null,
      recipientId: recipient?.id ?? null,
    },
  });

  return { ok: true, alreadyUnsubscribed: false, email: contact.email };
}

/** Vuelve a suscribir a un contacto desde la página pública de baja. */
export async function resubscribeByToken(token: string): Promise<UnsubscribeOutcome> {
  const contact = await prisma.contact.findUnique({ where: { unsubscribeToken: token } });
  if (!contact) return { ok: false, alreadyUnsubscribed: false };

  // Sólo deshace una baja voluntaria: ni un rebote ni una queja por spam.
  const { count } = await prisma.contact.updateMany({
    where: { id: contact.id, status: CONTACT_STATUS.UNSUBSCRIBED },
    data: { status: CONTACT_STATUS.SUBSCRIBED, unsubscribedAt: null },
  });
  if (count === 0) return { ok: false, alreadyUnsubscribed: false };

  return { ok: true, alreadyUnsubscribed: false, email: contact.email };
}

// --- Baja de las listas de una campaña ---------------------------------------

export type ListChoice = {
  /** Listas de la campaña en las que está y de las que no se ha dado de baja. */
  active: { id: string; publicName: string | null }[];
  /** Cuántas listas de la campaña ha dejado ya. */
  optedOut: number;
};

/**
 * Qué puede dejar un contacto sin darse de baja de todo: las listas por las
 * que le llegó esa campaña. Sin campaña, o si le llegó por un segmento, no hay
 * nada que ofrecer y la baja es la general.
 */
export async function listChoiceFor(contactId: string, campaignId?: string | null): Promise<ListChoice> {
  if (!campaignId) return { active: [], optedOut: 0 };
  const memberships = await prisma.listMembership.findMany({
    where: { contactId, list: { OR: [{ campaignLists: { some: { campaignId } } }, { sheetCampaignId: campaignId }] } },
    select: { optedOutAt: true, list: { select: { id: true, publicName: true } } },
  });
  return {
    active: memberships.filter((entry) => !entry.optedOutAt).map((entry) => entry.list),
    optedOut: memberships.filter((entry) => entry.optedOutAt).length,
  };
}

/** Da de baja al contacto de las listas de esa campaña; sigue recibiendo lo demás. */
export async function unsubscribeFromLists(token: string, campaignId: string): Promise<UnsubscribeOutcome> {
  const contact = await prisma.contact.findUnique({ where: { unsubscribeToken: token } });
  if (!contact) return { ok: false, alreadyUnsubscribed: false };

  const { active } = await listChoiceFor(contact.id, campaignId);
  if (active.length === 0) return { ok: true, alreadyUnsubscribed: true, email: contact.email };

  await prisma.listMembership.updateMany({
    where: { contactId: contact.id, listId: { in: active.map((list) => list.id) }, optedOutAt: null },
    data: { optedOutAt: new Date() },
  });

  const recipient = await prisma.recipient.findUnique({
    where: { campaignId_contactId_stepKey: { campaignId, contactId: contact.id, stepKey: "initial" } },
  });
  if (recipient) {
    // Los seguimientos de esta campaña que no han salido ya no salen.
    await prisma.recipient.updateMany({
      where: { rootId: recipient.id, status: "PENDING" },
      data: { status: "SKIPPED", error: "El contacto se dio de baja de la lista antes del seguimiento." },
    });
    if (!recipient.unsubscribedAt) {
      await prisma.recipient.update({ where: { id: recipient.id }, data: { unsubscribedAt: new Date() } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { unsubCount: { increment: 1 } } });
    }
  }
  await prisma.event.create({
    data: { type: EVENT_TYPE.UNSUBSCRIBE, contactId: contact.id, campaignId: recipient ? campaignId : null, recipientId: recipient?.id ?? null },
  });

  return { ok: true, alreadyUnsubscribed: false, email: contact.email };
}

/** Deshace la baja de las listas de esa campaña. */
export async function resubscribeToLists(token: string, campaignId: string): Promise<UnsubscribeOutcome> {
  const contact = await prisma.contact.findUnique({ where: { unsubscribeToken: token } });
  if (!contact) return { ok: false, alreadyUnsubscribed: false };
  await prisma.listMembership.updateMany({
    where: {
      contactId: contact.id,
      optedOutAt: { not: null },
      list: { OR: [{ campaignLists: { some: { campaignId } } }, { sheetCampaignId: campaignId }] },
    },
    data: { optedOutAt: null },
  });
  return { ok: true, alreadyUnsubscribed: false, email: contact.email };
}
