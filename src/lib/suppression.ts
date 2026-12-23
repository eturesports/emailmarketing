import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { CONTACT_STATUS } from "./constants";

/**
 * Memoria de quien no debe recibir nada, aunque su contacto se borre.
 *
 * El estado vive en el contacto. Sin este registro, borrar a alguien que se dio
 * de baja y volver a importar el fichero lo dejaría suscrito otra vez.
 */

export type RetiredStatus = "UNSUBSCRIBED" | "BOUNCED" | "COMPLAINED";

const RETIRED = new Set<string>([CONTACT_STATUS.UNSUBSCRIBED, CONTACT_STATUS.BOUNCED, CONTACT_STATUS.COMPLAINED]);

export function isRetired(status: string): status is RetiredStatus {
  return RETIRED.has(status);
}

/** Campos con los que nace un contacto cuya dirección ya estaba retirada. */
export function retiredFields(status: RetiredStatus): Pick<Prisma.ContactCreateInput, "status" | "unsubscribedAt" | "bouncedAt"> {
  const now = new Date();
  return status === CONTACT_STATUS.BOUNCED ? { status, bouncedAt: now } : { status, unsubscribedAt: now };
}

export async function suppress(
  email: string,
  status: RetiredStatus,
  client: Pick<typeof prisma, "suppression"> = prisma,
): Promise<void> {
  await client.suppression.upsert({ where: { email }, create: { email, status }, update: { status } });
}

export async function suppressionFor(email: string): Promise<RetiredStatus | null> {
  const row = await prisma.suppression.findUnique({ where: { email } });
  return row && isRetired(row.status) ? row.status : null;
}

/** Borra contactos sin olvidar a los que ya no querían o no podían recibir correo. */
export async function deleteContacts(ids: string[]): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const contacts = await tx.contact.findMany({ where: { id: { in: ids } }, select: { email: true, status: true } });
    const emails = contacts.map((contact) => contact.email);

    // Se rehace con el estado actual: quien volvió a suscribirse deja de constar.
    await tx.suppression.deleteMany({ where: { email: { in: emails } } });
    await tx.suppression.createMany({ data: contacts.filter((contact) => isRetired(contact.status)) });

    const { count } = await tx.contact.deleteMany({ where: { id: { in: ids } } });
    return count;
  });
}
