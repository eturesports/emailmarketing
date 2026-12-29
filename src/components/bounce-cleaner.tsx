"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button } from "./ui";
import { Modal } from "./modal";
import { formatNumber } from "@/lib/utils";

/** Botón que saca de las listas a los contactos rebotados, con su confirmación. */
export function BounceCleaner({ inLists }: { inLists: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function clean() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/contacts/bounced", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const data = (await response.json().catch(() => ({}))) as { removed?: number; error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(data.error ?? "No se han podido quitar. Inténtalo de nuevo.");
      return;
    }
    setOpen(false);
    setDone(`Hecho: ${formatNumber(data.removed ?? 0)} ${data.removed === 1 ? "apunte quitado" : "apuntes quitados"} de las listas.`);
    router.refresh();
  }

  return (
    <>
      <Button type="button" variant="secondary" disabled={inLists === 0} onClick={() => setOpen(true)}>
        Quitar de las listas
      </Button>
      {done ? (
        <p role="status" className="basis-full text-sm text-success">
          {done}
        </p>
      ) : null}

      {open ? (
        <Modal
          title="Quitar los rebotados de las listas"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button disabled={busy} onClick={clean}>
                {busy ? "Quitando…" : `Quitar ${formatNumber(inLists)}`}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-ink-muted">
            <p>
              {formatNumber(inLists)} {inLists === 1 ? "contacto rebotado sigue apuntado" : "contactos rebotados siguen apuntados"} en alguna
              lista. Al quitarlos, las listas pasan a contar solo direcciones que funcionan.
            </p>
            <p>
              Los contactos no se borran: siguen en esta pestaña, marcados como rebotados, para que una importación posterior no vuelva a
              escribirles.
            </p>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
