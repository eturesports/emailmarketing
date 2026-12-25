"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "./ui";

/** Lanza la comprobación de los contactos pendientes y refresca las cifras. */
export function VerifyButton({ pending, listId, compact }: { pending: number; listId?: string; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/contacts/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onlyUnchecked: true, ...(listId ? { listId } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      setMessage(response.ok ? `${data.checked} comprobadas. ${data.message}` : (data.error ?? "No se ha podido comprobar."));
      router.refresh();
    } catch {
      setMessage("No se ha podido comprobar. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <Button onClick={run} disabled={busy || pending === 0} variant={compact ? "secondary" : "primary"} size={compact ? "sm" : "md"}>
        {busy ? "Comprobando…" : compact ? (pending > 0 ? "Comprobar" : "Hecho") : pending > 0 ? `Comprobar ${pending.toLocaleString("es-ES")} pendientes` : "Todo comprobado"}
      </Button>
      {message ? (
        <p className="max-w-xs text-right text-xs text-ink-muted" role="status">
          {message}
        </p>
      ) : pending > 2000 ? (
        <p className="text-xs text-ink-faint">Van de 2.000 en 2.000.</p>
      ) : null}
    </div>
  );
}
