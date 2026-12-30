"use client";

import { useState } from "react";
import { formatNumber } from "@/lib/utils";
import { Alert, Badge, Button, Input } from "./ui";

/** Conectar Kickbox, que dice si un buzón existe antes de escribirle. */
export function KickboxForm({ configured: initial, canEdit }: { configured: boolean; canEdit: boolean }) {
  const [configured, setConfigured] = useState(initial);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function save(next: string | null) {
    setBusy(true);
    setNotice(null);
    const response = await fetch("/api/settings/kickbox", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: next }),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setBusy(false);
    if (!response?.ok) return setNotice({ tone: "danger", text: data?.error ?? "No se ha podido guardar la clave." });
    setConfigured(data.configured);
    setApiKey("");
    setNotice({
      tone: "success",
      text: !data.configured
        ? "Clave quitada."
        : data.balance === null
          ? "Clave guardada."
          : `Clave guardada. Quedan ${formatNumber(data.balance)} créditos.`,
    });
  }

  return (
    <form
      className="space-y-4 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save(apiKey);
      }}
    >
      <Badge tone={configured ? "success" : "neutral"}>{configured ? "Conectado" : "Sin conectar"}</Badge>
      <p className="text-sm text-ink-muted">
        Se activa en el horario de cada campaña. Kickbox recibe la dirección de cada persona a la que se va a escribir y gasta un
        crédito por cada una. El resultado vale 90 días.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          type="password"
          autoComplete="off"
          aria-label="Clave de Kickbox"
          placeholder={configured ? "Escribe otra para cambiarla" : "Clave de la API de Kickbox"}
          className="min-w-0 flex-1"
          value={apiKey}
          disabled={!canEdit || busy}
          onChange={(event) => setApiKey(event.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={!canEdit || busy || apiKey.trim() === ""}>
          {busy ? "Comprobando…" : "Guardar clave"}
        </Button>
        {configured ? (
          <Button type="button" variant="ghost" disabled={!canEdit || busy} onClick={() => save(null)}>
            Quitar
          </Button>
        ) : null}
      </div>
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
    </form>
  );
}
