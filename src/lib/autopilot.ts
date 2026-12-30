/**
 * Piloto automático: el horario propio de una campaña.
 *
 * Qué días se envía, entre qué horas de cada día, en qué zona horaria y
 * cuántos correos como mucho al día. Sin él, la campaña usa el horario fijo de
 * Estados Unidos (`send-window.ts`) o ninguno.
 */
import { z } from "zod";

export const AUTOPILOT_ZONES = [
  { id: "America/New_York", label: "Costa este de EE. UU. (Nueva York)" },
  { id: "America/Chicago", label: "Centro de EE. UU. (Chicago)" },
  { id: "America/Denver", label: "Montaña de EE. UU. (Denver)" },
  { id: "America/Los_Angeles", label: "Costa oeste de EE. UU. (Los Ángeles)" },
  { id: "Europe/Madrid", label: "España (Madrid)" },
  { id: "Europe/London", label: "Reino Unido (Londres)" },
] as const;

/** De lunes a domingo, como se lee en la pantalla. */
export const AUTOPILOT_DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"] as const;

/** Las horas van de media en media: 6.5 son las 06:30. */
const halfHour = (min: number, max: number) =>
  z.number().min(min).max(max).refine((value) => Number.isInteger(value * 2), "Las horas van de media en media.");

const daySchema = z
  .object({ on: z.boolean(), from: halfHour(0, 23.5), to: halfHour(0.5, 24) })
  .refine((day) => !day.on || day.to > day.from, "La hora de fin tiene que ser posterior a la de inicio.");

export const autopilotSchema = z
  .object({
    timezone: z.enum(AUTOPILOT_ZONES.map((zone) => zone.id) as [string, ...string[]]),
    days: z.array(daySchema).length(7),
    /** Tope de correos al día de esta campaña; null = sin tope propio. */
    maxPerDay: z.number().int().min(1).max(100_000).nullable(),
    /** Parar la campaña con su primera queja o si sus propios rebotes pasan del 3 % (ver safety-rules.ts). */
    strictStop: z.boolean().optional(),
    /** Comprobar que cada buzón existe justo antes de escribirle (ver mailbox.ts). */
    checkMailbox: z.boolean().optional(),
  })
  .refine((value) => value.days.some((day) => day.on), "Marca al menos un día de envío.");

export type Autopilot = z.infer<typeof autopilotSchema>;

export function defaultAutopilot(): Autopilot {
  return {
    timezone: "America/New_York",
    days: AUTOPILOT_DAYS.map((_, index) => ({ on: index < 5, from: 10, to: 18 })),
    maxPerDay: null,
  };
}

/** Todos los días, a cualquier hora: el punto de partida de quien no quiere horario. */
export function allDayAutopilot(): Autopilot {
  return { ...defaultAutopilot(), days: AUTOPILOT_DAYS.map(() => ({ on: true, from: 0, to: 24 })) };
}

/** "06:30" a partir de 6.5. */
export function hourLabel(value: number): string {
  return `${String(Math.floor(value)).padStart(2, "0")}:${value % 1 ? "30" : "00"}`;
}

/** Lo guardado en la base de datos, o null si no hay o no es válido. */
export function parseAutopilot(value: unknown): Autopilot | null {
  const parsed = autopilotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function localParts(timezone: string, date: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return { day: WEEKDAYS.indexOf(parts.weekday), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}

export function isOpen(schedule: Autopilot, date = new Date()): boolean {
  const { day, hour, minute } = localParts(schedule.timezone, date);
  const rule = schedule.days[day];
  const now = hour + minute / 60;
  return Boolean(rule?.on) && now >= rule.from && now < rule.to;
}

const STEP_MS = 15 * 60_000;

/** Próximo momento en que el horario abre; la propia fecha si ya está abierto. */
export function nextOpening(schedule: Autopilot, date = new Date()): Date {
  if (isOpen(schedule, date)) return date;
  let candidate = Math.ceil(date.getTime() / STEP_MS) * STEP_MS;
  // Con un solo día marcado, la espera más larga es de una semana.
  for (let step = 0; step < 8 * 96; step += 1) {
    if (isOpen(schedule, new Date(candidate))) return new Date(candidate);
    candidate += STEP_MS;
  }
  return new Date(candidate);
}

/** Medianoche de hoy en la zona del horario: desde ahí se cuenta el tope diario. */
export function dayStart(schedule: Autopilot, date = new Date()): Date {
  const { hour, minute, second } = localParts(schedule.timezone, date);
  return new Date(Math.floor(date.getTime() / 1000) * 1000 - (hour * 3600 + minute * 60 + second) * 1000);
}

/** Correos que caben en un día de envío, entre el ritmo por hora y el tope diario. */
function dayCapacity(schedule: Autopilot, day: number, ratePerHour: number): number {
  const rule = schedule.days[day];
  if (!rule.on) return 0;
  const byRate = (rule.to - rule.from) * ratePerHour;
  return schedule.maxPerDay ? Math.min(byRate, schedule.maxPerDay) : byRate;
}

/**
 * Cuántos días de calendario tarda en salir una campaña, empezando un lunes.
 * Es una estimación: no cuenta la cuota de las cuentas ni el calentamiento.
 */
export function estimateDays(total: number, schedule: Autopilot, ratePerHour: number): number | null {
  const perWeek = schedule.days.reduce((sum, _, day) => sum + dayCapacity(schedule, day, ratePerHour), 0);
  if (total <= 0) return 0;
  if (perWeek <= 0) return null;
  let left = total;
  for (let day = 0; day < 7 * 520; day += 1) {
    left -= dayCapacity(schedule, day % 7, ratePerHour);
    if (left <= 0) return day + 1;
  }
  return null;
}

/**
 * Cuánto tarda en salir una campaña, dicho en palabras. Si cabe en el primer
 * día se da en horas; si no, en días de calendario.
 */
export function estimateText(total: number, schedule: Autopilot, ratePerHour: number): string | null {
  const days = estimateDays(total, schedule, ratePerHour);
  if (days === null) return null;
  const firstDay = schedule.days.findIndex((day) => day.on);
  if (days <= 1 || (firstDay >= 0 && total <= dayCapacity(schedule, firstDay, ratePerHour))) {
    const hours = total / ratePerHour;
    if (hours <= 1) return "menos de una hora";
    return `unas ${Math.ceil(hours)} horas`;
  }
  return `unos ${days} días`;
}
