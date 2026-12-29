"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parsePastedEmails } from "@/lib/paste";
import { formatNumber } from "@/lib/utils";
import { Modal } from "./modal";
import { type SheetInfo, SheetRecipients } from "./sheet-recipients";
import { Alert, Button, Input, LinkButton, Spinner } from "./ui";
import { IconList, IconUpload, IconUsers } from "./icons";

/** A cuántos de una lista deja fuera cada motivo. */
export type LeftOut = { total: number; noConsent: number; notSubscribed: number; invalid: number };
type ListOption = { id: string; name: string; color: string; contactCount: number; left?: LeftOut | null };

/** «3 en la lista. No reciben: 3 sin permiso anotado.» o null si reciben todos. */
function leftOutText(list: ListOption): string | null {
  const left = list.left;
  if (!left || left.total <= list.contactCount) return null;
  const reasons = [
    left.noConsent ? `${formatNumber(left.noConsent)} sin permiso anotado (origen y fecha)` : null,
    left.notSubscribed ? `${formatNumber(left.notSubscribed)} de baja, rebotados o con queja` : null,
    left.invalid ? `${formatNumber(left.invalid)} con dirección no válida` : null,
  ].filter(Boolean);
  return `${formatNumber(left.total)} en la lista. No reciben: ${reasons.join(", ")}.`;
}
type ViewOption = { id: string; name: string; contactCount: number };
type Source = "listas" | "pegar" | "csv" | "hoja";

const SOURCES: Array<{ key: Source; label: string; icon: typeof IconList }> = [
  { key: "listas", label: "Lista de contactos", icon: IconUsers },
  { key: "pegar", label: "Copiar y pegar", icon: IconList },
  { key: "csv", label: "Importar un CSV o Excel", icon: IconUpload },
  { key: "hoja", label: "Hoja de Google", icon: IconUpload },
];

const ROW =
  "flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 transition-colors";

/**
 * «Elegir destinatarios»: las listas y vistas que ya hay en la agenda, o
 * direcciones nuevas. Las nuevas sólo entran con el origen y la fecha del
 * permiso: sin eso un contacto se guarda, pero no recibe campañas.
 */
export function RecipientsDialog({
  campaignId,
  sheet,
  onSheetFields,
  lists,
  views,
  listIds,
  viewIds,
  reach,
  onToggleList,
  onToggleView,
  onAddList,
  onClose,
}: {
  campaignId: string;
  sheet: SheetInfo | null;
  /** Las columnas de la hoja enlazada, para ofrecerlas en el editor al momento. */
  onSheetFields: (fields: string[]) => void;
  lists: ListOption[];
  views: ViewOption[];
  listIds: string[];
  viewIds: string[];
  reach: number;
  onToggleList: (id: string) => void;
  onToggleView: (id: string) => void;
  /** Una lista recién creada aquí queda elegida en la campaña. */
  onAddList: (id: string) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState<Source>(sheet ? "hoja" : "listas");

  return (
    <Modal
      title="Elegir destinatarios"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto self-center text-sm text-ink-muted">
            Alcance: <strong className="text-ink">{formatNumber(reach)}</strong>
          </span>
          <Button onClick={onClose}>Hecho</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[13rem_1fr]">
        <nav className="flex gap-1.5 overflow-x-auto sm:flex-col sm:overflow-visible" aria-label="De dónde salen los destinatarios">
          {SOURCES.map((entry) => {
            const Icon = entry.icon;
            const active = entry.key === source;
            return (
              <button
                key={entry.key}
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => setSource(entry.key)}
                className={`tap flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-left text-sm transition-colors sm:whitespace-normal ${
                  active ? "border-brand bg-brand font-medium text-white" : "border-line text-ink-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <Icon size={16} />
                {entry.label}
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 pb-2">
          {source === "listas" ? (
            <div className="space-y-4">
              <section>
                <h3 className="mb-2 text-sm font-medium">Listas</h3>
                {lists.length === 0 ? (
                  <p className="text-sm text-ink-faint">Todavía no hay listas. Crea una pegando direcciones o importando un fichero.</p>
                ) : (
                  <div className="space-y-1.5">
                    {lists.map((list) => {
                      const checked = listIds.includes(list.id);
                      const why = leftOutText(list);
                      return (
                        <div key={list.id}>
                          <label className={`${ROW} ${checked ? "border-brand-soft bg-brand-tint" : "border-line"}`}>
                            <input type="checkbox" checked={checked} onChange={() => onToggleList(list.id)} className="size-4 shrink-0 accent-brand" />
                            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
                            <span className="min-w-0 flex-1 truncate text-sm">{list.name}</span>
                            <span className="shrink-0 text-xs tabular-nums text-ink-faint">{formatNumber(list.contactCount)}</span>
                          </label>
                          {why ? (
                            <p className={`mt-1 px-1 text-xs ${list.contactCount === 0 ? "text-danger" : "text-ink-faint"}`}>
                              {why}{" "}
                              <a href={`/listas/${list.id}`} target="_blank" rel="noreferrer" className="text-brand underline">
                                Ver la lista
                              </a>
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
              <section>
                <h3 className="text-sm font-medium">Vistas guardadas (segmentos)</h3>
                <p className="mb-2 mt-0.5 text-xs text-ink-muted">
                  Recibe el correo quien cumpla los filtros de la vista al preparar el envío. Se crean en Contactos, con «Guardar esta vista».
                </p>
                {views.length === 0 ? (
                  <p className="text-sm text-ink-faint">Todavía no hay vistas guardadas.</p>
                ) : (
                  <div className="space-y-1.5">
                    {views.map((view) => {
                      const checked = viewIds.includes(view.id);
                      return (
                        <label key={view.id} className={`${ROW} ${checked ? "border-brand-soft bg-brand-tint" : "border-line"}`}>
                          <input type="checkbox" checked={checked} onChange={() => onToggleView(view.id)} className="size-4 shrink-0 accent-brand" />
                          <span className="min-w-0 flex-1 truncate text-sm">{view.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-ink-faint">{formatNumber(view.contactCount)}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
              <p className="text-xs text-ink-faint">
                Las cifras cuentan sólo a quien puede recibir: con permiso, sin baja y con dirección válida. Quien esté en varias listas recibe un único correo.
              </p>
            </div>
          ) : null}

          {source === "pegar" ? <PasteForm onAddList={onAddList} onDone={() => setSource("listas")} /> : null}

          {source === "hoja" ? <SheetRecipients campaignId={campaignId} sheet={sheet} onFields={onSheetFields} onAddList={onAddList} /> : null}

          {source === "csv" ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-muted">
                Un CSV o un Excel trae varias columnas (nombre, empresa, fecha del permiso), y hay que decir cuál es cuál. Eso se hace en el
                importador, que guarda los contactos en una lista.
              </p>
              <p className="text-sm text-ink-muted">Al terminar, vuelve a esta campaña: la lista nueva aparecerá en «Lista de contactos».</p>
              <LinkButton href="/importar" target="_blank" rel="noreferrer">
                Abrir el importador
              </LinkButton>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function PasteForm({ onAddList, onDone }: { onAddList: (id: string) => void; onDone: () => void }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [listName, setListName] = useState("");
  const [origin, setOrigin] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const { valid, invalid } = parsePastedEmails(text);
  const ready = valid.length > 0 && listName.trim() && origin.trim() && date;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const listResponse = await fetch("/api/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: listName.trim() }),
      });
      const listPayload = await listResponse.json().catch(() => ({}));
      if (!listResponse.ok) throw new Error(listPayload.error ?? "No se ha podido crear la lista.");
      const listId: string = listPayload.list.id;

      // Nombres de columna de la tabla que se envía al importador.
      const email = "Email";
      const consentAt = "Fecha del permiso";
      let jobId: string | undefined;
      for (let start = 0; start < valid.length; start += 500) {
        const response = await fetch("/api/import/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: `Pegado: ${listName.trim()}`.slice(0, 200),
            rows: valid.slice(start, start + 500).map((address) => ({ [email]: address, [consentAt]: date })),
            mapping: { [email]: "email", [consentAt]: "consentAt" },
            listIds: [listId],
            consentSource: origin.trim(),
            dateOrder: "DMY",
            jobId,
            rowOffset: start,
          }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error ?? "No se han podido guardar los contactos.");
        jobId = payload.jobId ?? jobId;
      }

      onAddList(listId);
      setDone(`Lista «${listName.trim()}» creada con ${formatNumber(valid.length)} direcciones y añadida a la campaña.`);
      setText("");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se han podido guardar los contactos.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-3">
        <Alert tone="success">{done}</Alert>
        <p className="text-xs text-ink-faint">Las direcciones se están comprobando: las que no existan no recibirán el correo.</p>
        <Button variant="secondary" onClick={onDone}>
          Ver las listas
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="paste-emails">
          Direcciones
        </label>
        <textarea
          id="paste-emails"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={6}
          placeholder={"ana@ejemplo.com\nluis@ejemplo.com"}
          className="field font-mono text-sm"
        />
        <p className="mt-1 text-xs text-ink-faint">
          Una por línea o separadas por comas. {valid.length > 0 ? `${formatNumber(valid.length)} válidas` : "Ninguna todavía"}
          {invalid.length > 0 ? `, ${formatNumber(invalid.length)} que no son direcciones y se ignoran` : ""}.
        </p>
      </div>
      <div>
        <label className="label" htmlFor="paste-list">
          Nombre de la lista nueva
        </label>
        <Input id="paste-list" value={listName} onChange={(event) => setListName(event.target.value)} placeholder="Entrenadores de Texas" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="paste-origin">
            De dónde sale su permiso
          </label>
          <Input id="paste-origin" value={origin} onChange={(event) => setOrigin(event.target.value)} placeholder="Formulario de la web" />
        </div>
        <div>
          <label className="label" htmlFor="paste-date">
            Fecha del permiso
          </label>
          <Input id="paste-date" type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
        </div>
      </div>
      <p className="text-xs text-ink-faint">
        Sólo se puede escribir a quien aceptó recibir correos. El origen y la fecha quedan guardados en cada contacto como prueba.
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button onClick={submit} disabled={!ready || busy}>
        {busy ? (
          <>
            <Spinner /> Guardando…
          </>
        ) : (
          "Crear la lista y añadirla"
        )}
      </Button>
    </div>
  );
}
