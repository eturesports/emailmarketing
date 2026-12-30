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

/**
 * Añade contactos a una lista. Quien ya estaba se queda como estaba, y quien la
 * dejó y salió de ella vuelve a entrar de baja: sólo `rejoinList` la levanta.
 */
export async function addToList(listId: string, contactIds: string[]): Promise<{ added: number; optedOut: number }> {
  if (contactIds.length === 0) return { added: 0, optedOut: 0 };
  return prisma.$transaction(async (tx) => {
    const where = { listId, contactId: { in: contactIds } };
    const remembered = new Map((await tx.listOptOut.findMany({ where })).map((row) => [row.contactId, row.optedOutAt]));
    const { count } = await tx.listMembership.createMany({
      data: contactIds.map((contactId) => ({ listId, contactId, optedOutAt: remembered.get(contactId) ?? null })),
      skipDuplicates: true,
    });
    if (remembered.size > 0) await tx.listOptOut.deleteMany({ where });
    return { added: count, optedOut: remembered.size };
  });
}

/** Quita de sus listas a quien cumpla el filtro, recordando las bajas. */
export async function removeMemberships(where: Prisma.ListMembershipWhereInput): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const optedOut = await tx.listMembership.findMany({
      where: { AND: [where, { optedOutAt: { not: null } }] },
      select: { listId: true, contactId: true, optedOutAt: true },
    });
    if (optedOut.length > 0) {
      await tx.listOptOut.createMany({ data: optedOut.map((row) => ({ ...row, optedOutAt: row.optedOutAt! })), skipDuplicates: true });
    }
    const { count } = await tx.listMembership.deleteMany({ where });
    return count;
  });
}

/** Deja al contacto en esas listas, sin tocar aquellas en las que ya estaba. */
export async function setContactLists(contactId: string, listIds: string[]): Promise<void> {
  await removeMemberships({ contactId, listId: { notIn: listIds } });
  for (const listId of listIds) await addToList(listId, [contactId]);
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

/** Estados por los que se filtra la ficha de una lista: los mismos de su columna Estado. */
export const LIST_OPTED_OUT = "OPTED_OUT";
export const LIST_STATES: { key: string; label: string }[] = [
  { key: CONTACT_STATUS.SUBSCRIBED, label: "Suscrito" },
  { key: LIST_OPTED_OUT, label: "Baja de esta lista" },
  { key: CONTACT_STATUS.UNSUBSCRIBED, label: "Baja de todo" },
  { key: CONTACT_STATUS.BOUNCED, label: "Rebotado" },
  { key: CONTACT_STATUS.COMPLAINED, label: "Spam" },
];

/** El estado de un miembro en la lista: haber dejado la lista sólo cuenta si sigue suscrito en general. */
export function listStateOf(status: string, optedOutAt: Date | null): string {
  return optedOutAt && status === CONTACT_STATUS.SUBSCRIBED ? LIST_OPTED_OUT : status;
}

/** Miembros de una lista en ese estado y que casan con la búsqueda. */
export function listMemberWhere(listId: string, search = "", state = ""): Prisma.ListMembershipWhereInput {
  const contains = { contains: search, mode: "insensitive" as const };
  return {
    listId,
    ...(state === LIST_OPTED_OUT ? { optedOutAt: { not: null } } : state === CONTACT_STATUS.SUBSCRIBED ? { optedOutAt: null } : {}),
    contact: {
      ...(state ? { status: state === LIST_OPTED_OUT ? CONTACT_STATUS.SUBSCRIBED : state } : {}),
      ...(search ? { OR: [{ email: contains }, { firstName: contains }, { lastName: contains }, { company: contains }] } : {}),
    },
  };
}
