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
      "Club / equipo": "team",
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

test("seguimiento: los filtros de correo no cuentan como una persona", async () => {
  const { countsAsHuman, parseTrackingMode } = await import("../src/lib/tracking-filter");
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
  assert.equal(parseTrackingMode(null), "flexible");
  assert.equal(parseTrackingMode("raro"), "flexible");
  assert.equal(countsAsHuman("all", "Barracuda Sentinel", 1), true);
  assert.equal(countsAsHuman("flexible", "Barracuda Sentinel (EE)", 300), false);
  assert.equal(countsAsHuman("flexible", "python-requests/2.31", 300), false);
  assert.equal(countsAsHuman("flexible", chrome, 120), false, "recién enviado es el filtro, aunque parezca un navegador");
  assert.equal(countsAsHuman("flexible", chrome, 400), true);
  assert.equal(countsAsHuman("flexible", null, 400), true);
  assert.equal(countsAsHuman("flexible", chrome, null), true);
  const gmail = "Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)";
  const gmailPrefetch = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0";
  assert.equal(countsAsHuman("flexible", gmail, 20), true, "abrirlo en Gmail cuenta aunque sea al momento");
  assert.equal(countsAsHuman("flexible", gmailPrefetch, 20), false, "la carga anticipada de Google no es una apertura");
  assert.equal(countsAsHuman("strict", gmail, 20), false);
  assert.equal(countsAsHuman("flexible", chrome, 60, true), true, "pulsar un enlace tras abrirlo cuenta");
  assert.equal(countsAsHuman("flexible", "Barracuda Sentinel (EE)", 60, true), false);
  assert.equal(countsAsHuman("all", chrome, 2), true);
  assert.equal(countsAsHuman("strict", chrome, 600), false);
  assert.equal(countsAsHuman("strict", chrome, 1200), true);
  assert.equal(countsAsHuman("strict", null, 1200), false);
});

test("entregabilidad: el diagnóstico sale de lo que dice el DNS", async () => {
  const { diagnose, deliverabilityScore, organizationDomain, dmarcPolicy } = await import("../src/lib/deliverability");
  assert.equal(organizationDomain("programs.example.com"), "example.com");
  assert.equal(organizationDomain("mail.example.co.uk"), "example.co.uk");
  assert.equal(dmarcPolicy("v=DMARC1; p=quarantine; rua=mailto:a@b.c"), "quarantine");

  const good = { mx: ["mx.example.com"], spf: "v=spf1 include:x ~all", dkimSelector: "resend", dmarc: "v=DMARC1; p=reject", bimi: null, blocklists: [] };
  const state = (checks: Array<{ id: string; state: string }>, id: string) => checks.find((check) => check.id === id)?.state;

  const fine = diagnose("ana@example.com", good);
  assert.deepEqual(["spf", "dkim", "dmarc", "blocklist", "role"].map((id) => state(fine, id)), ["ok", "ok", "ok", "ok", "ok"]);
  assert.equal(state(fine, "bimi"), "warn");
  assert.ok(deliverabilityScore(fine) >= 95);

  const bad = diagnose("info@gmail.com", { ...good, spf: null, dkimSelector: null, dmarc: "v=DMARC1; p=none", blocklists: ["SURBL"] });
  assert.deepEqual(["spf", "dkim", "dmarc", "blocklist", "role", "free"].map((id) => state(bad, id)), ["fail", "fail", "warn", "fail", "warn", "fail"]);
  assert.equal(bad[0].state, "fail", "lo grave va primero");
  assert.ok(deliverabilityScore(bad) < 20);

  // Lo que no se pudo consultar no se da ni por bueno ni por malo.
  const blind = diagnose("ana@example.com", { mx: null, spf: undefined, dkimSelector: undefined, dmarc: undefined, bimi: undefined, blocklists: null });
  assert.deepEqual(["spf", "dkim", "dmarc", "blocklist", "mx"].map((id) => state(blind, id)), Array(5).fill("unknown"));
  assert.equal(deliverabilityScore(blind), 100);
  // Muchos rebotes bajan la nota aunque el DNS esté perfecto.
  assert.ok(deliverabilityScore(fine, { sent: 1000, bounced: 80, complained: 0 }) < deliverabilityScore(fine));
});

test("herramientas: spam, asunto, duplicados, texto y tamaño", async () => {
  const tools = await import("../src/lib/email-tools");
  assert.equal(tools.checkSpam("Hola Ana, te escribo por el showcase de marzo.").score, 0);
  const spam = tools.checkSpam("ACT NOW!!! FREE MONEY guaranteed, click here!!!");
  assert.ok(spam.score >= 50 && spam.words.some((entry) => entry.word === "act now"));

  assert.ok(tools.testSubject("Coach {{firstName}}, your invitation to Madrid").score >= 90);
  assert.ok(tools.testSubject("URGENT!!! FREE MONEY ACT NOW").score < 50);
  assert.equal(tools.testSubject("  ").score, 0);

  const list = tools.dedupeEmails("Ana@X.com, ana@x.com\n<luis@y.org>; no-es-correo");
  assert.deepEqual([list.unique, list.duplicates, list.invalid], [["ana@x.com", "luis@y.org"], 1, ["no-es-correo"]]);

  assert.equal(
    tools.htmlToText('<style>p{}</style><p>Hola&nbsp;<b>Ana</b></p><p>Mira <a href="https://x.com/a">esto</a><br>y &amp; ya</p>'),
    "Hola Ana\n\nMira esto (https://x.com/a)\ny & ya",
  );
  assert.equal(tools.emailSize("a".repeat(200_000)).clipped, true);
  assert.equal(tools.emailSize("<p>ñ</p>").bytes, 9);
  assert.equal(tools.mailtoLink({ to: "a@b.c", subject: "Hola ahí", body: "" }), "mailto:a@b.c?subject=Hola%20ah%C3%AD");
});

test("analíticas: un día sin envíos también sale, a cero", async () => {
  const { fillDays, rateSeries, totalsOf } = await import("../src/lib/analytics");
  const days = fillDays(
    [{ day: "2026-12-02", sent: 10, opened: 5, clicked: 2, bounced: 1, unsubscribed: 0 }],
    new Date("2026-12-01T08:00:00Z"),
    new Date("2026-12-03T09:00:00Z"),
  );
  assert.deepEqual(days.map((day) => [day.day, day.sent]), [["2026-12-01", 0], ["2026-12-02", 10], ["2026-12-03", 0]]);
  assert.deepEqual(rateSeries(days, "opened"), [0, 50, 0]);
  assert.deepEqual(rateSeries(days, "clicked", "opened"), [0, 40, 0]);
  assert.equal(totalsOf(days).bounced, 1);
});

test("piloto automático: horario, próxima apertura y estimación", async () => {
  const { autopilotSchema, defaultAutopilot, dayStart, estimateDays, isOpen, nextOpening, parseAutopilot } = await import("../src/lib/autopilot");
  const schedule = defaultAutopilot(); // lunes a viernes, 10 a 18, Nueva York
  // 25 dic 2026 es viernes. En invierno Nueva York va 5 h por detrás de UTC.
  assert.equal(isOpen(schedule, new Date("2026-12-25T15:00:00Z")), true);
  assert.equal(isOpen(schedule, new Date("2026-12-25T14:59:00Z")), false);
  assert.equal(isOpen(schedule, new Date("2026-12-25T23:00:00Z")), false);
  assert.equal(isOpen(schedule, new Date("2026-12-26T16:00:00Z")), false, "sábado");
  assert.equal(nextOpening(schedule, new Date("2026-12-25T23:10:00Z")).toISOString(), "2026-12-28T15:00:00.000Z");
  assert.equal(dayStart(schedule, new Date("2026-12-25T15:30:20Z")).toISOString(), "2026-12-25T05:00:00.000Z");

  const madrid = { ...schedule, timezone: "Europe/Madrid", days: schedule.days.map((day, index) => ({ ...day, on: index === 6, from: 9, to: 11 })) };
  assert.equal(isOpen(madrid, new Date("2026-12-27T08:30:00Z")), true, "domingo a las 9:30 de Madrid");
  assert.equal(nextOpening(madrid, new Date("2026-12-27T10:00:00Z")).toISOString(), "2027-01-03T08:00:00.000Z");

  // 8 h al día a 300/h son 2.400; con tope de 500, cinco días por semana.
  assert.equal(estimateDays(2400, schedule, 300), 1);
  assert.equal(estimateDays(2401, schedule, 300), 2);
  assert.equal(estimateDays(3000, { ...schedule, maxPerDay: 500 }, 300), 8, "cinco días, el fin de semana y uno más");
  assert.equal(estimateDays(0, schedule, 300), 0);

  assert.equal(parseAutopilot(null), null);
  assert.equal(parseAutopilot({ ...schedule, timezone: "Mars/Olympus" }), null);
  assert.equal(autopilotSchema.safeParse({ ...schedule, days: schedule.days.map((day) => ({ ...day, on: false })) }).success, false);
  assert.equal(autopilotSchema.safeParse({ ...schedule, days: schedule.days.map((day) => ({ ...day, from: 18, to: 10 })) }).success, false);
  assert.deepEqual(parseAutopilot(JSON.parse(JSON.stringify(schedule))), schedule);
});

test("piloto automático: medias horas, textos y horario de todo el día", async () => {
  const { allDayAutopilot, autopilotSchema, defaultAutopilot, estimateText, hourLabel, isOpen, nextOpening } = await import("../src/lib/autopilot");
  const base = defaultAutopilot();
  // De 06:30 a 20:00 de Nueva York (11:30 a 01:00 UTC en invierno).
  const early = { ...base, days: base.days.map((day) => ({ ...day, from: 6.5, to: 20 })) };
  assert.equal(autopilotSchema.safeParse(early).success, true);
  assert.equal(isOpen(early, new Date("2026-12-25T11:29:00Z")), false);
  assert.equal(isOpen(early, new Date("2026-12-25T11:30:00Z")), true);
  assert.equal(isOpen(early, new Date("2026-12-26T00:59:00Z")), true);
  assert.equal(isOpen(early, new Date("2026-12-26T01:00:00Z")), false);
  assert.equal(nextOpening(early, new Date("2026-12-25T10:05:00Z")).toISOString(), "2026-12-25T11:30:00.000Z");
  assert.equal(autopilotSchema.safeParse({ ...base, days: base.days.map((day) => ({ ...day, from: 6.25 })) }).success, false, "solo medias horas");

  assert.equal(hourLabel(6.5), "06:30");
  assert.equal(hourLabel(20), "20:00");
  assert.equal(hourLabel(24), "24:00");

  const always = allDayAutopilot();
  assert.equal(isOpen(always, new Date("2026-12-27T03:10:00Z")), true, "domingo de madrugada");

  // A un correo por minuto, 100 correos son algo menos de dos horas.
  assert.equal(estimateText(100, early, 60), "unas 2 horas");
  assert.equal(estimateText(50, early, 60), "menos de una hora");
  // 13,5 h a 60 por hora son 810 al día: el ritmo manda antes que el tope de 1.000.
  assert.equal(estimateText(5000, { ...early, maxPerDay: 1000 }, 60), "unos 9 días");
  assert.equal(estimateText(5000, { ...early, maxPerDay: 500 }, 600), "unos 12 días");
  assert.equal(estimateText(100, { ...base, days: base.days.map((day) => ({ ...day, on: false })) }, 60), null);
});

test("entregabilidad: la dirección mal escrita, el buzón temporal y el dominio imitado se señalan", async () => {
  const { diagnose } = await import("../src/lib/deliverability");
  const good = { mx: ["mx.example.com"], spf: "v=spf1 include:amazonses.com ~all", dkimSelector: "resend", dmarc: "v=DMARC1; p=quarantine", bimi: null, blocklists: [] };
  const state = (email: string, id: string) => diagnose(email, good).find((check) => check.id === id)?.state;

  assert.equal(state("ana@example.com", "format"), "ok");
  assert.equal(state("ana@@example", "format"), "fail");
  assert.equal(state("ana@mailinator.com", "disposable"), "fail");
  assert.equal(state("ana@example.com", "disposable"), "ok");
  assert.equal(state("ana@gmial.com", "typo"), "warn", "gmial.com se parece a gmail.com");
  assert.equal(state("ana@example.com", "typo"), "ok");
  // Lo grave va primero, para que se vea sin desplegar nada.
  assert.equal(diagnose("ana@mailinator.com", good)[0].state, "fail");
});

test("calentamiento: el estado de una cuenta depende de su vía y de la subida gradual", async () => {
  const { warmupStatus } = await import("../src/lib/warmup-status");
  const resend = { transport: "RESEND", isActive: true };
  assert.equal(warmupStatus(resend, true, false).label, "En marcha");
  assert.equal(warmupStatus(resend, true, true).label, "Terminado");
  assert.equal(warmupStatus(resend, false, false).tone, "warning");
  assert.equal(warmupStatus({ transport: "GMAIL_API", isActive: true }, true, false).label, "Sin calentamiento");
  assert.equal(warmupStatus({ ...resend, isActive: false }, true, false).label, "Desactivada");
});

test("destinatarios pegados: se separan, se limpian y no se repiten", async () => {
  const { parsePastedEmails } = await import("../src/lib/paste");
  const { valid, invalid } = parsePastedEmails("Ana@Ejemplo.com, luis@ejemplo.com;\n<marta@ejemplo.com>\nana@ejemplo.com\nno-es-un-correo\n\n");
  assert.deepEqual(valid, ["ana@ejemplo.com", "luis@ejemplo.com", "marta@ejemplo.com"]);
  assert.deepEqual(invalid, ["no-es-un-correo"]);
  assert.deepEqual(parsePastedEmails("   "), { valid: [], invalid: [] });
});

test("editor: un correo maquetado se edita en HTML y los enlaces sólo pueden ser web o de correo", async () => {
  const { isDesignedHtml, safeLink, escapeHtml } = await import("../src/lib/html-safe");
  assert.equal(isDesignedHtml("<p>Hola <b>Ana</b></p><ul><li>uno</li></ul>"), false);
  assert.equal(isDesignedHtml('<table role="presentation"><tr><td>Hola</td></tr></table>'), true);
  assert.equal(isDesignedHtml("<!doctype html><html><body>Hola</body></html>"), true);
  assert.equal(isDesignedHtml("<style>p{color:red}</style><p>Hola</p>"), true);

  assert.equal(safeLink("eturesports.com/becas"), "https://eturesports.com/becas");
  assert.equal(safeLink(" https://eturesports.com "), "https://eturesports.com");
  assert.equal(safeLink("mailto:hola@example.com"), "mailto:hola@example.com");
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("data:text/html,<script>1</script>"), null);
  assert.equal(safeLink(""), null);
  assert.equal(escapeHtml(`"><img src=x onerror=1>`), "&quot;&gt;&lt;img src=x onerror=1&gt;");
});

test("destinatarios desde una hoja: columnas, etiquetas y fecha del permiso", async () => {
  const { FORM_DATE_COLUMN, customKeys, sheetPayload, sheetPlan, sheetTags, withEmailColumn } = await import("../src/lib/sheet-recipients");
  const plan = sheetPlan(["First Name", "Email", "Graduation Year", "Club"]);
  assert.equal(plan.emailColumn, "Email");
  assert.equal(plan.dateColumn, null);
  assert.equal(plan.mapping["First Name"], "firstName");
  assert.equal(plan.mapping["Graduation Year"], "custom:Graduation Year");

  const tags = sheetTags(plan.mapping);
  assert.deepEqual(tags.find((tag) => tag.column === "First Name"), { column: "First Name", key: "firstName" });
  assert.deepEqual(tags.find((tag) => tag.column === "Graduation Year"), { column: "Graduation Year", key: "Graduation Year" });
  assert.equal(tags.some((tag) => tag.column === "Email"), false);
  assert.ok(customKeys(plan.mapping).includes("Graduation Year"));

  // Sin columna de email reconocida, se elige a mano y la anterior deja de serlo.
  const odd = sheetPlan(["Contacto", "Persona"]);
  assert.equal(odd.emailColumn, null);
  const chosen = withEmailColumn(odd.mapping, "Contacto");
  assert.equal(chosen["Contacto"], "email");
  const moved = withEmailColumn(plan.mapping, "Club");
  assert.equal(moved["Club"], "email");
  assert.equal(moved["Email"], "custom:Email");

  const rows = [{ Email: "ana@ejemplo.test", Club: "A" }];
  const withDate = sheetPayload(plan.mapping, rows, "2026-05-01");
  assert.equal(withDate.mapping[FORM_DATE_COLUMN], "consentAt");
  assert.equal(withDate.rows[0][FORM_DATE_COLUMN], "2026-05-01");
  assert.equal(sheetPayload(plan.mapping, rows, null).rows, rows, "con fecha en la hoja no se añade nada");

  const dated = sheetPlan(["Email", "Fecha del permiso"]);
  assert.equal(dated.dateColumn, "Fecha del permiso");
});

test("acceso: dominios autorizados entran, el resto pide permiso y espera", async () => {
  const { MAX_PENDING_REQUESTS, accessDecision, isPending } = await import("../src/lib/access");
  const at = new Date("2026-12-26T10:00:00Z");
  const requested = { isActive: false, accessRequestedAt: at, accessApprovedAt: null };
  const approved = { isActive: true, accessRequestedAt: at, accessApprovedAt: at };

  assert.equal(accessDecision({ allowed: true, existing: null, pendingCount: 0 }), "enter");
  assert.equal(accessDecision({ allowed: false, existing: null, pendingCount: 0 }), "request");
  assert.equal(accessDecision({ allowed: false, existing: null, pendingCount: MAX_PENDING_REQUESTS }), "full");
  assert.equal(accessDecision({ allowed: false, existing: requested, pendingCount: 1 }), "pending");
  assert.equal(accessDecision({ allowed: false, existing: approved, pendingCount: 0 }), "enter");

  // Rechazada: sin solicitud y sin aprobar. No vuelve a quedar pendiente por insistir.
  const rejected = { isActive: false, accessRequestedAt: null, accessApprovedAt: null };
  assert.equal(accessDecision({ allowed: false, existing: rejected, pendingCount: 0 }), "blocked");
  // Aprobada y después desactivada: bloqueada, no pendiente.
  assert.equal(accessDecision({ allowed: false, existing: { ...approved, isActive: false }, pendingCount: 0 }), "blocked");
  // Del equipo, desactivada: bloqueada aunque su dominio siga autorizado.
  assert.equal(accessDecision({ allowed: true, existing: rejected, pendingCount: 0 }), "blocked");
  // Activa pero su dominio dejó de estar autorizado y nadie la aprobó: fuera.
  assert.equal(accessDecision({ allowed: false, existing: { ...rejected, isActive: true }, pendingCount: 0 }), "blocked");

  assert.equal(isPending(requested), true);
  assert.equal(isPending(approved), false);
  assert.equal(isPending(rejected), false);
});
