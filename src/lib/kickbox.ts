import Papa from "papaparse";
import { prisma } from "./db";
import { MAILBOX, MAILBOX_SERVICE_LABELS, VERIFICATION, type Mailbox, type MailboxServiceId, type Verification } from "./constants";
import { isValidEmail, normalizeEmail } from "./utils";

/**
 * Resultados descargados de Emailable o de Kickbox.
 *
 * Además de preguntar al servicio al enviar (lib/mailbox.ts), se puede cargar
 * el CSV que dejan descargar tras comprobar una lista en su web. De cada fila
 * interesan la dirección, el resultado (`deliverable`, `undeliverable`,
 * `risky`, `unknown`: los dos usan las mismas palabras) y el motivo. Emailable
 * llama a la columna `state`; Kickbox, `result`.
 */

export type KickboxRow = { email: string; mailbox: Mailbox; verification: Verification; reason: string; service: MailboxServiceId };

const RESULTS: Record<string, { mailbox: Mailbox; verification: Verification; label: string }> = {
  deliverable: { mailbox: MAILBOX.EXISTS, verification: VERIFICATION.VALID, label: "existe y recibe correo" },
  undeliverable: { mailbox: MAILBOX.MISSING, verification: VERIFICATION.INVALID, label: "no existe" },
  risky: { mailbox: MAILBOX.DOUBTFUL, verification: VERIFICATION.RISKY, label: "dudosa" },
  unknown: { mailbox: MAILBOX.DOUBTFUL, verification: VERIFICATION.RISKY, label: "no se ha podido comprobar" },
};

const REASONS: Record<string, string> = {
  invalid_email: "la dirección está mal escrita",
  invalid_domain: "el dominio no existe o no recibe correo",
  rejected_email: "el servidor dice que ese buzón no existe",
  accepted_email: "el servidor la acepta",
  low_quality: "calidad baja",
  low_deliverability: "es probable que no llegue",
  no_connect: "no se pudo conectar con su servidor",
  timeout: "su servidor no respondió a tiempo",
  invalid_smtp: "su servidor respondió algo inesperado",
  unavailable_smtp: "su servidor no estaba disponible",
  unexpected_error: "error inesperado al comprobarla",
};

/**
 * Lee un CSV de resultados de Emailable o de Kickbox. Devuelve null si el texto no lo es
 * (no tiene las columnas de dirección y resultado).
 */
export function parseKickboxResults(text: string): KickboxRow[] | null {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { header: false, skipEmptyLines: true });
  const [header, ...rows] = parsed.data;
  if (!header) return null;

  const names = header.map((cell) => String(cell ?? "").trim().toLowerCase());
  const emailAt = names.findIndex((name) => name === "email" || name === "email address" || name === "e-mail");
  const stateAt = names.indexOf("state");
  const service: MailboxServiceId = stateAt >= 0 ? "emailable" : "kickbox";
  const resultAt = stateAt >= 0 ? stateAt : names.indexOf("result");
  if (emailAt < 0 || resultAt < 0) return null;
  const reasonAt = names.indexOf("reason");

  const found = new Map<string, KickboxRow>();
  for (const row of rows) {
    const email = normalizeEmail(String(row[emailAt] ?? ""));
    const result = RESULTS[String(row[resultAt] ?? "").trim().toLowerCase()];
    if (!isValidEmail(email) || !result) continue;
    const reason = reasonAt >= 0 ? String(row[reasonAt] ?? "").trim().toLowerCase() : "";
    found.set(email, {
      email,
      mailbox: result.mailbox,
      verification: result.verification,
      service,
      reason: `${MAILBOX_SERVICE_LABELS[service]}: ${result.label}${REASONS[reason] ? ` (${REASONS[reason]})` : ""}`,
    });
  }
  return [...found.values()];
}

export type KickboxSummary = {
  /** Direcciones distintas con resultado en el fichero. */
  given: number;
  /** Cuántas están en la agenda. */
  contacts: number;
  valid: number;
  risky: number;
  invalid: number;
};

/** Cuenta, y si `save` es true guarda, los resultados en los contactos que estén en la agenda. */
export async function applyKickboxResults(rows: KickboxRow[], save: boolean): Promise<KickboxSummary> {
  const known = await prisma.contact.findMany({ where: { email: { in: rows.map((row) => row.email) } }, select: { email: true } });
  const inBook = new Set(known.map((contact) => contact.email));
  const matched = rows.filter((row) => inBook.has(row.email));

  const count = (status: Verification) => matched.filter((row) => row.verification === status).length;
  const summary: KickboxSummary = {
    given: rows.length,
    contacts: matched.length,
    valid: count(VERIFICATION.VALID),
    risky: count(VERIFICATION.RISKY),
    invalid: count(VERIFICATION.INVALID),
  };
  if (!save) return summary;

  // Pocas combinaciones de resultado y motivo: una escritura por cada una.
  const groups = new Map<string, KickboxRow[]>();
  for (const row of matched) {
    const key = `${row.service}|${row.verification}|${row.reason}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const now = new Date();
  await prisma.$transaction(
    [...groups.values()].map((group) =>
      prisma.contact.updateMany({
        where: { email: { in: group.map((row) => row.email) } },
        data: {
          verification: group[0].verification,
          verificationReason: group[0].reason,
          // El mismo sitio donde lo guarda la comprobación al enviar: no se paga otra vez.
          mailboxResult: group[0].mailbox,
          mailboxCheckedAt: now,
          mailboxService: group[0].service,
          verifiedAt: now,
        },
      }),
    ),
  );
  return summary;
}
