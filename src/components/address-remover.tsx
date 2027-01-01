"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Textarea } from "./ui";
import { Modal } from "./modal";
import { formatNumber } from "@/lib/utils";

type Result = { given: number; contacts: number; inLists: number; removed: number; deleted: number };
type Source = { text: string } | { source: "invalid" | "bounced" } | { source: "missing"; listId?: string };

async function call(action: "preview" | "lists" | "delete" | "kickbox", source: Source): Promise<Result> {
  const response = await fetch("/api/contacts/retire", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...source }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "No se ha podido completar. Inténtalo de nuevo.");
  return data as Result;
}

const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/**
 * Los dos botones para retirar un grupo de direcciones: sacarlas de las listas o
 * borrarlas como contactos. Borrar pide confirmación.
 */
export function RetireButtons({
  source,
  contacts,
  inLists,
  canDelete,
  onDone,
  scope = "all",
}: {
  /** `list`: solo se quitan de la lista que se está viendo. */
  scope?: "all" | "list";
  source: Source;
  contacts: number;
  inLists: number;
  canDelete: boolean;
  onDone?: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"lists" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run(action: "lists" | "delete") {
    const where = scope === "list" ? "esta lista" : "todas las listas";
    if (action === "lists" && !confirm(`¿Quitar de ${where} a ${plural(inLists, "contacto", "contactos")}? Siguen en la agenda.`)) return;
    setBusy(action);
    setError(null);
    try {
      const result = await call(action, source);
      const message =
        action === "lists"
          ? scope === "list"
            ? `Hecho: ${plural(result.removed, "contacto quitado", "contactos quitados")} de esta lista.`
            : `Hecho: ${plural(result.removed, "apunte quitado", "apuntes quitados")} de las listas.`
          : `Hecho: ${plural(result.deleted, "contacto eliminado", "contactos eliminados")}. Sus direcciones quedan en Bloqueados.`;
      setConfirming(false);
      setDone(message);
      onDone?.(message);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se ha podido completar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled={busy !== null || inLists === 0} onClick={() => run("lists")}>
          {busy === "lists" ? "Quitando…" : scope === "list" ? "Quitar de esta lista" : "Quitar de las listas"}
        </Button>
        {canDelete ? (
          <Button type="button" variant="danger" disabled={busy !== null || contacts === 0} onClick={() => setConfirming(true)}>
            Eliminar contactos
          </Button>
        ) : null}
      </div>
      {error && !confirming ? <Alert tone="danger">{error}</Alert> : null}
      {done ? (
        <p role="status" className="basis-full text-sm text-success">
          {done}
        </p>
      ) : null}

      {confirming ? (
        <Modal
          title="Eliminar estos contactos"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy !== null} onClick={() => run("delete")}>
                {busy === "delete" ? "Eliminando…" : `Eliminar ${formatNumber(contacts)}`}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-ink-muted">
            <p>
              Se {contacts === 1 ? "borra" : "borran"} {plural(contacts, "contacto", "contactos")} de la agenda y de todas las listas, con su
              historial. No se puede deshacer.
            </p>
            <p>Sus direcciones quedan apuntadas en Bloqueados, para que una importación posterior no vuelva a escribirles.</p>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

type Kickbox = { mode: "kickbox"; given: number; contacts: number; valid: number; risky: number; invalid: number };
type Preview = Result | Kickbox;

/**
 * Cargar lo que ha dicho Kickbox. Con su CSV de resultados, etiqueta a los
 * contactos comprobados; con una lista suelta de direcciones, las trata como
 * inexistentes y ofrece retirarlas.
 */
export function AddressRemover({ canDelete }: { canDelete: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<{ text: string; result: Preview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function send(action: "preview" | "kickbox") {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = (await call(action, { text })) as Preview;
      if (action === "preview") {
        setChecked({ text, result });
      } else if ("mode" in result) {
        setChecked(null);
        setText("");
        setSaved(
          `Guardado: ${plural(result.contacts, "contacto etiquetado", "contactos etiquetados")} con el resultado del fichero (${formatNumber(result.valid)} verificados, ${formatNumber(result.risky)} dudosos, ${formatNumber(result.invalid)} que no existen).`,
        );
        router.refresh();
      }
    } catch (failure) {
      setChecked(null);
      setError(failure instanceof Error ? failure.message : "No se ha podido completar.");
    } finally {
      setBusy(false);
    }
  }

  const current = checked && checked.text === text ? checked.result : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="label mb-0" htmlFor="retire-text">
          Resultados de Emailable
        </label>
        <label className="cursor-pointer text-sm text-brand hover:underline">
          Subir el CSV
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (file) setText(await file.text());
              event.target.value = "";
            }}
          />
        </label>
      </div>
      <Textarea
        id="retire-text"
        rows={5}
        value={text}
        placeholder="Sube o pega aquí el CSV de resultados de Emailable (el de Kickbox también vale). También vale una lista de direcciones que no existen, una por línea."
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="button" variant="secondary" disabled={busy || !text.trim()} onClick={() => send("preview")}>
        {busy && !current ? "Revisando…" : "Revisar"}
      </Button>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {saved ? (
        <p role="status" className="text-sm text-success">
          {saved} Los que no existen ya no reciben envíos; abajo puedes quitarlos de las listas o eliminarlos.
        </p>
      ) : null}

      {current && "mode" in current ? (
        <div className="space-y-3 rounded-xl border border-line p-4">
          <p className="text-sm text-ink-muted">
            Es un fichero de resultados con {plural(current.given, "dirección", "direcciones")}.{" "}
            {current.contacts === 0
              ? "Ninguna está en la agenda."
              : `${plural(current.contacts, "está", "están")} en la agenda: ${formatNumber(current.valid)} verificadas, ${formatNumber(current.risky)} dudosas y ${formatNumber(current.invalid)} que no existen.`}
          </p>
          <Button type="button" disabled={busy || current.contacts === 0} onClick={() => send("kickbox")}>
            {busy ? "Guardando…" : "Guardar y etiquetar"}
          </Button>
        </div>
      ) : current ? (
        <div className="space-y-3 rounded-xl border border-line p-4">
          <p className="text-sm text-ink-muted">
            {plural(current.given, "dirección distinta", "direcciones distintas")} en lo pegado, tratadas como inexistentes.{" "}
            {current.contacts === 0
              ? "Ninguna está en la agenda."
              : `${plural(current.contacts, "está", "están")} en la agenda, y ${plural(current.inLists, "sigue apuntada", "siguen apuntadas")} en alguna lista.`}
          </p>
          <RetireButtons source={{ text }} contacts={current.contacts} inLists={current.inLists} canDelete={canDelete} onDone={() => setChecked(null)} />
        </div>
      ) : null}
    </div>
  );
}
