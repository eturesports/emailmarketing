"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Alert, Button, Card, CardHeader, Checkbox, Input, Select, Spinner, Table, Td, Th } from "./ui";
import { IconCheck, IconUpload } from "./icons";
import { MAPPABLE_FIELDS } from "@/lib/constants";
import { formatDate, formatNumber } from "@/lib/utils";
import { parseConsentDate, type DateOrder } from "@/lib/consent";
import type { ImportResult } from "@/lib/import";

type LoadedFile = {
  filename: string;
  headers: string[];
  totalRows: number;
  truncated: boolean;
  preview: Array<Record<string, string>>;
  rows: Array<Record<string, string>>;
};

const MAX_SHOWN_ERRORS = 100;

function addResults(total: ImportResult | null, chunk: ImportResult): ImportResult {
  if (!total) return chunk;
  const sum = { ...chunk, errors: [...total.errors, ...chunk.errors].slice(0, MAX_SHOWN_ERRORS) };
  for (const key of [
    "totalRows",
    "imported",
    "updated",
    "skipped",
    "invalid",
    "verifiedInvalid",
    "verifiedRisky",
    "withoutConsent",
  ] as const) {
    sum[key] = total[key] + chunk[key];
  }
  return sum;
}

type Step = "upload" | "map" | "done";
type GoogleTab = { title: string; rows: number };

export function ImportWizard({ lists }: { lists: Array<{ id: string; name: string }> }) {
  const fileInput = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>("upload");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [data, setData] = useState<LoadedFile | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [selectedLists, setSelectedLists] = useState<string[]>([]);
  const [newListName, setNewListName] = useState("");
  const [updateExisting, setUpdateExisting] = useState(true);
  const [consentSource, setConsentSource] = useState("");
  const [dateOrder, setDateOrder] = useState<DateOrder>("MDY");
  const [progress, setProgress] = useState(0);
  const [verify, setVerify] = useState(true);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [sheetLink, setSheetLink] = useState("");
  const [google, setGoogle] = useState<{ title: string; tabs: GoogleTab[] } | null>(null);
  const [loadedRows, setLoadedRows] = useState(0);

  const emailColumn = Object.entries(mapping).find(([, target]) => target === "email")?.[0] ?? null;

  const columnFor = (target: string) => Object.entries(mapping).find(([, value]) => value === target)?.[0] ?? null;
  const dateColumn = columnFor("consentAt");
  const sourceColumn = columnFor("consentSource");
  const dateSamples = dateColumn
    ? (data?.rows ?? []).map((row) => row[dateColumn]).filter(Boolean)
    : [];
  const dateSample = dateSamples[0];
  const unreadableDates = dateSamples.filter((value) => !parseConsentDate(value, dateOrder)).length;

  async function upload(file: File) {
    setBusy(true);
    setError(null);

    try {
      // El lector de Excel pesa: sólo se descarga al elegir un fichero.
      const { MAX_FILE_BYTES, guessMapping, parseSpreadsheet } = await import("@/lib/spreadsheet");
      if (file.size > MAX_FILE_BYTES) throw new Error("El fichero supera los 20 MB.");

      const sheet = parseSpreadsheet(await file.arrayBuffer(), file.name, file.type);
      if (sheet.rows.length === 0) {
        throw new Error("El fichero no contiene filas de datos. Comprueba que la primera fila sean cabeceras.");
      }

      setData({ ...sheet, filename: file.name, preview: sheet.rows.slice(0, 8) });
      setMapping(guessMapping(sheet.headers));
      setStep("map");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido leer el fichero.");
    } finally {
      setBusy(false);
    }
  }

  /** Paso previo: mira qué pestañas tiene la hoja de Google del enlace. */
  async function openGoogleSheet(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setGoogle(null);
    try {
      const response = await fetch(`/api/import/google-sheet?url=${encodeURIComponent(sheetLink)}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "No se ha podido abrir la hoja.");
      if (payload.tabs.length === 1) await loadGoogleTab(payload.title, payload.tabs[0]);
      else setGoogle(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido abrir la hoja.");
    } finally {
      setBusy(false);
    }
  }

  /** Trae una pestaña por tandas y sigue como con un fichero. */
  async function loadGoogleTab(title: string, tab: GoogleTab) {
    setBusy(true);
    setError(null);
    try {
      const { GOOGLE_SHEET_CHUNK_ROWS, guessMapping, sheetFromMatrix } = await import("@/lib/spreadsheet");
      const matrix: string[][] = [];
      for (let offset = 0; offset < tab.rows; offset += GOOGLE_SHEET_CHUNK_ROWS) {
        setLoadedRows(offset);
        const query = new URLSearchParams({ url: sheetLink, tab: tab.title, offset: String(offset) });
        const response = await fetch(`/api/import/google-sheet?${query}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "No se ha podido leer la hoja.");
        // Google no manda las filas vacías del final: hay que guardar el hueco.
        matrix.length = offset;
        matrix.push(...payload.values);
      }

      const sheet = sheetFromMatrix(Array.from(matrix, (row) => row ?? []));
      if (sheet.rows.length === 0) {
        throw new Error("Esa pestaña no tiene filas de datos. Comprueba que la primera fila sean cabeceras.");
      }
      setData({ ...sheet, filename: `${title} · ${tab.title}`.slice(0, 250), preview: sheet.rows.slice(0, 8) });
      setMapping(guessMapping(sheet.headers));
      setGoogle(null);
      setStep("map");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido leer la hoja.");
    } finally {
      setBusy(false);
      setLoadedRows(0);
    }
  }

  async function runImport() {
    if (!data) return;

    setBusy(true);
    setError(null);
    setProgress(0);
    let total: ImportResult | null = null;

    try {
      let listIds = [...selectedLists];

      // Crear la lista sobre la marcha ahorra tener que ir a otra pantalla
      // antes de importar, que es el flujo natural al recibir un CSV nuevo.
      if (newListName.trim()) {
        const listResponse = await fetch("/api/lists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: newListName.trim() }),
        });
        const listPayload = await listResponse.json();

        if (!listResponse.ok) {
          setError(listPayload.error ?? "No se ha podido crear la lista.");
          return;
        }
        listIds = [...listIds, listPayload.list.id];
        // Si algo falla después, reintentar no debe crear la lista otra vez.
        setSelectedLists(listIds);
        setNewListName("");
      }

      const { IMPORT_CHUNK_ROWS } = await import("@/lib/spreadsheet");

      for (let start = 0; start < data.rows.length; start += IMPORT_CHUNK_ROWS) {
        const response = await fetch("/api/import/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: data.filename,
            rows: data.rows.slice(start, start + IMPORT_CHUNK_ROWS),
            mapping,
            listIds,
            updateExisting,
            verify,
            consentSource: consentSource.trim() || undefined,
            dateOrder,
            jobId: total?.jobId,
            rowOffset: start,
          }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "La importación ha fallado.");

        total = addResults(total, payload);
        setProgress(Math.min(data.rows.length, start + IMPORT_CHUNK_ROWS));
      }

      setResult(total);
      setStep("done");
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "La importación ha fallado.";
      setError(
        total
          ? `${reason} Se habían guardado ${formatNumber(total.totalRows)} filas: puedes volver a importar el fichero entero, que los repetidos no se duplican.`
          : reason,
      );
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStep("upload");
    setData(null);
    setMapping({});
    setResult(null);
    setError(null);
    setSelectedLists([]);
    setNewListName("");
    if (fileInput.current) fileInput.current.value = "";
  }

  // --- Paso 1: subida ---
  if (step === "upload") {
    return (
      <div className="space-y-4">
        <Card
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) upload(file);
          }}
          className={
            dragging
              ? "border-brand bg-brand-tint transition-colors"
              : "border-dashed transition-colors hover:border-brand-soft"
          }
        >
          <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
            {busy ? (
              <>
                <Spinner className="size-7 text-brand" />
                <p className="text-sm text-ink-muted">
                  {loadedRows > 0 ? `Leyendo la hoja… ${formatNumber(loadedRows)} filas` : "Analizando…"}
                </p>
              </>
            ) : (
              <>
                <div className="flex size-14 items-center justify-center rounded-full bg-surface-3">
                  <IconUpload size={24} className="text-brand" />
                </div>
                <div>
                  <h3 className="text-sm font-medium">Arrastra aquí tu fichero</h3>
                  <p className="mt-1 text-sm text-ink-muted">
                    Formatos admitidos: CSV, TSV, XLSX y XLS. Hasta 20 MB.
                  </p>
                </div>

                <input
                  ref={fileInput}
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  id="import-file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) upload(file);
                  }}
                />
                <label
                  htmlFor="import-file"
                  className="inline-flex h-9.5 cursor-pointer items-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-strong"
                >
                  Seleccionar fichero
                </label>

                <a href="/api/import/sample" className="text-xs text-ink-faint hover:text-brand">
                  Descargar un CSV de ejemplo
                </a>
              </>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-medium">O trae una hoja de Google Drive</h3>
          <p className="mt-1 text-sm text-ink-muted">
            Pega el enlace de la hoja. Se lee con tu cuenta de Google, así que vale cualquier hoja que tú puedas abrir.
          </p>
          <form onSubmit={openGoogleSheet} className="mt-3 flex flex-wrap gap-2">
            <Input
              value={sheetLink}
              onChange={(event) => {
                setSheetLink(event.target.value);
                setGoogle(null);
              }}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              aria-label="Enlace de la hoja de Google"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="secondary" disabled={busy || !sheetLink.trim()}>
              Abrir hoja
            </Button>
          </form>

          {google ? (
            <div className="mt-4">
              <p className="text-sm text-ink">
                <span className="font-medium">{google.title}</span> tiene {google.tabs.length} pestañas. ¿Cuál
                importamos?
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {google.tabs.map((tab) => (
                  <Button
                    key={tab.title}
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => loadGoogleTab(google.title, tab)}
                  >
                    {tab.title}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </Card>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <Card className="p-5">
          <h3 className="text-sm font-medium">Cómo preparar el fichero</h3>
          <ul className="mt-3 space-y-2 text-sm text-ink-muted">
            <li>• La primera fila debe contener los nombres de las columnas.</li>
            <li>
              • Hace falta una columna con el correo. Se reconocen automáticamente nombres como{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs">email</code>,{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs">correo</code> o{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs">e-mail</code>.
            </li>
            <li>
              • Para poder escribir a un contacto tiene que constar su permiso: añade las columnas{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs">origen del permiso</code> y{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs">fecha del permiso</code>. Sin ellas se
              guarda, pero no recibe campañas.
            </li>
            <li>• Del Excel se lee la primera hoja del libro; de una hoja de Google, la pestaña que elijas.</li>
            <li>
              • Cualquier columna extra (equipo, categoría, tier…) se guarda como campo personalizado y podrás usarla
              en tus correos como <code className="rounded bg-surface-3 px-1 font-mono text-xs">{"{{equipo}}"}</code>.
            </li>
          </ul>
        </Card>
      </div>
    );
  }

  // --- Paso 3: resultado ---
  if (step === "done" && result) {
    return (
      <div className="space-y-4">
        <Card>
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-success-soft">
              <IconCheck size={26} className="text-success" />
            </div>
            <h3 className="text-lg font-medium">Importación completada</h3>
            <p className="text-sm text-ink-muted">
              Se han procesado {formatNumber(result.totalRows)} filas de «{data?.filename}».
            </p>
          </div>

          <div className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-4">
            <Metric label="Nuevos" value={result.imported} tone="text-success" />
            <Metric label="Actualizados" value={result.updated} tone="text-brand" />
            <Metric label="Omitidos" value={result.skipped} tone="text-ink-muted" />
            <Metric label="Con errores" value={result.invalid} tone="text-danger" />
          </div>
        </Card>

        {result.withoutConsent > 0 ? (
          <Alert tone="warning">
            <strong>{formatNumber(result.withoutConsent)}</strong> contactos se han guardado sin permiso: les falta el
            origen o la fecha, así que no recibirán ninguna campaña. Complétalos en el fichero y vuelve a importarlo.
          </Alert>
        ) : null}

        {result.verifiedInvalid > 0 || result.verifiedRisky > 0 ? (
          <Alert tone={result.verifiedInvalid > 0 ? "warning" : "info"}>
            De las direcciones importadas, <strong>{formatNumber(result.verifiedInvalid)}</strong> no son válidas
            (dominio inexistente o errata) y <strong>{formatNumber(result.verifiedRisky)}</strong> son dudosas (buzón de
            equipo o temporal). Las no válidas quedan fuera de los envíos automáticamente; las dudosas sí se envían.
          </Alert>
        ) : null}

        {result.errors.length > 0 ? (
          <Card>
            <CardHeader
              title="Filas descartadas"
              description={`Se muestran las primeras ${result.errors.length}. El resto del fichero se importó con normalidad.`}
            />
            <div className="max-h-72 overflow-y-auto">
              <Table>
                <thead>
                  <tr>
                    <Th className="w-20">Fila</Th>
                    <Th>Valor</Th>
                    <Th>Motivo</Th>
                  </tr>
                </thead>
                <tbody>
                  {result.errors.map((entry, index) => (
                    <tr key={index}>
                      <Td className="tabular-nums text-xs text-ink-faint">{entry.row}</Td>
                      <Td className="font-mono text-xs">{entry.email || "—"}</Td>
                      <Td className="text-xs text-ink-muted">{entry.reason}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Link
            href="/contactos"
            className="inline-flex h-9.5 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-strong"
          >
            Ver contactos
          </Link>
          <Button variant="secondary" onClick={reset}>
            Importar otro fichero
          </Button>
        </div>
      </div>
    );
  }

  // --- Paso 2: mapeo ---
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={`Asignar columnas · ${data?.filename}`}
          description={`${formatNumber(data?.totalRows ?? 0)} filas detectadas. Revisa a qué campo va cada columna.`}
        />

        {data?.truncated ? (
          <div className="px-5 pt-4">
            <Alert tone="warning">
              El fichero supera el máximo de 50.000 filas por importación: sólo se procesarán las primeras 50.000.
            </Alert>
          </div>
        ) : null}

        <div className="space-y-2 p-5">
          {data?.headers.map((header) => {
            const target = mapping[header] ?? "ignore";
            const isCustom = target.startsWith("custom:");

            return (
              <div key={header} className="grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
                <div className="min-w-0 rounded-lg border border-line bg-surface-2 px-3 py-2">
                  <p className="truncate text-sm font-medium">{header}</p>
                  <p className="truncate text-xs text-ink-faint">
                    {data.preview[0]?.[header] || <span className="italic">vacío</span>}
                  </p>
                </div>

                <span aria-hidden="true" className="hidden text-ink-faint sm:block">
                  →
                </span>

                <Select
                  value={isCustom ? "custom" : target}
                  aria-label={`Destino de la columna ${header}`}
                  onChange={(event) => {
                    const value = event.target.value;
                    setMapping((current) => ({
                      ...current,
                      [header]: value === "custom" ? `custom:${header}` : value,
                    }));
                  }}
                >
                  {MAPPABLE_FIELDS.map((field) => (
                    <option key={field.key} value={field.key}>
                      {field.label}
                      {field.required ? " (obligatorio)" : ""}
                    </option>
                  ))}
                  <option value="custom">Campo personalizado «{header}»</option>
                  <option value="ignore">No importar</option>
                </Select>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardHeader title="Vista previa" description="Primeras filas tal y como se leerán." />
        <div className="max-h-64 overflow-auto">
          <Table>
            <thead>
              <tr>
                {data?.headers.map((header) => (
                  <Th key={header}>{header}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.preview.map((row, index) => (
                <tr key={index}>
                  {data.headers.map((header) => (
                    <Td key={header} className="max-w-[220px] truncate text-xs">
                      {row[header] || "—"}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Permiso para escribirles"
          description="Resend exige que cada persona haya aceptado recibir tus correos. Sin origen y fecha, el contacto se guarda pero no recibe nada."
        />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="consentSource">
              Origen {sourceColumn ? "para las filas que no lo traen" : "del permiso, para todo el fichero"}
            </label>
            <Input
              id="consentSource"
              value={consentSource}
              maxLength={200}
              onChange={(event) => setConsentSource(event.target.value)}
              placeholder="Formulario web, Showcase de Dallas…"
            />
          </div>
          <div>
            <label className="label" htmlFor="dateOrder">
              Cómo están escritas las fechas
            </label>
            <Select id="dateOrder" value={dateOrder} onChange={(event) => setDateOrder(event.target.value as DateOrder)}>
              <option value="MDY">Mes/día/año (Estados Unidos)</option>
              <option value="DMY">Día/mes/año (España)</option>
            </Select>
            {dateSample ? (
              <p className="mt-1 text-xs text-ink-faint">
                «{dateSample}» se leerá como {formatDate(parseConsentDate(dateSample, dateOrder))}.
              </p>
            ) : null}
          </div>
          {!dateColumn ? (
            <div className="sm:col-span-2">
              <Alert tone="warning">
                Ninguna columna está asignada a <strong>Fecha del permiso</strong>: los contactos nuevos no recibirán
                campañas.
              </Alert>
            </div>
          ) : unreadableDates > 0 ? (
            <div className="sm:col-span-2">
              <Alert tone="warning">
                {formatNumber(unreadableDates)} fechas no se entienden con ese orden. Usa AAAA-MM-DD, o revisa si el
                orden es el contrario.
              </Alert>
            </div>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader title="Opciones" />
        <div className="space-y-4 p-5">
          <div>
            <span className="label">Añadir a estas listas</span>
            {lists.length > 0 ? (
              <div className="mb-3 grid gap-1.5 sm:grid-cols-2">
                {lists.map((list) => (
                  <Checkbox
                    key={list.id}
                    label={list.name}
                    checked={selectedLists.includes(list.id)}
                    onChange={() =>
                      setSelectedLists((current) =>
                        current.includes(list.id) ? current.filter((id) => id !== list.id) : [...current, list.id],
                      )
                    }
                  />
                ))}
              </div>
            ) : null}

            <Input
              value={newListName}
              onChange={(event) => setNewListName(event.target.value)}
              placeholder="…o escribe el nombre de una lista nueva"
            />
          </div>

          <div className="space-y-2 border-t border-line pt-4">
            <Checkbox
              label="Actualizar los contactos que ya existan"
              description="Si está desmarcado, los correos ya registrados se omiten sin tocar sus datos."
              checked={updateExisting}
              onChange={(event) => setUpdateExisting(event.target.checked)}
            />
            <Checkbox
              label="Comprobar las direcciones"
              description="Descarta erratas y dominios que no aceptan correo antes de que rebote nada. Añade unos segundos a la importación."
              checked={verify}
              onChange={(event) => setVerify(event.target.checked)}
            />
            <p className="text-xs text-ink-faint">Quien se dio de baja sigue de baja aunque venga en el fichero.</p>
          </div>
        </div>
      </Card>

      {!emailColumn ? (
        <Alert tone="warning">
          Ninguna columna está asignada al campo <strong>Email</strong>. Es obligatorio para poder importar.
        </Alert>
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={reset} disabled={busy}>
          Cancelar
        </Button>
        <Button onClick={runImport} disabled={busy || !emailColumn}>
          {busy ? (
            <>
              <Spinner /> Importando {formatNumber(progress)} de {formatNumber(data?.rows.length ?? 0)}…
            </>
          ) : (
            `Importar ${formatNumber(data?.rows.length ?? 0)} contactos`
          )}
        </Button>
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="bg-surface px-4 py-4 text-center">
      <p className={`text-xl font-medium tabular-nums ${tone}`}>{formatNumber(value)}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{label}</p>
    </div>
  );
}
