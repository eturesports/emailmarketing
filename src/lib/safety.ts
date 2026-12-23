import { getResendTotals } from "./quota";
import { getSafetyResetAt } from "./settings";
import { judge, type SafetyCounts, type SafetyVerdict } from "./safety-rules";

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
