import Papa from "papaparse";
import * as XLSX from "xlsx";
import { IMPORT_FIELD_ALIASES } from "./constants";
import { normalizeKey } from "./merge";

/**
 * Importación de contactos desde CSV, TSV, Excel o una hoja de Google.
 *
 * El fichero se lee primero en crudo (una tabla de celdas por hoja). Después se
 * elige la hoja y la fila de cabeceras, se propone a qué campo va cada columna
 * y el usuario lo confirma o lo corrige antes de importar.
 *
 * El fichero se lee en el navegador y las filas se mandan por tandas: Vercel no
 * admite peticiones de más de 4,5 MB, y así el fichero no sale del ordenador
 * hasta que se confirma. Por eso este módulo no puede importar nada del servidor.
 */

export const MAX_IMPORT_ROWS = 50_000;
export const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

/** Filas por petición: con campos largos sigue muy por debajo de 4,5 MB. */
export const IMPORT_CHUNK_ROWS = 500;

export type ParsedSheet = {
  headers: string[];
  rows: Array<Record<string, string>>;
  /** Número de cada fila en la hoja original (la primera es la 1), para poder señalarla. */
  rowNumbers: number[];
  totalRows: number;
  truncated: boolean;
};

/**
 * Mapeo columna → destino. El destino puede ser un campo fijo, `custom:<nombre>`
 * para guardarlo como campo personalizado, o `ignore` para descartarlo.
 */
export type ColumnMapping = Record<string, string>;

export function isCsvLike(filename: string, mimeType: string): boolean {
  return /\.(csv|tsv|txt)$/i.test(filename) || mimeType.includes("csv") || mimeType.includes("text/plain");
}

export function isExcelLike(filename: string, mimeType: string): boolean {
  return /\.(xlsx|xlsm|xls|ods)$/i.test(filename) || mimeType.includes("spreadsheet") || mimeType.includes("excel");
}

/** Una hoja tal y como viene: celdas de texto, sin decidir aún cuál es la cabecera. */
export type RawSheet = { name: string; matrix: string[][] };

/**
 * Lee el fichero y devuelve sus hojas en crudo. Un CSV es una sola hoja; de un
 * libro de Excel salen todas, para que se pueda elegir cuál importar.
 */
export function readSheets(data: ArrayBuffer, filename: string, mimeType: string): RawSheet[] {
  if (isExcelLike(filename, mimeType)) return readExcel(data);
  if (isCsvLike(filename, mimeType)) return [{ name: "", matrix: readCsv(new TextDecoder().decode(data)) }];

  throw new Error("Formato no soportado. Sube un fichero .csv, .tsv, .xlsx o .xls.");
}

/** Analiza el fichero subido y devuelve cabeceras y filas como texto (de un Excel, la primera hoja). */
export function parseSpreadsheet(data: ArrayBuffer, filename: string, mimeType: string): ParsedSheet {
  return sheetFromMatrix(readSheets(data, filename, mimeType)[0].matrix);
}

function readCsv(content: string): string[][] {
  // Papaparse deduce el delimitador (coma, punto y coma o tabulador), que es
  // justo lo que hace falta con los CSV que exporta Excel en español. Las líneas
  // vacías se quedan: así cada fila conserva su número del fichero.
  const result = Papa.parse<string[]>(content.replace(/^\uFEFF/, ""), { header: false, skipEmptyLines: false });
  return result.data.map((row) => row.map((cell) => String(cell ?? "")));
}

function readExcel(data: ArrayBuffer): RawSheet[] {
  const workbook = XLSX.read(data, { type: "array", cellDates: false, cellFormula: false, cellNF: true });
  if (workbook.SheetNames.length === 0) throw new Error("El libro de Excel no contiene ninguna hoja.");

  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    writeDatesAsIso(sheet);
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "" });
    return { name, matrix: matrix.map((row) => row.map((cell) => String(cell ?? ""))) };
  });
}

/** Filas por petición al leer una hoja de Google: la respuesta no puede pasar de 4,5 MB. */
export const GOOGLE_SHEET_CHUNK_ROWS = 4000;

/** El identificador de una hoja de Google a partir de su enlace (o del propio identificador). */
export function googleSheetId(link: string): string | null {
  const text = link.trim();
  const match = text.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
  if (match) return match[1];
  return /^[\w-]{30,}$/.test(text) ? text : null;
}

const isFilled = (row: unknown[] | undefined) => Boolean(row?.some((cell) => String(cell ?? "").trim() !== ""));

/** Posición de la primera fila con algo escrito, o -1 si la hoja está vacía. */
export function firstFilledRow(matrix: unknown[][]): number {
  return matrix.findIndex(isFilled);
}

/** Cuántas filas de la hoja tienen algo escrito. */
export function countFilledRows(matrix: unknown[][]): number {
  return matrix.reduce((count, row) => count + (isFilled(row) ? 1 : 0), 0);
}

/**
 * Convierte una tabla de celdas en cabeceras y filas. La fila de cabeceras es la
 * que se indique (`headerIndex`) o, si no, la primera con algo escrito. Lo que
 * haya por encima se descarta y las filas vacías se saltan.
 */
export function sheetFromMatrix(matrix: unknown[][], headerIndex?: number): ParsedSheet {
  const headerAt = headerIndex ?? firstFilledRow(matrix);
  const headerRow = matrix[headerAt];
  if (headerAt < 0 || !isFilled(headerRow)) return { headers: [], rows: [], rowNumbers: [], totalRows: 0, truncated: false };

  // Las filas pueden ser más largas que la cabecera: esas columnas también cuentan.
  let width = headerRow.length;
  for (let index = headerAt + 1; index < matrix.length; index += 1) width = Math.max(width, matrix[index]?.length ?? 0);

  // Una columna sin nombre y sin un solo dato no es una columna: son celdas en
  // blanco que Excel o el CSV arrastran al final.
  const columns: number[] = [];
  for (let column = 0; column < width; column += 1) {
    const named = String(headerRow[column] ?? "").trim() !== "";
    if (named || matrix.some((row, index) => index > headerAt && String(row?.[column] ?? "").trim() !== "")) {
      columns.push(column);
    }
  }

  // Dos columnas con el mismo nombre no pueden pisarse: la segunda lleva su número.
  const seen = new Set<string>();
  const headers = columns.map((column) => {
    let name = String(headerRow[column] ?? "").trim() || `Columna ${column + 1}`;
    if (seen.has(name)) name = `${name} (${column + 1})`;
    seen.add(name);
    return name;
  });

  const allRows: Array<Record<string, string>> = [];
  const rowNumbers: number[] = [];
  for (let index = headerAt + 1; index < matrix.length; index += 1) {
    const row = matrix[index];
    if (!isFilled(row)) continue;
    const record: Record<string, string> = {};
    columns.forEach((column, position) => {
      record[headers[position]] = String(row[column] ?? "").trim();
    });
    allRows.push(record);
    rowNumbers.push(index + 1);
  }

  const truncated = allRows.length > MAX_IMPORT_ROWS;
  return {
    headers,
    rows: truncated ? allRows.slice(0, MAX_IMPORT_ROWS) : allRows,
    rowNumbers: truncated ? rowNumbers.slice(0, MAX_IMPORT_ROWS) : rowNumbers,
    totalRows: allRows.length,
    truncated,
  };
}

/**
 * Excel guarda las fechas como números y las enseña según el formato de la celda
 * (`3/4/26`), que no dice si es marzo o abril. El número sí es inequívoco.
 */
function writeDatesAsIso(sheet: XLSX.WorkSheet): void {
  for (const [address, cell] of Object.entries(sheet) as Array<[string, XLSX.CellObject]>) {
    if (address.startsWith("!") || cell.t !== "n" || typeof cell.v !== "number") continue;
    if (!cell.z || !XLSX.SSF.is_date(String(cell.z))) continue;

    const date = XLSX.SSF.parse_date_code(cell.v);
    if (!date || date.y < 1901) continue; // sólo hora
    cell.w = `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
  }
}

// --- Mapeo de columnas -------------------------------------------------------

/**
 * El permiso sólo se reconoce por su nombre exacto. Una columna «Origen» o
 * «Fecha» puede ser cualquier cosa, y darla por permiso sería inventarlo.
 */
const EXACT_ONLY_FIELDS = new Set(["consentSource", "consentAt"]);

const STOP_WORDS = new Set(["de", "del", "la", "el", "los", "las", "of", "the", "y", "and", "o", "or"]);

/** Palabras que delatan que la columna no habla del contacto, sino de otra persona o de un dato de reserva. */
const SECONDARY_WORDS = new Set([
  "padre", "padres", "madre", "madres", "tutor", "tutores", "familia", "familiar",
  "parent", "parents", "father", "mother", "guardian", "family",
  "secundario", "secundaria", "secondary", "alternativo", "alternativa", "alternative", "alt",
  "otro", "otra", "other", "emergencia", "emergency", "2", "3", "4",
]);

/** Lo único que puede acompañar a «nombre» para que siga siendo el nombre del contacto. */
const NAME_QUALIFIERS = new Set(["completo", "full", "pila", "first", "given", "jugador", "jugadora", "player", "contacto", "contact"]);

const FUZZY_THRESHOLD = 0.3;

/** Palabras de un nombre de columna: sin tildes, en minúsculas, separando `camelCase` y cifras. */
function words(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Distancia de edición contando como un solo cambio dos letras vecinas bailadas («emial»). */
function editDistance(a: string, b: string): number {
  let twoBack: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, twoBack[j - 2] + 1);
      current.push(best);
    }
    twoBack = previous;
    previous = current;
  }
  return previous[b.length];
}

/** Si una palabra de la columna es la del alias: igual, con una errata o con algo pegado. */
function sameWord(word: string, alias: string): boolean {
  if (word === alias) return true;
  // Con palabras cortas cualquier parecido es casualidad («rol» y «sol»).
  if (alias.length < 5) return false;
  if (word.length > alias.length && (word.startsWith(alias) || word.endsWith(alias))) return true;
  // Las erratas casi nunca caen en la primera letra, y «hombre» no es «nombre».
  return word[0] === alias[0] && editDistance(word, alias) <= (alias.length >= 8 ? 2 : 1);
}

const ALIAS_WORDS: Array<[field: string, aliases: string[][]]> = Object.entries(IMPORT_FIELD_ALIASES)
  .filter(([field]) => !EXACT_ONLY_FIELDS.has(field))
  .map(([field, aliases]) => [field, aliases.map(words)]);

/** Cuánto del nombre de la columna (de 0 a 1) se explica con los alias del campo. */
function fuzzyScore(headerWords: string[], field: string, aliases: string[][]): number {
  const content = headerWords.filter((word) => !STOP_WORDS.has(word));
  if (content.length === 0 || content.some((word) => SECONDARY_WORDS.has(word))) return 0;

  const explained = new Set<number>();
  for (const alias of aliases) {
    const positions = alias.map((aliasWord) => content.findIndex((word) => sameWord(word, aliasWord)));
    if (positions.every((position) => position >= 0)) positions.forEach((position) => explained.add(position));
  }
  if (explained.size === 0) return 0;

  // «Nombre del torneo» o «Team name» no son el nombre de nadie.
  if (field === "firstName" && content.some((word, index) => !explained.has(index) && !NAME_QUALIFIERS.has(word))) {
    return 0;
  }

  const length = (list: string[]) => list.reduce((sum, word) => sum + word.length, 0);
  return length(content.filter((_, index) => explained.has(index))) / length(content);
}

/**
 * Deduce a qué campo corresponde cada columna a partir de su nombre.
 *
 * Primero por nombre exacto; después, para lo que quede libre, por parecido
 * («Email principal», «Teléfono móvil», «Club / equipo»). Las columnas que no
 * encajan con nada se proponen como campo personalizado, para no perder
 * información del fichero original.
 */
export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<string>();

  for (const header of headers) {
    const normalized = normalizeKey(header);
    const match = Object.entries(IMPORT_FIELD_ALIASES).find(
      ([field, aliases]) => !used.has(field) && aliases.some((alias) => normalizeKey(alias) === normalized),
    );
    if (match) {
      mapping[header] = match[0];
      used.add(match[0]);
    }
  }

  // Por parecido: gana la pareja columna-campo que mejor encaja, y cada columna y
  // cada campo se usan una sola vez. A igualdad, la columna que va antes.
  const candidates: Array<{ header: string; field: string; score: number }> = [];
  for (const header of headers) {
    if (mapping[header]) continue;
    const headerWords = words(header);
    for (const [field, aliases] of ALIAS_WORDS) {
      if (used.has(field)) continue;
      const score = fuzzyScore(headerWords, field, aliases);
      if (score >= FUZZY_THRESHOLD) candidates.push({ header, field, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const { header, field } of candidates) {
    if (mapping[header] || used.has(field)) continue;
    mapping[header] = field;
    used.add(field);
  }

  for (const header of headers) mapping[header] ??= `custom:${header}`;

  // Sin columna de email no hay importación posible: si nada encajó, probamos
  // con la primera columna que lleve «mail» en su nombre.
  if (!used.has("email")) {
    const candidate = headers.find((header) => mapping[header].startsWith("custom:") && normalizeKey(header).includes("mail"));
    if (candidate) mapping[candidate] = "email";
  }

  // En el orden del fichero, que es como se enseña y como lo recorre el servidor.
  return Object.fromEntries(headers.map((header) => [header, mapping[header]]));
}
