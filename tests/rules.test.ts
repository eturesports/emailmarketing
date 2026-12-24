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

// --- Asistente de importación ------------------------------------------------

test("importar: la fila de cabecera se elige y lo de encima se descarta", async () => {
  const { firstFilledRow, sheetFromMatrix } = await import("../src/lib/spreadsheet");
  const matrix = [
    [],
    ["Listado de jugadores 2026"],
    ["Email", "Nombre", ""],
    ["a@example.com", "Ana", ""],
    [],
    ["b@example.com", "Blas", ""],
  ];
  assert.equal(firstFilledRow(matrix), 1);
  assert.equal(firstFilledRow([[], [""]]), -1);

  const sheet = sheetFromMatrix(matrix, 2);
  // La tercera columna no tiene nombre ni datos: no es una columna.
  assert.deepEqual(sheet.headers, ["Email", "Nombre"]);
  assert.deepEqual(sheet.rows, [
    { Email: "a@example.com", Nombre: "Ana" },
    { Email: "b@example.com", Nombre: "Blas" },
  ]);
  assert.deepEqual(sheet.rowNumbers, [4, 6], "cada fila recuerda su número en la hoja");
  assert.deepEqual(sheetFromMatrix(matrix, 4).rows, [], "una fila vacía no vale de cabecera");
});

test("importar: de un Excel salen todas sus hojas y un CSV conserva sus líneas", async () => {
  const XLSX = await import("xlsx");
  const { readSheets, parseSpreadsheet } = await import("../src/lib/spreadsheet");
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Notas"], ["nada"]]), "Portada");
  const players = XLSX.utils.aoa_to_sheet([["Email", "Fecha del permiso"]]);
  XLSX.utils.sheet_add_aoa(players, [["a@example.com", { t: "n", v: 46085, z: "m/d/yy" }]], { origin: "A2" });
  XLSX.utils.book_append_sheet(book, players, "Jugadores");
  const file = XLSX.write(book, { type: "array", bookType: "xlsx" });

  const sheets = readSheets(file, "libro.xlsx", "");
  assert.deepEqual(sheets.map((sheet) => sheet.name), ["Portada", "Jugadores"]);
  assert.deepEqual(sheets[1].matrix, [["Email", "Fecha del permiso"], ["a@example.com", "2026-03-04"]]);
  assert.deepEqual(parseSpreadsheet(file, "libro.xlsx", "").headers, ["Notas"], "sin elegir, la primera hoja");

  const csv = new TextEncoder().encode("Lista de prueba;;\n\nEmail;Nombre;\na@example.com;Ana;\n").buffer as ArrayBuffer;
  const [{ matrix }] = readSheets(csv, "lista.csv", "text/csv");
  assert.deepEqual(matrix.slice(0, 3), [["Lista de prueba", "", ""], [""], ["Email", "Nombre", ""]]);
});

test("importar: las columnas se reconocen por parecido, pero el permiso sólo por su nombre exacto", async () => {
  const { guessMapping } = await import("../src/lib/spreadsheet");
  assert.deepEqual(
    guessMapping(["Email principal", "Email padres", "Teléfono móvil", "Nombre completo", "Club / equipo", "Origen", "Fecha"]),
    {
      "Email principal": "email",
      "Email padres": "custom:Email padres",
      "Teléfono móvil": "phone",
      "Nombre completo": "firstName",
      "Club / equipo": "company",
      Origen: "custom:Origen",
      Fecha: "custom:Fecha",
    },
  );

  // Ni con algo más de parecido: el permiso no se deduce.
  const loose = guessMapping(["Correo", "Origen del contacto", "Fecha de alta", "Fecha permisos", "Consent"]);
  assert.ok(!Object.values(loose).includes("consentSource") && !Object.values(loose).includes("consentAt"));
  const exact = guessMapping(["Correo", "Origen del permiso", "Fecha del permiso"]);
  assert.equal(exact["Origen del permiso"], "consentSource");
  assert.equal(exact["Fecha del permiso"], "consentAt");

  // El nombre exacto gana aunque vaya después, y una errata no despista.
  assert.deepEqual(guessMapping(["Email del padre", "Email", "Telefno", "Apellidos del jugador"]), {
    "Email del padre": "custom:Email del padre",
    Email: "email",
    Telefno: "phone",
    "Apellidos del jugador": "lastName",
  });
  // «Nombre» acompañado de otra cosa no es el nombre del contacto.
  const names = guessMapping(["Email", "Nombre del torneo", "Team name", "Hombre"]);
  assert.ok(!Object.values(names).includes("firstName"));
});

test("importar: la revisión señala emails vacíos, mal escritos y repetidos, y avisa del permiso", async () => {
  const { PROBLEM, ERROR_MASK, checkRows, errorLabel, withoutErrors } = await import("../src/lib/import-check");
  const mapping = { Correo: "email", Origen: "consentSource", Fecha: "consentAt", Club: "custom:Club" };
  const rows = [
    { Correo: "ana@example.com", Origen: "Web", Fecha: "03/04/2026", Club: "A" },
    { Correo: "", Origen: "Web", Fecha: "03/04/2026", Club: "B" },
    { Correo: "blas@example", Origen: "Web", Fecha: "03/04/2026", Club: "C" },
    { Correo: " ANA@example.com ", Origen: "Web", Fecha: "03/04/2026", Club: "D" },
    { Correo: "sin-origen@example.com", Origen: "", Fecha: "03/04/2026", Club: "E" },
    { Correo: "sin-fecha@example.com", Origen: "Web", Fecha: "", Club: "F" },
    { Correo: "fecha-rara@example.com", Origen: "Web", Fecha: "25/04/2026", Club: "G" },
  ];

  const { flags, summary } = checkRows(rows, { mapping, dateOrder: "MDY", now });
  assert.deepEqual(Array.from(flags), [
    0,
    PROBLEM.EMAIL_MISSING,
    PROBLEM.EMAIL_INVALID,
    PROBLEM.EMAIL_REPEATED,
    PROBLEM.NO_CONSENT,
    PROBLEM.NO_CONSENT,
    PROBLEM.NO_CONSENT,
  ]);
  assert.deepEqual(summary, {
    total: 7,
    ready: 1,
    withErrors: 3,
    emailMissing: 1,
    emailInvalid: 1,
    emailRepeated: 1,
    withoutConsent: 3,
  });
  assert.deepEqual(Array.from(flags, errorLabel), [null, "Falta el email", "Email mal escrito", "Email repetido", null, null, null]);

  // El origen de todo el fichero cubre las filas que no traen el suyo, y el orden de las fechas cuenta.
  const withSource = checkRows(rows, { mapping, consentSource: " Showcase ", dateOrder: "DMY", now });
  assert.equal(withSource.flags[4], 0);
  assert.equal(withSource.flags[6], 0, "25/04/2026 se entiende como día/mes");
  assert.equal(withSource.flags[5], PROBLEM.NO_CONSENT, "sin fecha no hay permiso, haya o no origen");

  // Sin columna de fecha nadie tiene permiso; sin columna de email, todas fallan.
  const noDate = checkRows(rows, { mapping: { Correo: "email" }, consentSource: "Web", dateOrder: "MDY", now });
  assert.ok(noDate.flags.every((flag) => flag & PROBLEM.NO_CONSENT));
  assert.equal(checkRows(rows, { mapping: {}, dateOrder: "MDY", now }).summary.emailMissing, 7);

  // Una fila con error puede llevar además el aviso, y al quitar las de errores el resto queda limpio.
  const both = checkRows([{ Correo: "", Origen: "", Fecha: "" }], { mapping, dateOrder: "MDY", now });
  assert.equal(both.flags[0], PROBLEM.EMAIL_MISSING | PROBLEM.NO_CONSENT);
  assert.deepEqual(both.summary.withErrors + both.summary.withoutConsent, 1, "cada fila cuenta una vez");
  const kept = withoutErrors(rows, flags);
  assert.deepEqual(kept.map((row) => row.Club), ["A", "E", "F", "G"]);
  assert.equal(checkRows(kept, { mapping, dateOrder: "MDY", now }).summary.withErrors, 0);
  assert.equal(ERROR_MASK & PROBLEM.NO_CONSENT, 0, "el permiso es un aviso, no un error");
});

test("importar: revisar 40.000 filas es cosa de un momento", async () => {
  const { checkRows } = await import("../src/lib/import-check");
  const rows = Array.from({ length: 40_000 }, (_, index) => ({
    Correo: `jugador${index % 39_000}@example.com`,
    Origen: "Web",
    Fecha: `2026-0${(index % 9) + 1}-15`,
  }));
  const started = performance.now();
  const { summary } = checkRows(rows, { mapping: { Correo: "email", Origen: "consentSource", Fecha: "consentAt" }, dateOrder: "MDY", now });
  assert.equal(summary.emailRepeated, 1000);
  assert.equal(summary.ready, 39_000);
  assert.ok(performance.now() - started < 1000);
});
