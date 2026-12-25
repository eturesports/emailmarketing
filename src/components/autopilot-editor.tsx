"use client";

import { AUTOPILOT_DAYS, AUTOPILOT_ZONES, type Autopilot, defaultAutopilot, estimateDays } from "@/lib/autopilot";
import { formatNumber } from "@/lib/utils";
import { Input, Select } from "./ui";

type Mode = "usa" | "siempre" | "medida";

const HOURS = Array.from({ length: 25 }, (_, hour) => hour);
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/**
 * Cuándo se envía una campaña: el horario fijo de Estados Unidos, a cualquier
 * hora, o un horario a medida (días, horas de cada día, zona y tope diario).
 */
export function AutopilotEditor({
  businessHoursOnly,
  autopilot,
  ratePerHour,
  recipients,
  onChange,
}: {
  businessHoursOnly: boolean;
  autopilot: Autopilot | null;
  ratePerHour: number;
  recipients: number;
  onChange: (next: { businessHoursOnly: boolean; autopilot: Autopilot | null }) => void;
}) {
  const mode: Mode = autopilot ? "medida" : businessHoursOnly ? "usa" : "siempre";

  function setMode(next: Mode) {
    if (next === "medida") onChange({ businessHoursOnly, autopilot: autopilot ?? defaultAutopilot() });
    else onChange({ businessHoursOnly: next === "usa", autopilot: null });
  }

  function patch(change: Partial<Autopilot>) {
    if (autopilot) onChange({ businessHoursOnly, autopilot: { ...autopilot, ...change } });
  }

  function patchDay(index: number, change: Partial<Autopilot["days"][number]>) {
    if (!autopilot) return;
    patch({ days: autopilot.days.map((day, position) => (position === index ? { ...day, ...change } : day)) });
  }

  const days = autopilot ? estimateDays(recipients, autopilot, ratePerHour) : null;
  const noDay = autopilot ? !autopilot.days.some((day) => day.on) : false;
  const badHours = autopilot ? autopilot.days.some((day) => day.on && day.to <= day.from) : false;

  return (
    <div>
      <label className="label" htmlFor="autopilot-mode">
        Horario de envío
      </label>
      <Select id="autopilot-mode" value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
        <option value="usa">Horario de Estados Unidos: de lunes a viernes, de 10:00 a 18:00 de Nueva York</option>
        <option value="medida">Piloto automático: elijo días, horas y tope diario</option>
        <option value="siempre">A cualquier hora, todos los días</option>
      </Select>
      <p className="mt-1 text-xs text-ink-faint">Fuera del horario la campaña espera y sigue sola cuando toca.</p>

      {autopilot ? (
        <div className="mt-4 space-y-4 rounded-xl border border-line p-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Días y horas</legend>
            <div className="space-y-2">
              {AUTOPILOT_DAYS.map((name, index) => {
                const day = autopilot.days[index];
                return (
                  <div key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="flex w-32 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-brand"
                        checked={day.on}
                        onChange={(event) => patchDay(index, { on: event.target.checked })}
                      />
                      {name}
                    </label>
                    {day.on ? (
                      <span className="flex items-center gap-2 text-sm text-ink-muted">
                        de
                        <Select
                          aria-label={`${name}: hora de inicio`}
                          className="w-24"
                          value={String(day.from)}
                          onChange={(event) => patchDay(index, { from: Number(event.target.value) })}
                        >
                          {HOURS.slice(0, 24).map((hour) => (
                            <option key={hour} value={hour}>
                              {hourLabel(hour)}
                            </option>
                          ))}
                        </Select>
                        a
                        <Select
                          aria-label={`${name}: hora de fin`}
                          className="w-24"
                          value={String(day.to)}
                          onChange={(event) => patchDay(index, { to: Number(event.target.value) })}
                        >
                          {HOURS.slice(1).map((hour) => (
                            <option key={hour} value={hour}>
                              {hourLabel(hour)}
                            </option>
                          ))}
                        </Select>
                      </span>
                    ) : (
                      <span className="text-sm text-ink-faint">No se envía</span>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="autopilot-zone">
                Zona horaria
              </label>
              <Select id="autopilot-zone" value={autopilot.timezone} onChange={(event) => patch({ timezone: event.target.value })}>
                {AUTOPILOT_ZONES.map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="label" htmlFor="autopilot-max">
                Máximo de correos al día
              </label>
              <Input
                id="autopilot-max"
                type="number"
                min={1}
                max={100000}
                placeholder="Sin tope"
                value={autopilot.maxPerDay ?? ""}
                onChange={(event) => {
                  const value = Math.floor(Number(event.target.value));
                  patch({ maxPerDay: event.target.value && value >= 1 ? Math.min(value, 100_000) : null });
                }}
              />
            </div>
          </div>

          <p className={`text-sm ${noDay || badHours ? "text-danger" : "text-ink-muted"}`} role="status">
            {noDay
              ? "Marca al menos un día de envío."
              : badHours
                ? "En algún día la hora de fin no es posterior a la de inicio."
                : recipients <= 0
                  ? "Cuando elijas destinatarios verás aquí cuánto tardará."
                  : days === null
                    ? "Con este horario la campaña no llegaría a terminar."
                    : `Con ${formatNumber(recipients)} destinatarios y ${formatNumber(ratePerHour)} correos por hora tardará ${
                        days <= 1 ? "un día de envío" : `unos ${formatNumber(days)} días`
                      }, si la cuota de las cuentas lo permite.`}
          </p>
        </div>
      ) : null}
    </div>
  );
}
