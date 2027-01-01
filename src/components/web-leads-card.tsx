"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatNumber } from "@/lib/utils";
import { Alert, Badge, Button, LinkButton } from "./ui";

/** Estado de la conexión con la web de Eture y botón para leer ahora sus altas. */
export function WebLeadsCard({ connected, lastAt, error, listId, canEdit }: { connected: boolean; lastAt: string | null; error: string | null; listId: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function read() {
    setBusy(true);
    setNotice(null);
    const response = await fetch("/api/settings/web-leads", { method: "POST" }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok) return setNotice({ tone: "danger", text: data?.error ?? "No se han podido leer las altas de la web." });
    setNotice({
      tone: "success",
      text:
        data.read === 0
          ? "No hay altas nuevas en la web."
          : `Leídas ${formatNumber(data.read)} altas: ${formatNumber(data.created)} contactos nuevos, ${formatNumber(data.withConsent)} con la casilla de newsletter marcada.`,
    });
    router.refresh();
  }

  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-ink-muted">
        Quien rellena un formulario en eturesports.com entra solo en la agenda y en la lista «Altas de la web», cada cuarto de hora. Sólo
        reciben campañas quienes marcaron la casilla de newsletter; el resto queda guardado sin permiso.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={connected ? (error ? "warning" : "success") : "neutral"}>{connected ? (error ? "Conectada, con un fallo" : "Conectada") : "Sin conectar"}</Badge>
        {lastAt ? <span className="text-xs text-ink-muted">Última lectura: {lastAt}</span> : null}
        <span className="ml-auto flex gap-2">
          {listId ? (
            <LinkButton size="sm" variant="ghost" href={`/listas/${listId}`}>
              Ver la lista
            </LinkButton>
          ) : null}
          <Button type="button" size="sm" variant="secondary" disabled={!connected || !canEdit || busy} onClick={read}>
            {busy ? "Leyendo…" : "Leer ahora"}
          </Button>
        </span>
      </div>
      {error && !notice ? <Alert tone="warning">La última lectura falló: {error}</Alert> : null}
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
    </div>
  );
}
