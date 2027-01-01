import "./env";
import crypto from "node:crypto";
import { prisma } from "../src/lib/db";
import * as settings from "../src/lib/settings";
import { pacing } from "../src/lib/campaign-core";

export { prisma };


export async function reset(): Promise<void> {
  pacing.spread = false;
  await prisma.$executeRawUnsafe(
    `TRUNCATE "Contact","Company","SavedView","CampaignView","ContactList","Campaign","Sender","SendLog","Setting","SendBatch","WorkerLock","Suppression","ImportJob","User","Event","MailImage" CASCADE`,
  );
  await settings.setResendApiKey("re_prueba");
  await settings.setMailIdentity({ company: "Eture Sports", address: "1 Test Street, Miami, FL 33101" });
  await settings.setRampEnabled(false);
}

type Email = { to: string[]; subject: string; html: string; headers: Record<string, string>; tags: Array<{ value: string }> };
export type Call = { key: string; body: string; emails: Email[] };
type Reply = (call: Call, index: number) => Response | Promise<Response> | "accept";

export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Resend de mentira. Como el de verdad, no repite un lote con la misma clave. */
export function fakeResend(reply: Reply = () => "accept") {
  const calls: Call[] = [];
  const accepted = new Map<string, { body: string; ids: string[] }>();

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== "https://api.resend.com/emails/batch") throw new Error(`Petición inesperada a ${url}`);
    const body = String(init?.body);
    const key = new Headers(init?.headers).get("Idempotency-Key") ?? "";
    const call: Call = { key, body, emails: JSON.parse(body) };
    calls.push(call);

    const accept = () => {
      const known = accepted.get(key);
      if (known && known.body !== body) return json(409, { name: "invalid_idempotent_request", message: "otro cuerpo" });
      const ids = known?.ids ?? call.emails.map(() => crypto.randomUUID());
      accepted.set(key, { body, ids });
      return json(200, { data: ids.map((id) => ({ id })) });
    };
    const answer = await reply(call, calls.length - 1);
    if (answer === "accept") return accept();
    return answer;
  }) as typeof fetch;

  return {
    calls,
    /** Simula que Resend aceptó el lote aunque la respuesta se pierda. */
    acceptSilently(call: Call) {
      accepted.set(call.key, { body: call.body, ids: call.emails.map(() => crypto.randomUUID()) });
    },
    /** Direcciones que de verdad han recibido el correo. */
    delivered: () => [...accepted.values()].flatMap((batch) => (JSON.parse(batch.body) as Email[]).map((email) => email.to[0])),
  };
}

export async function createCampaign(count: number, data: Record<string, unknown> = {}) {
  const user = await prisma.user.create({ data: { googleId: crypto.randomUUID(), email: `${crypto.randomUUID()}@t.test` } });
  const sender = await prisma.sender.create({
    data: { label: "Marketing", fromEmail: `${crypto.randomUUID()}@news.test`, transport: "RESEND", dailyQuota: 50_000 },
  });
  const list = await prisma.contactList.create({ data: { name: crypto.randomUUID() } });
  const contacts = await prisma.contact.createManyAndReturn({
    data: Array.from({ length: count }, (_, index) => ({
      email: `c${index}-${crypto.randomUUID().slice(0, 8)}@x.test`,
      firstName: `N${index}`,
      consentSource: "Formulario",
      consentAt: new Date("2026-01-01"),
    })),
  });
  await prisma.listMembership.createMany({ data: contacts.map(({ id }) => ({ listId: list.id, contactId: id })) });
  const campaign = await prisma.campaign.create({
    data: {
      name: "Prueba",
      subject: "Hi {{firstName}}",
      html: '<p>Hello</p><a href="https://eturesports.com">Go</a>',
      status: "SENDING",
      sendRatePerHour: 20_000,
      businessHoursOnly: false,
      senderId: sender.id,
      createdById: user.id,
      lists: { create: [{ listId: list.id }] },
      ...data,
    },
  });
  return { campaign, contacts, list, sender, user };
}
