"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Checkbox, Input, Textarea, DownloadButton } from "./ui";
import { Modal } from "./modal";
import { IconTrash } from "./icons";
import { formatNumber } from "@/lib/utils";

export const LIST_COLORS = ["#9f1b20", "#34d399", "#fbbf24", "#f87171", "#818cf8", "#f472b6", "#a3e635", "#fb923c"];

export type ListSummary = {
  id: string;
  name: string;
  description: string | null;
  /** Nombre que ve el destinatario en la página de baja. */
  publicName?: string | null;
  color: string;
  contactCount: number;
  campaignCount: number;
};

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {LIST_COLORS.map((preset) => (
        <button
          key={preset}
          type="button"
          onClick={() => onChange(preset)}
          aria-label={`Color ${preset}`}
          aria-pressed={value === preset}
          className="size-6 rounded-full border-2 transition-transform hover:scale-110"
          style={{ backgroundColor: preset, borderColor: value === preset ? "#1d1d1f" : "transparent" }}
        />
      ))}
    </div>
  );
}

/** Editar y eliminar una lista: en su tarjeta y en su página. */
export function ListActions({
  list,
  canDeleteContacts,
  afterDelete,
  onDeleted,
}: {
  list: ListSummary;
  canDeleteContacts: boolean;
  /** A dónde ir tras eliminarla (en la página de la lista). */
  afterDelete?: string;
  onDeleted?: (message: string) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description ?? "");
  const [publicName, setPublicName] = useState(list.publicName ?? "");
  const [color, setColor] = useState(list.color);
  const [withContacts, setWithContacts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(next: "edit" | "delete") {
    setName(list.name);
    setDescription(list.description ?? "");
    setPublicName(list.publicName ?? "");
    setColor(list.color);
    setWithContacts(false);
    setError(null);
    setMode(next);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/lists/${list.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: description.trim() || null, publicName: publicName.trim() || null, color }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => ({}));
      setError(data?.error ?? "No se han podido guardar los cambios.");
      return;
    }
    setMode(null);
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/lists/${list.id}${withContacts ? "?contacts=1" : ""}`, { method: "DELETE" }).catch(() => null);
    const data = (await response?.json().catch(() => ({}))) ?? {};
    setBusy(false);
    if (!response?.ok) {
      setError(data.error ?? "No se ha podido eliminar la lista.");
      return;
    }
    setMode(null);
    onDeleted?.(
      withContacts
        ? `Lista «${list.name}» eliminada, con ${formatNumber(data.deletedContacts ?? 0)} contacto(s) que solo estaban en ella.`
        : `Lista «${list.name}» eliminada. Sus contactos siguen en Contactos.`,
    );
    if (afterDelete) router.push(afterDelete);
    router.refresh();
  }

  return (
    <>
      <div className="flex shrink-0 items-center gap-1">
        <DownloadButton size="sm" variant="ghost" href={`/api/contacts/export?listId=${list.id}`} aria-label={`Exportar ${list.name} como CSV`}>
          Exportar CSV
        </DownloadButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => open("edit")}>
          Editar
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={`Eliminar ${list.name}`} onClick={() => open("delete")}>
          <IconTrash size={14} />
          Eliminar
        </Button>
      </div>

      {mode === "edit" ? (
        <Modal
          title="Editar la lista"
          onClose={() => setMode(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setMode(null)}>
                Cancelar
              </Button>
              <Button disabled={busy || !name.trim()} onClick={save}>
                {busy ? "Guardando…" : "Guardar"}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <div>
              <label className="label" htmlFor={`list-name-${list.id}`}>
                Nombre
              </label>
              <Input id={`list-name-${list.id}`} value={name} maxLength={120} autoFocus onChange={(event) => setName(event.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor={`list-desc-${list.id}`}>
                Descripción
              </label>
              <Textarea id={`list-desc-${list.id}`} rows={2} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor={`list-public-${list.id}`}>
                Nombre en la página de baja
              </label>
              <Input
                id={`list-public-${list.id}`}
                value={publicName}
                maxLength={80}
                placeholder="Showcase news"
                onChange={(event) => setPublicName(event.target.value)}
              />
              <p className="mt-1 text-xs text-ink-faint">
                Lo ve quien recibe el correo al darse de baja de esta lista. Si lo dejas vacío, se le dice «estos correos» y el nombre de la lista
                no se enseña.
              </p>
            </div>
            <div>
              <span className="label">Color</span>
              <ColorPicker value={color} onChange={setColor} />
            </div>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}

      {mode === "delete" ? (
        <Modal
          title={`Eliminar la lista «${list.name}»`}
          onClose={() => setMode(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setMode(null)}>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy} onClick={remove}>
                {busy ? "Eliminando…" : withContacts ? "Eliminar lista y contactos" : "Eliminar lista"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              La lista desaparece por completo{list.campaignCount > 0 ? `, también de las campañas que la usan (${list.campaignCount})` : ""}. No se puede
              deshacer.
            </p>
            {canDeleteContacts ? (
              <Checkbox
                checked={withContacts}
                onChange={(event) => setWithContacts(event.target.checked)}
                label="Borrar también sus contactos de la agenda"
                description={`Tiene ${formatNumber(list.contactCount)}. Solo se borran los que no están en ninguna otra lista, y se pierde su historial de envíos. Las bajas y los rebotes se siguen recordando.`}
              />
            ) : (
              <p className="text-ink-muted">Sus contactos siguen en Contactos.</p>
            )}
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
