/**
 * Las altas de la web de Eture, en una lista propia.
 *
 * Cada cierto rato se le pide a la web lo que ha entrado por sus formularios
 * desde la última vez (`?after=<id>`). Todos acaban en la agenda y en la lista
 * «Altas de la web», pero sólo quien marcó la casilla de newsletter entra con
 * permiso para recibir campañas: el resto se guarda sin permiso y no recibe
 * nada (ver lib/consent.ts). Nunca se deduce un permiso que no se dio.
 *
 * No hay nada que reintentar ni que marcar en la web: si una lectura falla, la
 * siguiente vuelve a pedir desde el mismo punto.
 */
import { prisma } from "./db";
import { SETTING_KEYS } from "./constants";
import { hasConsent } from "./consent";
import { env } from "./env";
import { addToList } from "./list-membership";
import { retiredFields, suppressionFor } from "./suppression";
import { isValidEmail, normalizeEmail } from "./utils";

export const WEB_LEADS_LIST_NAME = "Altas de la web";
/** Con qué frecuencia se pregunta a la web, como mucho. */
const EVERY_MS = 15 * 60_000;
const PAGE = 500;
const MAX_PAGES = 4;

type WebLead = {
  id: number;
  form: string;
  formLabel: string;
  locale: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  newsletter: boolean;
  receivedAt: string;
};

export type WebLeadsSync = { read: number; created: number; withConsent: number };
export type WebLeadsState = { connected: boolean; lastAt: Date | null; error: string | null; listId: string | null };

const get = async (key: string) => (await prisma.setting.findUnique({ where: { key } }))?.value ?? null;
const set = (key: string, value: string) => prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });

export async function getWebLeadsState(): Promise<WebLeadsState> {
  const [at, error, listId] = await Promise.all([get(SETTING_KEYS.WEB_LEADS_AT), get(SETTING_KEYS.WEB_LEADS_ERROR), get(SETTING_KEYS.WEB_LEADS_LIST)]);
  return { connected: Boolean(env.webLeadsUrl && env.webLeadsKey), lastAt: at ? new Date(at) : null, error: error || null, listId };
}

/** La lista donde entran; se vuelve a crear si alguien la borró. */
async function leadsList(): Promise<string> {
  const saved = await get(SETTING_KEYS.WEB_LEADS_LIST);
  if (saved && (await prisma.contactList.findUnique({ where: { id: saved }, select: { id: true } }))) return saved;
  const list =
    (await prisma.contactList.findUnique({ where: { name: WEB_LEADS_LIST_NAME }, select: { id: true } })) ??
    (await prisma.contactList.create({
      data: {
        name: WEB_LEADS_LIST_NAME,
        description: "Todas las personas que rellenan un formulario en eturesports.com. Se actualiza sola. Sólo reciben campañas quienes marcaron la casilla de newsletter.",
      },
      select: { id: true },
    }));
  await set(SETTING_KEYS.WEB_LEADS_LIST, list.id);
  return list.id;
}

function isLead(value: unknown): value is WebLead {
  const lead = value as WebLead;
  return Boolean(lead) && Number.isInteger(lead.id) && typeof lead.email === "string" && typeof lead.receivedAt === "string";
}

async function fetchPage(after: number): Promise<WebLead[]> {
  const response = await fetch(`${env.webLeadsUrl}?after=${after}&limit=${PAGE}`, {
    headers: { authorization: `Bearer ${env.webLeadsKey}` },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response) throw new Error("La web no responde.");
  if (response.status === 401) throw new Error("La web ha rechazado la clave.");
  if (!response.ok) throw new Error(`La web ha contestado con un error (${response.status}).`);
  const body = (await response.json().catch(() => null)) as { leads?: unknown } | null;
  if (!body || !Array.isArray(body.leads) || !body.leads.every(isLead)) throw new Error("La web ha dado una respuesta que no se entiende.");
  return body.leads;
}

/** Guarda a una persona de la web. Devuelve su contacto y si es nuevo. */
async function saveLead(lead: WebLead, email: string): Promise<{ id: string; created: boolean; consent: boolean }> {
  const receivedAt = new Date(lead.receivedAt);
  const label = (lead.formLabel || lead.form || "formulario").trim();
  const consent =
    lead.newsletter === true && !Number.isNaN(receivedAt.getTime())
      ? { consentSource: `Web: casilla de newsletter (${label})`, consentAt: receivedAt }
      : null;
  const custom = { "Formulario web": label };
  const existing = await prisma.contact.findUnique({ where: { email } });

  if (existing) {
    // Sólo se rellena lo que faltaba: lo que ya se sabía de la persona no se pisa.
    const fill = {
      ...(!existing.firstName && lead.firstName?.trim() ? { firstName: lead.firstName.trim() } : {}),
      ...(!existing.lastName && lead.lastName?.trim() ? { lastName: lead.lastName.trim() } : {}),
      ...(!existing.phone && lead.phone?.trim() ? { phone: lead.phone.trim() } : {}),
      ...(!existing.language && lead.locale?.trim() ? { language: lead.locale.trim() } : {}),
      ...(consent && !hasConsent(existing) ? consent : {}),
    };
    let fields: Record<string, string> = {};
    try {
      const parsed = JSON.parse(existing.customFields);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed;
    } catch {}
    await prisma.contact.update({ where: { id: existing.id }, data: { ...fill, customFields: JSON.stringify({ ...fields, ...custom }) } });
    return { id: existing.id, created: false, consent: Boolean(consent) };
  }

  // Quien ya se dio de baja o rebotó y fue borrado no vuelve como suscrito.
  const retired = await suppressionFor(email);
  const created = await prisma.contact.create({
    data: {
      email,
      firstName: lead.firstName?.trim() || null,
      lastName: lead.lastName?.trim() || null,
      phone: lead.phone?.trim() || null,
      language: lead.locale?.trim() || null,
      customFields: JSON.stringify(custom),
      source: "api",
      ...(consent ?? {}),
      ...(retired ? retiredFields(retired) : {}),
    },
    select: { id: true },
  });
  return { id: created.id, created: true, consent: Boolean(consent) };
}

/**
 * Lee lo nuevo de la web. Sin `force` no pregunta más de una vez cada cuarto de
 * hora; devuelve null si no tocaba o si la conexión no está configurada.
 */
export async function syncWebLeads(force = false): Promise<WebLeadsSync | null> {
  if (!env.webLeadsUrl || !env.webLeadsKey) return null;
  const last = await get(SETTING_KEYS.WEB_LEADS_AT);
  if (!force && last && Date.now() - new Date(last).getTime() < EVERY_MS) return null;
  // Se apunta antes de leer: si la web está caída no se la llama en cada pasada.
  await set(SETTING_KEYS.WEB_LEADS_AT, new Date().toISOString());

  const result: WebLeadsSync = { read: 0, created: 0, withConsent: 0 };
  try {
    const listId = await leadsList();
    let cursor = Number(await get(SETTING_KEYS.WEB_LEADS_CURSOR)) || 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const leads = await fetchPage(cursor);
      if (leads.length === 0) break;
      const ids = new Set<string>();
      for (const lead of leads) {
        const email = normalizeEmail(lead.email);
        if (email && isValidEmail(email)) {
          const saved = await saveLead(lead, email);
          ids.add(saved.id);
          if (saved.created) result.created += 1;
          if (saved.consent) result.withConsent += 1;
        }
        cursor = Math.max(cursor, lead.id);
      }
      await addToList(listId, [...ids]);
      await set(SETTING_KEYS.WEB_LEADS_CURSOR, String(cursor));
      result.read += leads.length;
      if (leads.length < PAGE) break;
    }
    await set(SETTING_KEYS.WEB_LEADS_ERROR, "");
    return result;
  } catch (error) {
    await set(SETTING_KEYS.WEB_LEADS_ERROR, error instanceof Error ? error.message : "No se han podido leer las altas de la web.");
    throw error;
  }
}
