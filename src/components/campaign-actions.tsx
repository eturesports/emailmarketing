"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input } from "./ui";
import { Modal } from "./modal";
import { IconTrash } from "./icons";
import { duplicateCampaigns } from "./campaign-bulk";

/** Cambiar el nombre de una campaña y eliminarla, desde la lista o desde su informe. */
export function CampaignActions({ id, name, afterDelete }: { id: string; name: string; afterDelete?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"rename" | "delete" | null>(null);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(next: "rename" | "delete") {
    setValue(name);
    setError(null);
    setMode(next);
  }

  async function run(init: RequestInit, fallback: string, done: () => void) {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/campaigns/${id}`, init).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => ({}));
      setError(data?.error ?? fallback);
      return;
    }
    setMode(null);
    done();
  }

  const rename = () =>
    run(
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: value.trim() }) },
      "No se ha podido cambiar el nombre.",
      () => router.refresh(),
    );
  // La copia es un borrador: se abre para seguir trabajando en ella.
  async function duplicate() {
    setBusy(true);
    const result = await duplicateCampaigns([id]);
    setBusy(false);
    const copy = result.campaigns?.[0];
    if (!copy) {
      window.alert(result.error ?? "No se ha podido duplicar la campaña.");
      return;
    }
    router.push(`/campanas/${copy.id}`);
    router.refresh();
  }

  const remove = () =>
    run({ method: "DELETE" }, "No se ha podido eliminar la campaña.", () => {
      if (afterDelete) router.push(afterDelete);
      router.refresh();
    });

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-1">
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={duplicate}>
          {busy && mode === null ? "Duplicando…" : "Duplicar"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => open("rename")}>
          Cambiar nombre
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={`Eliminar ${name}`} onClick={() => open("delete")}>
          <IconTrash size={14} />
          Eliminar
        </Button>
      </div>

      {mode === "rename" ? (
        <Modal
          title="Cambiar el nombre de la campaña"
          onClose={() => setMode(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setMode(null)}>
                Cancelar
              </Button>
              <Button disabled={busy || !value.trim() || value.trim() === name} onClick={rename}>
                {busy ? "Guardando…" : "Guardar"}
              </Button>
            </>
          }
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (value.trim() && value.trim() !== name) void rename();
            }}
          >
            <div>
              <label className="label" htmlFor={`rename-${id}`}>
                Nombre
              </label>
              <Input id={`rename-${id}`} value={value} maxLength={160} autoFocus onChange={(event) => setValue(event.target.value)} />
              <p className="mt-1 text-xs text-ink-faint">Es solo para vosotros: quien recibe el correo ve el asunto, no este nombre.</p>
            </div>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </form>
        </Modal>
      ) : null}

      {mode === "delete" ? (
        <Modal
          title={`Eliminar «${name}»`}
          onClose={() => setMode(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setMode(null)}>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy} onClick={remove}>
                {busy ? "Eliminando…" : "Eliminar campaña"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p>Se elimina la campaña con su informe de envíos, aperturas y clics. No se puede deshacer. Los contactos no se tocan.</p>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
