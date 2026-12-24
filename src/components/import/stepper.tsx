import { IconCheck } from "../icons";
import { cn } from "@/lib/utils";

export const IMPORT_STEPS = [
  { key: "upload", label: "Subir" },
  { key: "header", label: "Cabecera" },
  { key: "map", label: "Columnas" },
  { key: "review", label: "Revisar" },
  { key: "done", label: "Listo" },
] as const;

export type ImportStep = (typeof IMPORT_STEPS)[number]["key"];

/** Los pasos de la importación: hechos, el actual y los que faltan. */
export function Stepper({ current }: { current: ImportStep }) {
  const currentIndex = IMPORT_STEPS.findIndex((step) => step.key === current);

  return (
    <ol className="flex items-center gap-2" aria-label="Pasos de la importación">
      {IMPORT_STEPS.map((step, index) => {
        // En el último paso ya no queda nada por hacer: también va marcado.
        const done = index < currentIndex || currentIndex === IMPORT_STEPS.length - 1;
        const active = index === currentIndex && !done;

        return (
          <li
            key={step.key}
            aria-current={index === currentIndex ? "step" : undefined}
            className={cn("flex items-center gap-2", index > 0 && "flex-1")}
          >
            {index > 0 ? (
              <span aria-hidden="true" className={cn("h-px min-w-3 flex-1", done || active ? "bg-brand" : "bg-line")} />
            ) : null}
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums",
                done && "border-brand bg-brand text-white",
                active && "border-brand bg-brand-tint text-brand",
                !done && !active && "border-line bg-surface-2 text-ink-faint",
              )}
            >
              {done ? <IconCheck size={13} strokeWidth={2.5} /> : index + 1}
            </span>
            <span
              className={cn(
                "text-xs sm:text-sm",
                active ? "font-medium text-ink" : done ? "text-ink" : "text-ink-faint",
                !active && "hidden sm:inline",
              )}
            >
              {step.label}
              <span className="sr-only">{done ? " (hecho)" : active ? " (paso actual)" : " (pendiente)"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
