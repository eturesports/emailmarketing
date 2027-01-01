"use client";

import { useState } from "react";
import { formatNumber } from "@/lib/utils";
import { Alert, Badge, Button, Select, Table, Td, Th } from "./ui";

type Result = {
  mailbox: "EXISTS" | "MISSING" | "DOUBTFUL";
  reason: string | null;
  ms: number;
};
type Comparison = {
  services: {
    id: string;
    label: string;
    exists: number;
    missing: number;
    doubtful: number;
    avgMs: number;
    error: string | null;
  }[];
  rows: { email: string; results: Record<string, Result | undefined> }[];
  agree: number;
};

const TONE = {
  EXISTS: "success",
  MISSING: "danger",
  DOUBTFUL: "warning",
} as const;
const LABEL = {
  EXISTS: "Existe",
  MISSING: "No existe",
  DOUBTFUL: "Dudoso",
} as const;

/** Pregunta por las mismas direcciones a todos los servicios conectados y los enseña lado a lado. */
export function MailboxCompare({
  lists,
  services,
}: {
  lists: { id: string; name: string }[];
  services: string[];
}) {
  const [listId, setListId] = useState(lists[0]?.id ?? "");
  const [count, setCount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);

  async function run() {
    const total = Number(count);
    const names = new Intl.ListFormat("es", { type: "conjunction" }).format(services);
    if (
      !window.confirm(
        `Se comprobarán ${total} direcciones al azar de la lista con ${names}: hasta ${total} créditos en cada uno. Todos recibirán esas direcciones. ¿Continuar?`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    const response = await fetch("/api/mailbox/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listId, count: total }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok)
      return setError(
        data?.error ?? "No se ha podido comparar. Inténtalo de nuevo.",
      );
    setResult(data as Comparison);
  }

  // Si ningún servicio ha contestado no hay nada que comparar: solo se enseña por qué.
  const answered =
    result?.rows.some((row) => Object.values(row.results).some(Boolean)) ??
    false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Lista de la que sale la muestra"
          className="w-auto min-w-[180px]"
          value={listId}
          onChange={(event) => setListId(event.target.value)}
        >
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Cuántas direcciones"
          className="w-auto min-w-[150px]"
          value={count}
          onChange={(event) => setCount(event.target.value)}
        >
          <option value="10">10 direcciones</option>
          <option value="25">25 direcciones</option>
          <option value="50">50 direcciones</option>
        </Select>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !listId}
          onClick={run}
        >
          {busy ? "Comparando…" : "Comparar"}
        </Button>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {result ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {result.services.map((service) => (
              <div
                key={service.id}
                className="rounded-xl border border-line p-4"
              >
                <p className="text-sm font-medium">{service.label}</p>
                <p className="mt-1 text-sm text-ink-muted">
                  {formatNumber(service.exists)} existen,{" "}
                  {formatNumber(service.missing)} no existen,{" "}
                  {formatNumber(service.doubtful)} dudosos.
                </p>
                <p className="mt-1 text-xs text-ink-faint">
                  Tarda {formatNumber(service.avgMs / 1000)} s de media por
                  dirección.
                </p>
                {service.error ? (
                  <p className="mt-2 text-xs text-danger">
                    Se paró a medias: {service.error}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          {answered ? (
            <>
              <p className="text-sm">
                Coinciden en {formatNumber(result.agree)} de{" "}
                {formatNumber(result.rows.length)} direcciones.
              </p>
              <Table>
                <thead>
                  <tr>
                    <Th>Dirección</Th>
                    {result.services.map((service) => (
                      <Th key={service.id}>{service.label}</Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => {
                    const seen = result.services.map(
                      (service) => row.results[service.id]?.mailbox,
                    );
                    const differs = seen.some((mailbox) => mailbox !== seen[0]);
                    return (
                      <tr
                        key={row.email}
                        className={differs ? "bg-warning-soft" : undefined}
                      >
                        <Td className="text-sm">{row.email}</Td>
                        {result.services.map((service) => {
                          const entry = row.results[service.id];
                          return (
                            <Td key={service.id}>
                              {entry ? (
                                <span title={entry.reason ?? undefined}>
                                  <Badge tone={TONE[entry.mailbox]}>
                                    {LABEL[entry.mailbox]}
                                  </Badge>
                                </span>
                              ) : (
                                <span className="text-xs text-ink-faint">
                                  Sin respuesta
                                </span>
                              )}
                            </Td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
