import { Resolver } from "node:dns/promises";

/**
 * Diagnóstico de entrega de un remitente.
 *
 * Mira lo que cualquier servidor de correo puede ver desde fuera: los registros
 * DNS del dominio y la propia dirección. No mide en qué bandeja cae un correo;
 * eso sólo lo sabe quien lo recibe.
 */

import { isValidEmail } from "./utils";
import { isDisposableDomain, suggestDomain } from "./verify";

export type CheckState = "ok" | "warn" | "fail" | "unknown";
export type Check = { id: string; label: string; state: CheckState; detail: string };

/** Lo que se ha podido leer del DNS. `null` = no se pudo consultar. */
export type DnsFacts = {
  mx: string[] | null;
  spf: string | null | undefined;
  dkimSelector: string | null | undefined;
  dmarc: string | null | undefined;
  bimi: string | null | undefined;
  /** Listas negras de dominios en las que aparece; null si no se pudo consultar. */
  blocklists: string[] | null;
};

const FREE_PROVIDERS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "yahoo.es", "icloud.com",
  "aol.com", "gmx.com", "proton.me", "protonmail.com", "msn.com", "me.com",
]);
const ROLE_PREFIXES = new Set([
  "info", "admin", "contact", "contacto", "hello", "hola", "marketing", "sales", "ventas", "support", "soporte",
  "noreply", "no-reply", "office", "team", "news", "newsletter", "press", "prensa",
]);
const STANDARD_TLDS = new Set(["com", "org", "net", "edu", "es", "eu", "io", "co", "us", "uk", "de", "fr", "it", "pt", "mx"]);
/** Selectores DKIM de los proveedores que usa la plataforma y los más corrientes. */
const DKIM_SELECTORS = ["resend", "google", "selector1", "selector2", "s1", "k1", "default"];

/** El dominio que se registra: `programs.eturesports.com` → `eturesports.com`. */
export function organizationDomain(domain: string): string {
  const parts = domain.split(".");
  const compound = parts.length > 2 && /^(co|com|org|net|ac|gov|edu)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts.slice(compound ? -3 : -2).join(".");
}

export function dmarcPolicy(record: string | null | undefined): "reject" | "quarantine" | "none" | null {
  const match = record?.match(/\bp\s*=\s*(reject|quarantine|none)/i);
  return match ? (match[1].toLowerCase() as "reject" | "quarantine" | "none") : null;
}

/** Convierte lo leído en la lista de comprobaciones. Función pura, para poder probarla. */
export function diagnose(email: string, facts: DnsFacts): Check[] {
  const [local = "", domain = ""] = email.toLowerCase().split("@");
  const checks: Check[] = [];
  const add = (id: string, label: string, state: CheckState, detail: string) => checks.push({ id, label, state, detail });
  const unknown = "No se ha podido consultar ahora mismo. Vuelve a comprobarlo en unos minutos.";

  if (facts.spf === undefined) add("spf", "Protección SPF", "unknown", unknown);
  else if (!facts.spf) add("spf", "Falta el registro SPF", "fail", "SPF dice qué servidores pueden enviar en nombre del dominio. Sin él, muchos correos acaban en spam.");
  else if (/[-~]all/.test(facts.spf)) add("spf", "SPF configurado", "ok", facts.spf);
  else add("spf", "SPF demasiado abierto", "warn", `El registro no termina en ~all ni en -all, así que no protege: ${facts.spf}`);

  if (facts.dkimSelector === undefined) add("dkim", "Firma DKIM", "unknown", unknown);
  else if (!facts.dkimSelector) add("dkim", "No se ha encontrado la firma DKIM", "fail", "DKIM firma cada correo para demostrar que es vuestro. Se configura al verificar el dominio en el proveedor de envío.");
  else add("dkim", "Firma DKIM detectada", "ok", `Selector «${facts.dkimSelector}».`);

  const policy = dmarcPolicy(facts.dmarc);
  if (facts.dmarc === undefined) add("dmarc", "Protección DMARC", "unknown", unknown);
  else if (!facts.dmarc || !policy) add("dmarc", "Falta el registro DMARC", "fail", "DMARC dice qué hacer con los correos que se hacen pasar por vosotros. Gmail y Yahoo lo exigen a quien envía mucho.");
  else if (policy === "none") add("dmarc", "Protección DMARC parcial", "warn", "La política es p=none: avisa, pero no impide que otros envíen en vuestro nombre. Cuando todo llegue bien, conviene subirla a quarantine.");
  else add("dmarc", "DMARC protege el dominio", "ok", `Política p=${policy}.`);

  if (facts.blocklists === null) add("blocklist", "Listas negras", "unknown", unknown);
  else if (facts.blocklists.length > 0) add("blocklist", "El dominio está en una lista negra", "fail", `Aparece en: ${facts.blocklists.join(", ")}. Hay que pedir la retirada antes de seguir enviando.`);
  else add("blocklist", "No está en listas negras", "ok", "No aparece en las listas de dominios consultadas.");

  if (facts.mx === null) add("mx", "Registros MX", "unknown", unknown);
  else if (facts.mx.length === 0) add("mx", "El dominio no recibe correo", "warn", "No tiene registros MX. Las respuestas sólo llegarán si la campaña indica otra dirección en «Responder a».");
  else add("mx", "El dominio recibe correo", "ok", facts.mx.slice(0, 3).join(", "));

  if (facts.bimi === undefined) add("bimi", "Logotipo BIMI", "unknown", unknown);
  else if (!facts.bimi) add("bimi", "Sin registro BIMI", "warn", "BIMI muestra vuestro logotipo junto al correo en algunas bandejas. Es opcional y exige DMARC en quarantine o reject.");
  else add("bimi", "Logotipo BIMI configurado", "ok", facts.bimi);

  if (FREE_PROVIDERS.has(domain)) add("free", "Dirección de un proveedor gratuito", "fail", "Las campañas enviadas desde direcciones gratuitas se bloquean casi siempre. Usad una de vuestro dominio.");
  else add("free", "Dirección de dominio propio", "ok", domain);

  if (ROLE_PREFIXES.has(local.replace(/[._+-].*$/, ""))) add("role", "Dirección genérica", "warn", `«${local}@» es un buzón de equipo. Un nombre de persona suele abrirse y responderse más.`);
  else add("role", "Dirección de una persona", "ok", `${local}@`);

  if (domain.length > 22) add("length", "El dominio es algo largo", "warn", `${domain} tiene ${domain.length} caracteres. No bloquea nada, pero los dominios cortos inspiran más confianza.`);
  else add("length", "Longitud del dominio correcta", "ok", `${domain.length} caracteres.`);

  if (isValidEmail(email)) add("format", "La dirección está bien escrita", "ok", email);
  else add("format", "La dirección no está bien escrita", "fail", `«${email}» no tiene forma de dirección de correo.`);

  if (isDisposableDomain(domain)) add("disposable", "Dominio de buzones temporales", "fail", "Es un servicio de correo de usar y tirar. Ningún proveedor serio acepta campañas enviadas desde ahí.");
  else add("disposable", "No es un buzón temporal", "ok", domain);

  const lookalike = suggestDomain(domain);
  if (lookalike) add("typo", "El dominio parece una errata", "warn", `${domain} se parece mucho a ${lookalike}. Si es una errata, corrígela; si no, algunos filtros lo tratarán como una imitación.`);
  else add("typo", "El dominio no imita a otro conocido", "ok", domain);

  const tld = domain.split(".").pop() ?? "";
  if (STANDARD_TLDS.has(tld)) add("tld", "Extensión de dominio habitual", "ok", `.${tld}`);
  else add("tld", "Extensión de dominio poco habitual", "warn", `.${tld} se asocia más al spam que .com u otras extensiones conocidas.`);

  const order: Record<CheckState, number> = { fail: 0, warn: 1, unknown: 2, ok: 3 };
  return checks.sort((a, b) => order[a.state] - order[b.state]);
}

export type OwnMetrics = { sent: number; bounced: number; complained: number };

/**
 * Puntuación orientativa de 0 a 100. Es nuestra, calculada con estas
 * comprobaciones y con los rebotes y quejas reales: no es la reputación que le
 * dan Gmail o Outlook, que no la publican.
 */
export function deliverabilityScore(checks: Check[], metrics?: OwnMetrics): number {
  const weights: Record<string, number> = { spf: 22, dkim: 22, dmarc: 18, blocklist: 30, free: 30, mx: 4, bimi: 2, role: 4, length: 2, tld: 4, format: 30, disposable: 30 };
  let score = 100;
  for (const check of checks) {
    const weight = weights[check.id] ?? 3;
    if (check.state === "fail") score -= weight;
    if (check.state === "warn") score -= Math.ceil(weight / 3);
  }
  if (metrics && metrics.sent >= 50) {
    const bounce = metrics.bounced / metrics.sent;
    const complaint = metrics.complained / metrics.sent;
    if (bounce > 0.05) score -= 25;
    else if (bounce > 0.02) score -= 10;
    if (complaint > 0.003) score -= 25;
    else if (complaint > 0.001) score -= 10;
  }
  return Math.max(0, Math.min(100, score));
}

export function scoreLabel(score: number): { label: string; tone: "success" | "warning" | "danger"; text: string } {
  if (score >= 80) return { label: "En buen estado", tone: "success", text: "La configuración es correcta. Mantén las listas limpias y sube el volumen poco a poco." };
  if (score >= 55) return { label: "Mejorable", tone: "warning", text: "Se puede enviar, pero hay ajustes pendientes que mejorarían la entrega. Empieza por los primeros de la lista." };
  return { label: "Requiere atención", tone: "danger", text: "Hay problemas que pueden mandar los correos a spam. Conviene resolverlos antes de una campaña grande." };
}

// --- Lectura del DNS ---------------------------------------------------------

const MISSING = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);

/** `null` cuando el registro no existe; `undefined` cuando no se pudo preguntar. */
async function txt(resolver: Resolver, name: string, prefix: RegExp): Promise<string | null | undefined> {
  try {
    const records = (await resolver.resolveTxt(name)).map((parts) => parts.join(""));
    return records.find((record) => prefix.test(record)) ?? null;
  } catch (error) {
    return MISSING.has((error as NodeJS.ErrnoException).code ?? "") ? null : undefined;
  }
}

const first = async (lookups: Array<Promise<string | null | undefined>>) => {
  const results = await Promise.all(lookups);
  return results.find((value) => value) ?? (results.includes(undefined) ? undefined : null);
};

const BLOCKLISTS = [
  { zone: "dbl.spamhaus.org", name: "Spamhaus DBL" },
  { zone: "multi.surbl.org", name: "SURBL" },
];

async function blocklists(resolver: Resolver, domain: string): Promise<string[] | null> {
  let answered = false;
  const listed: string[] = [];
  await Promise.all(
    BLOCKLISTS.map(async ({ zone, name }) => {
      try {
        const addresses = await resolver.resolve4(`${domain}.${zone}`);
        // 127.255.255.x es la forma que tiene la lista de decir «no te contesto»
        // (pasa con los servidores DNS compartidos), no que el dominio esté listado.
        if (addresses.some((address) => address.startsWith("127.255.") || address === "127.0.0.1")) return;
        answered = true;
        if (addresses.some((address) => address.startsWith("127."))) listed.push(name);
      } catch (error) {
        if (MISSING.has((error as NodeJS.ErrnoException).code ?? "")) answered = true;
      }
    }),
  );
  return answered ? listed : null;
}

const cache = new Map<string, { at: number; facts: DnsFacts }>();
const CACHE_MS = 10 * 60_000;

export async function lookupDomain(domain: string, options: { fresh?: boolean } = {}): Promise<DnsFacts> {
  const cached = cache.get(domain);
  if (cached && !options.fresh && Date.now() - cached.at < CACHE_MS) return cached.facts;

  const resolver = new Resolver({ timeout: 2500, tries: 1 });
  const org = organizationDomain(domain);
  const names = [...new Set([domain, org])];

  const [mx, spf, dkim, dmarc, bimi, listed] = await Promise.all([
    resolver.resolveMx(domain).then(
      (records) => records.map((record) => record.exchange).filter(Boolean),
      (error: NodeJS.ErrnoException) => (MISSING.has(error.code ?? "") ? [] : null),
    ),
    // Resend publica el SPF en el subdominio `send`, no en el dominio.
    first([`send.${domain}`, ...names].map((name) => txt(resolver, name, /^v=spf1/i))),
    Promise.all(
      DKIM_SELECTORS.map(async (selector) => ((await txt(resolver, `${selector}._domainkey.${domain}`, /p=|v=DKIM1/i)) ? selector : null)),
    ).then((found) => found.find(Boolean) ?? null, () => undefined),
    first(names.map((name) => txt(resolver, `_dmarc.${name}`, /^v=DMARC1/i))),
    first(names.map((name) => txt(resolver, `default._bimi.${name}`, /^v=BIMI1/i))),
    blocklists(resolver, org),
  ]);

  const facts: DnsFacts = { mx, spf, dkimSelector: dkim, dmarc, bimi, blocklists: listed };
  cache.set(domain, { at: Date.now(), facts });
  return facts;
}
