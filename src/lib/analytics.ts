import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { EVENT_TYPE } from "./constants";

/**
 * Cifras de la página Analíticas.
 *
 * Todo se agrupa por el día en que **salió** el correo: la tasa de apertura de
 * un día es la de los correos enviados ese día, se abran cuando se abran.
 */

export const RANGES = [
  { key: "7", label: "Últimos 7 días", days: 7 },
  { key: "30", label: "Últimos 30 días", days: 30 },
  { key: "90", label: "Últimos 90 días", days: 90 },
  { key: "365", label: "Último año", days: 365 },
] as const;

export function parseRange(value: string | undefined): (typeof RANGES)[number] {
  return RANGES.find((range) => range.key === value) ?? RANGES[1];
}

const DAY_MS = 86_400_000;
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

export type DayStats = { day: string; sent: number; opened: number; clicked: number; bounced: number; unsubscribed: number };
export type Totals = Omit<DayStats, "day"> & { failed: number };

/** Una fila por día del periodo, también los días sin envíos. */
export function fillDays(rows: DayStats[], since: Date, until: Date): DayStats[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const days: DayStats[] = [];
  for (let time = Date.parse(dayKey(since)); time <= until.getTime(); time += DAY_MS) {
    const day = dayKey(new Date(time));
    days.push(byDay.get(day) ?? { day, sent: 0, opened: 0, clicked: 0, bounced: 0, unsubscribed: 0 });
  }
  return days;
}

type Scope = { since: Date; campaignId?: string; senderId?: string };

function scopeSql({ since, campaignId, senderId }: Scope): Prisma.Sql {
  return Prisma.sql`"sentAt" >= ${since}
    ${campaignId ? Prisma.sql`AND "campaignId" = ${campaignId}` : Prisma.empty}
    ${senderId ? Prisma.sql`AND "senderId" = ${senderId}` : Prisma.empty}`;
}

export async function dailyStats(scope: Scope, until = new Date()): Promise<DayStats[]> {
  const rows = await prisma.$queryRaw<Array<Record<keyof DayStats, string | bigint>>>`
    SELECT to_char("sentAt", 'YYYY-MM-DD') AS day,
           count(*) AS sent,
           count("firstOpenedAt") AS opened,
           count("firstClickedAt") AS clicked,
           count("bouncedAt") AS bounced,
           count("unsubscribedAt") AS unsubscribed
    FROM "Recipient"
    WHERE ${scopeSql(scope)}
    GROUP BY 1`;

  return fillDays(
    rows.map((row) => ({
      day: String(row.day),
      sent: Number(row.sent),
      opened: Number(row.opened),
      clicked: Number(row.clicked),
      bounced: Number(row.bounced),
      unsubscribed: Number(row.unsubscribed),
    })),
    scope.since,
    until,
  );
}

export function totalsOf(days: DayStats[]): Omit<Totals, "failed"> {
  const totals = { sent: 0, opened: 0, clicked: 0, bounced: 0, unsubscribed: 0 };
  for (const day of days) {
    totals.sent += day.sent;
    totals.opened += day.opened;
    totals.clicked += day.clicked;
    totals.bounced += day.bounced;
    totals.unsubscribed += day.unsubscribed;
  }
  return totals;
}

/** Porcentaje día a día, para dibujarlo. Un día sin envíos vale cero. */
export function rateSeries(days: DayStats[], part: keyof Omit<DayStats, "day">, of: keyof Omit<DayStats, "day"> = "sent"): number[] {
  return days.map((day) => (day[of] > 0 ? (day[part] / day[of]) * 100 : 0));
}

type Filter = { campaignId?: string; senderId?: string };

export async function topLinks(since: Date, take = 8, filter: Filter = {}): Promise<Array<{ url: string; clicks: number }>> {
  const rows = await prisma.event.groupBy({
    by: ["url"],
    where: {
      type: EVENT_TYPE.CLICK,
      createdAt: { gte: since },
      url: { not: null },
      ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
      ...(filter.senderId ? { recipient: { senderId: filter.senderId } } : {}),
    },
    _count: { _all: true },
    orderBy: { _count: { url: "desc" } },
    take,
  });
  return rows.map((row) => ({ url: row.url ?? "", clicks: row._count._all }));
}

export async function topContacts(since: Date, take = 8, filter: Filter = {}): Promise<Array<{ id: string; email: string; interactions: number }>> {
  const rows = await prisma.recipient.groupBy({
    by: ["contactId"],
    where: {
      sentAt: { gte: since },
      OR: [{ openCount: { gt: 0 } }, { clickCount: { gt: 0 } }],
      ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
      ...(filter.senderId ? { senderId: filter.senderId } : {}),
    },
    _sum: { openCount: true, clickCount: true },
  });
  const ranked = rows
    .map((row) => ({ id: row.contactId, interactions: (row._sum.openCount ?? 0) + (row._sum.clickCount ?? 0) }))
    .sort((a, b) => b.interactions - a.interactions)
    .slice(0, take);
  const contacts = await prisma.contact.findMany({ where: { id: { in: ranked.map((row) => row.id) } }, select: { id: true, email: true } });
  const emails = new Map(contacts.map((contact) => [contact.id, contact.email]));
  return ranked.map((row) => ({ ...row, email: emails.get(row.id) ?? "" }));
}

export async function topCampaigns(since: Date, take = 8, filter: Filter = {}): Promise<Array<{ id: string; name: string; sent: number; openRate: number }>> {
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string; sent: bigint; opened: bigint }>>`
    SELECT c.id, c.name, count(*) AS sent, count(r."firstOpenedAt") AS opened
    FROM "Recipient" r JOIN "Campaign" c ON c.id = r."campaignId"
    WHERE r."sentAt" >= ${since}
      ${filter.campaignId ? Prisma.sql`AND r."campaignId" = ${filter.campaignId}` : Prisma.empty}
      ${filter.senderId ? Prisma.sql`AND r."senderId" = ${filter.senderId}` : Prisma.empty}
    GROUP BY c.id, c.name
    ORDER BY count(r."firstOpenedAt")::float / count(*) DESC, count(*) DESC
    LIMIT ${take}`;
  return rows.map((row) => ({ id: row.id, name: row.name, sent: Number(row.sent), openRate: (Number(row.opened) / Number(row.sent)) * 100 }));
}
