import assert from "node:assert/strict";
import { test } from "node:test";
import { hasConsent, parseConsentDate } from "../src/lib/consent";
import { rampLimit } from "../src/lib/ramp";
import { judge } from "../src/lib/safety-rules";
import { isWithinWindow, nextWindowStart } from "../src/lib/send-window";

const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const now = new Date("2026-12-23T12:00:00Z");

test("fecha del permiso: el orden elegido manda y nunca se adivina", () => {
  assert.equal(iso(parseConsentDate("2026-04-03", "DMY", now)), "2026-04-03");
  assert.equal(iso(parseConsentDate("03/04/2026", "DMY", now)), "2026-04-03");
  assert.equal(iso(parseConsentDate("03/04/2026", "MDY", now)), "2026-03-04");
  assert.equal(parseConsentDate("25/04/2026", "MDY", now), null);
  assert.equal(parseConsentDate("31/02/2026", "DMY", now), null);
  assert.equal(parseConsentDate("2027-01-10", "DMY", now), null, "una fecha futura no es un permiso");
  for (const raw of ["", "sí", "2026", "46115", "03/04/26"]) assert.equal(parseConsentDate(raw, "DMY", now), null, raw);
});

test("sin origen o sin fecha no hay permiso", () => {
  assert.equal(hasConsent({ consentSource: "Formulario", consentAt: now }), true);
  assert.equal(hasConsent({ consentSource: "  ", consentAt: now }), false);
  assert.equal(hasConsent({ consentSource: "Formulario", consentAt: null }), false);
});

test("arranque gradual", () => {
  const at = (days: Record<string, number>, today: string) => rampLimit(new Map(Object.entries(days)), today);
  assert.equal(at({}, "2026-12-23"), 150);
  assert.equal(at({ "2026-12-23": 150 }, "2026-12-23"), 150, "el día en curso no sube de nivel");
  assert.equal(at({ "2026-12-22": 150 }, "2026-12-23"), 250);
  assert.equal(at({ "2026-12-22": 3 }, "2026-12-23"), 150, "un envío de prueba no sube de nivel");
  assert.equal(at({ "2026-12-21": 150, "2026-12-22": 250 }, "2026-12-23"), 400);
  assert.equal(at({ "2026-10-01": 150 }, "2026-12-23"), 150, "un mes parado vuelve al principio");
  const long: Record<string, number> = {};
  for (let day = 1; day <= 10; day += 1) long[`2026-12-${String(day).padStart(2, "0")}`] = 50_000;
  assert.equal(at(long, "2026-12-11"), Infinity);
});

test("freno: antes de los límites de Resend, sin saltar por un caso suelto", () => {
  assert.equal(judge({ sent: 1000, bounced: 29, complained: 0 }).tripped, false);
  assert.equal(judge({ sent: 1000, bounced: 30, complained: 0 }).tripped, true);
  assert.equal(judge({ sent: 20, bounced: 4, complained: 0 }).tripped, false);
  assert.equal(judge({ sent: 150, bounced: 5, complained: 0 }).tripped, true);
  assert.equal(judge({ sent: 150, bounced: 0, complained: 1 }).tripped, false);
  assert.equal(judge({ sent: 3000, bounced: 0, complained: 2 }).tripped, true);
  assert.equal(judge({ sent: 5000, bounced: 0, complained: 2 }).tripped, false);
  assert.equal(judge({ sent: 0, bounced: 0, complained: 0 }).tripped, false);
});

test("horario de Estados Unidos, con cambio de hora", () => {
  assert.equal(isWithinWindow(new Date("2026-12-23T15:00:00Z")), true, "10:00 en invierno");
  assert.equal(isWithinWindow(new Date("2026-12-23T14:59:00Z")), false);
  assert.equal(isWithinWindow(new Date("2026-07-01T14:00:00Z")), true, "10:00 en verano");
  assert.equal(isWithinWindow(new Date("2026-12-23T23:00:00Z")), false, "18:00 ya cierra");
  assert.equal(isWithinWindow(new Date("2026-12-26T16:00:00Z")), false, "sábado");
  assert.equal(nextWindowStart(new Date("2026-12-25T23:30:00Z")).toISOString(), "2026-12-28T15:00:00.000Z");
});

// --- Empresas y vistas -------------------------------------------------------

test("vistas: las columnas van en el orden de la tabla y la vista no guarda la página", async () => {
  const { parseColumns, cleanViewQuery, DEFAULT_COLUMNS } = await import("../src/lib/contact-view");
  assert.deepEqual(parseColumns("pais,empresa,inventada"), ["empresa", "pais"]);
  assert.deepEqual(parseColumns("inventada"), DEFAULT_COLUMNS);
  assert.deepEqual(parseColumns(undefined), DEFAULT_COLUMNS);
  assert.equal(cleanViewQuery("page=3&status=SUBSCRIBED&otra=1&cols=pais"), "status=SUBSCRIBED&cols=pais");
});

test("hoja de Google: el enlace da su identificador y las celdas dan cabeceras y filas", async () => {
  const { googleSheetId, sheetFromMatrix } = await import("../src/lib/spreadsheet");
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-EXAMPLE";
  assert.equal(googleSheetId(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=drive_link`), id);
  assert.equal(googleSheetId(`https://docs.google.com/spreadsheets/u/1/d/${id}/edit#gid=777`), id);
  assert.equal(googleSheetId(id), id);
  assert.equal(googleSheetId("https://docs.google.com/document/d/abc/edit"), null);

  // Filas vacías en medio, filas más cortas que la cabecera y dos columnas con el mismo nombre.
  const sheet = sheetFromMatrix([[], ["Email", "Nombre", "", "Email"], ["a@x.test", "Ana"], [], ["b@x.test", "", "z", "c@x.test"]]);
  assert.deepEqual(sheet.headers, ["Email", "Nombre", "Columna 3", "Email (4)"]);
  assert.deepEqual(sheet.rows, [
    { Email: "a@x.test", Nombre: "Ana", "Columna 3": "", "Email (4)": "" },
    { Email: "b@x.test", Nombre: "", "Columna 3": "z", "Email (4)": "c@x.test" },
  ]);
});
