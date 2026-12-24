import Papa from "papaparse";
import * as XLSX from "xlsx";
import { IMPORT_FIELD_ALIASES } from "./constants";
import { normalizeKey } from "./merge";

/**
 * Importación de contactos desde CSV, TSV, Excel o una hoja de Google.
 *
 * El flujo tiene dos pasos, como en Mailmeteor: primero se analiza el fichero y
 * se devuelve una vista previa con el mapeo de columnas que hemos deducido, y
 * después el usuario lo confirma (o lo corrige) y se ejecuta la importación.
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

/** Analiza el fichero subido y devuelve cabeceras y filas como texto. */
export function parseSpreadsheet(data: ArrayBuffer, filename: string, mimeType: string): ParsedSheet {
  if (isExcelLike(filename, mimeType)) return parseExcel(data);
  if (isCsvLike(filename, mimeType)) return parseCsv(new TextDecoder().decode(data));

  throw new Error("Formato no soportado. Sube un fichero .csv, .tsv, .xlsx o .xls.");
}

function parseCsv(content: string): ParsedSheet {
  // Papaparse deduce el delimitador (coma, punto y coma o tabulador), que es
  // justo lo que hace falta con los CSV que exporta Excel en español.
  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
  });

  const headers = (result.meta.fields ?? []).filter((header) => header && header.trim() !== "");
  const allRows = result.data.map((row) => stringifyRow(row, headers));

  return finalize(headers, allRows);
}

function parseExcel(data: ArrayBuffer): ParsedSheet {
  const workbook = XLSX.read(data, { type: "array", cellDates: false, cellFormula: false, cellNF: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("El libro de Excel no contiene ninguna hoja.");

  const sheet = workbook.Sheets[sheetName];
  writeDatesAsIso(sheet);
  const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "" });

  return sheetFromMatrix(matrix);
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

/**
 * Convierte una tabla de celdas en cabeceras y filas. La primera fila con algo
 * escrito es la de cabeceras; las filas vacías se saltan.
 */
export function sheetFromMatrix(matrix: unknown[][]): ParsedSheet {
  const headerRow = matrix.find((row) => row.some((cell) => String(cell ?? "").trim() !== ""));
  if (!headerRow) return { headers: [], rows: [], totalRows: 0, truncated: false };

  // Dos columnas con el mismo nombre no pueden pisarse: la segunda lleva su número.
  const seen = new Set<string>();
  const headers = headerRow.map((cell, index) => {
    let name = String(cell ?? "").trim() || `Columna ${index + 1}`;
    if (seen.has(name)) name = `${name} (${index + 1})`;
    seen.add(name);
    return name;
  });
  const startIndex = matrix.indexOf(headerRow) + 1;

  const allRows: Array<Record<string, string>> = [];
  for (const row of matrix.slice(startIndex)) {
    if (!row.some((cell) => String(cell ?? "").trim() !== "")) continue;
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = String(row[index] ?? "").trim();
    });
    allRows.push(record);
  }

  return finalize(headers, allRows);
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

function stringifyRow(row: Record<string, unknown>, headers: string[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const header of headers) {
    const value = row[header];
    record[header] = value === null || value === undefined ? "" : String(value).trim();
  }
  return record;
}

function finalize(headers: string[], rows: Array<Record<string, string>>): ParsedSheet {
  const truncated = rows.length > MAX_IMPORT_ROWS;
  return {
    headers,
    rows: truncated ? rows.slice(0, MAX_IMPORT_ROWS) : rows,
    totalRows: rows.length,
    truncated,
  };
}

/**
 * Deduce a qué campo corresponde cada columna a partir de su nombre.
 * Las columnas que no encajan con ningún alias conocido se proponen como campo
 * personalizado, para no perder información del fichero original.
 */
export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<string>();

  for (const header of headers) {
    const normalized = normalizeKey(header);
    let matched: string | null = null;

    for (const [field, aliases] of Object.entries(IMPORT_FIELD_ALIASES)) {
      if (used.has(field)) continue;
      if (aliases.some((alias) => normalizeKey(alias) === normalized)) {
        matched = field;
        break;
      }
    }

    if (matched) {
      mapping[header] = matched;
      used.add(matched);
    } else {
      mapping[header] = `custom:${header}`;
    }
  }

  // Sin columna de email no hay importación posible: si ningún alias encajó,
  // probamos con la primera columna que contenga una arroba en su nombre.
  if (!Object.values(mapping).includes("email")) {
    const candidate = headers.find((header) => normalizeKey(header).includes("mail"));
    if (candidate) mapping[candidate] = "email";
  }

  return mapping;
}
