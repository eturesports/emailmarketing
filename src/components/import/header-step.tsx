"use client";

import { Alert, Button, Card, CardHeader } from "../ui";
import { cn, formatNumber } from "@/lib/utils";

export type SheetChoice = { name: string; matrix: string[][]; filledRows: number; firstFilled: number };

const SHOWN_ROWS = 12;
const SHOWN_COLUMNS = 12;

/**
 * Elegir la hoja (si el libro trae varias) y la fila que lleva los nombres de
 * las columnas. Muchos Excel empiezan con un título o unas notas: lo que quede
 * por encima de la fila elegida no se importa.
 */
export function HeaderStep({
  filename,
  sheets,
  sheetIndex,
  headerIndex,
  error,
  onSheet,
  onHeader,
  onBack,
  onContinue,
}: {
  filename: string;
  sheets: SheetChoice[];
  sheetIndex: number;
  headerIndex: number;
  error: string | null;
  onSheet: (index: number) => void;
  onHeader: (index: number) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const sheet = sheets[sheetIndex];
  const start = Math.max(0, sheet.firstFilled);
  const shown = sheet.matrix.slice(start, start + SHOWN_ROWS);
  const width = Math.min(SHOWN_COLUMNS, shown.reduce((max, row) => Math.max(max, row?.length ?? 0), 0));
  const hiddenColumns = shown.reduce((max, row) => Math.max(max, row?.length ?? 0), 0) - width;
  const dataRows = sheet.matrix.reduce(
    (count, row, index) => count + (index > headerIndex && row?.some((cell) => cell.trim() !== "") ? 1 : 0),
    0,
  );

  return (
    <div className="space-y-4">
      {sheets.length > 1 ? (
        <Card>
          <CardHeader
            title="¿Qué hoja importamos?"
            description={`«${filename}» tiene ${sheets.length} hojas con datos. Se importa una cada vez.`}
          />
          <div className="flex flex-wrap gap-2 p-5" role="radiogroup" aria-label="Hoja del libro">
            {sheets.map((option, index) => (
              <button
                key={option.name}
                type="button"
                role="radio"
                aria-checked={index === sheetIndex}
                onClick={() => onSheet(index)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                  index === sheetIndex
                    ? "border-brand bg-brand-tint text-ink"
                    : "border-line bg-surface-2 text-ink-muted hover:border-brand-soft",
                )}
              >
                <span className="block font-medium">{option.name}</span>
                <span className="block text-xs text-ink-faint">{formatNumber(option.filledRows)} filas</span>
              </button>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="¿En qué fila están los nombres de las columnas?"
          description="Pulsa la fila que hace de cabecera. Lo que haya por encima no se importa."
        />
        <div className="overflow-x-auto" role="radiogroup" aria-label="Fila de cabecera">
          <table className="w-full min-w-[640px] text-sm">
            <tbody>
              {shown.map((row, offset) => {
                const index = start + offset;
                const selected = index === headerIndex;
                const empty = !row?.some((cell) => cell.trim() !== "");
                const above = index < headerIndex;

                return (
                  <tr
                    key={index}
                    role="radio"
                    aria-checked={selected}
                    aria-disabled={empty}
                    aria-label={`Fila ${index + 1}`}
                    tabIndex={empty ? -1 : 0}
                    onClick={() => (empty ? undefined : onHeader(index))}
                    onKeyDown={(event) => {
                      if (empty || (event.key !== "Enter" && event.key !== " ")) return;
                      event.preventDefault();
                      onHeader(index);
                    }}
                    className={cn(
                      "border-b border-line-soft outline-none",
                      selected
                        ? "bg-brand-tint font-medium text-ink"
                        : empty
                          ? "text-ink-faint"
                          : "cursor-pointer hover:bg-surface-3 focus-visible:bg-surface-3",
                      above && "text-ink-faint",
                    )}
                  >
                    <td className="w-24 whitespace-nowrap px-4 py-2 text-xs tabular-nums text-ink-faint">
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-4 items-center justify-center rounded-full border",
                            selected ? "border-brand" : "border-line",
                          )}
                        >
                          {selected ? <span className="size-2 rounded-full bg-brand" /> : null}
                        </span>
                        Fila {index + 1}
                      </span>
                    </td>
                    {Array.from({ length: width }, (_, column) => (
                      <td key={column} className="max-w-[200px] truncate px-3 py-2 text-xs">
                        {row?.[column] ?? ""}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-5 py-3 text-xs text-ink-muted">
          Con la fila {headerIndex + 1} como cabecera quedan {formatNumber(dataRows)} filas de datos.
          {hiddenColumns > 0 ? ` Aquí se ven las primeras ${width} columnas; hay ${hiddenColumns} más.` : ""}
        </p>
      </Card>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>
          Cancelar
        </Button>
        <Button onClick={onContinue} disabled={dataRows === 0}>
          Continuar
        </Button>
      </div>
    </div>
  );
}
