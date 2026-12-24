/**
 * Revisión de las filas antes de importarlas.
 *
 * Se hace en el navegador, sobre el fichero ya leído, para que los problemas se
 * vean y se corrijan antes de guardar nada. Las reglas son las mismas que
 * aplica después el servidor (`lib/import`): aquí sólo se adelantan.
 *
 * Este módulo no importa nada del servidor.
 */

import { parseConsentDate, type DateOrder } from "./consent";
import { isValidEmail, normalizeEmail } from "./utils";

/** Problemas de una fila, como bits: una fila puede tener un error y además el aviso. */
export const PROBLEM = {
  /** Error: la fila no trae email. */
  EMAIL_MISSING: 1,
  /** Error: el email está mal escrito. */
  EMAIL_INVALID: 2,
  /** Error: el mismo email ya salió en una fila anterior. */
  EMAIL_REPEATED: 4,
  /** Aviso: no consta el permiso (falta el origen, o la fecha falta o no se entiende). */
  NO_CONSENT: 8,
} as const;

/** Los tres errores. Una fila con alguno no llega a guardarse. */
export const ERROR_MASK = PROBLEM.EMAIL_MISSING | PROBLEM.EMAIL_INVALID | PROBLEM.EMAIL_REPEATED;

export type CheckOptions = {
  /** Columna → destino, el mismo mapeo que se manda al servidor. */
  mapping: Record<string, string>;
  /** Origen del permiso para las filas que no traen el suyo. */
  consentSource?: string;
  dateOrder: DateOrder;
  now?: Date;
};

export type CheckSummary = {
  total: number;
  /** Filas sin ningún problema. */
  ready: number;
  /** Filas con algún error: no se importarán. */
  withErrors: number;
  emailMissing: number;
  emailInvalid: number;
  emailRepeated: number;
  /** Filas sin errores que se guardarán sin permiso. */
  withoutConsent: number;
};

export type CheckResult = {
  /** Los problemas de cada fila, en el mismo orden que las filas. */
  flags: Uint8Array;
  summary: CheckSummary;
};

const columnFor = (mapping: Record<string, string>, target: string) =>
  Object.keys(mapping).find((column) => mapping[column] === target);

/** Revisa todas las filas de una pasada. */
export function checkRows(rows: ReadonlyArray<Record<string, string>>, options: CheckOptions): CheckResult {
  const emailColumn = columnFor(options.mapping, "email");
  const sourceColumn = columnFor(options.mapping, "consentSource");
  const dateColumn = columnFor(options.mapping, "consentAt");
  const fileSource = options.consentSource?.trim() ?? "";
  const now = options.now ?? new Date();

  const flags = new Uint8Array(rows.length);
  const summary: CheckSummary = {
    total: rows.length,
    ready: 0,
    withErrors: 0,
    emailMissing: 0,
    emailInvalid: 0,
    emailRepeated: 0,
    withoutConsent: 0,
  };
  const seen = new Set<string>();
  // La misma fecha se repite en miles de filas: se lee una vez.
  const readable = new Map<string, boolean>();

  rows.forEach((row, index) => {
    let flag = 0;

    const email = normalizeEmail(emailColumn ? (row[emailColumn] ?? "") : "");
    if (!email) {
      flag |= PROBLEM.EMAIL_MISSING;
      summary.emailMissing += 1;
    } else if (!isValidEmail(email)) {
      flag |= PROBLEM.EMAIL_INVALID;
      summary.emailInvalid += 1;
    } else if (seen.has(email)) {
      flag |= PROBLEM.EMAIL_REPEATED;
      summary.emailRepeated += 1;
    } else {
      seen.add(email);
    }

    const source = (sourceColumn ? (row[sourceColumn] ?? "").trim() : "") || fileSource;
    const rawDate = dateColumn ? (row[dateColumn] ?? "").trim() : "";
    let dated = false;
    if (rawDate) {
      const known = readable.get(rawDate);
      dated = known ?? Boolean(parseConsentDate(rawDate, options.dateOrder, now));
      if (known === undefined) readable.set(rawDate, dated);
    }
    if (!source || !dated) flag |= PROBLEM.NO_CONSENT;

    if (flag & ERROR_MASK) summary.withErrors += 1;
    else if (flag & PROBLEM.NO_CONSENT) summary.withoutConsent += 1;
    else summary.ready += 1;

    flags[index] = flag;
  });

  return { flags, summary };
}

/** El error de una fila en palabras, o null si no tiene ninguno. */
export function errorLabel(flag: number): string | null {
  if (flag & PROBLEM.EMAIL_MISSING) return "Falta el email";
  if (flag & PROBLEM.EMAIL_INVALID) return "Email mal escrito";
  if (flag & PROBLEM.EMAIL_REPEATED) return "Email repetido";
  return null;
}

/** Las filas que quedan al quitar las que tienen errores. */
export function withoutErrors<T>(items: readonly T[], flags: Uint8Array): T[] {
  return items.filter((_, index) => !(flags[index] & ERROR_MASK));
}
