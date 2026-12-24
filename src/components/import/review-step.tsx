"use client";

import { useMemo, useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Spinner } from "../ui";
import { IconTrash } from "../icons";
import { MAPPABLE_FIELDS } from "@/lib/constants";
import type { DateOrder } from "@/lib/consent";
import { ERROR_MASK, PROBLEM, checkRows, errorLabel, withoutErrors } from "@/lib/import-check";
import { cn, formatNumber } from "@/lib/utils";

/** Las filas que se van a importar y el número que tenía cada una en el fichero. */
export type ImportTable = { rows: Array<Record<string, string>>; rowNumbers: number[] };

const PAGE_SIZE = 50;

/**
 * Revisión antes de importar: qué filas no van a entrar y por qué, con la
 * posibilidad de corregirlas o quitarlas aquí mismo.
 *
 * Con ficheros de decenas de miles de filas, la revisión se calcula una sola vez
 * por cambio y sólo se pinta la página que se está viendo.
 */
export function ReviewStep({
  filename,
  table,
  headers,
  mapping,
  consentSource,
  dateOrder,
  busy,
  progress,
  error,
  onChange,
  onBack,
  onImport,
}: {
  filename: string;
  table: ImportTable;
  headers: string[];
  mapping: Record<string, string>;
  consentSource: string;
  dateOrder: DateOrder;
  busy: boolean;
  progress: number;
  error: string | null;
  onChange: (table: ImportTable) => void;
  onBack: () => void;
  onImport: () => void;
}) {
  const [wantsOnlyProblems, setOnlyProblems] = useState(false);
  const [page, setPage] = useState(0);

  const { rows, rowNumbers } = table;
  const { flags, summary } = useMemo(
    () => checkRows(rows, { mapping, consentSource, dateOrder }),
    [rows, mapping, consentSource, dateOrder],
  );

  // Las columnas que se importan: primero los campos fijos, en su orden, y después los personalizados.
  const columns = useMemo(() => {
    const order = (target: string) => {
      const index = MAPPABLE_FIELDS.findIndex((field) => field.key === target);
      return index < 0 ? MAPPABLE_FIELDS.length : index;
    };
    return headers
      .map((header) => ({ header, target: mapping[header] ?? "ignore" }))
      .filter((column) => column.target !== "ignore")
      .map((column) => ({
        ...column,
        label: column.target.startsWith("custom:")
          ? column.target.slice("custom:".length)
          : (MAPPABLE_FIELDS.find((field) => field.key === column.target)?.label ?? column.target),
      }))
      .sort((a, b) => order(a.target) - order(b.target));
  }, [headers, mapping]);

  // Al corregir la última fila con problemas, el filtro se quedaría enseñando una tabla vacía.
  const problems = summary.withErrors + summary.withoutConsent;
  const onlyProblems = wantsOnlyProblems && problems > 0;

  const visible = useMemo(() => {
    const indexes: number[] = [];
    for (let index = 0; index < flags.length; index += 1) {
      if (!onlyProblems || flags[index] !== 0) indexes.push(index);
    }
    return indexes;
  }, [flags, onlyProblems]);

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const pageIndexes = visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const importable = summary.total - summary.withErrors;

  function editCell(index: number, header: string, value: string) {
    if (rows[index][header] === value) return;
    const next = rows.slice();
    next[index] = { ...rows[index], [header]: value };
    onChange({ rows: next, rowNumbers });
  }

  function removeRow(index: number) {
    onChange({ rows: rows.filter((_, i) => i !== index), rowNumbers: rowNumbers.filter((_, i) => i !== index) });
  }

  function removeErrors() {
    onChange({ rows: withoutErrors(rows, flags), rowNumbers: withoutErrors(rowNumbers, flags) });
    setPage(0);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={`Revisar · ${filename}`}
          description="Corrige una celda escribiendo encima, o quita la fila. Nada se guarda hasta que pulses Importar."
        />
        <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
          <Counter label="Filas" value={summary.total} tone="text-ink" />
          <Counter label="Sin problemas" value={summary.ready} tone="text-success" />
          <Counter label="Con errores" value={summary.withErrors} tone={summary.withErrors > 0 ? "text-danger" : "text-ink-muted"} />
          <Counter
            label="Sin permiso"
            value={summary.withoutConsent}
            tone={summary.withoutConsent > 0 ? "text-warning" : "text-ink-muted"}
          />
        </div>
      </Card>

      {summary.withErrors > 0 ? (
        <Alert tone="danger">
          <strong>{formatNumber(summary.withErrors)}</strong> filas no se pueden importar:{" "}
          {[
            summary.emailMissing > 0 ? `${formatNumber(summary.emailMissing)} sin email` : null,
            summary.emailInvalid > 0 ? `${formatNumber(summary.emailInvalid)} con el email mal escrito` : null,
            summary.emailRepeated > 0 ? `${formatNumber(summary.emailRepeated)} con un email que ya sale antes en el fichero` : null,
          ]
            .filter(Boolean)
            .join(", ")}
          . Corrígelas aquí o quítalas; si las dejas, se quedan fuera.
        </Alert>
      ) : null}

      {summary.withoutConsent > 0 ? (
        <Alert tone="warning">
          <strong>{formatNumber(summary.withoutConsent)}</strong> filas no traen el permiso completo (falta el origen, o
          la fecha falta o no se entiende). Se pueden importar, pero se guardan sin permiso y no recibirán campañas. Si
          el contacto ya tenía un permiso guardado, lo conserva.
        </Alert>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <Checkbox
            label="Sólo filas con problemas"
            checked={onlyProblems}
            disabled={problems === 0}
            onChange={(event) => {
              setOnlyProblems(event.target.checked);
              setPage(0);
            }}
          />
          <Button size="sm" variant="danger" disabled={busy || summary.withErrors === 0} onClick={removeErrors}>
            Quitar las filas con errores
            {summary.withErrors > 0 ? ` (${formatNumber(summary.withErrors)})` : ""}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className="border-b border-line px-4 py-2.5 text-left text-xs font-medium text-ink-muted">Fila</th>
                <th className="border-b border-line px-2 py-2.5 text-left text-xs font-medium text-ink-muted">Estado</th>
                {columns.map((column) => (
                  <th
                    key={column.header}
                    className="whitespace-nowrap border-b border-line px-2 py-2.5 text-left text-xs font-medium text-ink-muted"
                  >
                    {column.label}
                    {column.label !== column.header ? (
                      <span className="block font-normal text-ink-faint">{column.header}</span>
                    ) : null}
                  </th>
                ))}
                <th className="border-b border-line px-2 py-2.5">
                  <span className="sr-only">Quitar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageIndexes.map((index) => {
                const flag = flags[index];
                const problem = errorLabel(flag);
                const noConsent = (flag & PROBLEM.NO_CONSENT) !== 0;
                const row = rows[index];

                return (
                  <tr key={rowNumbers[index]} className={cn(flag & ERROR_MASK ? "bg-danger-soft/40" : undefined)}>
                    <td className="whitespace-nowrap border-b border-line-soft px-4 py-1.5 text-xs tabular-nums text-ink-faint">
                      {rowNumbers[index]}
                    </td>
                    <td className="whitespace-nowrap border-b border-line-soft px-2 py-1.5">
                      <span className="flex gap-1">
                        {problem ? <Badge tone="danger">{problem}</Badge> : null}
                        {noConsent ? <Badge tone="warning">Sin permiso</Badge> : null}
                        {flag === 0 ? <Badge tone="success">Correcta</Badge> : null}
                      </span>
                    </td>
                    {columns.map((column) => (
                      <td key={column.header} className="border-b border-line-soft px-1 py-1">
                        <CellInput
                          value={row[column.header] ?? ""}
                          label={`${column.label}, fila ${rowNumbers[index]}`}
                          disabled={busy}
                          wide={column.target === "email"}
                          tone={
                            column.target === "email" && problem
                              ? "danger"
                              : noConsent && (column.target === "consentSource" || column.target === "consentAt")
                                ? "warning"
                                : undefined
                          }
                          onCommit={(value) => editCell(index, column.header, value)}
                        />
                      </td>
                    ))}
                    <td className="border-b border-line-soft px-2 py-1 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeRow(index)}
                        aria-label={`Quitar la fila ${rowNumbers[index]}`}
                        title="Quitar esta fila"
                        className="inline-flex size-8 items-center justify-center rounded-md text-ink-faint hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                      >
                        <IconTrash size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {pageIndexes.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + 3} className="px-4 py-10 text-center text-sm text-ink-muted">
                    No queda ninguna fila que importar.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs text-ink-muted">
          <span>
            {visible.length === 0
              ? "0 filas"
              : `Filas ${formatNumber(currentPage * PAGE_SIZE + 1)} a ${formatNumber(
                  Math.min(visible.length, (currentPage + 1) * PAGE_SIZE),
                )} de ${formatNumber(visible.length)}`}
            {onlyProblems ? " con problemas" : ""}
          </span>
          <span className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
              Anterior
            </Button>
            <span className="tabular-nums">
              Página {formatNumber(currentPage + 1)} de {formatNumber(pages)}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={currentPage >= pages - 1}
              onClick={() => setPage(currentPage + 1)}
            >
              Siguiente
            </Button>
          </span>
        </div>
      </Card>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          Atrás
        </Button>
        <Button onClick={onImport} disabled={busy || importable === 0}>
          {busy ? (
            <>
              <Spinner /> Importando {formatNumber(progress)} de {formatNumber(rows.length)}…
            </>
          ) : (
            `Importar ${formatNumber(importable)} contactos`
          )}
        </Button>
      </div>
    </div>
  );
}

function Counter({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="bg-surface px-4 py-4 text-center">
      <p className={`text-xl font-medium tabular-nums ${tone}`}>{formatNumber(value)}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{label}</p>
    </div>
  );
}

/**
 * Una celda que se corrige escribiendo encima. El cambio se da por hecho al
 * salir de la celda o con Intro, no a cada tecla: revisar otra vez 40.000 filas
 * por cada letra haría que escribir fuese a tirones.
 */
function CellInput({
  value,
  label,
  tone,
  wide,
  disabled,
  onCommit,
}: {
  value: string;
  label: string;
  wide?: boolean;
  tone?: "danger" | "warning";
  disabled?: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(value);
  }

  return (
    <input
      value={draft}
      aria-label={label}
      aria-invalid={tone === "danger" || undefined}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setDraft(draft.trim());
        onCommit(draft.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(value);
      }}
      className={cn(
        "h-8 w-full rounded-md border bg-transparent px-2 text-xs text-ink outline-none transition-colors",
        wide ? "min-w-[15rem]" : "min-w-[9rem]",
        "hover:border-line focus:border-brand focus:bg-canvas",
        tone === "danger"
          ? "border-danger-line bg-canvas"
          : tone === "warning"
            ? "border-warning-line bg-canvas"
            : "border-transparent",
      )}
    />
  );
}
