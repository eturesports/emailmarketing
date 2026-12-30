import type { Campaign } from "@prisma/client";
import { parseAutopilot } from "./autopilot";
import { prisma } from "./db";
import { getResendTotals } from "./quota";
import { getSafetyResetAt, resetSafety } from "./settings";
import { judge, judgeStrict, type SafetyCounts, type SafetyVerdict } from "./safety-rules";

const WINDOW_MS = 30 * 24 * 3_600_000;

export type SafetyStatus = SafetyCounts & SafetyVerdict;

/**
 * Rebotes y quejas de lo enviado por Resend en los últimos 30 días, o desde que
 * un administrador reanudó los envíos tras un freno.
 */
export async function getSafetyStatus(): Promise<SafetyStatus> {
  const resetAt = await getSafetyResetAt();
  const counts = await getResendTotals(new Date(Math.max(Date.now() - WINDOW_MS, resetAt?.getTime() ?? 0)));
  return { ...counts, ...judge(counts) };
}

type StrictCampaign = Pick<Campaign, "id" | "autopilot" | "strictStopResetAt">;

/** La parada propia de la campaña, si la tiene activada. Cuenta sólo sus envíos. */
async function getStrictStatus({ id, autopilot, strictStopResetAt }: StrictCampaign): Promise<SafetyVerdict> {
  if (!parseAutopilot(autopilot)?.strictStop) return { tripped: false, reason: null };
  const since = { campaignId: id, sentAt: { gte: strictStopResetAt ?? new Date(0) } };
  const [sent, bounced, complained] = await Promise.all([
    prisma.recipient.count({ where: since }),
    prisma.recipient.count({ where: { ...since, bouncedAt: { not: null } } }),
    prisma.recipient.count({ where: { ...since, complainedAt: { not: null } } }),
  ]);
  return judgeStrict({ sent, bounced, complained });
}

/** Lo que impide enviar ahora esta campaña por Resend: el freno de la cuenta o su propia parada. */
export async function getCampaignSafety(campaign: StrictCampaign): Promise<SafetyVerdict> {
  const account = await getSafetyStatus();
  return account.tripped ? account : getStrictStatus(campaign);
}

/** Un administrador ha visto el aviso y sigue: se vuelve a contar desde ahora. */
export async function acknowledgeSafety(campaign: StrictCampaign): Promise<void> {
  if ((await getSafetyStatus()).tripped) await resetSafety();
  if ((await getStrictStatus(campaign)).tripped) {
    await prisma.campaign.update({ where: { id: campaign.id }, data: { strictStopResetAt: new Date() } });
  }
}
