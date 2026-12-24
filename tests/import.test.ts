import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import * as XLSX from "xlsx";
import { createCampaign, prisma, reset } from "./helpers";
import { guessMapping, parseSpreadsheet } from "../src/lib/spreadsheet";

import { runImport, buildSampleCsv } from "../src/lib/import";
import { deleteContacts } from "../src/lib/suppression";
import { syncCompanies } from "../src/lib/company";
import { resubscribeByToken, unsubscribeByToken } from "../src/lib/unsubscribe";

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
