"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";

const ITEM = "tap flex w-full items-center rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2";

/** Menú «Acciones» de la agenda: lo que se hace con los contactos en conjunto. */
export function ContactActions({ canDelete }: { canDelete: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function deleteUnsubscribers() {
    setOpen(false);
    if (!window.confirm("Se borrarán de la agenda todos los contactos dados de baja de todos los correos (quien sólo dejó una lista se queda). Seguirán bloqueados: no volverán a recibir correos aunque se importen otra vez.")) return;
    const response = await fetch("/api/contacts/unsubscribers", { method: "DELETE" }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setMessage(response?.ok ? `${data.deleted} contactos de baja borrados.` : (data?.error ?? "No se han podido borrar."));
    router.refresh();
  }

  return (
    <div ref={box} className="relative">
      <Button variant="secondary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        Acciones
      </Button>
      {open ? (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_16px_50px_rgba(0,0,0,0.12)]">
          <Link role="menuitem" className={ITEM} href="/listas">Nueva lista</Link>
          <Link role="menuitem" className={ITEM} href="/campanas/nueva">Nueva campaña</Link>
          <div className="my-1 border-t border-line-soft" />
          <Link role="menuitem" className={ITEM} href="/importar">Importar contactos</Link>
          <a role="menuitem" className={ITEM} href="/api/contacts/export" onClick={() => setOpen(false)}>Exportar contactos</a>
          {canDelete ? (
            <>
              <div className="my-1 border-t border-line-soft" />
              <button role="menuitem" type="button" className={`${ITEM} text-danger`} onClick={deleteUnsubscribers}>
                Borrar las bajas
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <p role="status" className="absolute right-0 mt-2 w-64 text-right text-xs text-ink-muted">
          {message}
        </p>
      ) : null}
    </div>
  );
}
