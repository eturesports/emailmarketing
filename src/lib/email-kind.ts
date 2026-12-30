/**
 * Qué tipo de dirección es, sólo con mirarla. Sin dependencias del servidor.
 *
 * Sirve para apartar de una lista lo que más rebota: cuentas de centros
 * escolares, que se cierran al acabar los estudios, y direcciones mal escritas.
 */

export type EmailKind = "PERSONAL" | "TYPO" | "EDUCATION" | "OTHER";

export const EMAIL_KIND_LABELS: Record<EmailKind, string> = {
  PERSONAL: "Correo personal",
  TYPO: "Mal escritos",
  EDUCATION: "Educativos",
  OTHER: "Otros dominios",
};

/** Correo gratuito y de operadoras de internet de casa. */
const PERSONAL_DOMAINS = new Set(
  `gmail.com googlemail.com ymail.com rocketmail.com icloud.com me.com mac.com aol.com aim.com
   protonmail.com proton.me pm.me gmx.com gmx.net gmx.us mail.com email.com zoho.com zohomail.com fastmail.com hey.com
   duck.com usa.net tutanota.com privaterelay.appleid.com mail.ru yandex.com yandex.ru qq.com 163.com 126.com 139.com naver.com hanmail.net
   comcast.net verizon.net att.net sbcglobal.net bellsouth.net pacbell.net swbell.net ameritech.net cox.net charter.net
   spectrum.net optonline.net optimum.net roadrunner.com twc.com rr.com earthlink.net mindspring.com juno.com netzero.net netzero.com
   frontier.com frontiernet.net windstream.net centurylink.net embarqmail.com q.com suddenlink.net tds.net ptd.net rcn.com
   mchsi.com cableone.net wowway.com insightbb.com cableone.net atlanticbb.net hughes.net myfairpoint.net telus.net shaw.ca rogers.com sympatico.ca bell.net videotron.ca`.split(/\s+/),
);

/** Marcas con dominio propio en cada país: yahoo.es, hotmail.co.uk, live.ca… */
const GLOBAL_NAMES = "yahoo|hotmail|outlook|live|msn|aol";
const COUNTRY_DOMAIN = new RegExp(`^(${GLOBAL_NAMES})\\.(com|(?!co$|cm$|om$)[a-z]{2}|co\\.[a-z]{2}|com\\.[a-z]{2})$`);

/** Nombres que se reconocen aunque les baile una letra. */
const BIG_NAMES = ["gmail", "yahoo", "hotmail", "outlook", "icloud"];

/** Se parecen a uno de los grandes, pero son nombres de verdad. */
const REAL_NAMES = new Set(["mail", "email", "ymail", "cloud"]);

/** Dominios que existen pero casi siempre son el `.net` de una operadora mal tecleado. */
const WRONG_ENDING: Record<string, string> = {
  "comcast.com": "comcast.net",
  "sbcglobal.com": "sbcglobal.net",
  "bellsouth.com": "bellsouth.net",
  "optonline.com": "optonline.net",
};

/** Finales que no son de nadie con ese nombre: gmail.con, yahoo.co, hotmail.cm. */
const TYPO_ENDINGS = new Set(["con", "co", "cm", "om", "cmo", "ocm", "comm", "coma", "vom", "xom", "cim", "cpm", "clm", "conm", "coom", "comn", "comcom", "net", "org", "edu", "us"]);

/** ¿Están a una sola errata: una letra de más, de menos, cambiada, o dos cruzadas? */
function oneSlip(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const restA = a.slice(start);
  const restB = b.slice(start);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA.length > 1 && restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/** El dominio que se quiso escribir, o null si no parece una errata. */
export function intendedDomain(domain: string): string | null {
  if (PERSONAL_DOMAINS.has(domain) || COUNTRY_DOMAIN.test(domain)) return null;
  if (WRONG_ENDING[domain]) return WRONG_ENDING[domain];

  const dot = domain.indexOf(".");
  const name = dot < 0 ? domain : domain.slice(0, dot);
  const ending = dot < 0 ? "" : domain.slice(dot + 1);
  if (REAL_NAMES.has(name)) return null;
  const known = BIG_NAMES.find((candidate) => candidate === name) ?? BIG_NAMES.find((candidate) => oneSlip(name, candidate));
  if (known && (ending === "" || ending === "com" || TYPO_ENDINGS.has(ending))) return `${known}.com`;
  // gmailcom, gmail.com.com
  if (BIG_NAMES.some((candidate) => domain === `${candidate}com` || domain === `${candidate}.com.com`)) return `${name.replace(/com$/, "")}.com`;
  return null;
}

/** Gmail no deja crear estas direcciones, así que no puede existir el buzón. */
function impossibleGmail(local: string): boolean {
  const name = local.split("+")[0];
  const letters = name.replace(/\./g, "");
  return letters.length < 6 || letters.length > 30 || !/^[a-z0-9]+$/.test(letters) || /^\.|\.$|\.\./.test(name);
}

const EDUCATION = /\.edu(\.[a-z]{2})?$|\.k12\.|\.ac\.[a-z]{2}$|school|student|academy|college|universi|\bisd|isd\d*\.|\busd\d*\./;

export function classifyEmail(email: string): { kind: EmailKind; suggestion: string | null; reason: string | null } {
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at).trim().toLowerCase();
  const domain = email.slice(at + 1).trim().toLowerCase();

  const intended = intendedDomain(domain);
  if (intended) return { kind: "TYPO", suggestion: `${local}@${intended}`, reason: `¿${intended}?` };
  if ((domain === "gmail.com" || domain === "googlemail.com") && impossibleGmail(local)) {
    return { kind: "TYPO", suggestion: null, reason: "Gmail no admite una dirección así" };
  }
  if (PERSONAL_DOMAINS.has(domain) || COUNTRY_DOMAIN.test(domain) || domain.endsWith(".rr.com")) {
    return { kind: "PERSONAL", suggestion: null, reason: null };
  }
  return { kind: EDUCATION.test(domain) ? "EDUCATION" : "OTHER", suggestion: null, reason: null };
}
