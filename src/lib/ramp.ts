/**
 * Arranque gradual.
 *
 * Un dominio que pasa de cero a miles de correos de golpe acaba en spam. El tope
 * diario sube un escalón por cada día que se haya usado de verdad.
 */

export const RAMP_STEPS = [150, 250, 400, 700, 1000, 1500, 2500, 4000, 6000, 10_000] as const;

/** Tras este tiempo sin enviar, los proveedores ya no recuerdan la reputación. */
const RESET_AFTER_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * Tope de hoy según los envíos de cada día (`YYYY-MM-DD` → cantidad).
 * Infinity cuando el arranque ha terminado.
 */
export function rampLimit(sentByDay: Map<string, number>, today: string): number {
  let level = 0;
  let previous: string | null = null;

  const gap = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

  for (const day of [...sentByDay.keys()].filter((key) => key < today).sort()) {
    if (previous && gap(previous, day) > RESET_AFTER_DAYS) level = 0;

    // Sólo sube si el día llegó a la mitad de su tope: un par de pruebas no
    // calientan nada.
    const cap = RAMP_STEPS[level];
    if (cap !== undefined && (sentByDay.get(day) ?? 0) >= cap / 2) level += 1;
    previous = day;
  }

  if (previous && gap(previous, today) > RESET_AFTER_DAYS) level = 0;
  return RAMP_STEPS[level] ?? Infinity;
}
