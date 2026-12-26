"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GOOGLE_SHEET_CHUNK_ROWS, IMPORT_CHUNK_ROWS, type ColumnMapping, sheetFromMatrix } from "@/lib/spreadsheet";
import { customKeys, sheetPayload, sheetPlan, sheetTags, withEmailColumn } from "@/lib/sheet-recipients";
import { formatNumber } from "@/lib/utils";
import { Alert, Button, Checkbox, Input, Select, Spinner } from "./ui";

type Tab = { title: string; rows: number };
type Loaded = { tab: string; rows: Array<Record<string, string>>; headers: string[]; truncated: boolean };

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * Destinatarios desde una hoja de Google: se pega el enlace, se elige la
 * pestaña y sus columnas quedan como datos para personalizar el correo. Crea
 * una lista con esas personas; quien ya estaba en Contactos no se duplica.
 */
export function SheetRecipients({
  onAddList,
  onDone,
}: {
  onAddList: (id: string, newFields?: string[]) => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [book, setBook] = useState<{ title: string; tabs: Tab[] } | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [listName, setListName] = useState("");
  const [origin, setOrigin] = useState("");
  const [date, setDate] = useState("");
  const [dateOrder, setDateOrder] = useState<"" | "DMY" | "MDY">("");
  const [updateExisting, setUpdateExisting] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const emailColumn = Object.keys(mapping).find((column) => mapping[column] === "email") ?? null;
  const dateColumn = Object.keys(mapping).find((column) => mapping[column] === "consentAt") ?? null;
  const tags = sheetTags(mapping);
  const ready = Boolean(loaded && emailColumn && listName.trim() && origin.trim() && (dateColumn ? dateOrder : date));

  async function getJson(query: URLSearchParams) {
    const response = await fetch(`/api/import/google-sheet?${query}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Sin mensaje propio, la petición se cortó por tiempo antes de contestar.
      throw new Error(
        payload.error ??
          (response.status === 504
            ? "La hoja ha tardado demasiado en responder: es muy grande. Prueba otra vez o copia la pestaña a una hoja nueva solo con esos datos."
            : "No se ha podido abrir la hoja."),
      );
    }
    return payload;
  }

  async function open(event: React.FormEvent) {
    event.preventDefault();
    setBusy("Abriendo la hoja…");
    setError(null);
    setBook(null);
    setLoaded(null);
    try {
      const payload: { title: string; tabs: Tab[] } = await getJson(new URLSearchParams({ url: link.trim() }));
      setBook(payload);
      // Con una sola pestaña no hay nada que elegir.
      if (payload.tabs.length === 1) await loadTab(payload.title, payload.tabs[0]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido abrir la hoja.");
    } finally {
      setBusy(null);
    }
  }

  async function loadTab(title: string, tab: Tab) {
    setBusy(`Leyendo «${tab.title}»… En hojas grandes puede tardar un par de minutos.`);
    setError(null);
    setLoaded(null);
    try {
      const matrix: string[][] = [];
      for (let offset = 0; offset < tab.rows; offset += GOOGLE_SHEET_CHUNK_ROWS) {
        const payload = await getJson(new URLSearchParams({ url: link.trim(), tab: tab.title, offset: String(offset) }));
        // Google no manda las filas vacías del final: hay que guardar el hueco.
        matrix.length = offset;
        matrix.push(...payload.values);
        if (payload.values.length === 0) break;
      }
      const sheet = sheetFromMatrix(Array.from(matrix, (row) => (row ?? []).map((cell) => String(cell ?? ""))));
      if (sheet.rows.length === 0) {
        throw new Error("Esa pestaña no tiene filas de datos. Hace falta una fila con los nombres de las columnas y, debajo, los contactos.");
      }
      setLoaded({ tab: tab.title, rows: sheet.rows, headers: sheet.headers, truncated: sheet.truncated });
      setMapping(sheetPlan(sheet.headers).mapping);
      setListName((current) => current || `${title} · ${tab.title}`.slice(0, 80));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se ha podido leer la hoja.");
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!loaded || !ready) return;
    setError(null);
    setBusy("Creando la lista…");
    try {
      const listResponse = await fetch("/api/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: listName.trim() }),
      });
      const listPayload = await listResponse.json().catch(() => ({}));
      if (!listResponse.ok) throw new Error(listPayload.error ?? "No se ha podido crear la lista.");
      const listId: string = listPayload.list.id;

      const payload = sheetPayload(mapping, loaded.rows, dateColumn ? null : date);
      const totals = { imported: 0, updated: 0, skipped: 0, invalid: 0, withoutConsent: 0 };
      let jobId: string | undefined;
      for (let start = 0; start < payload.rows.length; start += IMPORT_CHUNK_ROWS) {
        setBusy(`Guardando ${formatNumber(Math.min(start + IMPORT_CHUNK_ROWS, payload.rows.length))} de ${formatNumber(payload.rows.length)}…`);
        const response = await fetch("/api/import/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: `Hoja de Google: ${listName.trim()}`.slice(0, 200),
            rows: payload.rows.slice(start, start + IMPORT_CHUNK_ROWS),
            mapping: payload.mapping,
            listIds: [listId],
            updateExisting,
            consentSource: origin.trim(),
            dateOrder: dateColumn ? dateOrder : "DMY",
            jobId,
            rowOffset: start,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error ?? "No se han podido guardar los contactos.");
        jobId = result.jobId ?? jobId;
        for (const key of Object.keys(totals) as Array<keyof typeof totals>) totals[key] += Number(result[key] ?? 0);
      }

      const existing = totals.updated + totals.skipped;
      const count = (value: number, one: string, many: string) => `${formatNumber(value)} ${value === 1 ? one : many}`;
      const parts = [count(totals.imported, "contacto nuevo", "contactos nuevos")];
      if (existing > 0) parts.push(`${count(existing, "que ya estaba", "que ya estaban")} (no se duplica)`);
      if (totals.invalid > 0) parts.push(`${count(totals.invalid, "fila sin dirección válida", "filas sin dirección válida")}, que se deja fuera`);
      if (totals.withoutConsent > 0) parts.push(`${count(totals.withoutConsent, "sin fecha de permiso", "sin fecha de permiso")}, que no recibirá campañas`);
      onAddList(listId, customKeys(mapping));
      setDone(`Lista «${listName.trim()}» creada y añadida a la campaña: ${parts.join(", ")}.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se han podido guardar los contactos.");
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <div className="space-y-3">
        <Alert tone="success">{done}</Alert>
        {tags.length > 0 ? (
          <p className="text-xs text-ink-muted">
            Las columnas de la hoja ya están en el botón <span className="font-mono">{"{ }"}</span> del editor para personalizar el correo.
          </p>
        ) : null}
        <Button variant="secondary" onClick={onDone}>
          Ver las listas
        </Button>
      </div>
    );
  }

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
        <p className="text-xs text-ink-faint">Se lee con tu cuenta de Google: vale cualquier hoja que tú puedas abrir.</p>
      </form>

      {book && book.tabs.length > 1 ? (
        <div>
          <label className="label" htmlFor="sheet-tab">
            Pestaña de «{book.title}»
          </label>
          <Select
            id="sheet-tab"
            value={loaded?.tab ?? ""}
            disabled={busy !== null}
            onChange={(event) => {
              const tab = book.tabs.find((entry) => entry.title === event.target.value);
              if (tab) void loadTab(book.title, tab);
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

      {loaded ? (
        <>
          <div className="space-y-3 rounded-xl border border-line p-3">
            <p className="text-sm">
              <strong>{formatNumber(loaded.rows.length)}</strong> filas en «{loaded.tab}»
              {loaded.truncated ? " (solo se leen las primeras 50.000)" : ""}.
            </p>
            <div>
              <label className="label" htmlFor="sheet-email">
                Columna con el email
              </label>
              <Select id="sheet-email" value={emailColumn ?? ""} onChange={(event) => setMapping(withEmailColumn(mapping, event.target.value))}>
                <option value="" disabled>
                  Elige la columna
                </option>
                {loaded.headers.map((header) => (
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

          <div>
            <label className="label" htmlFor="sheet-list">
              Nombre de la lista nueva
            </label>
            <Input id="sheet-list" value={listName} onChange={(event) => setListName(event.target.value)} />
          </div>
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
          <Checkbox
            checked={updateExisting}
            onChange={(event) => setUpdateExisting(event.target.checked)}
            label="Actualizar con los datos de la hoja a quien ya está en Contactos"
          />
          <p className="text-xs text-ink-faint">
            Quien ya está en Contactos no se duplica: solo entra en la lista. Sin marcar la casilla, sus datos no se tocan, y las columnas nuevas
            de la hoja le saldrán vacías en el correo. Las bajas se respetan siempre.
          </p>
          <Button onClick={submit} disabled={!ready || busy !== null}>
            Crear la lista y añadirla
          </Button>
        </>
      ) : null}
    </div>
  );
}
