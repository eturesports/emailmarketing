import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import * as XLSX from "xlsx";
import { createCampaign, fakeResend, prisma, reset } from "./helpers";
import { Prisma } from "@prisma/client";
import { guessMapping, parseSpreadsheet } from "../src/lib/spreadsheet";

import { runImport, buildSampleCsv } from "../src/lib/import";
import { clearSheetPeople, ensureSheetList, saveSheetPeople, sheetDataFor, sheetHeaders, sheetPeople } from "../src/lib/sheet-source";
import { contactWhere, viewWhere } from "../src/lib/contact-filter";
import { parseContactKind } from "../src/lib/contact-kind";
import { buildQueue, processCampaign } from "../src/lib/sender";
import { buildMergeContext, renderTemplate } from "../src/lib/merge";
import { deleteContacts } from "../src/lib/suppression";
import { addToList, LIST_OPTED_OUT, listMemberWhere, listUnsubscribed, rejoinList, removeMemberships, setContactLists } from "../src/lib/list-membership";
import { classifyEmail } from "../src/lib/email-kind";
import { createListFromGroup, splitList } from "../src/lib/list-split";
import { syncCompanies } from "../src/lib/company";
import { listChoiceFor, resubscribeByToken, resubscribeToLists, unsubscribeByToken, unsubscribeFromLists } from "../src/lib/unsubscribe";

beforeEach(reset);
after(() => prisma.$disconnect());

test("Excel: una fecha de celda se lee por su valor, no por su formato", () => {
  const sheet = XLSX.utils.aoa_to_sheet([["Email", "Fecha del permiso", "Edad"]]);
  XLSX.utils.sheet_add_aoa(sheet, [["a@x.test", { t: "n", v: 46085, z: "m/d/yy" }, 46085]], { origin: "A2" });
  const book = XLSX.utils.book_new(sheet, "Hoja");
  const { rows, headers } = parseSpreadsheet(XLSX.write(book, { type: "array", bookType: "xlsx" }), "a.xlsx", "");
  assert.equal(rows[0]["Fecha del permiso"], "2026-03-04");
  assert.equal(rows[0]["Edad"], "46085");
  assert.equal(guessMapping(headers)["Fecha del permiso"], "consentAt");
});

test("el CSV de ejemplo se reconoce entero", () => {
  const { headers } = parseSpreadsheet(new TextEncoder().encode(buildSampleCsv()).buffer as ArrayBuffer, "a.csv", "text/csv");
  const targets = Object.values(guessMapping(headers));
  assert.ok(targets.includes("consentSource") && targets.includes("consentAt"));
});

test("permisos, bajas y tandas", async () => {
  const { user } = await createCampaign(0);
  await prisma.contact.create({ data: { email: "baja@x.test", status: "UNSUBSCRIBED" } });
  await prisma.contact.create({
    data: { email: "antiguo@x.test", consentSource: "Evento", consentAt: new Date("2026-02-02") },
  });
  const base = {
    mapping: { e: "email", o: "consentSource", f: "consentAt" },
    listIds: [],
    updateExisting: true,
    verify: false,
    userId: user.id,
    filename: "a.csv",
    dateOrder: "MDY" as const,
  };
  const first = await runImport({
    ...base,
    rows: [
      { e: "bien@x.test", o: "Web", f: "03/04/2026" },
      { e: "mal@x.test", o: "Web", f: "25/04/2026" },
      { e: "sin@x.test", o: "", f: "" },
      { e: "antiguo@x.test", o: "Web", f: "" },
      { e: "baja@x.test", o: "Web", f: "2026-01-01" },
      { e: "roto", o: "", f: "" },
    ],
  });
  assert.equal(first.withoutConsent, 2);
  const get = (email: string) => prisma.contact.findUniqueOrThrow({ where: { email } });
  assert.equal((await get("bien@x.test")).consentAt?.toISOString().slice(0, 10), "2026-03-04");
  assert.equal((await get("mal@x.test")).consentAt, null);
  assert.equal((await get("antiguo@x.test")).consentSource, "Evento");
  assert.equal((await get("baja@x.test")).status, "UNSUBSCRIBED");

  const second = await runImport({
    ...base,
    jobId: first.jobId,
    rowOffset: 6,
    consentSource: "Showcase",
    rows: [{ e: "otro@x.test", o: "", f: "2026-01-01" }, { e: "roto2", o: "", f: "" }],
  });
  assert.equal(second.errors[0].row, 9);
  assert.equal((await get("otro@x.test")).consentSource, "Showcase");
  const job = await prisma.importJob.findUniqueOrThrow({ where: { id: first.jobId } });
  assert.deepEqual([job.totalRows, job.imported, job.invalid], [8, 4, 2]);
});

test("volver a suscribirse deshace una baja, no una queja", async () => {
  const contact = await prisma.contact.create({ data: { email: "q@x.test", status: "COMPLAINED" } });
  await unsubscribeByToken(contact.unsubscribeToken);
  assert.equal((await resubscribeByToken(contact.unsubscribeToken)).ok, false);
});

test("borrar y reimportar no resucita a quien se dio de baja", async () => {
  const { user } = await createCampaign(0);
  const gone = await prisma.contact.create({ data: { email: "ido@x.test", status: "COMPLAINED" } });
  const back = await prisma.contact.create({ data: { email: "vuelve@x.test" } });
  await deleteContacts([gone.id, back.id]);
  await prisma.contact.create({ data: { email: "activo@x.test" } });

  await runImport({
    rows: [
      { e: "ido@x.test", s: "SUBSCRIBED" },
      { e: "vuelve@x.test", s: "SUBSCRIBED" },
      { e: "otro@x.test", s: "Unsubscribed" },
      { e: "activo@x.test", s: "BOUNCED" },
    ],
    mapping: { e: "email", s: "custom:estado" },
    listIds: [],
    updateExisting: true,
    verify: false,
    userId: user.id,
    filename: "a.csv",
    dateOrder: "DMY",
  });
  const rows = await prisma.contact.findMany({ orderBy: { email: "asc" }, select: { email: true, status: true } });
  assert.deepEqual(rows.map((row) => row.status), ["BOUNCED", "COMPLAINED", "UNSUBSCRIBED", "SUBSCRIBED"]);
});

test("empresas: la ficha se crea sola, sin duplicar por mayúsculas, y se desenlaza al vaciar", async () => {
  const [a, b, c] = await Promise.all(
    [
      { email: "a@x.test", company: "Example College" },
      { email: "b@x.test", company: " example college " },
      { email: "c@x.test", company: null },
    ].map((data) => prisma.contact.create({ data })),
  );

  await syncCompanies();
  await syncCompanies();

  const companies = await prisma.company.findMany();
  assert.equal(companies.length, 1);
  const linked = async (id: string) => (await prisma.contact.findUniqueOrThrow({ where: { id } })).companyId;
  assert.equal(await linked(a.id), companies[0].id);
  assert.equal(await linked(b.id), companies[0].id);
  assert.equal(await linked(c.id), null);

  // Cambiar de empresa a un contacto sólo mira a ese contacto.
  await prisma.contact.update({ where: { id: a.id }, data: { company: "Otro Club" } });
  await prisma.contact.update({ where: { id: b.id }, data: { company: "" } });
  await syncCompanies([a.id]);
  assert.equal(await prisma.company.count(), 2);
  assert.notEqual(await linked(a.id), companies[0].id);
  assert.equal(await linked(b.id), companies[0].id);
  await syncCompanies([b.id]);
  assert.equal(await linked(b.id), null);
});

test("contactos: condiciones a medida y orden", async () => {
  const { contactWhere, contactOrderBy } = await import("../src/lib/contact-filter");
  const { parseConditions, parseSort, cleanViewQuery } = await import("../src/lib/contact-view");
  await prisma.contact.createMany({
    data: [
      { email: "a@x.test", firstName: "Ana", country: "Spain", company: "Zeta", createdAt: new Date("2026-01-10") },
      { email: "b@x.test", firstName: "Bob", country: "United States", company: "Alfa", createdAt: new Date("2026-06-10") },
      { email: "c@x.test", firstName: "Cleo", country: null, company: "", createdAt: new Date("2026-09-10") },
    ],
  });
  const emails = async (f: string[], sort: ReturnType<typeof parseSort> = null) =>
    (await prisma.contact.findMany({ where: contactWhere({ f }), orderBy: contactOrderBy(sort) })).map((c) => c.email);

  assert.deepEqual(await emails(["pais:contiene:states"]), ["b@x.test"]);
  assert.deepEqual(await emails(["pais:vacio:"]), ["c@x.test"]);
  assert.deepEqual(await emails(["empresa:no_vacio:", "alta:despues:2026-03-01"]), ["b@x.test"]);
  assert.deepEqual(await emails(["pais:no_contiene:spain"]), ["c@x.test", "b@x.test"]);
  // Lo que no se entiende se ignora, no rompe la tabla.
  assert.deepEqual(parseConditions(["inventado:es:1", "alta:antes:ayer", "pais:contiene:"]), []);
  assert.deepEqual(await emails([], parseSort("empresa", "asc")), ["c@x.test", "b@x.test", "a@x.test"]);
  assert.deepEqual(await emails([], parseSort("pais", "desc")), ["b@x.test", "a@x.test", "c@x.test"]);
  assert.equal(parseSort("password", "asc"), null);
  assert.equal(cleanViewQuery("page=2&sort=pais&dir=desc&f=pais:es:Spain&f=x:y:z"), "sort=pais&dir=desc&f=pais%3Aes%3ASpain");
});

test("segmentos: una campaña envía a quien cumple la vista, sólo con permiso y sin repetir", async () => {
  const { buildQueue } = await import("../src/lib/sender");
  const { campaign } = await createCampaign(2);
  const permiso = { consentSource: "Formulario", consentAt: new Date("2026-01-01") };
  await prisma.contact.createMany({
    data: [
      { email: "es1@x.test", country: "Spain", ...permiso },
      { email: "es2@x.test", country: "Spain", ...permiso },
      { email: "sin-permiso@x.test", country: "Spain" },
      { email: "baja@x.test", country: "Spain", status: "UNSUBSCRIBED", ...permiso },
      { email: "us@x.test", country: "United States", ...permiso },
    ],
  });
  const view = await prisma.savedView.create({ data: { name: "España", query: "f=pais%3Aes%3ASpain&cols=pais" } });
  await prisma.campaignView.create({ data: { campaignId: campaign.id, viewId: view.id } });

  const queued = async () =>
    (await prisma.recipient.findMany({ where: { campaignId: campaign.id }, include: { contact: true } }))
      .map((entry) => entry.contact.email)
      .filter((email) => !email.startsWith("c"))
      .sort();

  const first = await buildQueue(campaign.id);
  assert.deepEqual(await queued(), ["es1@x.test", "es2@x.test"]);
  assert.equal(first.total, 4); // los 2 de la lista y los 2 de la vista
  assert.equal(first.skippedNoConsent, 1);
  assert.equal(first.skippedUnsubscribed, 1);

  // Quien ya está en la lista y además cumple la vista recibe uno solo.
  const inList = await prisma.contact.findFirstOrThrow({ where: { email: { startsWith: "c0-" } } });
  await prisma.contact.update({ where: { id: inList.id }, data: { country: "Spain" } });
  assert.equal((await buildQueue(campaign.id)).total, 4);

  // Sin la vista, sus contactos salen de la cola; sin lista ni vista no queda nadie.
  await prisma.campaignView.deleteMany({ where: { campaignId: campaign.id } });
  assert.deepEqual([await buildQueue(campaign.id).then((r) => r.total), await queued()], [2, []]);
  await prisma.campaignList.deleteMany({ where: { campaignId: campaign.id } });
  assert.equal((await buildQueue(campaign.id)).total, 0);
});

test("resultados: actividad, correos y eventos salen de lo que pasó de verdad", async () => {
  const { dailyStats, topLinks, topContacts, topCampaigns } = await import("../src/lib/analytics");
  const { activityWhere, emailWhere, describeEvent } = await import("../src/lib/mail-log");
  const { campaign } = await createCampaign(4);
  const contacts = await prisma.contact.findMany({ orderBy: { email: "asc" } });
  const sentAt = new Date(Date.now() - 3_600_000);
  const rows = [
    { openCount: 2, clickCount: 1, firstOpenedAt: sentAt, lastOpenedAt: sentAt, firstClickedAt: sentAt },
    { openCount: 1, firstOpenedAt: sentAt, lastOpenedAt: sentAt },
    { bouncedAt: sentAt },
    { status: "PENDING", sentAt: null },
  ];
  await prisma.recipient.createMany({
    data: rows.map((row, index) => ({ campaignId: campaign.id, contactId: contacts[index].id, status: "SENT", sentAt, ...row })),
  });
  await prisma.event.create({ data: { type: "CLICK", campaignId: campaign.id, contactId: contacts[0].id, url: "https://eturesports.com/showcase" } });

  const since = new Date(Date.now() - 7 * 86_400_000);
  const days = await dailyStats({ since });
  const today = days[days.length - 1];
  assert.deepEqual([days.length, today.sent, today.opened, today.clicked, today.bounced], [8, 3, 2, 1, 1]);
  assert.deepEqual(await topLinks(since), [{ url: "https://eturesports.com/showcase", clicks: 1 }]);
  assert.deepEqual((await topContacts(since)).map((row) => [row.email, row.interactions]), [[contacts[0].email, 3], [contacts[1].email, 1]]);
  assert.equal(Math.round((await topCampaigns(since))[0].openRate), 67);

  const count = (where: object) => prisma.recipient.count({ where });
  assert.deepEqual(
    await Promise.all([count(activityWhere("todo")), count(activityWhere("clics")), count(activityWhere("bajas"))]),
    [2, 1, 0],
  );
  assert.deepEqual(
    await Promise.all([count(emailWhere("todos")), count(emailWhere("rebotados")), count(emailWhere("cola")), count(emailWhere("todos", contacts[1].email.slice(0, 6).toUpperCase()))]),
    [4, 1, 1, 1],
  );
  assert.equal(describeEvent({ type: "OPEN", url: null, meta: null }, "a@b.c"), "a@b.c ha abierto un correo");
});

test("seguimiento: en modo flexible un filtro de correo no cuenta como apertura", async () => {
  const settings = await import("../src/lib/settings");
  const { GET } = await import("../src/app/api/track/o/[id]/route");
  const { NextRequest } = await import("next/server");
  const { campaign } = await createCampaign(1);
  const contact = await prisma.contact.findFirstOrThrow();
  const recipient = await prisma.recipient.create({
    data: { campaignId: campaign.id, contactId: contact.id, status: "SENT", sentAt: new Date(Date.now() - 600_000) },
  });
  const open = (userAgent: string) =>
    GET(new NextRequest(`http://localhost/api/track/o/${recipient.trackingId}.gif`, { headers: { "user-agent": userAgent } }), {
      params: Promise.resolve({ id: `${recipient.trackingId}.gif` }),
    });
  const opens = async () => (await prisma.recipient.findUniqueOrThrow({ where: { id: recipient.id } })).openCount;

  assert.equal((await open("Barracuda Link Scanner")).headers.get("content-type"), "image/gif", "el píxel se sirve siempre");
  assert.equal(await opens(), 0);
  await open("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15");
  assert.equal(await opens(), 1);
  await settings.setTrackingMode("all");
  await open("Barracuda Link Scanner");
  assert.equal(await opens(), 2);
});

test("seguimiento: quien abre en Gmail y pulsa al minuto de enviarse cuenta, el filtro no", async () => {
  const openRoute = await import("../src/app/api/track/o/[id]/route");
  const clickRoute = await import("../src/app/api/track/c/[id]/route");
  const { clickUrl, openPixelUrl } = await import("../src/lib/tracking");
  const { NextRequest } = await import("next/server");
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
  const gmail = "Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)";
  const { campaign } = await createCampaign(1);
  const contact = await prisma.contact.findFirstOrThrow();
  const { id, trackingId } = await prisma.recipient.create({
    data: { campaignId: campaign.id, contactId: contact.id, status: "SENT", sentAt: new Date(Date.now() - 60_000) },
  });
  const params = { params: Promise.resolve({ id: trackingId }) };
  const request = (url: string, userAgent: string) => new NextRequest(url, { headers: { "user-agent": userAgent } });
  const click = () => clickRoute.GET(request(clickUrl(trackingId, "https://zoom.us/x"), chrome), params);
  const counts = async () => {
    const [row, total] = await Promise.all([
      prisma.recipient.findUniqueOrThrow({ where: { id } }),
      prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } }),
    ]);
    return [row.openCount, row.clickCount, total.openCount, total.clickCount];
  };

  assert.equal((await click()).headers.get("location"), "https://zoom.us/x", "se llega al destino aunque no cuente");
  assert.deepEqual(await counts(), [0, 0, 0, 0], "sin apertura previa, un clic inmediato es del filtro");
  await openRoute.GET(request(openPixelUrl(trackingId), gmail), params);
  assert.deepEqual(await counts(), [1, 0, 1, 0]);
  await click();
  assert.deepEqual(await counts(), [1, 1, 1, 1]);
});

test("bloqueados: una dirección añadida a mano da de baja al contacto y no se repite", async () => {
  const { dedupeEmails } = await import("../src/lib/email-tools");
  const { suppressionFor } = await import("../src/lib/suppression");
  await prisma.contact.create({ data: { email: "fuera@x.test" } });
  const { unique } = dedupeEmails("Fuera@x.test, fuera@x.test, nueva@x.test");
  await prisma.suppression.createMany({ data: unique.map((email) => ({ email, status: "UNSUBSCRIBED" })), skipDuplicates: true });
  assert.equal(await suppressionFor("nueva@x.test"), "UNSUBSCRIBED");
  assert.equal(await prisma.suppression.count(), 2);
});

test("piloto automático: fuera de horario la campaña espera, y el tope diario la frena", async () => {
  const { sendWindow, allowanceForThisPass } = await import("../src/lib/campaign-core");
  const { defaultAutopilot } = await import("../src/lib/autopilot");
  const { campaign } = await createCampaign(5);
  const always = { ...defaultAutopilot(), days: defaultAutopilot().days.map(() => ({ on: true, from: 0, to: 24 })) };
  const set = (autopilot: object | null, businessHoursOnly = false) =>
    prisma.campaign.update({ where: { id: campaign.id }, data: { autopilot: autopilot ?? Prisma.DbNull, businessHoursOnly } });

  assert.deepEqual(await sendWindow(await set(null)), { open: true });
  assert.deepEqual(await sendWindow(await set(always, true)), { open: true }, "el piloto manda sobre el horario fijo");

  // Un horario que nunca coincide con ahora: sólo el día de la semana que no es hoy (en Nueva York).
  const today = (new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" })).getDay() + 6) % 7;
  const closed = { ...always, days: always.days.map((day, index) => ({ ...day, on: index === (today + 3) % 7 })) };
  const waiting = await sendWindow(await set(closed));
  assert.equal(waiting.open, false);
  assert.match(waiting.open ? "" : waiting.message, /^Fuera del horario de la campaña\. Sigue el /);

  const capped = await set({ ...always, maxPerDay: 2 });
  assert.equal(await allowanceForThisPass(capped, 50), 2);
  const contacts = await prisma.contact.findMany({ take: 2 });
  await prisma.recipient.createMany({ data: contacts.map((contact) => ({ campaignId: campaign.id, contactId: contact.id, status: "SENT", sentAt: new Date() })) });
  assert.equal(await allowanceForThisPass(capped, 50), 0);
  const full = await sendWindow(capped);
  assert.match(full.open ? "" : full.message, /^Tope de 2 correos al día de la campaña alcanzado/);
});

test("hoja enlazada: se envía con los datos de la hoja sin tocar la agenda", async () => {
  const { campaign } = await createCampaign(0);
  await prisma.contact.create({
    data: { email: "ya@x.test", firstName: "Agenda", consentSource: "Evento", consentAt: new Date("2026-02-02") },
  });
  await prisma.suppression.create({ data: { email: "baja@x.test", status: "UNSUBSCRIBED" } });

  const found = sheetHeaders([[], ["Email", "First Name", "Team", "Team"], ["ya@x.test", "Hoja", "Rojo", "x"]]);
  assert.deepEqual(found, { headerRow: 1, headers: ["Email", "First Name", "Team", "Team (4)"] });

  const source = {
    headerRow: 1,
    headers: found!.headers,
    mapping: { Email: "email", "First Name": "firstName", Team: "custom:Team", "Team (4)": "ignore" },
    consentDate: "2026-05-01",
    dateOrder: "DMY" as const,
  };
  const { people, invalid } = sheetPeople(
    [[], ["Email", "First Name", "Team"], ["YA@x.test", "Hoja", "Rojo"], ["nueva@x.test", "Ana", "Azul"], ["mal", "x"], ["baja@x.test"], ["nueva@x.test", "Otra"], []],
    0,
    source,
  );
  assert.equal(invalid, 1);
  assert.deepEqual(people.map((person) => person.email), ["ya@x.test", "nueva@x.test", "baja@x.test"]);
  assert.deepEqual(people[1].data, { firstName: "Ana", Team: "Azul" });

  const listId = await ensureSheetList(campaign.id);
  const saved = await saveSheetPeople(campaign.id, listId, people, "Formulario");
  assert.deepEqual(saved, { people: 3, created: 2, withoutConsent: 0 });

  // La ficha de quien ya estaba no cambia; los nuevos nacen sin datos y fuera de la agenda.
  const contacts = await prisma.contact.findMany({ orderBy: { email: "asc" } });
  assert.deepEqual(
    contacts.map((contact) => [contact.email, contact.firstName, contact.source, contact.status, contact.consentSource]),
    [
      ["baja@x.test", null, "sheet", "UNSUBSCRIBED", "Formulario"],
      ["nueva@x.test", null, "sheet", "SUBSCRIBED", "Formulario"],
      ["ya@x.test", "Agenda", "manual", "SUBSCRIBED", "Evento"],
    ],
  );
  assert.equal(await prisma.contact.count({ where: contactWhere({}) }), 1);

  // La cola deja fuera la baja, y el correo sale con los datos de la hoja.
  const queue = await buildQueue(campaign.id);
  assert.equal(queue.total, 2);
  const data = await sheetDataFor(campaign.id, ["ya@x.test"]);
  const context = buildMergeContext(contacts[2], data.get("ya@x.test"));
  assert.equal(renderTemplate("Hola {{firstName}} del {{Team}}", context), "Hola Hoja del Rojo");

  const resend = fakeResend();
  await processCampaign(campaign.id);
  const subjects = Object.fromEntries(resend.calls.flatMap((call) => call.emails).map((email) => [email.to[0], email.subject]));
  assert.deepEqual(subjects, { "ya@x.test": "Hi Hoja", "nueva@x.test": "Hi Ana" });

  // Volver a guardar no duplica; vaciar deja la lista sin nadie.
  await saveSheetPeople(campaign.id, listId, people, "Formulario");
  assert.equal(await prisma.sheetRow.count(), 3);
  await clearSheetPeople(campaign.id);
  assert.equal(await prisma.listMembership.count({ where: { listId } }), 0);

  // Importar de verdad a alguien que venía de una hoja lo pasa a la agenda.
  await runImport({
    rows: [{ e: "nueva@x.test" }],
    mapping: { e: "email" },
    listIds: [],
    updateExisting: false,
    consentSource: "Formulario",
    filename: "a.csv",
    userId: null,
  } as never);
  assert.equal(await prisma.contact.count({ where: contactWhere({}) }), 2);
});

test("tipo de contacto: coach con su universidad y su rol, player y parent", async () => {
  const { user } = await createCampaign(0);
  const mapping = guessMapping(["Email", "University", "Role", "Tipo", "Team", "League"]);
  assert.deepEqual(mapping, { Email: "email", University: "company", Role: "jobTitle", Tipo: "kind", Team: "team", League: "league" });
  assert.deepEqual(guessMapping(["Liga", "Equipo", "Teléfono", "Nombre", "Apellido"]), {
    Liga: "league", Equipo: "team", Teléfono: "phone", Nombre: "firstName", Apellido: "lastName",
  });
  assert.equal(parseContactKind("Head Coach"), "COACH");
  assert.equal(parseContactKind("Madre"), "PARENT");
  assert.equal(parseContactKind("lo que sea"), null);

  await prisma.contact.create({ data: { email: "ya@x.test", kind: "PLAYER" } });
  const base = { mapping, listIds: [], consentSource: "Web", dateOrder: "DMY" as const, userId: user.id, filename: "a.csv", verify: false };
  await runImport({
    ...base,
    kind: "COACH",
    updateExisting: false,
    rows: [
      { Email: "c1@x.test", University: "Texas Tech", Role: "Assistant Coach", Tipo: "", Team: "Women's Soccer", League: "NCAA D1" },
      { Email: "p1@x.test", University: "", Role: "", Tipo: "Parent" },
      { Email: "ya@x.test", University: "", Role: "", Tipo: "" },
    ],
  });
  const all = await prisma.contact.findMany({ orderBy: { email: "asc" }, select: { email: true, kind: true, company: true, jobTitle: true } });
  assert.deepEqual(all, [
    { email: "c1@x.test", kind: "COACH", company: "Texas Tech", jobTitle: "Assistant Coach" },
    { email: "p1@x.test", kind: "PARENT", company: null, jobTitle: null },
    // Sin actualizar a quien ya estaba, su tipo no se pisa.
    { email: "ya@x.test", kind: "PLAYER", company: null, jobTitle: null },
  ]);
  assert.equal(await prisma.contact.count({ where: contactWhere({ kind: "COACH" }) }), 1);
  assert.equal(await prisma.company.count({ where: { name: "Texas Tech" } }), 1);
  const coach = await prisma.contact.findUniqueOrThrow({ where: { email: "c1@x.test" } });
  assert.deepEqual([coach.team, coach.league], ["Women's Soccer", "NCAA D1"]);
  assert.equal(renderTemplate("{{team}} ({{league}})", buildMergeContext(coach)), "Women's Soccer (NCAA D1)");
});

test("baja de una lista: deja de recibir por ella, no por las demás, y se puede deshacer", async () => {
  const { campaign, list } = await createCampaign(2);
  const [first, second] = await prisma.contact.findMany({ where: { memberships: { some: { listId: list.id } } }, orderBy: { email: "asc" } });

  assert.equal((await listChoiceFor(first.id, campaign.id)).active.length, 1);
  assert.equal((await listChoiceFor(first.id, null)).active.length, 0);
  assert.equal((await unsubscribeFromLists(first.unsubscribeToken, campaign.id)).ok, true);

  // Sigue suscrito en general, pero esta campaña ya no le escribe.
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: first.id } })).status, "SUBSCRIBED");
  assert.deepEqual(await listChoiceFor(first.id, campaign.id), { active: [], optedOut: 1 });
  await buildQueue(campaign.id);
  const queued = await prisma.recipient.findMany({ where: { campaignId: campaign.id }, select: { contactId: true } });
  assert.deepEqual(queued.map((row) => row.contactId), [second.id]);

  // Por otra lista sí le llega.
  const other = await prisma.contactList.create({ data: { name: "Otra lista de la baja" } });
  await prisma.listMembership.create({ data: { listId: other.id, contactId: first.id } });
  await prisma.campaignList.create({ data: { campaignId: campaign.id, listId: other.id } });
  await buildQueue(campaign.id);
  assert.equal(await prisma.recipient.count({ where: { campaignId: campaign.id } }), 2);

  // Deshacer la baja de las listas de la campaña.
  await prisma.campaignList.delete({ where: { campaignId_listId: { campaignId: campaign.id, listId: other.id } } });
  await resubscribeToLists(first.unsubscribeToken, campaign.id);
  assert.equal((await listChoiceFor(first.id, campaign.id)).optedOut, 0);
});

test("baja de una lista: consta en Bajas, no se pierde por descuido y se deshace a mano", async () => {
  const { campaign, list } = await createCampaign(2);
  const [first, second] = await prisma.contact.findMany({ where: { memberships: { some: { listId: list.id } } }, orderBy: { email: "asc" } });
  const other = await prisma.contactList.create({ data: { name: "Otra lista para conservar" } });
  await prisma.contact.update({ where: { id: second.id }, data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date("2026-01-01") } });
  await unsubscribeFromLists(first.unsubscribeToken, campaign.id);

  const { total, rows } = await listUnsubscribed(0, 30);
  assert.equal(total, 2);
  assert.deepEqual(rows.map((row) => [row.id, row.lists.map((entry) => entry.id)]), [[first.id, [list.id]], [second.id, []]]);
  assert.deepEqual((await listUnsubscribed(1, 1)).rows.map((row) => row.id), [second.id]);

  // El filtro por estado de la ficha de la lista, solo y con búsqueda.
  const inState = async (state: string, search = "") =>
    (await prisma.listMembership.findMany({ where: listMemberWhere(list.id, search, state), select: { contactId: true } })).map((row) => row.contactId);
  assert.deepEqual(await inState(LIST_OPTED_OUT), [first.id]);
  assert.deepEqual(await inState("UNSUBSCRIBED"), [second.id]);
  assert.deepEqual(await inState("SUBSCRIBED"), []);
  assert.deepEqual(await inState(LIST_OPTED_OUT, second.email), []);
  assert.equal((await inState("")).length, 2);

  // Editar las listas del contacto no reactiva la que dejó.
  await setContactLists(first.id, [list.id, other.id]);
  const optedOut = () => prisma.listMembership.findMany({ where: { contactId: first.id, optedOutAt: { not: null } }, select: { listId: true } });
  assert.deepEqual(await optedOut(), [{ listId: list.id }]);
  assert.equal(await prisma.listMembership.count({ where: { contactId: first.id } }), 2);

  // Un segmento sobre esa misma lista tampoco le escribe.
  assert.equal(await prisma.contact.count({ where: { id: first.id, ...viewWhere(`listId=${list.id}`) } }), 0);
  assert.equal(await prisma.contact.count({ where: { id: first.id, ...viewWhere(`listId=${other.id}`) } }), 1);

  assert.equal(await rejoinList(first.id, list.id), true);
  assert.equal(await rejoinList(first.id, list.id), false);
  assert.deepEqual(await optedOut(), []);
  assert.deepEqual((await listUnsubscribed(0, 30)).rows.map((row) => row.id), [second.id]);
  await buildQueue(campaign.id);
  assert.deepEqual(await prisma.recipient.findMany({ where: { campaignId: campaign.id }, select: { contactId: true } }), [{ contactId: first.id }]);
});

test("quitar de una lista y volver a añadir conserva la baja", async () => {
  const { campaign, list } = await createCampaign(2);
  const [first, second] = await prisma.contact.findMany({ where: { memberships: { some: { listId: list.id } } }, orderBy: { email: "asc" } });
  await unsubscribeFromLists(first.unsubscribeToken, campaign.id);

  assert.equal(await removeMemberships({ listId: list.id }), 2);
  assert.deepEqual(await addToList(list.id, [first.id, second.id]), { added: 2, optedOut: 1 });
  assert.deepEqual(await addToList(list.id, [first.id, second.id]), { added: 0, optedOut: 0 });
  assert.equal((await listChoiceFor(first.id, campaign.id)).optedOut, 1);

  await buildQueue(campaign.id);
  assert.deepEqual(await prisma.recipient.findMany({ where: { campaignId: campaign.id }, select: { contactId: true } }), [{ contactId: second.id }]);

  // Una vez levantada a mano, quitar y añadir ya no la resucita.
  assert.equal(await rejoinList(first.id, list.id), true);
  await removeMemberships({ listId: list.id, contactId: first.id });
  assert.deepEqual(await addToList(list.id, [first.id]), { added: 1, optedOut: 0 });
});

test("tipo de dirección: personal, mal escrita, educativa u otra", () => {
  const kinds = (kind: string, ...emails: string[]) => emails.forEach((email) => assert.equal(classifyEmail(email).kind, kind, email));
  kinds("PERSONAL", "john.smith@gmail.com", "a_b@yahoo.com", "johnny+x12@gmail.com", "x@hotmail.co.uk", "x@live.ca", "x@ymail.com", "x@mail.com", "x@email.com", "x@tampabay.rr.com", "x@comcast.net", "x@me.com");
  kinds("TYPO", "john.smith@gnail.com", "john@gmial.com", "john@gmail.con", "john@gmail.co", "john@gamil.com", "john@gmaill.com", "john@yaho.com", "john@hotmal.com", "john@iclould.com", "john@comcast.com", "1@gmail.com", "john_smith@gmail.com", "john..smith@gmail.com");
  kinds("EDUCATION", "a@ucsb.edu", "a@students.avhsd.org", "a@schenectadyschools.org", "a@x.k12.ny.us", "a@katyisd.org");
  kinds("OTHER", "a@eturesports.com", "a@rsu18.org", "a@mailbox.org", "a@cloud.com", "a@mail.org");
  assert.equal(classifyEmail("john.smith@gnail.com").suggestion, "john.smith@gmail.com");
  assert.equal(classifyEmail("john@yahoo.con").suggestion, "john@yahoo.com");
  assert.equal(classifyEmail("1@gmail.com").suggestion, null);
});

test("separar una lista: deja fuera bajas, rebotes y a quien ya recibió la campaña", async () => {
  const { campaign, list, contacts } = await createCampaign(7);
  const emails = ["enviado.ya@gmail.com", "rebotado@gmail.com", "baja.lista@gmail.com", "sigue.vivo@gmail.com", "errata@gnail.com", "alumno@ucsb.edu", "otro@empresa.test"];
  for (const [index, email] of emails.entries()) await prisma.contact.update({ where: { id: contacts[index].id }, data: { email } });
  await prisma.recipient.create({ data: { campaignId: campaign.id, contactId: contacts[0].id, status: "SENT" } });
  await prisma.contact.update({ where: { id: contacts[1].id }, data: { status: "BOUNCED" } });
  await unsubscribeFromLists(contacts[2].unsubscribeToken, campaign.id);

  await prisma.contact.update({ where: { id: contacts[4].id }, data: { verification: "INVALID" } });
  const split = await splitList(list.id);
  assert.deepEqual([split.total, split.retired, split.alreadySent], [7, 2, 1]);
  assert.deepEqual(split.groups.map((group) => [group.kind, group.total, group.available.length]), [["PERSONAL", 4, 1], ["TYPO", 1, 1], ["EDUCATION", 1, 1], ["OTHER", 1, 1]]);

  const created = await createListFromGroup(list.id, "PERSONAL", "Personales");
  assert.equal(created.count, 1);
  assert.deepEqual(await prisma.listMembership.findMany({ where: { listId: created.id }, select: { contactId: true } }), [{ contactId: contacts[3].id }]);
  assert.equal(await prisma.listMembership.count({ where: { listId: list.id } }), 7);
});
