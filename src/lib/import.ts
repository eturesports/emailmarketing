import { prisma } from "./db";
import { addToList } from "./list-membership";
import { syncCompanies } from "./company";
import { contactKindLabel, isContactKind, parseContactKind } from "./contact-kind";
import { CONTACT_STATUS } from "./constants";
import { hasConsent, parseConsentDate, type DateOrder } from "./consent";
import { isRetired, retiredFields, suppressionFor } from "./suppression";
import type { ColumnMapping } from "./spreadsheet";
import { isValidEmail, normalizeEmail } from "./utils";
import { VERIFICATION, verifyEmails } from "./verify";

export type ImportOptions = {
  rows: Array<Record<string, string>>;
  mapping: ColumnMapping;
  listIds: string[];
  /** Si es true, los contactos existentes se actualizan con los datos nuevos. */
  updateExisting: boolean;
  /** Tipo (COACH, PLAYER, PARENT) para las filas que no traen el suyo. */
  kind?: string | null;
  /** Origen del permiso para las filas que no traen el suyo. */
  consentSource?: string;
  /** Cómo leer las fechas tipo 03/04/2026. */
  dateOrder: DateOrder;
  /** Importación a la que se suma esta tanda. Sin él se crea una nueva. */
  jobId?: string;
  /** Filas del fichero anteriores a esta tanda, para numerar bien los avisos. */
  rowOffset?: number;
  /** Si es true, se comprueban las direcciones (dominio, erratas, desechables). */
  verify?: boolean;
  userId: string;
  filename: string;
};

export type ImportResult = {
  jobId: string;
  totalRows: number;
  imported: number;
  updated: number;
  skipped: number;
  invalid: number;
  /** Cuántas direcciones quedaron marcadas como no válidas o dudosas. */
  verifiedInvalid: number;
  verifiedRisky: number;
  /** Contactos del fichero que se quedan sin origen o sin fecha de permiso. */
  withoutConsent: number;
  errors: Array<{ row: number; email: string; reason: string }>;
};

const MAX_REPORTED_ERRORS = 100;

/** Ejecuta la importación: crea o actualiza contactos y los añade a las listas. */
export async function runImport(options: ImportOptions): Promise<ImportResult> {
  const { rows, mapping, listIds, updateExisting, userId, filename, verify = true, rowOffset = 0 } = options;

  const emailColumn = Object.keys(mapping).find((column) => mapping[column] === "email");
  if (!emailColumn) {
    throw new Error("Tienes que indicar qué columna contiene el email.");
  }

  // Se comprueban todas las direcciones de una vez antes de tocar la base:
  // así se resuelve cada dominio una sola vez y el resultado ya viene listo
  // para guardarlo junto al contacto.
  const checks = new Map<string, { verification: string; reason: string | null }>();

  if (verify) {
    const candidates = [
      ...new Set(
        rows
          .map((row) => normalizeEmail(row[emailColumn] ?? ""))
          .filter((email) => email && isValidEmail(email)),
      ),
    ];

    for (const result of await verifyEmails(candidates)) {
      checks.set(result.email, { verification: result.verification, reason: result.reason });
    }
  }

  const errors: ImportResult["errors"] = [];
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let invalid = 0;
  let withoutConsent = 0;

  // Deduplicamos dentro del propio fichero: si el CSV trae el mismo correo tres
  // veces, se procesa una sola y las repeticiones cuentan como omitidas.
  const seen = new Set<string>();

  for (const [index, row] of rows.entries()) {
    const rawEmail = row[emailColumn] ?? "";
    const email = normalizeEmail(rawEmail);

    if (!email) {
      invalid += 1;
      pushError(errors, { row: rowOffset + index + 2, email: rawEmail, reason: "Fila sin email" });
      continue;
    }
    if (!isValidEmail(email)) {
      invalid += 1;
      pushError(errors, { row: rowOffset + index + 2, email: rawEmail, reason: "Email con formato no válido" });
      continue;
    }
    if (seen.has(email)) {
      skipped += 1;
      continue;
    }
    seen.add(email);

    const { fields: mapped, customFields } = mapRow(row, mapping);
    const { consentSource: rowSource, consentAt: rowDate, kind: rowKind, ...fields } = mapped;
    // El tipo de la fila manda; si no lo dice, vale el elegido para todo el fichero.
    const kindValue = parseContactKind(rowKind) ?? (isContactKind(options.kind) ? options.kind : null);
    const kind = kindValue ? { kind: kindValue } : {};
    const consentSource = rowSource || options.consentSource?.trim() || null;
    const consentAt = rowDate ? parseConsentDate(rowDate, options.dateOrder) : null;
    // Sólo se guarda completo: medio permiso no es un permiso, y pisaría uno bueno.
    const consent = consentSource && consentAt ? { consentSource, consentAt } : {};
    const check = checks.get(email);
    const verification = check
      ? { verification: check.verification, verificationReason: check.reason, verifiedAt: new Date() }
      : {};

    // Los CSV de esta app y los de otras herramientas traen el estado: quien ya se
    // había dado de baja allí tampoco entra como suscrito aquí.
    const fileStatus = Object.values(row)
      .map((value) => value.trim().toUpperCase())
      .find(isRetired);

    try {
      const existing = await prisma.contact.findUnique({ where: { email } });

      if (existing) {
        if (!hasConsent({ ...existing, ...(updateExisting ? consent : {}) })) withoutConsent += 1;

        if (fileStatus && existing.status === CONTACT_STATUS.SUBSCRIBED) {
          await prisma.contact.update({ where: { id: existing.id }, data: retiredFields(fileStatus) });
        }

        // Importado de verdad, deja de ser alguien que sólo estaba en una hoja enlazada.
        if (existing.source === "sheet") {
          await prisma.contact.update({ where: { id: existing.id }, data: { source: "import" } });
        }

        if (!updateExisting) {
          // Sin tocar sus datos, quien no tenía tipo se queda con el de esta importación.
          if (kindValue && !existing.kind) await prisma.contact.update({ where: { id: existing.id }, data: kind });
          skipped += 1;
          await linkToLists(existing.id, listIds);
          continue;
        }

        const mergedCustom = { ...safeParse(existing.customFields), ...customFields };
        await prisma.contact.update({
          where: { id: existing.id },
          data: {
            ...stripEmpty(fields),
            ...kind,
            ...verification,
            ...consent,
            // El estado no se toca: una importación nunca deshace una baja.
            customFields: JSON.stringify(mergedCustom),
          },
        });
        await linkToLists(existing.id, listIds);
        updated += 1;
      } else {
        const retired = fileStatus ?? (await suppressionFor(email));
        const created = await prisma.contact.create({
          data: {
            email,
            ...stripEmpty(fields),
            ...kind,
            ...verification,
            ...consent,
            customFields: JSON.stringify(customFields),
            source: "import",
            ...(retired ? retiredFields(retired) : {}),
          },
        });
        await linkToLists(created.id, listIds, true);
        if (!hasConsent(created)) withoutConsent += 1;
        imported += 1;
      }
    } catch (error) {
      invalid += 1;
      pushError(errors, {
        row: rowOffset + index + 2,
        email,
        reason: error instanceof Error ? error.message : "Error al guardar el contacto",
      });
    }
  }

  let verifiedInvalid = 0;
  let verifiedRisky = 0;
  for (const email of seen) {
    const check = checks.get(email);
    if (check?.verification === VERIFICATION.INVALID) verifiedInvalid += 1;
    if (check?.verification === VERIFICATION.RISKY) verifiedRisky += 1;
  }

  // Las empresas nuevas del fichero pasan a tener ficha, y sus contactos quedan enlazados.
  await syncCompanies();

  const counts = { totalRows: rows.length, imported, updated, skipped, invalid };
  const job = options.jobId
    ? await prisma.importJob.update({
        where: { id: options.jobId, userId },
        data: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, { increment: value }])),
      })
    : await prisma.importJob.create({
        data: {
          filename,
          userId,
          ...counts,
          status: "DONE",
          errors: JSON.stringify(errors),
          listIds: JSON.stringify(listIds),
        },
      });

  return { jobId: job.id, ...counts, verifiedInvalid, verifiedRisky, withoutConsent, errors };
}

function pushError(errors: ImportResult["errors"], entry: ImportResult["errors"][number]): void {
  if (errors.length < MAX_REPORTED_ERRORS) errors.push(entry);
}

function mapRow(
  row: Record<string, string>,
  mapping: ColumnMapping,
): { fields: Record<string, string>; customFields: Record<string, string> } {
  const fields: Record<string, string> = {};
  const customFields: Record<string, string> = {};

  for (const [column, target] of Object.entries(mapping)) {
    const value = (row[column] ?? "").trim();
    if (!value || target === "ignore" || target === "email") continue;

    if (target.startsWith("custom:")) {
      const name = target.slice("custom:".length).trim();
      if (name) customFields[name] = value;
    } else {
      fields[target] = value;
    }
  }

  return { fields, customFields };
}

/** Quita las claves vacías para no sobrescribir datos buenos con celdas en blanco. */
function stripEmpty(fields: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ""));
}

function safeParse(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function linkToLists(contactId: string, listIds: string[], isNew = false): Promise<void> {
  if (listIds.length === 0) return;

  // Quien dejó una de estas listas y salió de ella entra de baja. Se mira antes
  // para no abrir una transacción por fila: una importación trae miles.
  if (!isNew && (await prisma.listOptOut.count({ where: { contactId, listId: { in: listIds } } })) > 0) {
    for (const listId of listIds) await addToList(listId, [contactId]);
    return;
  }
  await prisma.listMembership.createMany({ data: listIds.map((listId) => ({ listId, contactId })), skipDuplicates: true });
}

/** Genera un CSV de ejemplo para descargar desde la pantalla de importación. */
export function buildSampleCsv(): string {
  return [
    "email,nombre,apellidos,empresa,cargo,origen del permiso,fecha del permiso",
    "john.smith@example.com,John,Smith,Example University,Head Coach,Formulario web,2026-09-14",
    "mary.jones@example.com,Mary,Jones,Example College,Assistant Coach,Showcase Dallas,2026-10-03",
    "luis.perez@example.com,Luis,Pérez,Club Ejemplo,Coach,Inscripción por email,2026-11-20",
  ].join("\n");
}

/** Exporta contactos a CSV, incluyendo sus campos personalizados. */
export function contactsToCsv(
  contacts: Array<{
    email: string;
    firstName: string | null;
    lastName: string | null;
    kind?: string | null;
    company: string | null;
    jobTitle: string | null;
    team?: string | null;
    league?: string | null;
    phone: string | null;
    country: string | null;
    status: string;
    consentSource: string | null;
    consentAt: Date | null;
    customFields: string;
    createdAt: Date;
  }>,
): string {
  const customKeys = new Set<string>();
  for (const contact of contacts) {
    for (const key of Object.keys(safeParse(contact.customFields))) customKeys.add(key);
  }

  const baseHeaders = ["email", "nombre", "apellidos", "tipo", "universidad", "rol", "equipo", "liga", "telefono", "pais", "estado", "origen del permiso", "fecha del permiso", "alta"];
  const headers = [...baseHeaders, ...customKeys];

  const lines = [headers.map(csvCell).join(",")];

  for (const contact of contacts) {
    const custom = safeParse(contact.customFields);
    const row = [
      contact.email,
      contact.firstName ?? "",
      contact.lastName ?? "",
      contactKindLabel(contact.kind) ?? "",
      contact.company ?? "",
      contact.jobTitle ?? "",
      contact.team ?? "",
      contact.league ?? "",
      contact.phone ?? "",
      contact.country ?? "",
      contact.status,
      contact.consentSource ?? "",
      contact.consentAt?.toISOString().slice(0, 10) ?? "",
      contact.createdAt.toISOString(),
      ...[...customKeys].map((key) => custom[key] ?? ""),
    ];
    lines.push(row.map(csvCell).join(","));
  }

  return lines.join("\n");
}

export function csvCell(value: string): string {
  // Prefijo defensivo contra la inyección de fórmulas al abrir el CSV en Excel:
  // una celda que empiece por = + - @ se ejecutaría como fórmula.
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}
