"use client";

import { AUTOPILOT_DAYS, AUTOPILOT_ZONES, type Autopilot, allDayAutopilot, defaultAutopilot, estimateText, hourLabel } from "@/lib/autopilot";
import { formatNumber } from "@/lib/utils";
import { Select } from "./select";

/** De media en media hora, de 00:00 a 24:00. */
const HALF_HOURS = Array.from({ length: 49 }, (_, index) => index / 2);

/** La espera entre un correo y el siguiente, y los correos por hora que supone. */
export const PACES = [
  { rate: 20, label: "3 minutos" },
  { rate: 60, label: "1 minuto" },
  { rate: 150, label: "24 segundos" },
  { rate: 300, label: "12 segundos" },
  { rate: 600, label: "6 segundos" },
  { rate: 1200, label: "3 segundos" },
  { rate: 2500, label: "1,5 segundos" },
  { rate: 5000, label: "menos de 1 segundo" },
];

const TIME =
  "tap h-9 rounded-lg border border-line bg-surface px-2 text-sm tabular-nums text-ink outline-none focus-visible:border-brand disabled:bg-surface-3 disabled:text-ink-faint";

export function autopilotProblem(autopilot: Autopilot): string | null {
  if (!autopilot.days.some((day) => day.on)) return "Marca al menos un día de envío.";
  if (autopilot.days.some((day) => day.on && day.to <= day.from)) return "En algún día la hora de fin no es posterior a la de inicio.";
  return null;
}

/**
 * Cuándo y a qué ritmo sale una campaña: días, horas de cada día, zona
 * horaria, tope diario y espera entre correos.
 */
export function AutopilotEditor({
  autopilot,
  ratePerHour,
  recipients,
  onChange,
  onRate,
}: {
  autopilot: Autopilot;
  ratePerHour: number;
  recipients: number;
  onChange: (next: Autopilot) => void;
  onRate: (ratePerHour: number) => void;
}) {
  const patch = (change: Partial<Autopilot>) => onChange({ ...autopilot, ...change });
  const patchDay = (index: number, change: Partial<Autopilot["days"][number]>) =>
    patch({ days: autopilot.days.map((day, position) => (position === index ? { ...day, ...change } : day)) });

  // El horario que se copia es el del primer día marcado.
  const sourceIndex = autopilot.days.findIndex((day) => day.on);
  const source = sourceIndex >= 0 ? autopilot.days[sourceIndex] : null;
  const allSame = source !== null && autopilot.days.every((day) => day.from === source.from && day.to === source.to);

  const problem = autopilotProblem(autopilot);
  // El resumen usa los destinatarios reales o, si aún no hay, un ejemplo de 100.
  const sample = recipients > 0 ? recipients : 100;
  const estimate = problem ? null : estimateText(sample, autopilot, ratePerHour);
  const capped = autopilot.maxPerDay !== null;

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)]">
      <fieldset className="min-w-0">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <legend className="float-left text-sm text-ink-muted">Enviar solo en</legend>
          <span className="flex gap-3 text-xs">
            <button type="button" className="tap text-brand hover:underline" onClick={() => onChange({ ...defaultAutopilot(), maxPerDay: autopilot.maxPerDay, strictStop: autopilot.strictStop, checkMailbox: autopilot.checkMailbox })}>
              Horario de oficina
            </button>
            <button type="button" className="tap text-brand hover:underline" onClick={() => onChange({ ...allDayAutopilot(), timezone: autopilot.timezone, maxPerDay: autopilot.maxPerDay, strictStop: autopilot.strictStop, checkMailbox: autopilot.checkMailbox })}>
              A cualquier hora
            </button>
          </span>
        </div>
        <div className="clear-both space-y-1.5">
          {AUTOPILOT_DAYS.map((name, index) => {
            const day = autopilot.days[index];
            return (
              <div key={name} className="flex items-center gap-2">
                <label className={`flex min-w-0 flex-1 items-center gap-2 text-sm ${day.on ? "" : "text-ink-faint"}`}>
                  <input type="checkbox" className="size-4 shrink-0 accent-brand" checked={day.on} onChange={(event) => patchDay(index, { on: event.target.checked })} />
                  <span className="truncate">{name}</span>
                </label>
                <Select bare
                  aria-label={`${name}: hora de inicio`}
                  className={`${TIME} w-[5.25rem]`}
                  disabled={!day.on}
                  value={String(day.from)}
                  onChange={(event) => patchDay(index, { from: Number(event.target.value) })}
                >
                  {HALF_HOURS.slice(0, 48).map((hour) => (
                    <option key={hour} value={hour}>
                      {hourLabel(hour)}
                    </option>
                  ))}
                </Select>
                <span className={`text-sm ${day.on ? "text-ink-muted" : "text-ink-faint"}`}>a</span>
                <Select bare
                  aria-label={`${name}: hora de fin`}
                  className={`${TIME} w-[5.25rem]`}
                  disabled={!day.on}
                  value={String(day.to)}
                  onChange={(event) => patchDay(index, { to: Number(event.target.value) })}
                >
                  {HALF_HOURS.slice(1).map((hour) => (
                    <option key={hour} value={hour}>
                      {hourLabel(hour)}
                    </option>
                  ))}
                </Select>
              </div>
            );
          })}
        </div>
        {source ? (
          <button
            type="button"
            disabled={allSame}
            className="tap mt-2 text-left text-sm text-brand hover:underline disabled:text-ink-faint disabled:no-underline"
            onClick={() => patch({ days: autopilot.days.map((day) => ({ ...day, from: source.from, to: source.to })) })}
          >
            {allSame
              ? "Todos los días tienen el mismo horario"
              : `Copiar el horario del ${AUTOPILOT_DAYS[sourceIndex].toLowerCase()} (${hourLabel(source.from)} a ${hourLabel(source.to)}) a todos los días`}
          </button>
        ) : null}
        <Select bare
          aria-label="Zona horaria"
          className="tap mt-3 h-10 w-full rounded-xl border-0 bg-surface-3 px-3 text-sm font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
          value={autopilot.timezone}
          onChange={(event) => patch({ timezone: event.target.value })}
        >
          {AUTOPILOT_ZONES.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.label}
            </option>
          ))}
        </Select>
      </fieldset>

      <div className="min-w-0 space-y-5">
        <section>
          <h3 className="mb-2 text-sm font-normal text-ink-muted">Ritmo de envío</h3>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-brand"
                  checked={capped}
                  onChange={(event) => patch({ maxPerDay: event.target.checked ? 1000 : null })}
                />
                Máximo de correos al día
              </label>
              <input
                type="number"
                inputMode="numeric"
                aria-label="Máximo de correos al día"
                min={1}
                max={100000}
                disabled={!capped}
                value={autopilot.maxPerDay ?? ""}
                placeholder="Sin tope"
                onChange={(event) => {
                  const value = Math.floor(Number(event.target.value));
                  patch({ maxPerDay: value >= 1 ? Math.min(value, 100_000) : 1 });
                }}
                className={`${TIME} w-24`}
              />
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="autopilot-pace" className="min-w-0 flex-1 text-sm">
                Espera entre correos
              </label>
              <Select bare id="autopilot-pace" className={`${TIME} w-36`} value={String(ratePerHour)} onChange={(event) => onRate(Number(event.target.value))}>
                {PACES.some((pace) => pace.rate === ratePerHour) ? null : <option value={ratePerHour}>{formatNumber(ratePerHour)} por hora</option>}
                {PACES.map((pace) => (
                  <option key={pace.rate} value={pace.rate}>
                    {pace.label}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-brand"
                checked={autopilot.strictStop ?? false}
                onChange={(event) => patch({ strictStop: event.target.checked })}
              />
              Parar con la primera queja de spam o si rebota más del 3 % (envíos por Resend)
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-brand"
                checked={autopilot.checkMailbox ?? false}
                onChange={(event) => patch({ checkMailbox: event.target.checked })}
              />
              <span>
                Enviar solo a los buzones que existen
                <span className="block text-xs text-ink-faint">
                  Solo reciben el correo los contactos marcados como «Existen». Los dudosos y los que no existen se saltan, sin quitarlos de la lista. A quien falte por comprobar se le comprueba antes de enviarle (un crédito de Emailable por dirección nueva; lo ya comprobado no se vuelve a pagar). Necesita la clave de Emailable en Ajustes. Solo en envíos por Resend.
                </span>
              </span>
            </label>
            <p className="text-xs text-ink-faint">Son {formatNumber(ratePerHour)} correos por hora, entre todas las cuentas de la campaña. Por Resend salen de uno en uno con esa espera; por debajo de un segundo, en lotes.</p>
          </div>
        </section>

        <section>
          <h3 className="mb-1 text-sm font-normal text-ink-muted">Resumen</h3>
          <p className={`text-sm ${problem ? "text-danger" : ""}`} role="status">
            {problem ??
              (estimate === null
                ? "Con este horario la campaña no llegaría a terminar."
                : `Con estos ajustes, enviar ${formatNumber(sample)} correos tardará ${estimate}.`)}
          </p>
          {problem ? null : <p className="mt-1 text-xs text-ink-faint">Fuera del horario la campaña espera y sigue sola. La cuota de las cuentas puede alargarlo.</p>}
        </section>
      </div>
    </div>
  );
}
