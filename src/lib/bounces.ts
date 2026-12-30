import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { removeMemberships } from "./list-membership";
import { CONTACT_STATUS, MAILBOX, VERIFICATION } from "./constants";
import { isRetired, suppress } from "./suppression";
import { isValidEmail, normalizeEmail } from "./utils";

/**
 * Saca de las listas a los contactos cuyo correo ha rebotado.
 *
 * No hace falta para dejar de escribirles (un contacto rebotado ya no recibe
 * nada), sino para que las listas cuenten solo direcciones que existen. El
 * contacto sigue en la agenda, marcado como rebotado, y así una importación
 * posterior no lo vuelve a dar por bueno.
 */
export async function removeBouncedFromLists(listId?: string): Promise<number> {
  return removeMemberships({ contact: { status: CONTACT_STATUS.BOUNCED }, ...(listId ? { listId } : {}) });
}

/** Cuántos rebotados siguen apuntados en alguna lista. */
export async function countBouncedInLists(): Promise<number> {
  return prisma.contact.count({ where: { status: CONTACT_STATUS.BOUNCED, memberships: { some: {} } } });
}

// --- Direcciones que no existen ------------------------------------------------

export type RetireSource =
  /** Una lista pegada: lo que ha dicho un verificador externo, como Kickbox. */
  | { emails: string[] }
  /** Las marcadas como no válidas, por Kickbox o por la comprobación propia. */
  | { source: "invalid" }
  /** Las que ya rebotaron. */
  | { source: "bounced" }
  /** Las que Kickbox dice que no existen; con `listId`, solo las de esa lista y solo se quitan de ella. */
  | { source: "missing"; listId?: string };

export type RetireResult = {
  /** Direcciones distintas recibidas (0 cuando el origen no es una lista pegada). */
  given: number;
  /** Contactos de la agenda a los que afecta. */
  contacts: number;
  /** De ellos, cuántos siguen apuntados en alguna lista. */
  inLists: number;
  /** Apuntes quitados de las listas. */
  removed: number;
  /** Contactos borrados. */
  deleted: number;
};

const EXTERNAL_REASON = "No existe, según un verificador externo";

function whereFor(input: RetireSource, emails: string[]): Prisma.ContactWhereInput {
  if ("emails" in input) return { email: { in: emails } };
  if (input.source === "bounced") return { status: CONTACT_STATUS.BOUNCED };
  if (input.source === "invalid") return { verification: VERIFICATION.INVALID };
  return { mailboxResult: MAILBOX.MISSING, ...(input.listId ? { memberships: { some: { listId: input.listId } } } : {}) };
}

/**
 * Retira direcciones que no existen.
 *
 *   - `preview`: solo cuenta.
 *   - `lists`: las saca de todas las listas (o de la indicada) y, si venían de fuera, las marca como
 *     no válidas para que no entren en ningún envío. El contacto se queda.
 *   - `delete`: borra los contactos y deja las direcciones en Bloqueados como
 *     rebotadas, para que una importación posterior no las vuelva a dar por buenas.
 */
export async function retireAddresses(input: RetireSource, action: "preview" | "lists" | "delete"): Promise<RetireResult> {
  const emails = "emails" in input ? [...new Set(input.emails.map(normalizeEmail).filter(isValidEmail))] : [];
  const where = whereFor(input, emails);

  const contacts = await prisma.contact.findMany({ where, select: { id: true, email: true, _count: { select: { memberships: true } } } });
  const ids = contacts.map((contact) => contact.id);
  const result: RetireResult = {
    given: emails.length,
    contacts: contacts.length,
    inLists: contacts.filter((contact) => contact._count.memberships > 0).length,
    removed: 0,
    deleted: 0,
  };
  if (action === "preview") return result;
  if (action === "lists") {
    if ("emails" in input) {
      await prisma.contact.updateMany({
        where: { id: { in: ids } },
        data: { verification: VERIFICATION.INVALID, verificationReason: EXTERNAL_REASON, verifiedAt: new Date() },
      });
    }
    // Recuerda las bajas de lista de quien sale, por si se le vuelve a añadir.
    const listId = "source" in input && input.source === "missing" ? input.listId : undefined;
    result.removed = await removeMemberships({ contactId: { in: ids }, ...(listId ? { listId } : {}) });
    return result;
  }

  await prisma.$transaction(async (tx) => {
    // Quien ya constaba (una baja, una queja) conserva su motivo: es más fuerte.
    const blocked = [...new Set([...emails, ...contacts.map((contact) => contact.email)])];
    await tx.suppression.createMany({
      data: blocked.map((email) => ({ email, status: CONTACT_STATUS.BOUNCED })),
      skipDuplicates: true,
    });
    const retired = await tx.contact.findMany({ where: { id: { in: ids }, status: { not: CONTACT_STATUS.SUBSCRIBED } }, select: { email: true, status: true } });
    for (const contact of retired) {
      if (isRetired(contact.status)) await suppress(contact.email, contact.status, tx);
    }
    result.deleted = (await tx.contact.deleteMany({ where: { id: { in: ids } } })).count;
  });
  return result;
}
