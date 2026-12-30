"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Input } from "./ui";
import { CONTACT_STATUS, CONTACT_STATUS_LABELS, type ContactStatus } from "@/lib/constants";
import { formatNumber } from "@/lib/utils";

type Found = { id: string; email: string; firstName: string | null; lastName: string | null; company: string | null; status: string };

const MAX_RESULTS = 50;

/** Buscador de la agenda dentro de una lista: se marcan uno o varios y se añaden. */
export function AddToList({ listId }: { listId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[] | null>(null);
  // Se guardan enteros para poder marcar gente de búsquedas distintas.
  const [picked, setPicked] = useState<Map<string, Found>>(new Map());
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const text = query.trim();

  useEffect(() => {
    if (!open || text.length < 2) {
      setResults(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: text, notInList: listId, take: String(MAX_RESULTS) });
        const response = await fetch(`/api/contacts?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        setResults(((await response.json()) as { contacts: Found[] }).contacts);
        setError(null);
      } catch {
        if (!controller.signal.aborted) setError("No se ha podido buscar. Inténtalo de nuevo.");
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, text, listId, version]);

  function toggle(contact: Found) {
    setPicked((current) => {
      const next = new Map(current);
      if (!next.delete(contact.id)) next.set(contact.id, contact);
      return next;
    });
  }

  async function add() {
    if (picked.size === 0 || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const response = await fetch(`/api/lists/${listId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ add: [...picked.keys()] }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { added?: number; optedOut?: number; error?: string } | null;
    setBusy(false);
    if (!response?.ok) {
      setError(data?.error ?? "No se han podido añadir. Inténtalo de nuevo.");
      return;
    }
    const added = data?.added ?? 0;
    const optedOut = data?.optedOut ?? 0;
    setDone(
      `${formatNumber(added)} ${added === 1 ? "contacto añadido" : "contactos añadidos"}.` +
        (optedOut > 0 ? ` ${formatNumber(optedOut)} se había dado de baja de esta lista y sigue de baja.` : ""),
    );
    setPicked(new Map());
    setVersion((value) => value + 1);
    router.refresh();
  }

  if (!open) {
    return (
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setOpen(true)}>Añadir contactos</Button>
      </div>
    );
  }

  return (
    <Card className="mb-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="add-search" className="sr-only">
          Buscar contactos para añadir
        </label>
        <Input
          id="add-search"
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Busca en tus contactos por nombre, correo o universidad"
          className="min-w-0 flex-1"
        />
        <Button disabled={busy || picked.size === 0} onClick={add}>
          {busy ? "Añadiendo…" : picked.size > 0 ? `Añadir ${formatNumber(picked.size)}` : "Añadir"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cerrar
        </Button>
      </div>

      {error ? (
        <div className="mt-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      {done ? (
        <p role="status" className="mt-3 text-sm text-success">
          {done}
        </p>
      ) : null}

      {results === null ? null : results.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">
          Nadie coincide, o ya está en la lista. Si es alguien nuevo, créalo en{" "}
          <Link href="/contactos" className="text-brand hover:underline">
            Contactos
          </Link>
          .
        </p>
      ) : (
        <>
          <ul className="mt-3 max-h-80 divide-y divide-line-soft overflow-y-auto rounded-lg border border-line-soft">
            {results.map((contact) => {
              const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
              return (
                <li key={contact.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                    <input type="checkbox" className="size-4 accent-brand" checked={picked.has(contact.id)} onChange={() => toggle(contact)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{name || contact.email}</span>
                      <span className="block truncate text-xs text-ink-faint">{[name ? contact.email : null, contact.company].filter(Boolean).join(" · ")}</span>
                    </span>
                    {contact.status !== CONTACT_STATUS.SUBSCRIBED ? (
                      <Badge tone="neutral">{CONTACT_STATUS_LABELS[contact.status as ContactStatus] ?? contact.status}</Badge>
                    ) : null}
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
            <button
              type="button"
              className="text-brand hover:underline"
              onClick={() => setPicked((current) => new Map([...current, ...results.map((contact) => [contact.id, contact] as const)]))}
            >
              Marcar los {formatNumber(results.length)} que se ven
            </button>
            {results.length === MAX_RESULTS ? <span>Se muestran {MAX_RESULTS}. Afina la búsqueda para ver otros.</span> : null}
          </div>
        </>
      )}
    </Card>
  );
}
