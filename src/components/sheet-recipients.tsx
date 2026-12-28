"use client";

import { CONTACT_KINDS } from "@/lib/contact-kind";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { GOOGLE_SHEET_CHUNK_ROWS, IMPORT_CHUNK_ROWS, type ColumnMapping, sheetFromMatrix } from "@/lib/spreadsheet";
import { customKeys, sheetPayload, sheetPlan, sheetTags, withEmailColumn } from "@/lib/sheet-recipients";
import { SHEET_SAMPLE_ROWS, sheetHeaders } from "@/lib/sheet-source";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { Alert, Button, Checkbox, Input, Select, Spinner } from "./ui";

/** Lo que la campaña sabe de su hoja enlazada. */
export type SheetInfo = {
  url: string;
  title: string;
  tab: string;
  /** Personas con dirección válida leídas de la hoja. */
  people: number;
  /** Filas sin una dirección válida, que se dejan fuera. */
  invalid: number;
  /** A cuántas se les puede enviar: con permiso, sin baja y sin rebote. */
  sendable: number;
  syncedAt: string | null;
};

type Tab = { title: string; rows: number };
type Columns = { tab: Tab; headerRow: number; headers: Array<string | null> };

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

async function call(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Sin mensaje propio, la petición se cortó por tiempo antes de contestar.
    throw new Error(
      payload.error ??
        (response.status === 504
          ? "La hoja ha tardado demasiado en responder: es muy grande. Prueba otra vez o copia la pestaña a una hoja nueva solo con esos datos."
          : "No se ha podido leer la hoja."),
    );
  }
  return payload;
}

/**
 * Destinatarios desde una hoja de Google: se pega el enlace y se elige la
 * pestaña. Dos caminos: enviar directamente desde la hoja (la campaña queda
 * enlazada a ella y nadie entra en Contactos) o importarla entera a una lista
 * de la agenda. En los dos, el correo se personaliza con las columnas.
 */
export function SheetRecipients({
  campaignId,
  sheet,
  onFields,
  onAddList,
}: {
  campaignId: string;
  sheet: SheetInfo | null;
  onFields: (fields: string[]) => void;
  /** Añade a la campaña la lista creada al importar la hoja. */
  onAddList: (id: string) => void;
}) {
  const router = useRouter();
  const [changing, setChanging] = useState(false);
  const [link, setLink] = useState("");
  const [book, setBook] = useState<{ title: string; tabs: Tab[] } | null>(null);
  const [columns, setColumns] = useState<Columns | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [origin, setOrigin] = useState("");
  const [date, setDate] = useState("");
  const [dateOrder, setDateOrder] = useState<"" | "DMY" | "MDY">("");
  const [mode, setMode] = useState<"directo" | "importar">("directo");
  const [listName, setListName] = useState("");
  const [updateExisting, setUpdateExisting] = useState(true);
  const [kind, setKind] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const emailColumn = Object.keys(mapping).find((column) => mapping[column] === "email") ?? null;
  const dateColumn = Object.keys(mapping).find((column) => mapping[column] === "consentAt") ?? null;
  const tags = sheetTags(mapping);
  const ready = Boolean(
    columns && emailColumn && origin.trim() && (dateColumn ? dateOrder : date) && (mode === "directo" || listName.trim()),
  );

  const post = (body: object) =>
    call(`/api/campaigns/${campaignId}/sheet`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  async function run(label: string, task: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido leer la hoja.");
    } finally {
      setBusy(null);
    }
  }

  /** Lee la hoja entera por tandas; el servidor guarda cada una. */
  async function read() {
    let offset = 0;
    for (;;) {
      const result: { done: boolean; next: number; read: number; people: number } = await post({ action: "sync", offset });
      setBusy(`Leyendo la hoja: ${formatNumber(result.people)} personas hasta la fila ${formatNumber(result.read)}…`);
      if (result.done) break;
      offset = result.next;
    }
    router.refresh();
  }

  function open(event: React.FormEvent) {
    event.preventDefault();
    setBook(null);
    setColumns(null);
    void run("Abriendo la hoja…", async () => {
      const payload: { title: string; tabs: Tab[] } = await call(`/api/import/google-sheet?${new URLSearchParams({ url: link.trim() })}`);
      setBook(payload);
      // Con una sola pestaña no hay nada que elegir.
      if (payload.tabs.length === 1) await loadColumns(payload.tabs[0]);
    });
  }

  /** Sólo las primeras filas: bastan para saber qué columnas hay. */
  async function loadColumns(tab: Tab) {
    setColumns(null);
    setBusy(`Mirando las columnas de «${tab.title}»…`);
    const query = new URLSearchParams({ url: link.trim(), tab: tab.title, offset: "0", limit: String(SHEET_SAMPLE_ROWS) });
    const payload: { values: string[][] } = await call(`/api/import/google-sheet?${query}`);
    const found = sheetHeaders(payload.values);
    const names = (found?.headers ?? []).filter((header): header is string => Boolean(header));
    if (!found || names.length === 0) {
      throw new Error("Esa pestaña está vacía. Hace falta una fila con los nombres de las columnas y, debajo, las personas.");
    }
    setColumns({ tab, ...found });
    setMapping(sheetPlan(names).mapping);
    setListName((current) => current || `${book?.title ?? "Hoja"} · ${tab.title}`.slice(0, 80));
  }

  function linkSheet() {
    if (!columns || !book || !ready) return;
    void run("Enlazando la hoja…", async () => {
      await post({
        action: "link",
        source: {
          url: link.trim(),
          title: book.title,
          tab: columns.tab.title,
          gridRows: Math.max(1, columns.tab.rows),
          headerRow: columns.headerRow,
          headers: columns.headers,
          mapping,
          consentSource: origin.trim(),
          consentDate: dateColumn ? null : date,
          dateOrder: dateColumn && dateOrder ? dateOrder : "DMY",
        },
      });
      onFields(customKeys(mapping));
      setChanging(false);
      await read();
    });
  }

  /** Importa la hoja entera a una lista nueva de la agenda de contactos. */
  function importSheet() {
    if (!columns || !ready) return;
    void run("Leyendo la hoja…", async () => {
      const matrix: string[][] = [];
      for (let offset = 0; offset < columns.tab.rows; offset += GOOGLE_SHEET_CHUNK_ROWS) {
        setBusy(`Leyendo «${columns.tab.title}»: fila ${formatNumber(offset)} de ${formatNumber(columns.tab.rows)}… En hojas grandes puede tardar un par de minutos.`);
        const query = new URLSearchParams({ url: link.trim(), tab: columns.tab.title, offset: String(offset) });
        const payload: { values: string[][] } = await call(`/api/import/google-sheet?${query}`);
        if (payload.values.length === 0) break;
        payload.values.forEach((row, index) => (matrix[offset + index] = row));
      }
      const parsed = sheetFromMatrix(Array.from(matrix, (row) => (row ?? []).map((cell) => String(cell ?? ""))));
      if (parsed.rows.length === 0) throw new Error("Esa pestaña no tiene filas de datos debajo de los nombres de las columnas.");

      setBusy("Creando la lista…");
      const json = (body: object) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const created: { list: { id: string } } = await call("/api/lists", json({ name: listName.trim() }));
      const listId = created.list.id;

      const payload = sheetPayload(mapping, parsed.rows, dateColumn ? null : date);
      const totals = { imported: 0, updated: 0, skipped: 0, invalid: 0, withoutConsent: 0 };
      let jobId: string | undefined;
      for (let start = 0; start < payload.rows.length; start += IMPORT_CHUNK_ROWS) {
        setBusy(`Guardando ${formatNumber(Math.min(start + IMPORT_CHUNK_ROWS, payload.rows.length))} de ${formatNumber(payload.rows.length)} contactos…`);
        const result = await call(
          "/api/import/run",
          json({
            filename: `Hoja de Google: ${listName.trim()}`.slice(0, 200),
            rows: payload.rows.slice(start, start + IMPORT_CHUNK_ROWS),
            mapping: payload.mapping,
            listIds: [listId],
            updateExisting,
            kind: kind || undefined,
            consentSource: origin.trim(),
            dateOrder: dateColumn && dateOrder ? dateOrder : "DMY",
            jobId,
            rowOffset: start,
          }),
        );
        jobId = result.jobId ?? jobId;
        for (const key of Object.keys(totals) as Array<keyof typeof totals>) totals[key] += Number(result[key] ?? 0);
      }

      const existing = totals.updated + totals.skipped;
      const count = (value: number, one: string, many: string) => `${formatNumber(value)} ${value === 1 ? one : many}`;
      const parts = [count(totals.imported, "contacto nuevo", "contactos nuevos")];
      if (existing > 0) parts.push(`${count(existing, "que ya estaba", "que ya estaban")} (no se duplica)`);
      if (totals.invalid > 0) parts.push(`${count(totals.invalid, "fila sin dirección válida", "filas sin dirección válida")}, que se deja fuera`);
      if (totals.withoutConsent > 0) parts.push(`${formatNumber(totals.withoutConsent)} sin fecha de permiso, que no recibirá campañas`);
      onAddList(listId);
      onFields(customKeys(mapping));
      setDone(`Lista «${listName.trim()}» creada en Contactos y añadida a la campaña: ${parts.join(", ")}.`);
      router.refresh();
    });
  }

  if (done) {
    return (
      <div className="space-y-3">
        <Alert tone="success">{done}</Alert>
        <Button variant="secondary" onClick={() => setDone(null)}>
          Usar otra hoja
        </Button>
      </div>
    );
  }

  // --- Ya hay una hoja enlazada ---------------------------------------------
  if (sheet && !changing) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-line p-3">
          <p className="text-sm font-medium">
            {sheet.title} · {sheet.tab}
          </p>
          {sheet.syncedAt ? (
            <p className="mt-1 text-sm text-ink-muted">
              <strong className="text-ink">{formatNumber(sheet.people)}</strong> personas en la hoja, de las que{" "}
              <strong className="text-ink">{formatNumber(sheet.sendable)}</strong> pueden recibir el correo.
              {sheet.invalid === 1 ? " 1 fila sin una dirección válida se deja fuera." : ""}
              {sheet.invalid > 1 ? ` ${formatNumber(sheet.invalid)} filas sin una dirección válida se dejan fuera.` : ""}
            </p>
          ) : (
            <p className="mt-1 text-sm text-warning">La hoja está enlazada pero no se ha terminado de leer. Pulsa «Volver a leer la hoja».</p>
          )}
          {sheet.syncedAt ? <p className="mt-1 text-xs text-ink-faint">Leída el {formatDateTime(sheet.syncedAt)}.</p> : null}
        </div>
        <p className="text-xs text-ink-faint">
          Estas personas no entran en Contactos: la campaña envía con los datos de la hoja. Solo se guarda su dirección y si se dan de baja o
          rebotan, para no volver a escribirles. Si cambias la hoja antes de enviar, vuelve a leerla.
        </p>
        {busy ? (
          <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
            <Spinner /> {busy}
          </p>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy !== null} onClick={() => void run("Leyendo la hoja…", read)}>
            Volver a leer la hoja
          </Button>
          <Button variant="ghost" disabled={busy !== null} onClick={() => setChanging(true)}>
            Usar otra hoja
          </Button>
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() =>
              void run("Quitando la hoja…", async () => {
                await post({ action: "unlink" });
                router.refresh();
              })
            }
          >
            Quitar la hoja
          </Button>
        </div>
      </div>
    );
  }

  // --- Enlazar una hoja -------------------------------------------------------
  return (
    <div className="space-y-4">
      <form onSubmit={open} className="space-y-1.5">
        <label className="label" htmlFor="sheet-link">
          Enlace de la hoja de Google
        </label>
        <div className="flex gap-2">
          <Input
            id="sheet-link"
            type="url"
            inputMode="url"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/…"
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="secondary" disabled={!link.trim() || busy !== null}>
            Abrir
          </Button>
        </div>
        <p className="text-xs text-ink-faint">Se lee con tu cuenta de Google: vale cualquier hoja que tú puedas abrir. No se importa nada a Contactos.</p>
      </form>

      {book && book.tabs.length > 1 ? (
        <div>
          <label className="label" htmlFor="sheet-tab">
            Pestaña de «{book.title}»
          </label>
          <Select
            id="sheet-tab"
            value={columns?.tab.title ?? ""}
            disabled={busy !== null}
            onChange={(event) => {
              const tab = book.tabs.find((entry) => entry.title === event.target.value);
              if (tab) void run(`Mirando las columnas de «${tab.title}»…`, () => loadColumns(tab));
            }}
          >
            <option value="" disabled>
              Elige una pestaña
            </option>
            {book.tabs.map((tab) => (
              <option key={tab.title} value={tab.title}>
                {tab.title}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {busy ? (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner /> {busy}
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {columns ? (
        <>
          <div className="space-y-3 rounded-xl border border-line p-3">
            <div>
              <label className="label" htmlFor="sheet-email">
                Columna con el email
              </label>
              <Select id="sheet-email" value={emailColumn ?? ""} onChange={(event) => setMapping(withEmailColumn(mapping, event.target.value))}>
                <option value="" disabled>
                  Elige la columna
                </option>
                {Object.keys(mapping).map((header) => (
                  <option key={header} value={header}>
                    {header}
                  </option>
                ))}
              </Select>
            </div>
            {tags.length > 0 ? (
              <div>
                <p className="label">Datos para personalizar el correo</p>
                <ul className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <li key={tag.column} className="rounded-lg bg-surface-3 px-2 py-1 text-xs" title={`Columna «${tag.column}»`}>
                      <span className="font-mono text-ink">{`{{${tag.key}}}`}</span>
                      {tag.key !== tag.column ? <span className="text-ink-muted"> · {tag.column}</span> : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs text-ink-faint">Cada uno se cambia en el correo por el valor de esa columna para cada persona.</p>
              </div>
            ) : null}
          </div>

          <fieldset className="space-y-2">
            <legend className="label">Qué hacer con esta hoja</legend>
            {(
              [
                ["directo", "Enviar desde la hoja, sin importar", "La campaña lee la hoja y envía con sus datos. Nadie entra en Contactos."],
                ["importar", "Importarla a una lista de contactos", "Todas las personas pasan a la agenda de Eture, en una lista nueva que podrás usar en otras campañas."],
              ] as const
            ).map(([value, title, text]) => (
              <label
                key={value}
                className={`tap flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${mode === value ? "border-brand bg-brand-tint" : "border-line"}`}
              >
                <input type="radio" name="sheet-mode" className="mt-1 accent-brand" checked={mode === value} onChange={() => setMode(value)} />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-ink-muted">{text}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {mode === "importar" ? (
            <div className="space-y-3">
              <div>
                <label className="label" htmlFor="sheet-list">
                  Nombre de la lista
                </label>
                <Input id="sheet-list" value={listName} maxLength={80} onChange={(event) => setListName(event.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="sheet-kind">
                  Tipo de contacto
                </label>
                <Select id="sheet-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="">Sin tipo</option>
                  {CONTACT_KINDS.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Checkbox
                checked={updateExisting}
                onChange={(event) => setUpdateExisting(event.target.checked)}
                label="Actualizar con los datos de la hoja a quien ya está en Contactos"
                description="Si lo quitas, a quien ya estaba solo se le añade a la lista."
              />
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="sheet-origin">
                De dónde sale su permiso
              </label>
              <Input id="sheet-origin" value={origin} onChange={(event) => setOrigin(event.target.value)} placeholder="Formulario de la web" />
            </div>
            {dateColumn ? (
              <div>
                <label className="label" htmlFor="sheet-order">
                  Fechas de «{dateColumn}»
                </label>
                <Select id="sheet-order" value={dateOrder} onChange={(event) => setDateOrder(event.target.value as "DMY" | "MDY")}>
                  <option value="" disabled>
                    Cómo están escritas
                  </option>
                  <option value="DMY">Día/mes/año (31/12/2026)</option>
                  <option value="MDY">Mes/día/año (12/31/2026)</option>
                </Select>
              </div>
            ) : (
              <div>
                <label className="label" htmlFor="sheet-date">
                  Fecha del permiso
                </label>
                <Input id="sheet-date" type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
              </div>
            )}
          </div>
          <p className="text-xs text-ink-faint">
            Solo se puede escribir a quien aceptó recibir correos. Quien ya se dio de baja o rebotó no recibirá nada aunque esté en la hoja.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={mode === "directo" ? linkSheet : importSheet} disabled={!ready || busy !== null}>
              {mode === "directo" ? "Usar esta hoja" : "Importar a Contactos"}
            </Button>
            {sheet ? (
              <Button variant="ghost" disabled={busy !== null} onClick={() => setChanging(false)}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
