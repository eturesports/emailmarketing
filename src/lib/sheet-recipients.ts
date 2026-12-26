/**
 * Destinatarios desde una hoja de Google, sin pasar por el importador: qué
 * columna es cada cosa y qué datos quedan disponibles para personalizar el correo.
 */
import { MERGE_FIELDS } from "./constants";
import { type ColumnMapping, guessMapping } from "./spreadsheet";

/** Columna que se añade a cada fila cuando la fecha del permiso se da en el formulario. */
export const FORM_DATE_COLUMN = "Fecha del permiso (formulario)";

export type SheetTag = { column: string; key: string };

export type SheetPlan = {
  mapping: ColumnMapping;
  /** Columna con las direcciones, o null si no se ha reconocido ninguna. */
  emailColumn: string | null;
  /** Columna con la fecha del permiso de cada fila, si la hoja la trae. */
  dateColumn: string | null;
};

export function sheetPlan(headers: string[]): SheetPlan {
  const mapping = guessMapping(headers);
  const find = (target: string) => headers.find((header) => mapping[header] === target) ?? null;
  return { mapping, emailColumn: find("email"), dateColumn: find("consentAt") };
}

/** Cambia cuál es la columna de las direcciones; la anterior pasa a ser un dato más. */
export function withEmailColumn(mapping: ColumnMapping, column: string): ColumnMapping {
  return Object.fromEntries(
    Object.entries(mapping).map(([header, target]) => {
      if (header === column) return [header, "email"];
      return [header, target === "email" ? `custom:${header}` : target];
    }),
  );
}

const STANDARD = new Set<string>(MERGE_FIELDS.map((field) => field.key));

/** Lo que se podrá escribir entre llaves en el correo, columna a columna. */
export function sheetTags(mapping: ColumnMapping): SheetTag[] {
  const tags: SheetTag[] = [];
  for (const [column, target] of Object.entries(mapping)) {
    if (target === "email" || target === "ignore") continue;
    if (target.startsWith("custom:")) tags.push({ column, key: target.slice("custom:".length).trim() });
    else if (STANDARD.has(target)) tags.push({ column, key: target });
  }
  return tags.filter((tag) => tag.key);
}

/** Los campos personalizados nuevos, para ofrecerlos en el editor sin recargar. */
export function customKeys(mapping: ColumnMapping): string[] {
  return Object.values(mapping)
    .filter((target) => target.startsWith("custom:"))
    .map((target) => target.slice("custom:".length).trim())
    .filter(Boolean);
}

/**
 * El mapeo y las filas tal como van al importador. Si la hoja no trae la fecha
 * del permiso, se añade a cada fila la del formulario.
 */
export function sheetPayload(
  mapping: ColumnMapping,
  rows: Array<Record<string, string>>,
  formDate: string | null,
): { mapping: ColumnMapping; rows: Array<Record<string, string>> } {
  if (!formDate) return { mapping, rows };
  return {
    mapping: { ...mapping, [FORM_DATE_COLUMN]: "consentAt" },
    rows: rows.map((row) => ({ ...row, [FORM_DATE_COLUMN]: formDate })),
  };
}
