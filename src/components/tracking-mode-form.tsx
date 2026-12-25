"use client";

import { useState } from "react";
import { TRACKING_MODE_LABELS, type TrackingMode } from "@/lib/tracking-filter";

/** Elige qué aperturas y clics cuentan. Se guarda al marcar. */
export function TrackingModeForm({ initial, canEdit }: { initial: TrackingMode; canEdit: boolean }) {
  const [mode, setMode] = useState(initial);
  const [status, setStatus] = useState<string | null>(null);

  async function choose(next: TrackingMode) {
    const previous = mode;
    setMode(next);
    setStatus("Guardando…");
    const response = await fetch("/api/settings/tracking-mode", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: next }),
    }).catch(() => null);
    if (response?.ok) setStatus("Guardado");
    else {
      setMode(previous);
      setStatus("No se ha podido guardar.");
    }
  }

  return (
    <fieldset className="space-y-2 p-5" disabled={!canEdit}>
      <legend className="sr-only">Qué aperturas y clics cuentan</legend>
      {(Object.keys(TRACKING_MODE_LABELS) as TrackingMode[]).map((key) => (
        <label
          key={key}
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${mode === key ? "border-brand-soft bg-brand-tint" : "border-line"}`}
        >
          <input type="radio" name="tracking-mode" checked={mode === key} onChange={() => choose(key)} className="mt-1 size-4 accent-brand" />
          <span>
            <span className="block text-sm font-medium">{TRACKING_MODE_LABELS[key].title}</span>
            <span className="block text-sm text-ink-muted">{TRACKING_MODE_LABELS[key].description}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-ink-faint" role="status">
        {status ?? (canEdit ? "Vale para lo que ocurra a partir de ahora; lo ya contado no cambia." : "Sólo un administrador puede cambiarlo.")}
      </p>
    </fieldset>
  );
}
