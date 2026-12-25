/**
 * Salud de un remitente: lo que dice el DNS de su dominio, sus resultados
 * reales de los últimos 30 días y la puntuación que sale de ambos.
 *
 * Lo usan Entregabilidad y Calentamiento. Cada consulta guarda la puntuación
 * del día, y así se ve cómo evoluciona.
 */
import { prisma } from "./db";
import { type DayStats, dailyStats, totalsOf } from "./analytics";
import { type Check, type DnsFacts, deliverabilityScore, diagnose, lookupDomain, scoreLabel } from "./deliverability";

export const HEALTH_DAYS = 30;

export type SenderHealth = {
  domain: string;
  facts: DnsFacts;
  checks: Check[];
  issues: number;
  score: number;
  verdict: ReturnType<typeof scoreLabel>;
  days: DayStats[];
  totals: ReturnType<typeof totalsOf>;
  complained: number;
  since: Date;
  until: Date;
};

export async function senderHealth(sender: { id: string; fromEmail: string }, options: { fresh?: boolean } = {}): Promise<SenderHealth> {
  const domain = sender.fromEmail.split("@")[1] ?? "";
  const until = new Date();
  const since = new Date(until.getTime() - HEALTH_DAYS * 86_400_000);

  const [facts, days, complained] = await Promise.all([
    lookupDomain(domain, options),
    dailyStats({ since, senderId: sender.id }, until),
    prisma.recipient.count({ where: { senderId: sender.id, sentAt: { gte: since }, complainedAt: { not: null } } }),
  ]);

  const totals = totalsOf(days);
  const checks = diagnose(sender.fromEmail, facts);
  const score = deliverabilityScore(checks, { sent: totals.sent, bounced: totals.bounced, complained });

  // Si el DNS no respondió, la nota de hoy no dice nada: no se guarda.
  if (checks.some((check) => check.state !== "unknown" && ["spf", "dkim", "dmarc"].includes(check.id))) {
    const day = until.toISOString().slice(0, 10);
    await prisma.senderScore
      .upsert({ where: { senderId_day: { senderId: sender.id, day } }, create: { senderId: sender.id, day, score }, update: { score } })
      .catch(() => undefined);
  }

  return {
    domain,
    facts,
    checks,
    issues: checks.filter((check) => check.state === "fail" || check.state === "warn").length,
    score,
    verdict: scoreLabel(score),
    days,
    totals,
    complained,
    since,
    until,
  };
}

/** Puntuaciones guardadas, de la más antigua a la más reciente. */
export async function scoreHistory(senderId: string, take = 180): Promise<Array<{ day: string; score: number }>> {
  const rows = await prisma.senderScore.findMany({ where: { senderId }, orderBy: { day: "desc" }, take, select: { day: true, score: true } });
  return rows.reverse();
}

/** Última puntuación guardada de cada remitente, para las listas. */
export async function latestScores(senderIds: string[]): Promise<Map<string, number>> {
  const rows = await prisma.senderScore.findMany({ where: { senderId: { in: senderIds } }, orderBy: { day: "asc" }, select: { senderId: true, score: true } });
  return new Map(rows.map((row) => [row.senderId, row.score]));
}
