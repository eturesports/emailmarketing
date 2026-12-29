"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "./ui";

type Bulk = { selected: Set<string>; toggle: (id: string) => void };
const BulkContext = createContext<Bulk | null>(null);

/** Duplica campañas y devuelve las copias, o un mensaje de error. */
export async function duplicateCampaigns(ids: string[]): Promise<{ campaigns?: { id: string; name: string }[]; error?: string }> {
  const response = await fetch("/api/campaigns/duplicate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  }).catch(() => null);
  const data = await response?.json().catch(() => ({}));
  if (!response?.ok) return { error: data?.error ?? "No se han podido duplicar." };
  return { campaigns: data.campaigns };
}

/** Lleva la cuenta de las campañas marcadas en la lista y muestra la barra para duplicarlas. */
export function CampaignBulk({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const value = useMemo<Bulk>(
    () => ({
      selected,
      toggle: (id) =>
        setSelected((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
    }),
    [selected],
  );

  async function duplicate() {
    setBusy(true);
    setMessage(null);
    const result = await duplicateCampaigns([...selected]);
    setBusy(false);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setSelected(new Set());
    router.refresh();
  }

  const count = selected.size;

  return (
    <BulkContext.Provider value={value}>
      {children}
      {count > 0 ? (
        <div className="sticky bottom-4 z-20 mt-4 flex justify-center pb-[env(safe-area-inset-bottom)]">
          <div role="region" aria-label="Campañas marcadas" className="animate-in flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-line bg-canvas px-4 py-2.5 shadow-[0_16px_50px_rgba(0,0,0,0.16)]">
            <span className="w-full text-center text-sm sm:w-auto" role="status">
              {message ?? (count === 1 ? "1 campaña marcada" : `${count} campañas marcadas`)}
            </span>
            <Button type="button" size="sm" disabled={busy} onClick={duplicate}>
              {busy ? "Duplicando…" : count === 1 ? "Duplicar" : `Duplicar las ${count}`}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(new Set())}>
              Quitar marcas
            </Button>
          </div>
        </div>
      ) : null}
    </BulkContext.Provider>
  );
}

/** La casilla de cada campaña de la lista. */
export function CampaignCheck({ id, name }: { id: string; name: string }) {
  const bulk = useContext(BulkContext);
  if (!bulk) return null;
  return (
    <label className="tap flex cursor-pointer items-center gap-2 px-2 text-xs text-ink-muted">
      <input
        type="checkbox"
        aria-label={`Marcar ${name}`}
        className="size-4 cursor-pointer accent-brand"
        checked={bulk.selected.has(id)}
        onChange={() => bulk.toggle(id)}
      />
      Marcar
    </label>
  );
}
