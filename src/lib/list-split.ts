import { prisma } from "./db";
import { canReceive } from "./consent";
import { CONTACT_STATUS, RECIPIENT_STATUS } from "./constants";
import { classifyEmail, type EmailKind } from "./email-kind";

export type SplitRow = { id: string; email: string; suggestion: string | null; reason: string | null };

export type SplitGroup = {
  kind: EmailKind;
  /** Todos los de la lista con ese tipo de dirección. */
  total: number;
  /** Los que siguen suscritos y no han recibido ya una campaña de esta lista. */
  available: SplitRow[];
  /** De dónde consta el permiso, de más a menos. */
  sources: { source: string; count: number }[];
};

export type ListSplit = {
  total: number;
  /** Bajas, rebotes, quejas, direcciones no válidas o sin permiso. */
  retired: number;
  /** Ya recibieron una campaña enviada a esta lista. */
  alreadySent: number;
  groups: SplitGroup[];
};

const KINDS: EmailKind[] = ["PERSONAL", "TYPO", "EDUCATION", "OTHER"];

/** Reparte una lista por tipo de dirección. No cambia nada. */
export async function splitList(listId: string): Promise<ListSplit> {
  const [members, sent] = await Promise.all([
    prisma.listMembership.findMany({
      where: { listId },
      select: {
        optedOutAt: true,
        contact: { select: { id: true, email: true, status: true, verification: true, consentSource: true, consentAt: true } },
      },
    }),
    prisma.recipient.findMany({
      where: {
        campaign: { lists: { some: { listId } } },
        status: { in: [RECIPIENT_STATUS.SENT, RECIPIENT_STATUS.SENDING, RECIPIENT_STATUS.UNCERTAIN] },
      },
      select: { contactId: true },
    }),
  ]);

  const received = new Set(sent.map((row) => row.contactId));
  const groups = new Map(KINDS.map((kind) => [kind, { total: 0, available: [] as SplitRow[], sources: new Map<string, number>() }]));
  let retired = 0;
  let alreadySent = 0;

  for (const { contact, optedOutAt } of members) {
    const { kind, suggestion, reason } = classifyEmail(contact.email);
    const group = groups.get(kind)!;
    const source = contact.consentSource?.trim() || "Sin permiso";
    group.total += 1;
    group.sources.set(source, (group.sources.get(source) ?? 0) + 1);

    // Los mal escritos se enseñan aunque la verificación ya los diera por no
    // válidos: están para corregirlos. Mientras tanto no reciben nada.
    const usable = kind === "TYPO" ? contact.status === CONTACT_STATUS.SUBSCRIBED : canReceive(contact);
    if (optedOutAt || !usable) retired += 1;
    else if (received.has(contact.id)) alreadySent += 1;
    else group.available.push({ id: contact.id, email: contact.email, suggestion, reason });
  }

  return {
    total: members.length,
    retired,
    alreadySent,
    groups: KINDS.map((kind) => {
      const group = groups.get(kind)!;
      return {
        kind,
        total: group.total,
        available: group.available,
        sources: [...group.sources].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
      };
    }),
  };
}

/** Crea una lista aparte con un grupo. La original no se toca. */
export async function createListFromGroup(listId: string, kind: EmailKind, name: string): Promise<{ id: string; count: number }> {
  const split = await splitList(listId);
  const ids = split.groups.find((group) => group.kind === kind)!.available.map((row) => row.id);
  const source = await prisma.contactList.findUniqueOrThrow({ where: { id: listId }, select: { color: true, publicName: true } });

  // Todo o nada: una lista a medias parecería completa.
  return prisma.$transaction(
    async (tx) => {
      const list = await tx.contactList.create({ data: { name, color: source.color, publicName: source.publicName }, select: { id: true } });
      for (let start = 0; start < ids.length; start += 5000) {
        await tx.listMembership.createMany({ data: ids.slice(start, start + 5000).map((contactId) => ({ listId: list.id, contactId })) });
      }
      return { id: list.id, count: ids.length };
    },
    { timeout: 45_000 },
  );
}
