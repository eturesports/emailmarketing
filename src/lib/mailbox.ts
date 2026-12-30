/**
 * Preguntar a Kickbox si un buzón existe, justo antes de escribirle.
 *
 * Se hace al enviar cada lote o, si alguien lo pide, con una lista entera. Cada
 * comprobación cuesta un crédito: el resultado se guarda en el contacto y vale
 * 90 días, así que no se paga dos veces.
 */
import type { Contact, Prisma } from "@prisma/client";
import { CONSENT_FILTER } from "./consent";
import { CONTACT_STATUS, MAILBOX, RECIPIENT_STATUS, VERIFICATION, type Mailbox } from "./constants";
import { prisma } from "./db";
import { getKickboxApiKey } from "./settings";

const API = "https://api.kickbox.com/v2";
const VERIFY_TIMEOUT_MS = 8_000;
const CONCURRENCY = 10;
/** Cuántas se comprueban de una vez, para que quepan en una pasada del envío. */
export const MAILBOX_CHECKS_PER_ROUND = 30;
/** Pasado este tiempo, el resultado guardado ya no vale. */
const FRESH_MS = 90 * 24 * 3_600_000;

/** El servicio no ha podido responder. `fatal`: no se arregla esperando. */
export class MailboxServiceError extends Error {
  constructor(
    message: string,
    readonly fatal: boolean,
  ) {
    super(message);
  }
}

const REASONS: Record<string, string> = {
  rejected_email: "El buzón no existe",
  invalid_domain: "El dominio no existe",
  invalid_email: "El formato no es válido",
  low_quality: "Buzón dudoso: dirección de poca calidad",
  low_deliverability: "Buzón dudoso: el servidor no confirma si existe",
};

async function request(path: string, apiKey: string, params: Record<string, string> = {}): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, apikey: apiKey })}`, {
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS + 4_000),
    });
  } catch {
    // Sin el error original: su texto puede llevar la dirección con la clave.
    throw new MailboxServiceError("Kickbox no responde. El envío espera y lo vuelve a intentar solo.", false);
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 401 || response.status === 402 || response.status === 403) {
    const detail = typeof body.message === "string" ? ` (${body.message})` : "";
    throw new MailboxServiceError(`Kickbox ha rechazado la comprobación: revisa la clave y los créditos${detail}.`, true);
  }
  if (!response.ok || body.success === false) {
    throw new MailboxServiceError("Kickbox no ha podido comprobar los buzones. El envío espera y lo vuelve a intentar solo.", false);
  }
  return body;
}

/** Créditos que quedan. Sirve también para validar la clave antes de guardarla. */
export async function kickboxBalance(apiKey: string): Promise<number | null> {
  const { balance } = await request("balance", apiKey);
  return typeof balance === "number" ? balance : null;
}

async function checkMailbox(email: string, apiKey: string): Promise<{ mailbox: Mailbox; reason: string | null }> {
  const { result, reason } = await request("verify", apiKey, { email, timeout: String(VERIFY_TIMEOUT_MS) });
  if (result === "deliverable") return { mailbox: MAILBOX.EXISTS, reason: null };
  if (result === "undeliverable") return { mailbox: MAILBOX.MISSING, reason: REASONS[String(reason)] ?? "El buzón no existe" };
  if (result === "risky" || result === "unknown") {
    return { mailbox: MAILBOX.DOUBTFUL, reason: REASONS[String(reason)] ?? "Buzón dudoso: su servidor no ha contestado" };
  }
  throw new MailboxServiceError("Kickbox ha dado una respuesta que no se entiende. No se envía sin comprobar.", true);
}

const isFresh = (contact: Contact): boolean =>
  contact.mailboxResult !== null && Date.now() - (contact.mailboxCheckedAt?.getTime() ?? 0) < FRESH_MS;

type Queued = { id: string; rootId: string | null; contact: Contact };

/**
 * Comprueba a quien falte y saca de la cola a los que no existen y a los
 * dudosos. Devuelve false si todos pueden recibir ya el correo.
 */
export async function holdUncheckedMailboxes(messages: Queued[]): Promise<boolean> {
  // Un seguimiento va a quien ya recibió el primer correo: no hace falta.
  const initial = messages.filter((message) => message.rootId === null);
  const unchecked = initial.filter(({ contact }) => !isFresh(contact));
  const held = initial.filter(({ contact }) => isFresh(contact) && contact.mailboxResult !== MAILBOX.EXISTS);
  if (unchecked.length === 0 && held.length === 0) return false;

  for (const { id, contact } of held) await hold(id, contact.verificationReason);
  if (unchecked.length === 0) return true;

  const apiKey = await getKickboxApiKey();
  if (!apiKey) throw new MailboxServiceError("Falta la clave de Kickbox para comprobar los buzones. Añádela en Ajustes y reanuda la campaña.", true);

  await inParallel(unchecked, async ({ id, contact }) => {
    const { mailbox, reason } = await checkAndSave(contact, apiKey);
    if (mailbox !== MAILBOX.EXISTS) await hold(id, reason);
  });
  return true;
}

/** Al primer fallo no se empieza ninguna más. */
async function inParallel<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  let failure: unknown = null;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next && !failure; next = queue.shift()) {
        try {
          await run(next);
        } catch (error) {
          failure ??= error;
        }
      }
    }),
  );
  if (failure) throw failure;
}

/** Cada resultado se guarda en cuanto llega: un fallo posterior no pierde lo ya pagado. */
async function checkAndSave(contact: Pick<Contact, "id" | "email">, apiKey: string): Promise<{ mailbox: Mailbox; reason: string | null }> {
  const { mailbox, reason } = await checkMailbox(contact.email, apiKey);
  await prisma.contact.update({
    where: { id: contact.id },
    data: {
      mailboxResult: mailbox,
      mailboxCheckedAt: new Date(),
      ...(mailbox === MAILBOX.EXISTS
        ? {}
        : {
            verification: mailbox === MAILBOX.MISSING ? VERIFICATION.INVALID : VERIFICATION.RISKY,
            verificationReason: reason,
            verifiedAt: new Date(),
          }),
    },
  });
  return { mailbox, reason };
}

const staleBefore = () => new Date(Date.now() - FRESH_MS);

/** Miembros de una lista según el resultado de su buzón; `UNCHECKED`, los que falta por comprobar. */
export function mailboxMemberWhere(listId: string, result: Mailbox | "UNCHECKED"): Prisma.ListMembershipWhereInput {
  if (result !== "UNCHECKED") return { listId, contact: { mailboxResult: result, mailboxCheckedAt: { gte: staleBefore() } } };
  return {
    listId,
    // Sólo quien puede recibir correos: no se gasta un crédito en una baja o un rebote.
    optedOutAt: null,
    contact: {
      status: CONTACT_STATUS.SUBSCRIBED,
      verification: { not: VERIFICATION.INVALID },
      ...CONSENT_FILTER,
      OR: [{ mailboxResult: null }, { mailboxCheckedAt: { lt: staleBefore() } }],
    },
  };
}

export type MailboxSummary = { exists: number; missing: number; doubtful: number; unchecked: number };

export async function listMailboxSummary(listId: string): Promise<MailboxSummary> {
  const [exists, missing, doubtful, unchecked] = await Promise.all(
    ([MAILBOX.EXISTS, MAILBOX.MISSING, MAILBOX.DOUBTFUL, "UNCHECKED"] as const).map((result) =>
      prisma.listMembership.count({ where: mailboxMemberWhere(listId, result) }),
    ),
  );
  return { exists, missing, doubtful, unchecked };
}

/** Comprueba al azar una tanda de los que faltan en la lista, `limit` como mucho. Devuelve cuántos. */
export async function checkListMailboxes(listId: string, limit = MAILBOX_CHECKS_PER_ROUND): Promise<number> {
  const apiKey = await getKickboxApiKey();
  if (!apiKey) throw new MailboxServiceError("Falta la clave de Kickbox. Un administrador puede añadirla en Ajustes.", true);
  const members = await prisma.listMembership.findMany({
    where: mailboxMemberWhere(listId, "UNCHECKED"),
    select: { contactId: true },
  });
  const picked = sample(members.map((member) => member.contactId), Math.min(limit, MAILBOX_CHECKS_PER_ROUND));
  const contacts = await prisma.contact.findMany({ where: { id: { in: picked } }, select: { id: true, email: true } });
  await inParallel(contacts, async (contact) => void (await checkAndSave(contact, apiKey)));
  return contacts.length;
}

/** `count` elementos al azar, sin repetir. */
function sample<T>(items: T[], count: number): T[] {
  const pool = [...items];
  const size = Math.min(count, pool.length);
  for (let index = 0; index < size; index += 1) {
    const other = index + Math.floor(Math.random() * (pool.length - index));
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  return pool.slice(0, size);
}

const RECENT_MS = 30 * 24 * 3_600_000;

/**
 * Lista nueva con los de esta cuyo buzón existe y que pueden recibir correos,
 * sin quienes ya recibieron alguna campaña en los últimos 30 días.
 */
export async function createListOfExisting(listId: string, name: string): Promise<{ id: string; count: number; recent: number }> {
  const source = await prisma.contactList.findUniqueOrThrow({ where: { id: listId }, select: { color: true, publicName: true } });
  const members = await prisma.listMembership.findMany({
    where: {
      AND: [
        mailboxMemberWhere(listId, MAILBOX.EXISTS),
        { optedOutAt: null, contact: { status: CONTACT_STATUS.SUBSCRIBED, verification: { not: VERIFICATION.INVALID }, ...CONSENT_FILTER } },
      ],
    },
    select: {
      contactId: true,
      contact: {
        select: {
          recipients: {
            where: {
              OR: [
                { sentAt: { gte: new Date(Date.now() - RECENT_MS) } },
                { status: { in: [RECIPIENT_STATUS.SENDING, RECIPIENT_STATUS.UNCERTAIN] } },
              ],
            },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  const ids = members.filter((member) => member.contact.recipients.length === 0).map((member) => member.contactId);
  if (ids.length === 0) return { id: "", count: 0, recent: members.length };
  const list = await prisma.contactList.create({
    data: { name, color: source.color, publicName: source.publicName, memberships: { createMany: { data: ids.map((contactId) => ({ contactId })) } } },
    select: { id: true },
  });
  return { id: list.id, count: ids.length, recent: members.length - ids.length };
}

async function hold(recipientId: string, reason: string | null): Promise<void> {
  await prisma.recipient.updateMany({
    where: { id: recipientId, status: RECIPIENT_STATUS.PENDING },
    data: { status: RECIPIENT_STATUS.SKIPPED, error: `${reason ?? "Buzón dudoso"}. No se le ha enviado.` },
  });
}
