"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MAILBOX_LABELS } from "@/lib/constants";
import type { MailboxSummary } from "@/lib/mailbox";
import { formatNumber } from "@/lib/utils";
import { Alert, Button, Card, Input } from "./ui";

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

/** Pregunta al servicio en uso por los buzones de la lista, diciendo antes lo que cuesta. */
export function MailboxCheck({
  listId,
  listName,
  connected,
  service,
  lastChecked,
  summary: initial,
  current,
  hrefs,
}: {
  listId: string;
  listName: string;
  connected: boolean;
  /** Nombre del servicio que comprueba; Emailable si no hay otro en uso. */
  service: string;
  /** Fecha de la comprobación más reciente de la lista, ya escrita. Null si no hay ninguna. */
  lastChecked: string | null;
  summary: MailboxSummary;
  current: string;
  hrefs: Record<Key, string>;
}) {
  const router = useRouter();
  const [live, setLive] = useState<MailboxSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [left, setLeft] = useState(0);
  const [creating, setCreating] = useState(false);
  const stop = useRef(false);
  const summary = live ?? initial;

  async function call(limit?: number) {
    const response = await fetch(
      `/api/lists/${listId}/mailboxes`,
      limit === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit }) },
    ).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok || !data) throw new Error(data?.error ?? "No se ha podido comprobar. Lo ya comprobado está guardado.");
    return data as { summary: MailboxSummary; balance?: number | null; busy?: boolean; checked?: number };
  }

  async function run() {
    setBusy(true);
    setNotice(null);
    stop.current = false;
    try {
      const { summary: before, balance } = await call();
      const asked = amount.trim() === "" ? before.unchecked : Math.floor(Number(amount));
      if (!(asked >= 1)) throw new Error("Escribe cuántas direcciones quieres comprobar.");
      const cost = Math.min(asked, before.unchecked);
      if (cost === 0) return;
      const credits = typeof balance === "number" ? ` Te quedan ${formatNumber(balance)}.` : "";
      const short = typeof balance === "number" && balance < cost ? " No llegan para todas: se comprobarán las que se pueda." : "";
      const which = cost < before.unchecked ? `${formatNumber(cost)} direcciones al azar, de las ${formatNumber(before.unchecked)} que faltan,` : `${formatNumber(cost)} direcciones`;
      if (!window.confirm(`Se comprobarán ${which} y se gastarán hasta ${formatNumber(cost)} créditos de ${service}.${credits}${short}\n\n${service} recibirá esas direcciones. ¿Continuar?`)) return;

      setLive(before);
      setLeft(cost);
      let pending = cost;
      let waits = 0;
      while (pending > 0 && !stop.current) {
        const next = await call(pending);
        setLive(next.summary);
        if (next.busy) {
          waits += 1;
          if (waits >= MAX_BUSY) throw new Error("Hay un envío en marcha. Vuelve a intentarlo en unos minutos: lo ya comprobado está guardado.");
          await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
          continue;
        }
        waits = 0;
        // Ya no queda nadie más por comprobar en la lista.
        if (!next.checked) break;
        pending -= next.checked;
        setLeft(pending);
      }
      setAmount("");
      setNotice(
        stop.current && pending > 0
          ? { tone: "warning", text: `Comprobación parada. Se han comprobado ${formatNumber(cost - pending)}.` }
          : { tone: "success", text: `Comprobadas ${formatNumber(cost - pending)} direcciones. Las que no existen ya no recibirán campañas.` },
      );
    } catch (error) {
      setNotice({ tone: "danger", text: error instanceof Error ? error.message : "No se ha podido comprobar." });
    } finally {
      setBusy(false);
      setLive(null);
      router.refresh();
    }
  }

  async function createList() {
    const name = window.prompt("Nombre de la lista nueva. Entran los que existen, sin quienes ya recibieron una campaña en los últimos 30 días.", `${listName} · Comprobados`.slice(0, 120))?.trim();
    if (!name) return;
    setCreating(true);
    setNotice(null);
    const response = await fetch(`/api/lists/${listId}/mailboxes/list`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { id?: string; error?: string } | null;
    setCreating(false);
    if (!response?.ok || !data?.id) return setNotice({ tone: "danger", text: data?.error ?? "No se ha podido crear la lista." });
    router.push(`/listas/${data.id}`);
  }

  return (
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Buzones</h2>
          <p className="text-xs text-ink-muted">
            {connected ? `${service} comprueba si cada dirección existe. ${lastChecked ? `Última comprobación: ${lastChecked}.` : "Aún no se ha comprobado ninguna."}` : `Para saber si cada dirección existe hace falta conectar ${service} en Ajustes.`}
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
          <div className="flex items-center gap-2">
            {summary.unchecked > 0 ? (
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={summary.unchecked}
                aria-label="Cuántas direcciones comprobar"
                placeholder={`Todas (${formatNumber(summary.unchecked)})`}
                className="w-36"
                value={amount}
                disabled={busy}
                onChange={(event) => setAmount(event.target.value)}
              />
            ) : null}
            <Button type="button" variant="secondary" disabled={busy || summary.unchecked === 0} onClick={run}>
              {busy ? "Consultando…" : summary.unchecked === 0 ? "Todo comprobado" : "Comprobar buzones"}
            </Button>
          </div>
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
        {summary.exists > 0 && !busy ? (
          <button type="button" disabled={creating} onClick={createList} className="tap text-xs text-brand hover:underline">
            {creating ? "Creando…" : "Crear lista con los que existen"}
          </button>
        ) : null}
      </nav>
      {busy && live ? (
        <p role="status" className="mt-3 text-sm text-ink-muted">
          Comprobando. Faltan {formatNumber(left)}. Deja esta página abierta.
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
