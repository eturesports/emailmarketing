import type { Prisma } from "@prisma/client";
import { EVENT_TYPE, RECIPIENT_STATUS } from "./constants";

/** Filtros de las páginas Actividad, Correos enviados y Eventos. */

export const ACTIVITY_TABS = [
  { key: "todo", label: "Todo" },
  { key: "aperturas", label: "Aperturas" },
  { key: "clics", label: "Clics" },
  { key: "bajas", label: "Bajas" },
] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number]["key"];

export function parseActivityTab(value: string | undefined): ActivityTab {
  return ACTIVITY_TABS.find((tab) => tab.key === value)?.key ?? "todo";
}

export function activityWhere(tab: ActivityTab): Prisma.RecipientWhereInput {
  if (tab === "aperturas") return { openCount: { gt: 0 } };
  if (tab === "clics") return { clickCount: { gt: 0 } };
  if (tab === "bajas") return { unsubscribedAt: { not: null } };
  return { OR: [{ openCount: { gt: 0 } }, { clickCount: { gt: 0 } }, { unsubscribedAt: { not: null } }] };
}

export const EMAIL_FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "enviados", label: "Enviados" },
  { key: "abiertos", label: "Abiertos" },
  { key: "clics", label: "Con clic" },
  { key: "rebotados", label: "Rebotados" },
  { key: "error", label: "Con error" },
  { key: "cola", label: "En cola" },
] as const;
export type EmailFilter = (typeof EMAIL_FILTERS)[number]["key"];

export function parseEmailFilter(value: string | undefined): EmailFilter {
  return EMAIL_FILTERS.find((filter) => filter.key === value)?.key ?? "todos";
}

export function emailWhere(filter: EmailFilter, q?: string): Prisma.RecipientWhereInput {
  const byFilter: Record<EmailFilter, Prisma.RecipientWhereInput> = {
    todos: {},
    enviados: { status: RECIPIENT_STATUS.SENT },
    abiertos: { openCount: { gt: 0 } },
    clics: { clickCount: { gt: 0 } },
    rebotados: { bouncedAt: { not: null } },
    error: { status: { in: [RECIPIENT_STATUS.FAILED, RECIPIENT_STATUS.UNCERTAIN] } },
    cola: { status: { in: [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING] } },
  };
  const text = q?.trim();
  return {
    ...byFilter[filter],
    ...(text ? { contact: { email: { contains: text, mode: "insensitive" } } } : {}),
  };
}

export const EVENT_LABELS: Record<string, string> = {
  [EVENT_TYPE.SENT]: "Enviado",
  [EVENT_TYPE.OPEN]: "Apertura",
  [EVENT_TYPE.CLICK]: "Clic",
  [EVENT_TYPE.UNSUBSCRIBE]: "Baja",
  [EVENT_TYPE.BOUNCE]: "Rebote",
  [EVENT_TYPE.FAILED]: "Error",
};

export function parseEventType(value: string | undefined): string | null {
  return value && value in EVENT_LABELS ? value : null;
}

/** La frase que cuenta un evento: «ana@x.com ha abierto un correo». */
export function describeEvent(event: { type: string; url: string | null; meta: string | null }, email: string | null): string {
  const who = email ?? "Un contacto borrado";
  switch (event.type) {
    case EVENT_TYPE.OPEN:
      return `${who} ha abierto un correo`;
    case EVENT_TYPE.CLICK:
      return `${who} ha pulsado ${event.url ? event.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60) : "un enlace"}`;
    case EVENT_TYPE.UNSUBSCRIBE:
      return `${who} se ha dado de baja`;
    case EVENT_TYPE.BOUNCE:
      return `El correo a ${who} ha rebotado`;
    case EVENT_TYPE.FAILED:
      return `No se ha podido enviar a ${who}`;
    case EVENT_TYPE.SENT:
      return `Correo enviado a ${who}`;
    default:
      return `${who}: ${event.type}`;
  }
}
