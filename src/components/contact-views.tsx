"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Checkbox, Input, Select } from "./ui";
import { cn } from "@/lib/utils";
import {
  CONTACT_COLUMNS,
  FILTER_FIELDS,
  FILTER_OPS,
  describeCondition,
  encodeCondition,
  type ContactColumn,
  type ContactCondition,
} from "@/lib/contact-view";

export type SavedViewOption = { id: string; name: string; query: string };

/**
 * Las vistas guardadas de la tabla de contactos, como pestañas.
 *
 * Una vista es una dirección con nombre: sus filtros y sus columnas. Abrirla es
 * ir a esa dirección, así que se puede compartir y el botón de atrás funciona.
 */
export function ContactViews({
  views,
  currentQuery,
}: {
  views: SavedViewOption[];
  /** Filtros y columnas de lo que se está viendo, sin la página. */
  currentQuery: string;
}) {
  const router = useRouter();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const active = views.find((view) => view.query === currentQuery);
  const tab = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const response = await fetch("/api/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, query: currentQuery }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido guardar la vista.");
      return;
    }
    setNaming(false);
    setName("");
    router.refresh();
  }

  async function rename(view: SavedViewOption) {
    const next = prompt("Nuevo nombre de la vista", view.name)?.trim();
    if (!next || next === view.name) return;
    const response = await fetch(`/api/views/${view.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: next }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      alert(data.error ?? "No se ha podido cambiar el nombre.");
      return;
    }
    router.refresh();
  }

  async function remove(view: SavedViewOption) {
    if (!confirm(`¿Borrar la vista «${view.name}»? Los contactos no se tocan.`)) return;
    const response = await fetch(`/api/views/${view.id}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      alert(data.error ?? "No se ha podido borrar la vista.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link
        href="/contactos"
        className={cn(tab, currentQuery === "" ? "bg-surface-3 text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink")}
      >
        Todos
      </Link>

      {views.map((view) => (
        <span
          key={view.id}
          className={cn(
            tab,
            "pr-1",
            view.id === active?.id ? "bg-surface-3 text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink",
          )}
        >
          <Link href={`/contactos?${view.query}`}>{view.name}</Link>
          <button
            type="button"
            onClick={() => rename(view)}
            aria-label={`Cambiar el nombre de la vista ${view.name}`}
            title="Cambiar el nombre"
            className="rounded px-1 text-ink-faint hover:text-brand"
          >
            ✎
          </button>
          <button
            type="button"
            onClick={() => remove(view)}
            aria-label={`Borrar la vista ${view.name}`}
            className="rounded px-1 text-ink-faint hover:text-danger"
          >
            ×
          </button>
        </span>
      ))}

      {naming ? (
        <form onSubmit={save} className="flex items-center gap-1.5">
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nombre de la vista"
            aria-label="Nombre de la vista"
            maxLength={60}
            className="h-8 w-44 py-1 text-xs"
          />
          <Button type="submit" size="sm" disabled={!name.trim()}>
            Guardar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>
            Cancelar
          </Button>
          {error ? <span className="text-xs text-danger">{error}</span> : null}
        </form>
      ) : currentQuery !== "" && !active ? (
        <button
          type="button"
          onClick={() => setNaming(true)}
          className={cn(tab, "border border-dashed border-line text-ink-muted hover:border-brand-soft hover:text-brand")}
        >
          + Guardar esta vista
        </button>
      ) : null}
    </div>
  );
}

/** El desplegable para elegir qué columnas enseña la tabla. */
export function ColumnPicker({
  columns,
  onChange,
}: {
  columns: ContactColumn[];
  onChange: (next: ContactColumn[]) => void;
}) {
  // La casilla responde al instante; la tabla llega cuando el servidor contesta.
  const [picked, setPicked] = useState(columns);
  useEffect(() => setPicked(columns), [columns]);

  function toggle(key: ContactColumn, on: boolean) {
    const next = on ? [...picked, key] : picked.filter((item) => item !== key);
    setPicked(next);
    onChange(next);
  }

  return (
    <details className="relative">
      <summary className="inline-flex h-9.5 cursor-pointer list-none items-center rounded-lg border border-line bg-surface-3 px-3 text-xs font-medium text-ink hover:bg-line [&::-webkit-details-marker]:hidden">
        Columnas
      </summary>
      <div className="absolute left-0 z-20 mt-1.5 w-56 space-y-2 rounded-xl border border-line bg-canvas p-3 shadow-[0_16px_50px_rgba(0,0,0,0.12)]">
        {CONTACT_COLUMNS.map((column) => (
          <Checkbox
            key={column.key}
            label={column.label}
            checked={picked.includes(column.key)}
            onChange={(event) => toggle(column.key, event.target.checked)}
          />
        ))}
      </div>
    </details>
  );
}

/** Añadir condiciones a medida ("País contiene…", "Alta desde el…") y verlas como etiquetas. */
export function FilterBuilder({
  conditions,
  onChange,
}: {
  conditions: ContactCondition[];
  onChange: (next: ContactCondition[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<string>(FILTER_FIELDS[0].key);
  const [op, setOp] = useState<string>("contiene");
  const [value, setValue] = useState("");

  const definition = FILTER_FIELDS.find((candidate) => candidate.key === field)!;
  const operators = FILTER_OPS[definition.kind];
  const operator = operators.find((candidate) => candidate.key === op) ?? operators[0];

  function add(event: React.FormEvent) {
    event.preventDefault();
    if (operator.value && !value.trim()) return;
    onChange([...conditions, { field, op: operator.key, value: operator.value ? value.trim() : "" }]);
    setValue("");
    setOpen(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {conditions.map((condition, index) => (
        <span
          key={`${encodeCondition(condition)}-${index}`}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-soft bg-brand-tint pl-2.5 pr-1 text-xs text-ink"
        >
          {describeCondition(condition)}
          <button
            type="button"
            aria-label={`Quitar el filtro ${describeCondition(condition)}`}
            onClick={() => onChange(conditions.filter((_, position) => position !== index))}
            className="rounded px-1 text-ink-muted hover:text-danger"
          >
            ×
          </button>
        </span>
      ))}

      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="inline-flex h-8 items-center rounded-lg border border-dashed border-line px-2.5 text-xs font-medium text-ink-muted hover:border-brand-soft hover:text-brand"
        >
          + Filtro
        </button>
        {open ? (
          <form
            onSubmit={add}
            className="absolute left-0 z-20 mt-1.5 w-72 space-y-2 rounded-xl border border-line bg-canvas p-3 shadow-[0_16px_50px_rgba(0,0,0,0.12)]"
          >
            <Select
              value={field}
              aria-label="Dato"
              onChange={(event) => {
                const next = FILTER_FIELDS.find((candidate) => candidate.key === event.target.value)!;
                setField(next.key);
                setOp(FILTER_OPS[next.kind][0].key);
                setValue("");
              }}
            >
              {FILTER_FIELDS.map((candidate) => (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}
                </option>
              ))}
            </Select>
            <Select value={operator.key} aria-label="Condición" onChange={(event) => setOp(event.target.value)}>
              {operators.map((candidate) => (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}
                </option>
              ))}
            </Select>
            {operator.value ? (
              <Input
                autoFocus
                type={definition.kind === "date" ? "date" : "text"}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="Valor"
                aria-label="Valor"
                maxLength={120}
              />
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={operator.value && !value.trim()}>
                Añadir filtro
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
