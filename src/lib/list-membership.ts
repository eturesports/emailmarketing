import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { CONTACT_STATUS } from "./constants";

/**
 * Deshace la baja de un contacto en una lista. Es una acción a propósito y de
 * uno en uno: importar o añadir a la lista nunca reactiva a quien la dejó.
 */
export async function rejoinList(contactId: string, listId: string): Promise<boolean> {
  const { count } = await prisma.listMembership.updateMany({
    where: { contactId, listId, optedOutAt: { not: null }, contact: { status: CONTACT_STATUS.SUBSCRIBED } },
    data: { optedOutAt: null },
  });
  return count > 0;
}

/** Deja al contacto en esas listas, sin tocar aquellas en las que ya estaba: así no se pierden sus bajas. */
export async function setContactLists(contactId: string, listIds: string[]): Promise<void> {
  await prisma.$transaction([
    prisma.listMembership.deleteMany({ where: { contactId, listId: { notIn: listIds } } }),
    prisma.listMembership.createMany({ data: listIds.map((listId) => ({ listId, contactId })), skipDuplicates: true }),
  ]);
}

export type UnsubscribedRow = {
  id: string;
  email: string;
  at: Date;
  /** Vacío si la baja es de todos los correos. */
  lists: { id: string; name: string }[];
};

/** Bajas de todos los correos y bajas de alguna lista, la más reciente primero. */
export async function listUnsubscribed(skip: number, take: number): Promise<{ total: number; rows: UnsubscribedRow[] }> {
  const where: Prisma.ContactWhereInput = {
    OR: [
      { status: CONTACT_STATUS.UNSUBSCRIBED },
      { status: CONTACT_STATUS.SUBSCRIBED, memberships: { some: { optedOutAt: { not: null } } } },
    ],
  };
  // La fecha sale de dos tablas según el tipo de baja: el orden se hace en SQL.
  const [total, page] = await Promise.all([
    prisma.contact.count({ where }),
    prisma.$queryRaw<{ id: string; at: Date }[]>`
      SELECT c."id",
             CASE WHEN c."status" = ${CONTACT_STATUS.UNSUBSCRIBED} THEN COALESCE(c."unsubscribedAt", c."updatedAt") ELSE m."at" END AS "at"
      FROM "Contact" c
      LEFT JOIN (
        SELECT "contactId", MAX("optedOutAt") AS "at" FROM "ListMembership" WHERE "optedOutAt" IS NOT NULL GROUP BY "contactId"
      ) m ON m."contactId" = c."id"
      WHERE c."status" = ${CONTACT_STATUS.UNSUBSCRIBED}
         OR (c."status" = ${CONTACT_STATUS.SUBSCRIBED} AND m."at" IS NOT NULL)
      ORDER BY "at" DESC, c."id"
      LIMIT ${take} OFFSET ${skip}`,
  ]);

  const contacts = await prisma.contact.findMany({
    where: { id: { in: page.map((row) => row.id) } },
    select: {
      id: true,
      email: true,
      status: true,
      memberships: { where: { optedOutAt: { not: null } }, select: { list: { select: { id: true, name: true } } } },
    },
  });
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  const rows = page.flatMap(({ id, at }) => {
    const contact = byId.get(id);
    if (!contact) return [];
    const lists = contact.status === CONTACT_STATUS.UNSUBSCRIBED ? [] : contact.memberships.map((entry) => entry.list);
    return [{ id, email: contact.email, at, lists }];
  });
  return { total, rows };
}
