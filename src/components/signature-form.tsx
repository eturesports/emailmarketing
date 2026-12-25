"use client";

import { useState } from "react";
import { RichEditor } from "./rich-editor";
import { Button } from "./ui";

/** Firma personal: se guarda en la cuenta y se inserta en un correo con el botón «Firma». */
export function SignatureForm({ initial }: { initial: string }) {
  const [html, setHtml] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signatureHtml: html.trim() ? html : null }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) {
      setSaved(html);
      setMessage("Firma guardada.");
    } else {
      setMessage("No se ha podido guardar la firma.");
    }
  }

  return (
    <div>
      <div className="[&_.mail-body]:min-h-32">
        <RichEditor value={html} onChange={setHtml} fields={[]} templates={false} placeholder="Tu nombre, cargo y teléfono" />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
        <Button onClick={save} disabled={busy || html === saved}>
          {busy ? "Guardando…" : "Guardar la firma"}
        </Button>
        {message ? (
          <span role="status" className="text-sm text-ink-muted">
            {message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
