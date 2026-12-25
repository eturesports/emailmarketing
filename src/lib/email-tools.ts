import { isValidEmail, normalizeEmail } from "./utils";

/**
 * Las comprobaciones de la página Herramientas. Son funciones puras: no envían
 * nada a ningún sitio, todo se calcula con lo que se pega en la caja.
 */

/** Expresiones que los filtros de spam ven con malos ojos, en inglés y en español. */
export const SPAM_WORDS = [
  "100% free", "act now", "apply now", "best price", "big bucks", "buy now", "call now", "cash bonus", "cheap",
  "click here", "click below", "congratulations", "dear friend", "double your", "earn money", "exclusive deal",
  "extra cash", "fast cash", "for free", "free gift", "free money", "free trial", "get paid", "guarantee",
  "guaranteed", "hurry", "increase sales", "instant", "limited time", "lowest price", "make money", "miracle",
  "money back", "no cost", "no credit check", "no obligation", "offer expires", "once in a lifetime", "order now",
  "prize", "risk free", "risk-free", "satisfaction guaranteed", "save big", "special promotion", "this is not spam",
  "urgent", "winner", "you have been selected", "you won",
  "100% gratis", "compra ya", "dinero fácil", "garantizado", "gana dinero", "haz clic aquí", "oferta exclusiva",
  "oferta limitada", "sin compromiso", "sin coste", "última oportunidad", "urgente", "has ganado", "premio",
] as const;

export type SpamReport = {
  /** 0 (limpio) a 100 (muy probable que acabe en spam). */
  score: number;
  words: Array<{ word: string; count: number }>;
  notes: string[];
};

export function checkSpam(text: string): SpamReport {
  const lower = text.toLowerCase();
  const words: SpamReport["words"] = [];
  for (const word of SPAM_WORDS) {
    const count = lower.split(word).length - 1;
    if (count > 0) words.push({ word, count });
  }

  const notes: string[] = [];
  const letters = text.replace(/[^a-záéíóúñü]/gi, "");
  const upper = letters.replace(/[^A-ZÁÉÍÓÚÑÜ]/g, "");
  if (letters.length > 40 && upper.length / letters.length > 0.3) notes.push("Hay demasiado texto en mayúsculas.");
  const marks = (text.match(/[!¡]/g) ?? []).length;
  if (marks > 3) notes.push(`Hay ${marks} signos de exclamación.`);
  if (/[$€]{2,}|\${1}\d{3,}/.test(text)) notes.push("Las cifras de dinero llamativas suelen penalizar.");
  const links = (text.match(/https?:\/\//g) ?? []).length;
  if (links > 5) notes.push(`Hay ${links} enlaces: con más de cinco el correo parece publicidad.`);
  if (/bit\.ly|tinyurl|t\.co\/|goo\.gl/i.test(text)) notes.push("Los enlaces acortados se usan mucho en el spam.");

  const hits = words.reduce((total, entry) => total + entry.count, 0);
  const score = Math.min(100, hits * 12 + notes.length * 10);
  return { score, words: words.sort((a, b) => b.count - a.count), notes };
}

export type SubjectReport = { score: number; length: number; good: string[]; issues: string[] };

/** Valora un asunto con reglas conocidas, sin inteligencia artificial. */
export function testSubject(subject: string): SubjectReport {
  const text = subject.trim();
  const good: string[] = [];
  const issues: string[] = [];
  let score = 100;
  const fail = (points: number, message: string) => {
    score -= points;
    issues.push(message);
  };

  if (!text) return { score: 0, length: 0, good, issues: ["Escribe un asunto."] };

  if (text.length > 60) fail(20, `Tiene ${text.length} caracteres: en el móvil se corta a partir de unos 40.`);
  else if (text.length > 45) fail(8, "Es algo largo: en el móvil puede cortarse.");
  else if (text.length < 12) fail(12, "Es muy corto: cuesta saber de qué va el correo.");
  else good.push("La longitud es buena para verse entera en el móvil.");

  const words = text.split(/\s+/);
  const shouting = words.filter((word) => word.length > 3 && word === word.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(word));
  if (shouting.length > 0) fail(15, "Evita palabras enteras en mayúsculas.");

  const marks = (text.match(/[!¡?¿]/g) ?? []).length;
  if (marks > 2) fail(12, "Demasiados signos de exclamación o interrogación.");

  const spam = checkSpam(text);
  if (spam.words.length > 0) {
    fail(Math.min(30, spam.words.length * 15), `Contiene expresiones de spam: ${spam.words.map((entry) => entry.word).join(", ")}.`);
  } else good.push("No contiene expresiones típicas de spam.");

  if (/^(re|fwd?|rv):/i.test(text)) fail(15, "No empieces con RE: o FW: si no es una respuesta de verdad.");
  if (/\{\{\s*\w+\s*\}\}/.test(text)) good.push("Está personalizado con un dato del contacto.");
  if ((text.match(/\p{Extended_Pictographic}/gu) ?? []).length > 1) fail(8, "Con más de un emoji el asunto parece publicidad.");

  return { score: Math.max(0, score), length: text.length, good, issues };
}

export type DedupeReport = { unique: string[]; duplicates: number; invalid: string[] };

/** Limpia una lista de direcciones pegada tal cual: una por línea o separadas por comas. */
export function dedupeEmails(text: string): DedupeReport {
  const seen = new Set<string>();
  const invalid: string[] = [];
  let duplicates = 0;

  for (const raw of text.split(/[\s,;]+/)) {
    const value = raw.trim().replace(/^<|>$/g, "");
    if (!value) continue;
    const email = normalizeEmail(value);
    if (!isValidEmail(email)) {
      invalid.push(value);
      continue;
    }
    if (seen.has(email)) duplicates += 1;
    else seen.add(email);
  }

  return { unique: [...seen], duplicates, invalid };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** La versión en texto de un correo en HTML, con los enlaces a la vista. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_match, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, "").trim();
      return !text || text === href || href.startsWith("mailto:") ? text || href : `${text} (${href})`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol|section|article)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (match, name: string) => ENTITIES[name] ?? match)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A partir de este tamaño Gmail corta el correo y esconde el resto tras un enlace. */
export const GMAIL_CLIP_BYTES = 102 * 1024;

export function emailSize(html: string): { bytes: number; clipped: boolean; percent: number } {
  const bytes = new TextEncoder().encode(html).length;
  return { bytes, clipped: bytes > GMAIL_CLIP_BYTES, percent: Math.min(100, (bytes / GMAIL_CLIP_BYTES) * 100) };
}

export function mailtoLink(fields: { to: string; cc?: string; bcc?: string; subject?: string; body?: string }): string {
  const params = (["cc", "bcc", "subject", "body"] as const)
    .filter((key) => fields[key]?.trim())
    .map((key) => `${key}=${encodeURIComponent(fields[key]!.trim())}`);
  return `mailto:${fields.to.trim()}${params.length > 0 ? `?${params.join("&")}` : ""}`;
}
