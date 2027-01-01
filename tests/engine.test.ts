import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { createCampaign, fakeResend, json, prisma, reset } from "./helpers";
import { withSignature } from "../src/lib/merge";

import { deleteContacts } from "../src/lib/suppression";
import { buildQueue, processCampaign, runQueue } from "../src/lib/sender";
import { handleResendEvent } from "../src/lib/resend-events";
import { countBouncedInLists, removeBouncedFromLists, retireAddresses } from "../src/lib/bounces";
import { applyKickboxResults, parseKickboxResults } from "../src/lib/kickbox";
import { hostInlineImages } from "../src/lib/mail-images";
import { rebaseHostedImages } from "../src/lib/tracking";
import { getCapacity, getResendCeiling, recordSend } from "../src/lib/quota";
import { getMailboxService, setMailboxKey, setMailboxService, setMailIdentity, setRampEnabled, setResendMonthlyLimit, resetSafety } from "../src/lib/settings";
import { MailboxServiceError, checkListMailboxes, compareMailboxServices, createListOfExisting, emailableTiming, listMailboxSummary, mailboxBalance } from "../src/lib/mailbox";
import { withWorkerLock } from "../src/lib/lock";
import { mailboxBadge } from "../src/lib/constants";
import { pacing } from "../src/lib/campaign-core";
import { WEB_LEADS_LIST_NAME, getWebLeadsState, syncWebLeads } from "../src/lib/web-leads";
import { acknowledgeSafety, getCampaignSafety, getSafetyStatus } from "../src/lib/safety";

beforeEach(reset);
after(() => prisma.$disconnect());

const statuses = async (campaignId: string) => {
  const rows = await prisma.recipient.groupBy({ by: ["status"], where: { campaignId }, _count: true });
  return Object.fromEntries(rows.map((row) => [row.status, row._count]));
};
const campaignOf = (id: string) => prisma.campaign.findUniqueOrThrow({ where: { id } });

test("envía en lotes de 100, una vez a cada uno, con pie y etiqueta", async () => {
  const { campaign } = await createCampaign(250);
  const resend = fakeResend();
  await buildQueue(campaign.id);
  const result = await processCampaign(campaign.id);

  assert.equal(result.sent, 250);
  assert.deepEqual(resend.calls.map((call) => call.emails.length), [100, 100, 50]);
  assert.equal(new Set(resend.delivered()).size, 250);

  const email = resend.calls[0].emails[0];
  assert.match(email.subject, /^Hi N\d+$/);
  assert.match(email.html, /1 Test Street, Miami, FL 33101/);
  assert.match(email.html, />Unsubscribe</);
  assert.ok(email.headers["List-Unsubscribe"]);
  const recipient = await prisma.recipient.findUniqueOrThrow({ where: { id: email.tags[0].value } });
  assert.ok(recipient.gmailMessageId);

  const done = await campaignOf(campaign.id);
  assert.equal(done.status, "SENT");
  assert.equal(done.sentCount, 250);
  await processCampaign(campaign.id);
  assert.equal(resend.calls.length, 3);
});

test("una dirección que Resend rechaza no arrastra a las demás", async () => {
  const { campaign, contacts } = await createCampaign(100);
  const bad = contacts[37].email;
  const resend = fakeResend((call) =>
    call.emails.some((email) => email.to[0] === bad) ? json(422, { name: "validation_error", message: "Invalid to" }) : "accept",
  );
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);

  assert.deepEqual(await statuses(campaign.id), { SENT: 99, FAILED: 1 });
  assert.equal(new Set(resend.delivered()).size, 99);
  assert.equal(resend.delivered().length, 99);
  const done = await campaignOf(campaign.id);
  assert.deepEqual([done.sentCount, done.failedCount, done.status], [99, 1, "SENT"]);
});

test("respuesta perdida: el reintento manda lo mismo y nadie recibe dos", async () => {
  const { campaign } = await createCampaign(30);
  let lose = true;
  const resend = fakeResend((call) => {
    if (!lose) return "accept";
    lose = false;
    resend.acceptSilently(call);
    throw new TypeError("fetch failed");
  });
  await buildQueue(campaign.id);
  assert.equal((await processCampaign(campaign.id)).stopped, "retry");
  assert.deepEqual(await statuses(campaign.id), { SENDING: 30 });

  // Aunque cambie el contenido entre medias, se reenvía el cuerpo original.
  await prisma.campaign.update({ where: { id: campaign.id }, data: { subject: "Otro" } });
  await runQueue();

  assert.equal(resend.calls[0].key, resend.calls[1].key);
  assert.equal(resend.calls[0].body, resend.calls[1].body);
  assert.equal(resend.delivered().length, 30);
  assert.deepEqual(await statuses(campaign.id), { SENT: 30 });
});

test("sin respuesta durante más de un día: no se arriesga un duplicado", async () => {
  const { campaign } = await createCampaign(5);
  const resend = fakeResend(() => json(500, { message: "boom" }));
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  await prisma.sendBatch.updateMany({ data: { createdAt: new Date(Date.now() - 24 * 3_600_000) } });
  await runQueue();

  assert.equal(resend.calls.length, 1);
  assert.deepEqual(await statuses(campaign.id), { UNCERTAIN: 5 });
});

test("un lote reservado que no llegó a pedirse vuelve a la cola", async () => {
  const { campaign, contacts } = await createCampaign(3);
  await buildQueue(campaign.id);
  const batch = await prisma.sendBatch.create({ data: { campaignId: campaign.id, payload: "[]", recipientIds: "[]" } });
  await prisma.recipient.updateMany({ data: { status: "SENDING", batchId: batch.id } });
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { status: "UNSUBSCRIBED" } });

  const resend = fakeResend();
  await runQueue();
  assert.equal(resend.delivered().length, 2);
  assert.deepEqual(await statuses(campaign.id), { SENT: 2, SKIPPED: 1 });
});

test("límite de Resend: vuelven a la cola; clave rechazada: se pausa", async () => {
  const { campaign } = await createCampaign(10);
  fakeResend(() => json(429, { name: "daily_quota_exceeded", message: "quota" }));
  await buildQueue(campaign.id);
  assert.equal((await processCampaign(campaign.id)).stopped, "quota");
  assert.deepEqual(await statuses(campaign.id), { PENDING: 10 });
  assert.equal((await campaignOf(campaign.id)).status, "SENDING");

  fakeResend(() => json(403, { message: "domain not verified" }));
  await processCampaign(campaign.id);
  assert.deepEqual(await statuses(campaign.id), { PENDING: 10 });
  assert.equal((await campaignOf(campaign.id)).status, "PAUSED");
});

test("si Resend lo rechaza todo, se para en vez de quemar la lista", async () => {
  const { campaign } = await createCampaign(100);
  fakeResend(() => json(422, { message: "Invalid from" }));
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.deepEqual(await statuses(campaign.id), { FAILED: 10, PENDING: 90 });
  assert.equal((await campaignOf(campaign.id)).status, "PAUSED");
});

test("dos pasadas a la vez no duplican", async () => {
  const { campaign } = await createCampaign(120);
  const resend = fakeResend();
  await buildQueue(campaign.id);
  const results = await Promise.all([processCampaign(campaign.id), processCampaign(campaign.id), runQueue()]);
  assert.equal(resend.delivered().length, 120);
  assert.ok(results.length === 3);
  assert.equal(await prisma.workerLock.count(), 0);

  // Un servidor muerto no bloquea para siempre.
  await prisma.workerLock.create({ data: { id: "worker", token: "x", expiresAt: new Date(Date.now() - 1) } });
  assert.equal(await withWorkerLock(1000, async () => "ok"), "ok");
});

test("sin permiso, de baja o fuera de la lista no recibe nada", async () => {
  const { campaign, contacts } = await createCampaign(6);
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { consentAt: null } });
  await prisma.contact.update({ where: { id: contacts[1].id }, data: { status: "UNSUBSCRIBED" } });
  const queue = await buildQueue(campaign.id);
  assert.deepEqual([queue.total, queue.skippedNoConsent, queue.skippedUnsubscribed], [4, 1, 1]);

  // Cambios después de encolar.
  await prisma.contact.update({ where: { id: contacts[2].id }, data: { consentSource: null } });
  await prisma.listMembership.deleteMany({ where: { contactId: contacts[3].id } });
  assert.equal((await buildQueue(campaign.id)).total, 3);

  const resend = fakeResend();
  await processCampaign(campaign.id);
  assert.deepEqual(resend.delivered().sort(), [contacts[4].email, contacts[5].email].sort());
});

test("arranque gradual y tope mensual", async () => {
  await setRampEnabled(true);
  const { campaign } = await createCampaign(200);
  const resend = fakeResend();
  await buildQueue(campaign.id);
  assert.equal((await processCampaign(campaign.id)).stopped, "quota");
  assert.equal(resend.delivered().length, 150);

  await reset();
  await setResendMonthlyLimit(1000);
  await prisma.sendLog.create({
    data: { quotaKey: "resend", hour: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 13), count: 900 },
  });
  await recordSend("resend", 40);
  assert.equal(await getResendCeiling(), 100);
});

test("cada dominio lleva su propio calentamiento; el plan es de todos", async () => {
  await setRampEnabled(true);
  const { campaign, sender } = await createCampaign(200);
  fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);

  const other = await prisma.sender.create({
    data: { label: "Otra marca", fromEmail: "hello@news.otra.test", transport: "RESEND", dailyQuota: 50_000 },
  });
  const [first, second] = await getCapacity([await prisma.sender.findUniqueOrThrow({ where: { id: sender.id } }), other]);
  assert.equal(first.remaining, 0, "el dominio que ha enviado ha gastado su tope");
  assert.equal(second.remaining, 150, "el otro dominio conserva el suyo entero");

  // El plan contratado sí es común: si no queda, no sale nada de ningún dominio.
  await setResendMonthlyLimit(160);
  const [, limited] = await getCapacity([first.sender, other]);
  assert.equal(limited.remaining, 10);
});

test("los rebotados salen de las listas y siguen marcados", async () => {
  const { contacts, list } = await createCampaign(3);
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { status: "BOUNCED", bouncedAt: new Date() } });
  assert.equal(await countBouncedInLists(), 1);
  assert.equal(await removeBouncedFromLists(), 1);
  assert.equal(await prisma.listMembership.count({ where: { listId: list.id } }), 2);
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: contacts[0].id } })).status, "BOUNCED");
  assert.equal(await countBouncedInLists(), 0);
});

test("las imágenes pegadas en el HTML se alojan y el correo las enlaza", async () => {
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const html = `<p>Hola</p><img src="data:image/png;base64,${pixel}"><img src="data:image/png;base64,${pixel}">`;
  const hosted = await hostInlineImages(html);
  assert.ok(!hosted.includes("data:image"));
  assert.equal(await prisma.mailImage.count(), 1, "la misma imagen se guarda una vez");
  const id = /\/api\/media\/([a-f0-9]{32})\.png/.exec(hosted)?.[1];
  assert.ok(id);
  assert.equal((await prisma.mailImage.findUniqueOrThrow({ where: { id } })).data.length, Buffer.from(pixel, "base64").length);
  assert.equal(await hostInlineImages(hosted), hosted);
  assert.ok(rebaseHostedImages(hosted, "https://email.marca.test").includes("https://email.marca.test/api/media/"));
});

test("Kickbox: el CSV etiqueta a los comprobados y los inexistentes se pueden quitar o eliminar", async () => {
  const { contacts, list } = await createCampaign(4);
  const csv = [
    "email,result,reason,sendex",
    `${contacts[0].email},deliverable,accepted_email,0.9`,
    `${contacts[1].email.toUpperCase()},undeliverable,rejected_email,0`,
    `${contacts[2].email},risky,low_deliverability,0.4`,
    "nadie@fuera.test,undeliverable,invalid_domain,0",
  ].join("\n");
  const rows = parseKickboxResults(csv);
  assert.ok(rows);
  assert.equal(parseKickboxResults("a@b.test\nc@d.test"), null, "una lista suelta no es un fichero de Kickbox");
  assert.deepEqual(await applyKickboxResults(rows, true), { given: 4, contacts: 3, valid: 1, risky: 1, invalid: 1 });

  const after = await prisma.contact.findMany({ where: { id: { in: contacts.map(({ id }) => id) } }, orderBy: { email: "asc" } });
  const of = (index: number) => after.find((contact) => contact.id === contacts[index].id)!;
  assert.equal(of(0).mailboxResult, "EXISTS");
  assert.ok(of(0).mailboxCheckedAt, "queda como comprobado: al enviar no se vuelve a pagar");
  assert.equal(of(0).verification, "VALID");
  assert.equal(of(1).mailboxResult, "MISSING");
  assert.equal(of(2).mailboxResult, "DOUBTFUL");
  assert.equal(of(1).verification, "INVALID");
  assert.match(of(1).verificationReason ?? "", /Kickbox: no existe/);
  assert.equal(of(3).mailboxResult, null, "el que no venía en el fichero no se toca");

  assert.deepEqual(await retireAddresses({ source: "invalid" }, "preview"), { given: 0, contacts: 1, inLists: 1, removed: 0, deleted: 0 });
  assert.equal((await retireAddresses({ source: "invalid" }, "lists")).removed, 1);
  assert.equal(await prisma.listMembership.count({ where: { listId: list.id } }), 3);
  assert.equal((await retireAddresses({ source: "invalid" }, "delete")).deleted, 1);
  assert.equal(await prisma.contact.count({ where: { id: contacts[1].id } }), 0);
  assert.equal((await prisma.suppression.findUniqueOrThrow({ where: { email: contacts[1].email } })).status, "BOUNCED");

  // Los que Kickbox da por inexistentes en una lista: salen solo de esa.
  const other = await prisma.contactList.create({ data: { name: "Otra" } });
  await prisma.contact.update({ where: { id: contacts[2].id }, data: { mailboxResult: "MISSING", memberships: { create: { listId: other.id } } } });
  assert.equal((await retireAddresses({ source: "missing", listId: list.id }, "preview")).contacts, 1);
  assert.equal((await retireAddresses({ source: "missing", listId: list.id }, "lists")).removed, 1);
  assert.equal(await prisma.listMembership.count({ where: { contactId: contacts[2].id } }), 1, "sigue en la otra lista");

  // Una lista pegada: se marcan como no válidas, o se borran y quedan bloqueadas aunque no estuvieran en la agenda.
  assert.equal((await retireAddresses({ emails: [contacts[3].email] }, "lists")).removed, 1);
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: contacts[3].id } })).verification, "INVALID");
  await retireAddresses({ emails: [contacts[3].email, "otro@fuera.test"] }, "delete");
  assert.equal(await prisma.suppression.count({ where: { email: { in: [contacts[3].email, "otro@fuera.test"] } } }), 2);
});

test("sin dirección postal no sale nada", async () => {
  await setMailIdentity({ company: "Eture Sports", address: "" });
  const { campaign } = await createCampaign(2);
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.equal(resend.calls.length, 0);
  assert.equal((await campaignOf(campaign.id)).status, "PAUSED");
});

test("rebotes: se cuentan una vez, retiran al contacto y frenan la campaña", async () => {
  const { campaign } = await createCampaign(110);
  fakeResend();
  await buildQueue(campaign.id);
  await prisma.campaign.update({ where: { id: campaign.id }, data: { sendRatePerHour: 100 } });
  await processCampaign(campaign.id);

  const sent = await prisma.recipient.findMany({ where: { status: "SENT" }, include: { contact: true }, take: 6 });
  const bounce = (index: number, type = "Permanent") =>
    handleResendEvent({
      type: "email.bounced",
      data: { to: [sent[index].contact.email], tags: { recipient: sent[index].id }, bounce: { type } },
    } as never);
  await bounce(5, "Transient");
  for (let index = 0; index < 4; index += 1) await bounce(index);
  await bounce(0);
  assert.equal((await campaignOf(campaign.id)).bounceCount, 4);
  assert.equal((await getSafetyStatus()).tripped, false);
  await bounce(4);

  await prisma.campaign.update({ where: { id: campaign.id }, data: { sendRatePerHour: 20_000 } });
  const resend = fakeResend();
  assert.equal((await processCampaign(campaign.id)).stopped, "safety");
  assert.equal(resend.calls.length, 0);
  assert.equal((await campaignOf(campaign.id)).status, "PAUSED");
  assert.equal(await prisma.contact.count({ where: { status: "BOUNCED" } }), 5);

  await resetSafety();
  assert.equal((await getSafetyStatus()).tripped, false);
});

test("queja: fuera de todo, aunque el aviso se repita o venga del CRM", async () => {
  const { campaign, contacts } = await createCampaign(3);
  fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  const recipient = await prisma.recipient.findFirstOrThrow({ where: { contactId: contacts[0].id } });
  const event = { type: "email.complained", data: { email_id: recipient.gmailMessageId, to: [contacts[0].email] } } as never;
  await handleResendEvent(event);
  await handleResendEvent(event);
  await handleResendEvent({ type: "email.complained", data: { email_id: "crm", to: [contacts[1].email] } } as never);
  await handleResendEvent({ type: "email.complained", data: { email_id: "crm", to: ["nadie@x.test"] } } as never);

  assert.equal((await campaignOf(campaign.id)).unsubCount, 1);
  assert.equal(await prisma.contact.count({ where: { status: "COMPLAINED" } }), 2);
});

test("seguimiento sólo a quien no hizo clic, y se retoma si se cortó", async () => {
  const { campaign, contacts } = await createCampaign(4);
  await prisma.sequenceStep.create({ data: { campaignId: campaign.id, position: 1, delayHours: 1, html: "<p>Follow</p>", subject: "" } });
  fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  await prisma.recipient.updateMany({ data: { sentAt: new Date(Date.now() - 2 * 3_600_000) } });
  await prisma.recipient.updateMany({ where: { contactId: contacts[0].id }, data: { clickCount: 1 } });
  await prisma.contact.update({ where: { id: contacts[1].id }, data: { status: "UNSUBSCRIBED" } });

  let fail = true;
  const resend = fakeResend(() => (fail ? json(503, { message: "caído" }) : "accept"));
  await runQueue();
  assert.equal((await campaignOf(campaign.id)).status, "SENT");
  fail = false;
  await runQueue();
  assert.deepEqual(resend.delivered().sort(), [contacts[2].email, contacts[3].email].sort());
  assert.match(resend.calls[0].emails[0].subject, /^Hi N/);
});

// --- Casos encontrados en la revisión ---

const loseThen = (status: number) => {
  let first = true;
  const resend = fakeResend((call) => {
    if (first) {
      first = false;
      resend.acceptSilently(call);
      throw new TypeError("fetch failed");
    }
    return status ? json(status, { message: "no" }) : "accept";
  });
  return resend;
};

for (const status of [429, 403]) {
  test(`respuesta perdida y luego un ${status}: no se manda por segunda vez`, async () => {
    const { campaign } = await createCampaign(10);
    const lost = loseThen(status);
    await buildQueue(campaign.id);
    await processCampaign(campaign.id);
    await runQueue();
    assert.deepEqual(await statuses(campaign.id), { SENDING: 10 });
    assert.equal(lost.calls[0].key, lost.calls[1].key);
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "SENDING" } });
    const next = fakeResend();
    await runQueue();
    assert.equal(next.calls.length, 1);
    assert.equal(next.calls[0].key, lost.calls[0].key);
    assert.deepEqual(await statuses(campaign.id), { SENT: 10 });
  });
}

test("baja con el lote sin confirmar: no se le vuelve a escribir", async () => {
  const { campaign, contacts } = await createCampaign(5);
  await buildQueue(campaign.id);
  fakeResend(() => json(500, { message: "boom" }));
  await processCampaign(campaign.id);
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { status: "UNSUBSCRIBED" } });
  const resend = fakeResend();
  await runQueue();
  assert.equal(resend.calls.length, 0);
  assert.deepEqual(await statuses(campaign.id), { UNCERTAIN: 5 });
});

test("cancelar mientras se prepara la cola: no se envía", async () => {
  const { campaign } = await createCampaign(5, { status: "SCHEDULED", scheduledAt: new Date(Date.now() - 1000) });
  const resend = fakeResend();
  // El disparador cancela justo cuando se guarda el recuento de la cola.
  await prisma.$executeRawUnsafe(`CREATE FUNCTION cancel_test() RETURNS trigger AS $$ BEGIN
    NEW.status := 'DRAFT'; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER cancel_test BEFORE UPDATE OF "totalRecipients" ON "Campaign"
    FOR EACH ROW EXECUTE FUNCTION cancel_test()`);
  try {
    assert.deepEqual((await runQueue()).activated, []);
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER cancel_test ON "Campaign"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION cancel_test()`);
  }
  assert.equal(resend.calls.length, 0);
  assert.equal((await campaignOf(campaign.id)).status, "DRAFT");
});

test("lo que está sin confirmar también gasta cupo; lo rechazado se devuelve", async () => {
  await setRampEnabled(true);
  const a = await createCampaign(100);
  const b = await createCampaign(200);
  fakeResend(() => json(500, { message: "boom" }));
  await buildQueue(a.campaign.id);
  await processCampaign(a.campaign.id);
  const resend = fakeResend();
  await buildQueue(b.campaign.id);
  await processCampaign(b.campaign.id);
  await runQueue();
  assert.equal(resend.delivered().length, 150);

  await reset();
  const c = await createCampaign(8);
  const bad = c.contacts[3].email;
  fakeResend((call) => (call.emails.some((email) => email.to[0] === bad) ? json(422, { message: "x" }) : "accept"));
  await buildQueue(c.campaign.id);
  await processCampaign(c.campaign.id);
  assert.equal((await getSafetyStatus()).sent, 7);
});

test("borrar a los que rebotaron no apaga el freno ni los olvida", async () => {
  const { campaign, contacts } = await createCampaign(20);
  fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  for (const contact of contacts.slice(0, 5)) {
    const { id } = await prisma.recipient.findFirstOrThrow({ where: { contactId: contact.id } });
    await handleResendEvent({ type: "email.bounced", data: { to: [contact.email], tags: { recipient: id }, bounce: { type: "Permanent" } } } as never);
  }
  assert.equal((await getSafetyStatus()).tripped, true);
  await deleteContacts(contacts.slice(0, 5).map(({ id }) => id));
  await prisma.campaign.delete({ where: { id: campaign.id } });
  assert.equal((await getSafetyStatus()).tripped, true);
  assert.equal(await prisma.suppression.count({ where: { status: "BOUNCED" } }), 5);
});

test("remitente desactivado: se pausa y dice por qué", async () => {
  const { campaign, sender } = await createCampaign(3);
  await buildQueue(campaign.id);
  await prisma.sender.update({ where: { id: sender.id }, data: { isActive: false } });
  fakeResend();
  await processCampaign(campaign.id);
  const done = await campaignOf(campaign.id);
  assert.equal(done.status, "PAUSED");
  assert.match(done.lastError ?? "", /desactivado/);
});

test("cambiar de vía con un lote abierto no lo deja colgado", async () => {
  const { campaign, sender } = await createCampaign(3);
  await buildQueue(campaign.id);
  fakeResend(() => json(500, { message: "boom" }));
  await processCampaign(campaign.id);
  await prisma.sender.update({ where: { id: sender.id }, data: { transport: "SMTP_RELAY" } });
  const resend = fakeResend();
  await runQueue();
  assert.equal(resend.delivered().length, 3);
  assert.deepEqual(await statuses(campaign.id), { SENT: 3 });
});

test("dirección marcada como mala o seguimiento apagado tras encolar: no sale", async () => {
  const { campaign, contacts } = await createCampaign(3);
  await buildQueue(campaign.id);
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { verification: "INVALID" } });
  fakeResend();
  await processCampaign(campaign.id);
  assert.deepEqual(await statuses(campaign.id), { SENT: 2, SKIPPED: 1 });

  const step = await prisma.sequenceStep.create({
    data: { campaignId: campaign.id, position: 1, delayHours: 1, html: "<p>F</p>", subject: "", isActive: false },
  });
  const root = await prisma.recipient.findFirstOrThrow({ where: { status: "SENT" } });
  await prisma.recipient.create({
    data: { campaignId: campaign.id, contactId: root.contactId, stepId: step.id, stepKey: step.id, rootId: root.id },
  });
  const resend = fakeResend();
  await runQueue();
  assert.equal(resend.calls.length, 0);
});

test("la firma del remitente se añade sola al final, antes del pie de baja", async () => {
  const { campaign, sender } = await createCampaign(1);
  await prisma.sender.update({ where: { id: sender.id }, data: { signatureHtml: "<p>Firma de {{firstName}} FIN</p>" } });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  const html = resend.calls[0].emails[0].html;
  assert.ok(html.includes("Firma de N0 FIN"));
  assert.ok(html.indexOf("Hello") < html.indexOf("Firma de N0 FIN"));
  assert.ok(html.indexOf("Firma de N0 FIN") < html.toLowerCase().lastIndexOf("unsubscribe"));

  // Desactivada en la campaña, no sale.
  const off = await createCampaign(1);
  await prisma.sender.update({ where: { id: off.sender.id }, data: { signatureHtml: "<p>Firma FIN</p>" } });
  await prisma.campaign.update({ where: { id: off.campaign.id }, data: { includeSignature: false } });
  const resendOff = fakeResend();
  await buildQueue(off.campaign.id);
  await processCampaign(off.campaign.id);
  assert.ok(!resendOff.calls[0].emails[0].html.includes("Firma FIN"));
  assert.equal(withSignature("<html><body><p>a</p></body></html>", " <b>x</b> "), "<html><body><p>a</p><br><div><b>x</b></div></body></html>");
  assert.equal(withSignature("<p>a</p>", "  "), "<p>a</p>");
});

test("el pie del correo lleva el nombre de la marca del remitente", async () => {
  const { campaign, sender } = await createCampaign(1);
  await prisma.sender.update({ where: { id: sender.id }, data: { brand: "ERST" } });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.ok(resend.calls[0].emails[0].html.includes("European Recruiting Soccer Tour"));
});

test("duplicar una campaña copia contenido, listas y seguimientos, y nada de lo enviado", async () => {
  const { campaign } = await createCampaign(2);
  await prisma.sequenceStep.create({ data: { campaignId: campaign.id, position: 1, delayHours: 48, subject: "Otra vez", html: "<p>Hola</p>" } });
  fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);

  const { duplicateCampaign, copyName } = await import("../src/lib/campaign-duplicate");
  const first = await duplicateCampaign(campaign.id, null);
  const second = await duplicateCampaign(campaign.id, null);
  assert.ok(first && second);
  assert.notEqual(first.name, second.name);
  assert.equal(copyName("Tour (copia)", new Set(["Tour (copia)"])), "Tour (copia 2)");

  const original = await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id }, include: { lists: true } });
  const copy = await prisma.campaign.findUniqueOrThrow({ where: { id: first.id }, include: { lists: true, steps: true, recipients: true } });
  assert.equal(copy.status, "DRAFT");
  assert.equal(copy.html, original.html);
  assert.equal(copy.subject, original.subject);
  assert.deepEqual(copy.lists.map((entry) => entry.listId), original.lists.map((entry) => entry.listId));
  assert.equal(copy.steps.length, 1);
  assert.equal(copy.steps[0].subject, "Otra vez");
  assert.equal(copy.recipients.length, 0);
  assert.equal(copy.sentCount, 0);
  assert.equal(copy.scheduledAt, null);
  assert.ok(original.sentCount > 0);
});

test("fuera de horario no sale nada; al abrir el horario, la siguiente pasada envía y borra el aviso", async () => {
  const { campaign } = await createCampaign(2);
  const { allDayAutopilot } = await import("../src/lib/autopilot");
  const closed = { ...allDayAutopilot(), days: allDayAutopilot().days.map((day) => ({ ...day, on: false })) };
  // Solo abre un día que no es hoy (en la zona de la campaña).
  const today = (new Date(new Date().toLocaleString("en-US", { timeZone: closed.timezone })).getDay() + 6) % 7;
  closed.days[(today + 3) % 7].on = true;
  await prisma.campaign.update({ where: { id: campaign.id }, data: { autopilot: closed } });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.equal(resend.calls.length, 0);
  assert.match((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).lastError ?? "", /Fuera del horario/);

  await prisma.campaign.update({ where: { id: campaign.id }, data: { autopilot: allDayAutopilot() } });
  await processCampaign(campaign.id);
  const after = await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } });
  assert.equal(after.sentCount, 2);
  assert.equal(after.lastError, null);
});

test("la frase propia del pie sustituye a la habitual solo en su marca, y la baja sigue", async () => {
  await prisma.setting.upsert({ where: { key: "mail.reason.ERST" }, create: { key: "mail.reason.ERST", value: "You joined our <coaches> list." }, update: { value: "You joined our <coaches> list." } });
  try {
    const erst = await createCampaign(1);
    await prisma.sender.update({ where: { id: erst.sender.id }, data: { brand: "ERST" } });
    let resend = fakeResend();
    await buildQueue(erst.campaign.id);
    await processCampaign(erst.campaign.id);
    const html = resend.calls[0].emails[0].html;
    assert.ok(html.includes("You joined our &lt;coaches&gt; list."));
    assert.ok(!html.includes("You are receiving this email"));
    assert.ok(html.includes("Unsubscribe"));

    const eture = await createCampaign(1);
    resend = fakeResend();
    await buildQueue(eture.campaign.id);
    await processCampaign(eture.campaign.id);
    assert.ok(resend.calls[0].emails[0].html.includes("You are receiving this email"));
  } finally {
    await prisma.setting.delete({ where: { key: "mail.reason.ERST" } });
  }
});

test("los envíos salen al azar, sin repetir ni saltarse a nadie entre pasadas", async () => {
  const { campaign, contacts } = await createCampaign(150, { sendRatePerHour: 60 });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  const first = resend.delivered();
  assert.ok(first.length > 0 && first.length < 150);
  assert.notDeepEqual(first, contacts.slice(0, first.length).map((contact) => contact.email));

  // Rehacer la cola a mitad no reordena ni duplica.
  await buildQueue(campaign.id);
  await prisma.campaign.update({ where: { id: campaign.id }, data: { sendRatePerHour: 20_000 } });
  await processCampaign(campaign.id);
  assert.equal(resend.delivered().length, 150);
  assert.deepEqual(new Set(resend.delivered()), new Set(contacts.map((contact) => contact.email)));
});

const byDay = (extra: Record<string, unknown>) => ({
  autopilot: { timezone: "America/New_York", days: Array.from({ length: 7 }, () => ({ on: true, from: 0, to: 24 })), maxPerDay: 100, ...extra },
});
const bounceOf = async (campaignId: string, count: number, type: "email.bounced" | "email.complained" = "email.bounced") => {
  const rows = await prisma.recipient.findMany({
    where: { campaignId, status: "SENT", bouncedAt: null, complainedAt: null }, include: { contact: true }, take: count,
  });
  for (const { id, contact } of rows) {
    await handleResendEvent({ type, data: { to: [contact.email], tags: { recipient: id }, bounce: { type: "Permanent" } } } as never);
  }
};

test("lotes pequeños: 100 al día como mucho y para sola con más del 3 % de rebotes", async () => {
  const { campaign } = await createCampaign(250, byDay({ strictStop: true }));
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  await processCampaign(campaign.id);
  assert.equal(resend.delivered().length, 100);

  // Al día siguiente, con 3 de 100 (justo el 3 %) seguiría; con 4, no. El freno de la cuenta no salta hasta 5.
  await prisma.recipient.updateMany({ where: { campaignId: campaign.id, status: "SENT" }, data: { sentAt: new Date(Date.now() - 26 * 3_600_000) } });
  await bounceOf(campaign.id, 3);
  assert.equal((await getCampaignSafety(await campaignOf(campaign.id))).tripped, false);
  await bounceOf(campaign.id, 1);
  await processCampaign(campaign.id);
  const stopped = await campaignOf(campaign.id);
  assert.equal(stopped.status, "PAUSED");
  assert.match(stopped.lastError ?? "", /rebotado 4 de los 100/);

  // Pausada, el proceso automático no la vuelve a poner en marcha.
  await runQueue();
  assert.equal(resend.delivered().length, 100);

  await acknowledgeSafety(stopped);
  assert.equal((await getCampaignSafety(await campaignOf(campaign.id))).tripped, false);
});

test("lotes pequeños: una sola queja la para, y sin la opción no", async () => {
  for (const strictStop of [true, false]) {
    await reset();
    const { campaign } = await createCampaign(150, byDay({ strictStop }));
    fakeResend();
    await buildQueue(campaign.id);
    await processCampaign(campaign.id);
    await bounceOf(campaign.id, 1, "email.complained");
    assert.equal((await getCampaignSafety(await campaignOf(campaign.id))).tripped, strictStop);
    await processCampaign(campaign.id);
    assert.equal((await campaignOf(campaign.id)).status, strictStop ? "PAUSED" : "SENDING");
  }
});

/** Kickbox de mentira delante del Resend de mentira. Devuelve las direcciones consultadas. */
function fakeKickbox(answer: (email: string) => Response) {
  const asked: string[] = [];
  const resend = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    if (target.hostname !== "api.kickbox.com") return resend(url, init);
    const email = target.searchParams.get("email")!;
    asked.push(email);
    return answer(email);
  }) as typeof fetch;
  return asked;
}

test("comprobar buzones: fuera los que no existen y los dudosos, sin pagar dos veces", async () => {
  await setMailboxKey("kickbox", "clave");
  const { campaign, contacts, list } = await createCampaign(12, byDay({ checkMailbox: true, maxPerDay: 5 }));
  const [missing, risky, unknown] = contacts.map(({ email }) => email);
  const resend = fakeResend();
  const asked = fakeKickbox((email) =>
    json(200, {
      success: true,
      result: email === missing ? "undeliverable" : email === risky ? "risky" : email === unknown ? "unknown" : "deliverable",
      reason: email === missing ? "rejected_email" : "accepted_email",
    }),
  );
  await buildQueue(campaign.id);
  // Los tres apartados, los primeros de la cola.
  await prisma.recipient.updateMany({ where: { campaignId: campaign.id, contact: { email: { in: [missing, risky, unknown] } } }, data: { sendOrder: -1 } });
  await processCampaign(campaign.id);

  // Se envían los 5 del día y sólo se paga por los que hacían falta.
  assert.equal(resend.delivered().length, 5);
  assert.equal(asked.length, 8);
  assert.ok(![missing, risky, unknown].some((email) => resend.delivered().includes(email)));
  assert.deepEqual(await statuses(campaign.id), { PENDING: 4, SENT: 5, SKIPPED: 3 });
  const gone = await prisma.contact.findUniqueOrThrow({ where: { email: missing } });
  assert.deepEqual([gone.mailboxResult, gone.verification, gone.verificationReason], ["MISSING", "INVALID", "El buzón no existe"]);

  await prisma.campaign.update({ where: { id: campaign.id }, data: { autopilot: byDay({ checkMailbox: true }).autopilot as never } });
  await processCampaign(campaign.id);
  assert.equal(resend.delivered().length, 9);
  assert.equal(new Set(asked).size, asked.length);
  assert.equal(asked.length, 12);
  assert.equal((await campaignOf(campaign.id)).status, "SENT");
  assert.ok(list.id);
});

test("comprobar buzones: si Kickbox falla no sale nada sin comprobar", async () => {
  const cases: [string | null, () => Response, string, RegExp][] = [
    [null, () => json(200, {}), "PAUSED", /Falta la clave/],
    ["clave", () => json(403, { message: "Insufficient balance" }), "PAUSED", /créditos \(Insufficient balance\)/],
    ["clave", () => json(500, {}), "SENDING", /lo vuelve a intentar solo/],
    ["clave", () => json(200, { success: true, result: "otra cosa" }), "PAUSED", /no se entiende/],
  ];
  for (const [key, answer, status, message] of cases) {
    await reset();
    await setMailboxKey("kickbox", key);
    const { campaign } = await createCampaign(4, byDay({ checkMailbox: true }));
    const resend = fakeResend();
    fakeKickbox(answer);
    await buildQueue(campaign.id);
    await processCampaign(campaign.id);
    const after = await campaignOf(campaign.id);
    assert.equal(resend.delivered().length, 0);
    assert.equal(after.status, status);
    assert.match(after.lastError ?? "", message);
  }
});

test("dos servicios de buzones: se usa el elegido y se pueden comparar", async () => {
  await setMailboxKey("kickbox", "clave-k");
  await setMailboxKey("debounce", "clave-d");
  assert.equal((await getMailboxService())?.service, "kickbox", "sin elegir, el primero conectado");
  await setMailboxService("debounce");
  const { contacts, list } = await createCampaign(6);
  const [gone, acceptAll, differ] = contacts.map(({ email }) => email);

  const asked: Record<string, string[]> = { "api.kickbox.com": [], "api.debounce.io": [] };
  const keys = new Set<string>();
  globalThis.fetch = (async (url: string | URL | Request) => {
    const target = new URL(String(url));
    const email = target.searchParams.get("email")!;
    asked[target.hostname].push(email);
    if (target.hostname === "api.debounce.io") {
      keys.add(target.searchParams.get("api")!);
      const code = email === gone ? "6" : email === acceptAll ? "4" : "5";
      const result = email === gone ? "Invalid" : email === acceptAll ? "Risky" : "Safe to Send";
      return json(200, { debounce: { email, code, result, reason: "x" }, success: "1", balance: "90" });
    }
    return json(200, { success: true, result: email === gone || email === differ ? "undeliverable" : "deliverable", reason: "rejected_email" });
  }) as typeof fetch;

  assert.equal(await checkListMailboxes(list.id, 3), 3);
  assert.equal(asked["api.kickbox.com"].length, 0, "solo pregunta al elegido");
  assert.deepEqual([...keys], ["clave-d"]);
  const saved = await prisma.contact.findMany({ where: { mailboxResult: { not: null } } });
  assert.ok(saved.every((contact) => contact.mailboxService === "debounce"));

  const comparison = await compareMailboxServices(contacts.map((contact) => ({ email: contact.email, contactId: contact.id })));
  assert.deepEqual(comparison.services.map((service) => [service.id, service.exists, service.missing, service.doubtful]), [
    ["kickbox", 4, 2, 0],
    ["debounce", 4, 1, 1],
  ]);
  assert.equal(comparison.agree, 4);
  const after = await prisma.contact.findMany({ where: { id: { in: contacts.map(({ id }) => id) } } });
  const of = (email: string) => after.find((contact) => contact.email === email)!;
  assert.equal(of(gone).mailboxResult, "MISSING");
  assert.equal(of(acceptAll).mailboxResult, "DOUBTFUL");
  assert.match(of(acceptAll).verificationReason ?? "", /acepta cualquier dirección/);
  assert.equal(of(differ).mailboxResult, "EXISTS", "de la comparación se guarda lo que dice el servicio en uso");

  // Sin el elegido, vuelve al que quede conectado.
  await setMailboxKey("debounce", null);
  assert.equal((await getMailboxService())?.service, "kickbox");
});

test("comprobar una lista entera: sólo quien puede recibir, por tandas y sin repetir al enviar", async () => {
  await setMailboxKey("kickbox", "clave");
  const { campaign, contacts, list } = await createCampaign(40, byDay({ checkMailbox: true }));
  const resend = fakeResend();
  const missing = contacts[5].email;
  const asked = fakeKickbox((email) => json(200, { success: true, result: email === missing ? "undeliverable" : "deliverable", reason: "rejected_email" }));

  // Una baja general, una baja de la lista y un rebote no gastan crédito.
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { status: "UNSUBSCRIBED" } });
  await prisma.contact.update({ where: { id: contacts[1].id }, data: { status: "BOUNCED" } });
  await prisma.listMembership.updateMany({ where: { contactId: contacts[2].id }, data: { optedOutAt: new Date() } });
  assert.deepEqual(await listMailboxSummary(list.id), { exists: 0, missing: 0, doubtful: 0, unchecked: 37 });

  await checkListMailboxes(list.id);
  assert.equal(asked.length, 30);
  await checkListMailboxes(list.id);
  await checkListMailboxes(list.id);
  assert.equal(asked.length, 37);
  assert.deepEqual(await listMailboxSummary(list.id), { exists: 36, missing: 1, doubtful: 0, unchecked: 0 });

  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.equal(asked.length, 37);
  assert.equal(resend.delivered().length, 36);

  // Pasados 90 días hay que volver a comprobar.
  await prisma.contact.updateMany({ where: { id: contacts[9].id }, data: { mailboxCheckedAt: new Date(Date.now() - 91 * 24 * 3_600_000) } });
  assert.equal((await listMailboxSummary(list.id)).unchecked, 1);
});

test("comprobar sólo una parte de la lista y crear otra con los que existen", async () => {
  await setMailboxKey("kickbox", "clave");
  const { contacts, list } = await createCampaign(20);
  const { campaign: earlier } = await createCampaign(1);
  const asked = fakeKickbox((email) => json(200, { success: true, result: email === asked[0] ? "undeliverable" : "deliverable", reason: "rejected_email" }));

  assert.equal(await checkListMailboxes(list.id, 12), 12);
  assert.equal(new Set(asked).size, 12);
  assert.ok(asked.every((email) => contacts.some((contact) => contact.email === email)));
  assert.deepEqual(await listMailboxSummary(list.id), { exists: 11, missing: 1, doubtful: 0, unchecked: 8 });

  // De los 11, uno recibió otra campaña hace poco y otro dejó la lista.
  const [recent, left] = contacts.filter((contact) => asked.slice(1).includes(contact.email));
  await prisma.recipient.create({ data: { campaignId: earlier.id, contactId: recent.id, status: "SENT", sentAt: new Date() } });
  await prisma.listMembership.updateMany({ where: { contactId: left.id }, data: { optedOutAt: new Date() } });
  const created = await createListOfExisting(list.id, "Comprobados");
  assert.deepEqual([created.count, created.recent], [9, 1]);
  assert.deepEqual(await listMailboxSummary(created.id), { exists: 9, missing: 0, doubtful: 0, unchecked: 0 });
});

test("sin la casilla marcada tampoco se envía a un buzón dudoso o inexistente ya comprobado", async () => {
  const { campaign, contacts } = await createCampaign(3);
  await prisma.contact.update({ where: { id: contacts[0].id }, data: { mailboxResult: "DOUBTFUL", mailboxCheckedAt: new Date(), mailboxService: "emailable" } });
  await prisma.contact.update({ where: { id: contacts[1].id }, data: { mailboxResult: "MISSING", mailboxCheckedAt: new Date(), mailboxService: "emailable" } });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await processCampaign(campaign.id);
  assert.equal(resend.delivered().length, 1);
  const rows = await prisma.recipient.findMany({ where: { campaignId: campaign.id }, select: { contactId: true, status: true } });
  const statusOf = (id: string) => rows.find((row) => row.contactId === id)?.status;
  assert.equal(statusOf(contacts[0].id), "SKIPPED");
  assert.equal(statusOf(contacts[1].id), "SKIPPED");
  assert.equal(statusOf(contacts[2].id), "SENT");
});

test("una campaña pausada con fecha se reanuda sola al llegar; sin fecha o antes de tiempo, no", async () => {
  const { campaign } = await createCampaign(3);
  const resend = fakeResend();
  await buildQueue(campaign.id);
  await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "PAUSED", resumeAt: new Date(Date.now() + 3_600_000) } });
  await runQueue();
  assert.equal(resend.delivered().length, 0);
  await prisma.campaign.update({ where: { id: campaign.id }, data: { resumeAt: new Date(Date.now() - 1_000) } });
  await runQueue();
  assert.equal(resend.delivered().length, 3);
  assert.equal((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).resumeAt, null);
});

test("el ritmo por hora se reparte entre pasadas, no sale de golpe", async () => {
  const { campaign } = await createCampaign(100, { sendRatePerHour: 120 });
  const resend = fakeResend();
  await buildQueue(campaign.id);
  pacing.spread = true;
  const wait = pacing.wait;
  const waits: number[] = [];
  pacing.wait = async (ms) => void waits.push(ms);
  try {
    // 120 por hora son 10 cada cinco minutos, pero al pulsar «Reanudar» sólo hay unos segundos:
    // salen los que caben de uno en uno, con su espera, y el resto queda para la pasada siguiente.
    await processCampaign(campaign.id);
    assert.equal(resend.delivered().length, 2);
    assert.equal(resend.calls.length, 2);
    assert.deepEqual(waits, [5_000]);
    // Otra pasada seguida no añade nada.
    await processCampaign(campaign.id);
    assert.equal(resend.delivered().length, 2);
    // Seis minutos después vuelve a salir otra tanda, también de uno en uno.
    await prisma.recipient.updateMany({ where: { campaignId: campaign.id, status: "SENT" }, data: { sentAt: new Date(Date.now() - 6 * 60_000) } });
    await processCampaign(campaign.id);
    assert.equal(resend.delivered().length, 4);
    assert.equal(resend.calls.length, 4);
  } finally {
    pacing.spread = false;
    pacing.wait = wait;
  }
});

test("el CSV de Emailable etiqueta igual que el de Kickbox", async () => {
  const { contacts } = await createCampaign(2);
  const rows = parseKickboxResults(`Email,State,Reason\n${contacts[0].email},deliverable,accepted_email\n${contacts[1].email},undeliverable,rejected_email\n`)!;
  assert.deepEqual(rows.map((row) => row.service), ["emailable", "emailable"]);
  await applyKickboxResults(rows, true);
  const [first, second] = await Promise.all(contacts.map(({ id }) => prisma.contact.findUniqueOrThrow({ where: { id } })));
  assert.deepEqual(mailboxBadge(first.mailboxResult, first.mailboxService), { label: "Comprobado por Emailable", tone: "success" });
  assert.deepEqual(mailboxBadge(second.mailboxResult, second.mailboxService), { label: "Comprobado por Emailable: no existe", tone: "danger" });
  assert.match(second.verificationReason ?? "", /^Emailable: no existe/);
  assert.equal(mailboxBadge("EXISTS", "kickbox")?.label, "Comprobado por Kickbox");
  assert.equal(mailboxBadge(null, null), null);
});

test("Emailable: comprueba, repite cuando se lo piden y avisa de una clave mala", async () => {
  emailableTiming.retryMs = 0;
  await setMailboxKey("kickbox", "clave-k");
  await setMailboxKey("emailable", "live_clave");
  assert.equal((await getMailboxService())?.service, "emailable", "conectado y sin elegir otro, manda Emailable");
  const { contacts, list } = await createCampaign(4);
  const [gone, risky, slow] = contacts.map(({ email }) => email);
  let slowTries = 0;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    assert.equal(target.hostname, "api.emailable.com");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer live_clave");
    assert.equal(target.searchParams.get("api_key"), null, "la clave no viaja en la dirección");
    if (target.pathname === "/v1/account") return json(200, { owner_email: "x@example.com", available_credits: 250 });
    const email = target.searchParams.get("email")!;
    if (email === slow && (slowTries += 1) < 4) return json(249, { message: "Your request is taking longer than normal." });
    return json(200, email === gone ? { state: "undeliverable", reason: "rejected_email" } : email === risky ? { state: "risky", reason: "low_deliverability" } : { state: "deliverable", reason: "accepted_email" });
  }) as typeof fetch;

  assert.equal(await mailboxBalance({ service: "emailable", apiKey: "live_clave" }), 250);
  // La lenta se queda para la tanda siguiente sin parar a las demás.
  assert.equal(await checkListMailboxes(list.id, 10), 3);
  assert.equal(slowTries, 3);
  assert.equal((await listMailboxSummary(list.id)).unchecked, 1);
  slowTries = 5;
  assert.equal(await checkListMailboxes(list.id, 10), 1);
  const after = await prisma.contact.findMany({ where: { id: { in: contacts.map(({ id }) => id) } } });
  const of = (email: string) => after.find((contact) => contact.email === email)!;
  assert.ok(after.every((contact) => contact.mailboxService === "emailable"));
  assert.equal(of(gone).mailboxResult, "MISSING");
  assert.equal(of(risky).mailboxResult, "DOUBTFUL");
  assert.match(of(risky).verificationReason ?? "", /no se puede confirmar/);
  assert.equal(of(slow).mailboxResult, "EXISTS");

  globalThis.fetch = (async () => json(403, { message: "Invalid API key" })) as typeof fetch;
  await assert.rejects(mailboxBalance({ service: "emailable", apiKey: "mala" }), (error: unknown) => error instanceof MailboxServiceError && error.fatal && /Invalid API key/.test(error.message));
});

test("altas de la web: todas entran en su lista, con permiso sólo quien marcó la newsletter", async () => {
  process.env.WEB_LEADS_URL = "https://web.test/api/automation/leads";
  process.env.WEB_LEADS_KEY = "clave-web";
  const known = await prisma.contact.create({ data: { email: "known@example.com", firstName: "Ana", consentSource: "Evento", consentAt: new Date("2026-01-01") } });
  await prisma.suppression.create({ data: { email: "gone@example.com", status: "UNSUBSCRIBED" } });
  const lead = (id: number, email: string, newsletter: boolean, extra: Record<string, unknown> = {}) => ({
    id, form: "contact", formLabel: "Contacto", locale: "es", firstName: "Nombre", lastName: "Apellido", email, phone: "", newsletter, receivedAt: "2026-12-30T10:00:00.000Z", ...extra,
  });
  const pages: Record<string, unknown[]> = {
    "0": [lead(1, "News@Example.com ", true), lead(2, "plain@example.com", false), lead(3, "known@example.com", true, { firstName: "Otra", phone: "+34600" }), lead(4, "no es un correo", true), lead(5, "gone@example.com", true)],
    "5": [],
    "9": [lead(12, "plain@example.com", true, { formLabel: "Newsletter" })],
  };
  const asked: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer clave-web");
    asked.push(target.searchParams.get("after")!);
    return json(200, { leads: pages[target.searchParams.get("after")!] ?? [] });
  }) as typeof fetch;

  assert.deepEqual(await syncWebLeads(), { read: 5, created: 3, withConsent: 3 });
  assert.equal(await syncWebLeads(), null, "no vuelve a preguntar antes de un cuarto de hora");
  assert.deepEqual(asked, ["0"]);

  const list = await prisma.contactList.findUniqueOrThrow({ where: { name: WEB_LEADS_LIST_NAME }, include: { memberships: true } });
  assert.equal(list.memberships.length, 4);
  const of = (email: string) => prisma.contact.findUniqueOrThrow({ where: { email } });
  const news = await of("news@example.com");
  assert.equal(news.consentSource, "Web: casilla de newsletter (Contacto)");
  assert.equal(news.consentAt?.toISOString(), "2026-12-30T10:00:00.000Z");
  assert.equal(news.source, "api");
  const plain = await of("plain@example.com");
  assert.equal(plain.consentSource, null, "sin casilla no hay permiso");
  assert.equal(plain.consentAt, null);
  const same = await of("known@example.com");
  assert.equal(same.id, known.id);
  assert.equal(same.firstName, "Ana", "lo que ya se sabía no se pisa");
  assert.equal(same.phone, "+34600");
  assert.equal(same.consentSource, "Evento");
  assert.equal((await of("gone@example.com")).status, "UNSUBSCRIBED", "una baja borrada no vuelve como suscrita");

  // La siguiente lectura sigue desde el último envío y da el permiso a quien lo marca después.
  await prisma.setting.update({ where: { key: "web.leadsCursor" }, data: { value: "9" } });
  assert.deepEqual(await syncWebLeads(true), { read: 1, created: 0, withConsent: 1 });
  assert.equal((await of("plain@example.com")).consentSource, "Web: casilla de newsletter (Newsletter)");
  assert.equal((await getWebLeadsState()).error, null);

  // Un fallo queda apuntado y no mueve el punto de lectura.
  globalThis.fetch = (async () => json(401, {})) as typeof fetch;
  await assert.rejects(syncWebLeads(true), /rechazado la clave/);
  assert.match((await getWebLeadsState()).error ?? "", /rechazado la clave/);
  assert.equal((await prisma.setting.findUniqueOrThrow({ where: { key: "web.leadsCursor" } })).value, "12");
  delete process.env.WEB_LEADS_URL;
  delete process.env.WEB_LEADS_KEY;
});
