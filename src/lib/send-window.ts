/**
 * Horario de envío para destinatarios de Estados Unidos.
 *
 * De 10:00 a 18:00 en Nueva York es de 7:00 a 15:00 en California: horario de
 * trabajo razonable en las dos costas sin conocer la zona de cada contacto.
 */

const ZONE = "America/New_York";
const OPENS = 10;
const CLOSES = 18;
const STEP_MS = 15 * 60_000;

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE,
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
});

export function isWithinWindow(date = new Date()): boolean {
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return false;
  const hour = Number(parts.hour);
  return hour >= OPENS && hour < CLOSES;
}

/** Próximo momento en que se puede enviar; la propia fecha si ya se puede. */
export function nextWindowStart(date = new Date()): Date {
  if (isWithinWindow(date)) return date;
  // El fin de semana es el hueco más largo: menos de cuatro días en cuartos de hora.
  let candidate = Math.ceil(date.getTime() / STEP_MS) * STEP_MS;
  for (let step = 0; step < 4 * 96; step += 1) {
    if (isWithinWindow(new Date(candidate))) return new Date(candidate);
    candidate += STEP_MS;
  }
  return new Date(candidate);
}
