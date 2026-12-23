import { prisma } from "./db";
import { TRANSPORT } from "./constants";
import { getSafetyResetAt } from "./settings";
import { judge, type SafetyCounts, type SafetyVerdict } from "./safety-rules";

const WINDOW_MS = 30 * 24 * 3_600_000;

export type SafetyStatus = SafetyCounts & SafetyVerdict;

/** Rebotes y quejas de lo enviado por Resend en los últimos 30 días. */
export async function getSafetyStatus(): Promise<SafetyStatus> {
  const resetAt = await getSafetyResetAt();
  const since = new Date(Math.max(Date.now() - WINDOW_MS, resetAt?.getTime() ?? 0));
  const scope = { sentAt: { gte: since }, sender: { transport: TRANSPORT.RESEND } };

  const [sent, bounced, complained] = await Promise.all([
    prisma.recipient.count({ where: scope }),
    prisma.recipient.count({ where: { ...scope, bouncedAt: { not: null } } }),
    prisma.recipient.count({ where: { ...scope, complainedAt: { not: null } } }),
  ]);

  return { sent, bounced, complained, ...judge({ sent, bounced, complained }) };
}
