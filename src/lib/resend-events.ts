import type { Contact, Recipient } from "@prisma/client";
import { prisma } from "./db";
import { CONTACT_STATUS, EVENT_TYPE } from "./constants";
import { RECIPIENT_TAG, type ResendWebhookEvent } from "./resend";
import { RESEND_BOUNCED_KEY, RESEND_COMPLAINED_KEY, recordSend } from "./quota";
import { suppress, type RetiredStatus } from "./suppression";
import { normalizeEmail } from "./utils";

/** Un buzón lleno o un servidor caído no significa que la dirección sea mala. */
const TEMPORARY_BOUNCES = new Set(["transient", "temporary", "undetermined"]);

type Found = { contact: Contact; recipient: Recipient | null };

/**
 * Aplica un aviso de Resend. Es idempotente: Resend repite los avisos, y cada
 * rebote o queja debe contar una sola vez.
 *
 * El CRM usa la misma cuenta, así que también llegan avisos de correos que no son
 * de una campaña. Retiran al contacto igual (la dirección es la misma), pero no
 * cuentan en ninguna campaña.
 */
export async function handleResendEvent(event: ResendWebhookEvent): Promise<void> {
  switch (event.type) {
    case "email.bounced": {
      if (TEMPORARY_BOUNCES.has((event.data?.bounce?.type ?? "").toLowerCase())) return;
      const found = await find(event, CONTACT_STATUS.BOUNCED);
      if (found) await recordBounce(found, event.data?.bounce?.message ?? null);
      return;
    }
    case "email.suppressed": {
      // Resend no llegó a enviarlo: la dirección ya había rebotado o se quejó antes.
      const found = await find(event, CONTACT_STATUS.BOUNCED);
      if (found) await retire(found.contact, CONTACT_STATUS.BOUNCED);
      if (found?.recipient) await annotate(found.recipient, "Resend tiene bloqueada esta dirección y no lo entregó.");
      return;
    }
    case "email.complained": {
      const found = await find(event, CONTACT_STATUS.COMPLAINED);
      if (found) await recordComplaint(found);
      return;
    }
    case "email.failed": {
      const found = await find(event);
      if (found?.recipient) await annotate(found.recipient, "Resend no pudo entregar el mensaje.");
      return;
    }
    default:
      // Aperturas y clics ya se registran con el seguimiento propio.
      return;
  }
}

/** Localiza a quién afecta. Si su contacto ya no existe, `remember` lo deja anotado. */
async function find(event: ResendWebhookEvent, remember?: RetiredStatus): Promise<Found | null> {
  const { tags, email_id: emailId, to } = event.data ?? {};
  const tagged = Array.isArray(tags) ? tags.find((tag) => tag.name === RECIPIENT_TAG)?.value : tags?.[RECIPIENT_TAG];

  // La etiqueta funciona aunque el aviso llegue antes de guardar la respuesta del
  // lote, cuando el identificador de Resend todavía no consta.
  const recipient =
    (tagged ? await prisma.recipient.findUnique({ where: { id: tagged }, include: { contact: true } }) : null) ??
    (emailId ? await prisma.recipient.findFirst({ where: { gmailMessageId: emailId }, include: { contact: true } }) : null);
  if (recipient) return { contact: recipient.contact, recipient };

  const email = to?.[0];
  const contact = email ? await prisma.contact.findUnique({ where: { email: normalizeEmail(email) } }) : null;
  if (contact) return { contact, recipient: null };

  if (email && remember) await suppress(normalizeEmail(email), remember);
  return null;
}

async function recordBounce({ contact, recipient }: Found, message: string | null): Promise<void> {
  const changed = await retire(contact, CONTACT_STATUS.BOUNCED);
  if (!recipient) {
    if (changed) await prisma.event.create({ data: { type: EVENT_TYPE.BOUNCE, contactId: contact.id, meta: message } });
    return;
  }

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.recipient.updateMany({
      where: { id: recipient.id, bouncedAt: null },
      data: { bouncedAt: new Date(), error: message ?? "El correo ha rebotado." },
    });
    if (count === 0) return;

    // En la hora del envío, no en la del aviso: así un rebote tardío no cuenta
    // contra lo enviado después de reanudar.
    await recordSend(RESEND_BOUNCED_KEY, 1, tx, recipient.sentAt ?? undefined);
    await tx.campaign.update({ where: { id: recipient.campaignId }, data: { bounceCount: { increment: 1 } } });
    await tx.event.create({
      data: {
        type: EVENT_TYPE.BOUNCE,
        contactId: contact.id,
        campaignId: recipient.campaignId,
        recipientId: recipient.id,
        meta: message,
      },
    });
  });
}

async function recordComplaint({ contact, recipient }: Found): Promise<void> {
  const meta = "Marcado como spam (queja recibida desde Resend)";
  const changed = await retire(contact, CONTACT_STATUS.COMPLAINED);
  if (!recipient) {
    if (changed) await prisma.event.create({ data: { type: EVENT_TYPE.UNSUBSCRIBE, contactId: contact.id, meta } });
    return;
  }

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.recipient.updateMany({
      where: { id: recipient.id, complainedAt: null },
      data: { complainedAt: new Date(), error: meta },
    });
    if (count === 0) return;

    await recordSend(RESEND_COMPLAINED_KEY, 1, tx, recipient.sentAt ?? undefined);
    await tx.campaign.update({ where: { id: recipient.campaignId }, data: { unsubCount: { increment: 1 } } });
    await tx.event.create({
      data: {
        type: EVENT_TYPE.UNSUBSCRIBE,
        contactId: contact.id,
        campaignId: recipient.campaignId,
        recipientId: recipient.id,
        meta,
      },
    });
  });
}

/** Saca al contacto de todos los envíos. Una queja pesa más que un rebote. */
async function retire(contact: Contact, status: "BOUNCED" | "COMPLAINED"): Promise<boolean> {
  const now = new Date();
  const { count } = await prisma.contact.updateMany({
    where: { id: contact.id, status: { notIn: [status, CONTACT_STATUS.COMPLAINED] } },
    data: {
      status,
      ...(status === CONTACT_STATUS.COMPLAINED
        ? { unsubscribedAt: now }
        : // Quien ya estaba de baja sigue constando con su fecha de baja.
          { bouncedAt: now }),
    },
  });
  return count > 0;
}

async function annotate(recipient: Recipient, error: string): Promise<void> {
  await prisma.recipient.update({ where: { id: recipient.id }, data: { error } });
}
