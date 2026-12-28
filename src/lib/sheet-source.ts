/**
 * Campañas que envían directamente a las personas de una hoja de Google.
 *
 * La campaña queda enlazada a una pestaña. Al leerla, de cada fila se guarda
 * la dirección (como contacto mínimo, para que funcionen la baja y los
 * rebotes) y sus datos, aparte, sólo para personalizar el correo de esta
 * campaña. Nada pasa por el importador ni cambia la ficha de un contacto que
 * ya existía.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";
import { hasConsent, parseConsentDate } from "./consent";
import { CONTACT_STATUS } from "./constants";
import { type ColumnMapping } from "./spreadsheet";
import { isRetired, retiredFields } from "./suppression";
import { isValidEmail, normalizeEmail } from "./utils";

/** Origen de un contacto que sólo existe por estar en una hoja enlazada. */
export const SHEET_CONTACT_SOURCE = "sheet";

/** Filas de la hoja que se leen y guardan en cada petición. */
export const SHEET_SYNC_ROWS = 5000;
/** Filas que se leen para conocer las columnas antes de enlazar. */
export const SHEET_SAMPLE_ROWS = 40;
export const MAX_SHEET_ROWS = 50_000;

export const sheetSourceSchema = z.object({
  url: z.string().max(500),
  title: z.string().max(300),
  tab: z.string().min(1).max(300),
  /** Filas de la cuadrícula de la pestaña, vacías incluidas: hasta dónde leer. */
  gridRows: z.number().int().min(1),
  /** Posición (desde 0) de la fila con los nombres de las columnas. */
  headerRow: z.number().int().min(0),
  /** Nombre de cada columna por posición; null si no tiene. */
  headers: z.array(z.string().max(200).nullable()).max(400),
  mapping: z.record(z.string(), z.string()),
  consentSource: z.string().trim().min(1).max(200),
  /** Fecha del permiso para todos (AAAA-MM-DD), si la hoja no trae la suya. */
  consentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  dateOrder: z.enum(["DMY", "MDY"]),
  /** Cuándo se leyó la hoja por última vez y qué se encontró. */
  syncedAt: z.string().nullable().default(null),
  people: z.number().int().default(0),
  invalid: z.number().int().default(0),
});

export type SheetSource = z.infer<typeof sheetSourceSchema>;

export function parseSheetSource(value: unknown): SheetSource | null {
  const parsed = sheetSourceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Los nombres de las columnas a partir de las primeras filas: la primera fila
 * con algo escrito es la de cabeceras. Dos columnas con el mismo nombre no se
 * pisan: la segunda lleva su número.
 */
export function sheetHeaders(sample: unknown[][]): { headerRow: number; headers: Array<string | null> } | null {
  const headerRow = sample.findIndex((row) => Array.isArray(row) && row.some((cell) => String(cell ?? "").trim() !== ""));
  if (headerRow < 0) return null;

  const seen = new Set<string>();
  const headers = sample[headerRow].map((cell, column) => {
    let name = String(cell ?? "").trim();
    if (!name) return null;
    if (seen.has(name)) name = `${name} (${column + 1})`;
    seen.add(name);
    return name;
  });
  return { headerRow, headers };
}

export type SheetPerson = {
  email: string;
  /** Lo que se podrá escribir entre llaves: campo fijo o nombre de la columna. */
  data: Record<string, string>;
  consentAt: Date | null;
};

/**
 * Las personas de una tanda de filas. `firstRow` es la posición en la hoja de
 * la primera fila de `values`; la cabecera y lo que haya encima se saltan.
 */
export function sheetPeople(
  values: unknown[][],
  firstRow: number,
  source: Pick<SheetSource, "headerRow" | "headers" | "mapping" | "consentDate" | "dateOrder">,
): { people: SheetPerson[]; invalid: number } {
  const formDate = source.consentDate ? parseConsentDate(source.consentDate, "DMY") : null;
  const people = new Map<string, SheetPerson>();
  let invalid = 0;

  values.forEach((row, index) => {
    if (firstRow + index <= source.headerRow || !Array.isArray(row)) return;
    if (!row.some((cell) => String(cell ?? "").trim() !== "")) return;

    let email = "";
    let rowDate: string | null = null;
    const data: Record<string, string> = {};
    source.headers.forEach((header, column) => {
      if (!header) return;
      const target = source.mapping[header];
      const value = String(row[column] ?? "").trim();
      if (!target || target === "ignore" || !value) return;
      if (target === "email") email = normalizeEmail(value);
      else if (target === "consentAt") rowDate = value;
      else if (target === "consentSource") return;
      else data[target.startsWith("custom:") ? target.slice("custom:".length).trim() : target] = value;
    });

    if (!email || !isValidEmail(email)) {
      invalid += 1;
      return;
    }
    // La misma dirección dos veces: vale la primera fila.
    if (people.has(email)) return;
    const usesRowDate = Object.values(source.mapping).includes("consentAt");
    people.set(email, { email, data, consentAt: usesRowDate ? (rowDate ? parseConsentDate(rowDate, source.dateOrder) : null) : formDate });
  });

  return { people: [...people.values()], invalid };
}

export type SheetSyncResult = { people: number; created: number; withoutConsent: number };

/** La lista interna de la campaña; se crea la primera vez. */
export async function ensureSheetList(campaignId: string): Promise<string> {
  const existing = await prisma.contactList.findUnique({ where: { sheetCampaignId: campaignId }, select: { id: true } });
  const listId =
    existing?.id ??
    (
      await prisma.contactList.create({
        data: { name: `Hoja de la campaña ${campaignId}`, sheetCampaignId: campaignId },
        select: { id: true },
      })
    ).id;
  await prisma.campaignList.createMany({ data: [{ campaignId, listId }], skipDuplicates: true });
  return listId;
}

/** Vacía lo leído de la hoja, para volver a leerla desde el principio. */
export async function clearSheetPeople(campaignId: string): Promise<void> {
  const list = await prisma.contactList.findUnique({ where: { sheetCampaignId: campaignId }, select: { id: true } });
  await prisma.sheetRow.deleteMany({ where: { campaignId } });
  if (list) await prisma.listMembership.deleteMany({ where: { listId: list.id } });
}

/**
 * Guarda una tanda de personas de la hoja, en bloque.
 *
 * Quien no existía nace como contacto mínimo (dirección y permiso), ya retirado
 * si su dirección se había dado de baja o había rebotado antes. A quien ya
 * existía no se le toca nada, salvo apuntar el permiso si no tenía ninguno.
 */
export async function saveSheetPeople(
  campaignId: string,
  listId: string,
  people: SheetPerson[],
  consentSource: string,
): Promise<SheetSyncResult> {
  if (people.length === 0) return { people: 0, created: 0, withoutConsent: 0 };
  const emails = people.map((person) => person.email);

  const retired = new Map(
    (await prisma.suppression.findMany({ where: { email: { in: emails } } }))
      .filter((row) => isRetired(row.status))
      .map((row) => [row.email, row.status] as const),
  );

  const { count: created } = await prisma.contact.createMany({
    data: people.map((person) => {
      const status = retired.get(person.email);
      return {
        email: person.email,
        source: SHEET_CONTACT_SOURCE,
        ...(person.consentAt ? { consentSource, consentAt: person.consentAt } : {}),
        ...(status && isRetired(status) ? retiredFields(status) : {}),
      };
    }),
    skipDuplicates: true,
  });

  // El permiso que declara quien enlaza la hoja vale también para quien ya
  // estaba en la agenda sin ninguno. Uno ya apuntado no se pisa.
  const dated = people.filter((person) => person.consentAt);
  const byDay = new Map<number, string[]>();
  for (const person of dated) {
    const key = person.consentAt!.getTime();
    byDay.set(key, [...(byDay.get(key) ?? []), person.email]);
  }
  for (const [time, group] of byDay) {
    await prisma.contact.updateMany({
      where: { email: { in: group }, OR: [{ consentAt: null }, { consentSource: null }] },
      data: { consentSource, consentAt: new Date(time) },
    });
  }

  const contacts = await prisma.contact.findMany({
    where: { email: { in: emails } },
    select: { id: true, status: true, consentSource: true, consentAt: true },
  });
  await prisma.listMembership.createMany({ data: contacts.map((contact) => ({ listId, contactId: contact.id })), skipDuplicates: true });

  await prisma.sheetRow.deleteMany({ where: { campaignId, email: { in: emails } } });
  await prisma.sheetRow.createMany({
    data: people.map((person) => ({ campaignId, email: person.email, data: person.data as Prisma.InputJsonValue })),
  });

  const withoutConsent = contacts.filter((contact) => contact.status === CONTACT_STATUS.SUBSCRIBED && !hasConsent(contact)).length;
  return { people: people.length, created, withoutConsent };
}

/** Los datos de la hoja de cada dirección, para personalizar el correo. */
export async function sheetDataFor(campaignId: string, emails: string[]): Promise<Map<string, Record<string, string>>> {
  if (emails.length === 0) return new Map();
  const rows = await prisma.sheetRow.findMany({ where: { campaignId, email: { in: emails } } });
  return new Map(rows.map((row) => [row.email, row.data as Record<string, string>]));
}

/** Lo que se puede escribir entre llaves con esta hoja. */
export function sheetFieldKeys(mapping: ColumnMapping): string[] {
  return Object.values(mapping)
    .filter((target) => target.startsWith("custom:"))
    .map((target) => target.slice("custom:".length).trim())
    .filter(Boolean);
}
