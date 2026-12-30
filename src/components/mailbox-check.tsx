"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MAILBOX_LABELS } from "@/lib/constants";
import type { MailboxSummary } from "@/lib/mailbox";
import { formatNumber } from "@/lib/utils";
import { Alert, Button, Card } from "./ui";

type Key = keyof typeof MAILBOX_LABELS;
const FIELDS: [Key, keyof MailboxSummary][] = [
  ["EXISTS", "exists"],
  ["MISSING", "missing"],
  ["DOUBTFUL", "doubtful"],
  ["UNCHECKED", "unchecked"],
];
const BUSY_WAIT_MS = 4_000;
/** Seguidas sin poder entrar porque hay un envío en marcha: se deja para luego. */
const MAX_BUSY = 15;

/** Pregunta a Kickbox por los buzones de la lista, diciendo antes lo que cuesta. */
export function MailboxCheck({
  listId,
  connected,
  summary: initial,
  current,
  hrefs,
}: {
  listId: string;
  connected: boolean;
  summary: MailboxSummary;
  current: string;
  hrefs: Record<Key, string>;
}) {
  const router = useRouter();
  const [live, setLive] = useState<MailboxSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);
  const stop = useRef(false);
  const summary = live ?? initial;

  async function call(method: "GET" | "POST") {
    const response = await fetch(`/api/lists/${listId}/mailboxes`, { method }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok || !data) throw new Error(data?.error ?? "No se ha podido comprobar. Lo ya comprobado está guardado.");
    return data as { summary: MailboxSummary; balance?: number | null; busy?: boolean };
  }

  async function run() {
    setBusy(true);
    setNotice(null);
    stop.current = false;
    try {
      const { summary: before, balance } = await call("GET");
      const cost = before.unchecked;
      const credits = balance === null || balance === undefined ? "" : ` Te quedan ${formatNumber(balance)}.`;
      const short = typeof balance === "number" && balance < cost ? " No llegan para toda la lista: se comprobarán los que se pueda." : "";
      if (cost === 0 || !window.confirm(`Se comprobarán ${formatNumber(cost)} direcciones y se gastarán hasta ${formatNumber(cost)} créditos de Kickbox.${credits}${short}\n\nKickbox recibirá esas direcciones. ¿Continuar?`)) return;

      setLive(before);
      let left = cost;
      let waits = 0;
      while (left > 0 && !stop.current) {
        const next = await call("POST");
        setLive(next.summary);
        if (next.busy) {
          waits += 1;
          if (waits >= MAX_BUSY) throw new Error("Hay un envío en marcha. Vuelve a intentarlo en unos minutos: lo ya comprobado está guardado.");
          await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
          continue;
        }
        waits = 0;
        // Sin avanzar no se insiste: cada intento puede costar créditos.
        if (next.summary.unchecked >= left) throw new Error("La comprobación no avanza. Vuelve a intentarlo más tarde.");
        left = next.summary.unchecked;
      }
      setNotice(
        left > 0
          ? { tone: "warning", text: `Comprobación parada. Faltan ${formatNumber(left)}.` }
          : { tone: "success", text: "Lista comprobada. Los que no existen ya no recibirán campañas." },
      );
    } catch (error) {
      setNotice({ tone: "danger", text: error instanceof Error ? error.message : "No se ha podido comprobar." });
    } finally {
      setBusy(false);
      setLive(null);
      router.refresh();
    }
  }

  return (
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Buzones</h2>
          <p className="text-xs text-ink-muted">
            {connected ? "Kickbox comprueba si cada dirección existe. El resultado vale 90 días y no se paga dos veces." : "Para saber si cada dirección existe hace falta conectar Kickbox."}
          </p>
        </div>
        {!connected ? (
          <Link href="/ajustes" className="text-sm text-brand hover:underline">
            Conectar en Ajustes
          </Link>
        ) : busy && live ? (
          <Button type="button" variant="secondary" onClick={() => (stop.current = true)}>
            Parar
          </Button>
        ) : (
          <Button type="button" variant="secondary" disabled={busy || summary.unchecked === 0} onClick={run}>
            {busy ? "Consultando…" : summary.unchecked === 0 ? "Todo comprobado" : "Comprobar buzones"}
          </Button>
        )}
      </div>
      <nav aria-label="Filtrar por buzón" className="mt-3 flex flex-wrap gap-2">
        {FIELDS.map(([key, field]) => (
          <Link
            key={key}
            href={key === current ? `/listas/${listId}` : hrefs[key]}
            aria-current={key === current ? "true" : undefined}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
              key === current ? "border-brand bg-brand-tint font-medium text-brand" : "border-line text-ink-muted hover:bg-surface-2"
            }`}
          >
            {MAILBOX_LABELS[key]} <span className="tabular-nums">{formatNumber(summary[field])}</span>
          </Link>
        ))}
      </nav>
      {busy && live ? (
        <p role="status" className="mt-3 text-sm text-ink-muted">
          Comprobando. Faltan {formatNumber(live.unchecked)}. Deja esta página abierta.
        </p>
      ) : null}
      {notice ? (
        <div className="mt-3">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      ) : null}
    </Card>
  );
}
