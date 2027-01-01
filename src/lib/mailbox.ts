/**
 * Preguntar a un servicio externo (Kickbox o DeBounce) si un buzón existe, justo
 * antes de escribirle.
 *
 * Se hace al enviar cada lote o, si alguien lo pide, con una lista entera. Cada
 * comprobación cuesta un crédito: el resultado se guarda en el contacto y vale
 * 90 días, así que no se paga dos veces.
 */
import type { Contact, Prisma } from "@prisma/client";
import { CONSENT_FILTER } from "./consent";
import { CONTACT_STATUS, MAILBOX, MAILBOX_SERVICE_LABELS, RECIPIENT_STATUS, VERIFICATION, type Mailbox, type MailboxServiceId } from "./constants";
import { prisma } from "./db";
import { getConnectedMailboxServices, getMailboxService, type MailboxAccess } from "./settings";

const API = "https://api.kickbox.com/v2";
const VERIFY_TIMEOUT_MS = 8_000;
/** Peticiones a la vez. DeBounce corta a partir de cinco. */
const CONCURRENCY: Record<MailboxServiceId, number> = { kickbox: 10, debounce: 4, emailable: 10 };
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

/** El servicio aún no tiene el resultado de una dirección (servidor de correo lento). Se vuelve a pedir más tarde. */
export class MailboxPendingError extends MailboxServiceError {
  constructor() {
    super("Emailable todavía está comprobando algunos buzones lentos. El envío espera y lo vuelve a intentar solo.", false);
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

/** Espera entre repeticiones de Emailable. Los tests la ponen a cero. */
export const emailableTiming = { retryMs: 1_500 };

const DEBOUNCE_API = "https://api.debounce.io/v1";

/** Motivo según el código de DeBounce. */
const DEBOUNCE_REASONS: Record<string, string> = {
  "1": "El formato no es válido",
  "2": "Es una trampa de spam",
  "3": "Es un buzón temporal de usar y tirar",
  "4": "Buzón dudoso: su dominio acepta cualquier dirección",
  "6": "El buzón no existe",
  "7": "Buzón dudoso: su servidor no ha contestado",
};

async function debounceRequest(path: string, apiKey: string, params: Record<string, string> = {}): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`${DEBOUNCE_API}/${path}?${new URLSearchParams({ ...params, api: apiKey })}`, {
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS + 12_000),
    });
  } catch {
    // Sin el error original: su texto puede llevar la dirección con la clave.
    throw new MailboxServiceError("DeBounce no responde. El envío espera y lo vuelve a intentar solo.", false);
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 401 || response.status === 402 || response.status === 403) {
    const inner = body.debounce as { error?: unknown } | undefined;
    const detail = typeof inner?.error === "string" ? ` (${inner.error})` : "";
    throw new MailboxServiceError(`DeBounce ha rechazado la comprobación: revisa la clave y los créditos${detail}.`, true);
  }
  if (!response.ok || String(body.success ?? "1") === "0") {
    throw new MailboxServiceError("DeBounce no ha podido comprobar los buzones. El envío espera y lo vuelve a intentar solo.", false);
  }
  return body;
}

const EMAILABLE_API = "https://api.emailable.com/v1";

/** Motivo según el `reason` de Emailable. */
const EMAILABLE_REASONS: Record<string, string> = {
  invalid_email: "El formato no es válido",
  invalid_domain: "El dominio no existe o no acepta correo",
  rejected_email: "El buzón no existe",
  invalid_smtp: "Su servidor ha dado una respuesta no válida",
  low_quality: "Buzón dudoso: dirección de baja calidad",
  low_deliverability: "Buzón dudoso: no se puede confirmar que reciba",
  no_connect: "Buzón dudoso: no se ha podido conectar con su servidor",
  timeout: "Buzón dudoso: su servidor no ha contestado",
  unavailable_smtp: "Buzón dudoso: su servidor no estaba disponible",
  unexpected_error: "Buzón dudoso: la comprobación ha fallado",
};

/** Cuántas veces se repite una comprobación que Emailable pide repetir (respuesta 249). */
const EMAILABLE_TRIES = 3;

async function emailableRequest(path: string, apiKey: string, params: Record<string, string> = {}): Promise<Record<string, unknown>> {
  for (let attempt = 1; ; attempt += 1) {
    let response: Response;
    try {
      // La clave va en la cabecera, no en la dirección, para que no acabe en ningún registro.
      response = await fetch(`${EMAILABLE_API}/${path}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS + 12_000),
      });
    } catch {
      throw new MailboxServiceError("Emailable no responde. El envío espera y lo vuelve a intentar solo.", false);
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status === 401 || response.status === 402 || response.status === 403) {
      const detail = typeof body.message === "string" ? ` (${body.message})` : "";
      throw new MailboxServiceError(`Emailable ha rechazado la comprobación: revisa la clave y los créditos${detail}.`, true);
    }
    if (response.status === 200) return body;
    // 249: «tarda más de lo normal, vuelve a pedirlo» (repetir no gasta otro crédito). 429 y los 5xx también son pasajeros.
    if (attempt < EMAILABLE_TRIES) {
      await new Promise((resolve) => setTimeout(resolve, emailableTiming.retryMs));
      continue;
    }
    // Un servidor de correo lento no para la tanda: esa dirección se deja para la siguiente.
    console.warn(`[buzones] Emailable sigue sin resultado (${response.status}) tras ${EMAILABLE_TRIES} intentos`);
    throw new MailboxPendingError();
  }
}

/** Créditos que quedan. Sirve también para validar la clave antes de guardarla. */
export async function mailboxBalance({ service, apiKey }: MailboxAccess): Promise<number | null> {
  if (service === "emailable") {
    const { available_credits: credits } = await emailableRequest("account", apiKey);
    return typeof credits === "number" && Number.isFinite(credits) ? credits : null;
  }
  const { balance } = service === "debounce" ? await debounceRequest("balance/", apiKey) : await request("balance", apiKey);
  const credits = typeof balance === "string" ? Number(balance) : balance;
  return typeof credits === "number" && Number.isFinite(credits) ? credits : null;
}

type Checked = { mailbox: Mailbox; reason: string | null };

async function checkWithKickbox(email: string, apiKey: string): Promise<Checked> {
  const { result, reason } = await request("verify", apiKey, { email, timeout: String(VERIFY_TIMEOUT_MS) });
  if (result === "deliverable") return { mailbox: MAILBOX.EXISTS, reason: null };
  if (result === "undeliverable") return { mailbox: MAILBOX.MISSING, reason: REASONS[String(reason)] ?? "El buzón no existe" };
  if (result === "risky" || result === "unknown") {
    return { mailbox: MAILBOX.DOUBTFUL, reason: REASONS[String(reason)] ?? "Buzón dudoso: su servidor no ha contestado" };
  }
  throw new MailboxServiceError("Kickbox ha dado una respuesta que no se entiende. No se envía sin comprobar.", true);
}

async function checkWithDebounce(email: string, apiKey: string): Promise<Checked> {
  const body = await debounceRequest("", apiKey, { email });
  const { result, code } = (body.debounce ?? {}) as { result?: unknown; code?: unknown };
  const reason = DEBOUNCE_REASONS[String(code)];
  if (result === "Safe to Send") return { mailbox: MAILBOX.EXISTS, reason: null };
  if (result === "Invalid") return { mailbox: MAILBOX.MISSING, reason: reason ?? "El buzón no existe" };
  if (result === "Risky" || result === "Unknown") return { mailbox: MAILBOX.DOUBTFUL, reason: reason ?? "Buzón dudoso" };
  throw new MailboxServiceError("DeBounce ha dado una respuesta que no se entiende. No se envía sin comprobar.", true);
}

async function checkWithEmailable(email: string, apiKey: string): Promise<Checked> {
  const { state, reason } = await emailableRequest("verify", apiKey, { email, timeout: "5" });
  const why = EMAILABLE_REASONS[String(reason)];
  if (state === "deliverable") return { mailbox: MAILBOX.EXISTS, reason: null };
  if (state === "undeliverable") return { mailbox: MAILBOX.MISSING, reason: why ?? "El buzón no existe" };
  if (state === "risky" || state === "unknown") return { mailbox: MAILBOX.DOUBTFUL, reason: why ?? "Buzón dudoso" };
  throw new MailboxServiceError("Emailable ha dado una respuesta que no se entiende. No se envía sin comprobar.", true);
}

function checkMailbox(email: string, { service, apiKey }: MailboxAccess): Promise<Checked> {
  if (service === "emailable") return checkWithEmailable(email, apiKey);
  return service === "debounce" ? checkWithDebounce(email, apiKey) : checkWithKickbox(email, apiKey);
}

const isFresh = (contact: Contact): boolean =>
  contact.mailboxResult !== null && Date.now() - (contact.mailboxCheckedAt?.getTime() ?? 0) < FRESH_MS;

type Queued = { id: string; rootId: string | null; contact: Contact };

/**
 * Saca de la cola a quien ya se sabe que no existe o es dudoso, sin preguntar
 * a nadie ni gastar créditos. Vale para cualquier campaña, tenga o no marcada
 * la comprobación. Devuelve true si ha apartado a alguien.
 */
export async function holdKnownBadMailboxes(messages: Queued[]): Promise<boolean> {
  const held = messages.filter(({ rootId, contact }) => rootId === null && isFresh(contact) && contact.mailboxResult !== MAILBOX.EXISTS);
  for (const { id, contact } of held) await hold(id, contact.verificationReason);
  return held.length > 0;
}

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

  const access = await getMailboxService();
  if (!access) throw new MailboxServiceError("Falta la clave de Emailable para comprobar los buzones. Añádela en Ajustes y reanuda la campaña.", true);

  const pending = await checkEach(unchecked, access, async ({ id }, { mailbox, reason }) => {
    if (mailbox !== MAILBOX.EXISTS) await hold(id, reason);
  });
  // Sin resultado no se envía: el resto del lote sale en la próxima pasada, con esos ya comprobados.
  if (pending > 0) throw new MailboxPendingError();
  return true;
}

/**
 * Comprueba y guarda a cada uno. Devuelve cuántos se quedan sin resultado
 * porque el servicio aún está en ello: no cuentan como fallo.
 */
async function checkEach<T extends { contact: Pick<Contact, "id" | "email"> }>(
  items: T[],
  access: MailboxAccess,
  done?: (item: T, checked: Checked) => Promise<void>,
): Promise<number> {
  let pending = 0;
  await inParallel(items, CONCURRENCY[access.service], async (item) => {
    try {
      const checked = await checkAndSave(item.contact, access);
      await done?.(item, checked);
    } catch (error) {
      if (!(error instanceof MailboxPendingError)) throw error;
      pending += 1;
    }
  });
  return pending;
}

/** Al primer fallo no se empieza ninguna más. */
async function inParallel<T>(items: T[], width: number, run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  let failure: unknown = null;
  await Promise.all(
    Array.from({ length: width }, async () => {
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
async function checkAndSave(contact: Pick<Contact, "id" | "email">, access: MailboxAccess): Promise<Checked> {
  return saveMailbox(contact.id, await checkMailbox(contact.email, access), access.service);
}

async function saveMailbox(contactId: string, { mailbox, reason }: Checked, service: MailboxServiceId): Promise<Checked> {
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      mailboxResult: mailbox,
      mailboxCheckedAt: new Date(),
      mailboxService: service,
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
  const access = await getMailboxService();
  if (!access) throw new MailboxServiceError("Falta la clave de Emailable. Un administrador puede añadirla en Ajustes.", true);
  const members = await prisma.listMembership.findMany({
    where: mailboxMemberWhere(listId, "UNCHECKED"),
    select: { contactId: true },
  });
  const picked = sample(members.map((member) => member.contactId), Math.min(limit, MAILBOX_CHECKS_PER_ROUND));
  const contacts = await prisma.contact.findMany({ where: { id: { in: picked } }, select: { id: true, email: true } });
  const pending = await checkEach(contacts.map((contact) => ({ contact })), access);
  // Si ninguna ha dado resultado hay que decirlo: devolver cero se leería como «no queda nadie».
  if (pending > 0 && pending === contacts.length) throw new MailboxPendingError();
  return contacts.length - pending;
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

// --- Comparar servicios --------------------------------------------------------

export const COMPARE_MAX = 50;

export type CompareRow = { email: string; results: Partial<Record<MailboxServiceId, Checked & { ms: number }>> };
export type Comparison = {
  services: { id: MailboxServiceId; label: string; exists: number; missing: number; doubtful: number; avgMs: number; error: string | null }[];
  rows: CompareRow[];
  /** Direcciones en las que todos los servicios dicen lo mismo. */
  agree: number;
};

/**
 * Pregunta por las mismas direcciones a todos los servicios conectados, para
 * verlos lado a lado. Gasta un crédito por dirección en cada uno. De los
 * contactos de la agenda se guarda lo que dice el servicio en uso.
 */
export async function compareMailboxServices(targets: { email: string; contactId?: string }[]): Promise<Comparison> {
  const [connected, inUse] = await Promise.all([getConnectedMailboxServices(), getMailboxService()]);
  const rows: CompareRow[] = targets.map(({ email }) => ({ email, results: {} }));

  const services = await Promise.all(
    connected.map(async (access) => {
      let error: string | null = null;
      try {
        await inParallel(rows.map((row, index) => ({ row, target: targets[index] })), CONCURRENCY[access.service], async ({ row, target }) => {
          const started = Date.now();
          const checked = await checkMailbox(row.email, access).catch((failure) => {
            if (failure instanceof MailboxPendingError) return null;
            throw failure;
          });
          if (!checked) return;
          row.results[access.service] = { ...checked, ms: Date.now() - started };
          if (target.contactId && access.service === inUse?.service) await saveMailbox(target.contactId, checked, access.service);
        });
      } catch (failure) {
        if (!(failure instanceof MailboxServiceError)) throw failure;
        error = failure.message.replace(" El envío espera y lo vuelve a intentar solo.", "");
      }
      const done = rows.flatMap((row) => row.results[access.service] ?? []);
      const count = (mailbox: Mailbox) => done.filter((entry) => entry.mailbox === mailbox).length;
      return {
        id: access.service,
        label: MAILBOX_SERVICE_LABELS[access.service],
        exists: count(MAILBOX.EXISTS),
        missing: count(MAILBOX.MISSING),
        doubtful: count(MAILBOX.DOUBTFUL),
        avgMs: done.length ? Math.round(done.reduce((sum, entry) => sum + entry.ms, 0) / done.length) : 0,
        error,
      };
    }),
  );

  const agree = rows.filter((row) => {
    const seen = connected.map((access) => row.results[access.service]?.mailbox);
    return seen.every((mailbox) => mailbox !== undefined && mailbox === seen[0]);
  }).length;
  return { services, rows, agree };
}
