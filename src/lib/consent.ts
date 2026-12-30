/**
 * Permiso para escribir a un contacto.
 *
 * Resend exige un alta explícita y puede cerrar la cuenta si no la hay, así que
 * cada contacto lleva de dónde salió su permiso y cuándo lo dio. Que una
 * dirección sea pública no es un permiso.
 *
 * Este módulo no importa nada del servidor: también lo usa el navegador.
 */

import type { Contact } from "@prisma/client";
import { CONTACT_STATUS, MAILBOX, VERIFICATION } from "./constants";

/** Cómo leer `03/04/2026`: 3 de abril (DMY, España) o 4 de marzo (MDY, EE. UU.). */
export type DateOrder = "DMY" | "MDY";

/** Filtro de Prisma equivalente a `hasConsent`. */
export const CONSENT_FILTER = { consentSource: { not: null }, consentAt: { not: null } } as const;

export function hasConsent(contact: { consentSource: string | null; consentAt: Date | string | null }): boolean {
  return Boolean(contact.consentSource?.trim()) && Boolean(contact.consentAt);
}

/**
 * Lee la fecha de un permiso. Devuelve null si no se entiende sin ambigüedad:
 * es preferible dejar un contacto sin enviar que inventarle una fecha.
 */
export function parseConsentDate(raw: string, order: DateOrder, now = new Date()): Date | null {
  const value = raw.trim();

  let parts: [year: number, month: number, day: number] | null = null;
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(value);
  const localMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ ,].*)?$/.exec(value);

  if (isoMatch) {
    parts = [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])];
  } else if (localMatch) {
    const [first, second, year] = [Number(localMatch[1]), Number(localMatch[2]), Number(localMatch[3])];
    parts = order === "DMY" ? [year, second, first] : [year, first, second];
  }
  if (!parts) return null;

  const [year, month, day] = parts;
  // Mediodía UTC: así la fecha se lee igual en Madrid y en California.
  const date = new Date(Date.UTC(year, month - 1, day, 12));

  // Date acepta «31 de febrero» y lo convierte en marzo; aquí se rechaza.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (year < 2000 || date.getTime() > now.getTime() + 86_400_000) return null;
  return date;
}

/** Última comprobación antes de enviar: pudo cambiar después de entrar en la cola. */
export function canReceive(contact: Pick<Contact, "status" | "verification" | "consentSource" | "consentAt"> & { mailboxResult?: string | null }): boolean {
  return (
    contact.status === CONTACT_STATUS.SUBSCRIBED &&
    contact.verification !== VERIFICATION.INVALID &&
    contact.mailboxResult !== MAILBOX.MISSING &&
    hasConsent(contact)
  );
}

export const SKIP_REASON = "El contacto ya no está suscrito, su dirección no es válida o no consta su permiso.";
