"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Textarea } from "./ui";

/** Caja para bloquear una o varias direcciones a mano. */
export function BlockForm() {
  const router = useRouter();
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/suppressions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emails }),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setBusy(false);

    if (!response?.ok) {
      setMessage({ ok: false, text: data?.error ?? "No se ha podido guardar. Inténtalo de nuevo." });
      return;
    }
    const parts = [`${data.added} bloqueadas`];
    if (data.already > 0) parts.push(`${data.already} ya lo estaban`);
    if (data.invalid > 0) parts.push(`${data.invalid} no eran direcciones válidas`);
    setMessage({ ok: true, text: `${parts.join(", ")}.` });
    setEmails("");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-3 p-5">
      <label htmlFor="block-emails" className="block text-sm font-medium">
        Direcciones que no deben recibir nada
      </label>
      <Textarea
        id="block-emails"
        rows={3}
        value={emails}
        onChange={(event) => setEmails(event.target.value)}
        placeholder="una@ejemplo.com, otra@ejemplo.com"
      />
      <p className="text-xs text-ink-faint">
        Una por línea o separadas por comas. No se puede deshacer desde aquí: quien está en esta lista no vuelve a recibir correos.
      </p>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || emails.trim().length < 3}>
          {busy ? "Guardando…" : "Bloquear"}
        </Button>
        {message ? (
          <p role="status" className={`text-sm ${message.ok ? "text-success" : "text-danger"}`}>
            {message.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
