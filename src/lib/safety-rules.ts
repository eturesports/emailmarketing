/**
 * Cuándo frenar los envíos por Resend.
 *
 * Resend puede cerrar la cuenta con un 4 % de rebotes o un 0,08 % de quejas. Se
 * para antes. Los mínimos evitan saltar por un caso suelto: con 150 correos, una
 * sola queja ya es un 0,67 %.
 */

export const BOUNCE_STOP = { rate: 0.03, min: 5 } as const;
export const COMPLAINT_STOP = { rate: 0.0006, min: 2 } as const;

export type SafetyCounts = { sent: number; bounced: number; complained: number };
export type SafetyVerdict = { tripped: boolean; reason: string | null };

export function judge({ sent, bounced, complained }: SafetyCounts): SafetyVerdict {
  if (sent <= 0) return { tripped: false, reason: null };

  if (complained >= COMPLAINT_STOP.min && complained / sent >= COMPLAINT_STOP.rate) {
    return {
      tripped: true,
      reason: `Freno de seguridad: ${complained} personas han marcado el correo como spam sobre ${sent} envíos. Resend puede cerrar la cuenta a partir del 0,08 %.`,
    };
  }
  if (bounced >= BOUNCE_STOP.min && bounced / sent >= BOUNCE_STOP.rate) {
    return {
      tripped: true,
      reason: `Freno de seguridad: han rebotado ${bounced} de ${sent} correos. Resend puede cerrar la cuenta a partir del 4 %.`,
    };
  }
  return { tripped: false, reason: null };
}

/** Rebotes sueltos que no bastan para parar un envío pequeño. */
const STRICT_BOUNCE_MIN = 3;

/** Parada propia de una campaña que sale en lotes pequeños: más estricta que el freno de la cuenta. */
export function judgeStrict({ sent, bounced, complained }: SafetyCounts): SafetyVerdict {
  if (complained >= 1) {
    const who = complained === 1 ? "una persona ha marcado" : `${complained} personas han marcado`;
    return { tripped: true, reason: `Parada automática: ${who} como spam un correo de esta campaña (${sent} enviados).` };
  }
  if (sent > 0 && bounced >= STRICT_BOUNCE_MIN && bounced / sent > BOUNCE_STOP.rate) {
    return { tripped: true, reason: `Parada automática: han rebotado ${bounced} de los ${sent} correos de esta campaña, más del 3 %.` };
  }
  return { tripped: false, reason: null };
}
