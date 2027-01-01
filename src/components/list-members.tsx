"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, Badge, Button, Table, Td, Th } from "./ui";
import { Modal } from "./modal";
import { formatNumber } from "@/lib/utils";

export type ListMember = {
  id: string;
  email: string;
  name: string;
  company: string | null;
  /** Texto y tono de su estado, ya resueltos en el servidor. */
  status: { label: string; tone: "success" | "neutral" | "warning" };
  /** Se dio de baja de esta lista, pero no de todos los correos. */
  optedOut: boolean;
  /** «Comprobado por Emailable», o null si su buzón no se ha comprobado. */
  mailbox: { label: string; tone: "success" | "warning" | "danger" } | null;
  /** Cuándo se comprobó, ya escrito. */
  mailboxDate: string | null;
  since: string;
};

/**
 * Los contactos de una lista, con casillas para quitar a uno o a varios.
 * Quitar de la lista no borra a nadie: el contacto sigue en la agenda.
 */
export function ListMembers({ listId, listName, members }: { listId: string; listName: string; members: ListMember[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // A quién se va a eliminar del todo, a la espera de confirmarlo.
  const [erasing, setErasing] = useState<{ ids: string[]; who: string } | null>(null);
  const [, startTransition] = useTransition();

  const allSelected = members.length > 0 && members.every((member) => selected.has(member.id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function remove(ids: string[]) {
    if (ids.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const response = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, action: "removeFromList", listId }),
    });
    const data = (await response.json().catch(() => ({}))) as { affected?: number; error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(data.error ?? "No se han podido quitar. Inténtalo de nuevo.");
      return;
    }
    const count = data.affected ?? ids.length;
    setDone(`${formatNumber(count)} ${count === 1 ? "contacto quitado" : "contactos quitados"} de «${listName}». Siguen en Contactos.`);
    setSelected(new Set());
    startTransition(() => router.refresh());
  }

  /** Borra los contactos de la agenda entera, no solo de esta lista. */
  async function erase() {
    if (!erasing || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const response = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: erasing.ids, action: "delete" }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { affected?: number; error?: string } | null;
    setBusy(false);
    setErasing(null);
    if (!response?.ok) {
      setError(data?.error ?? "No se han podido eliminar. Inténtalo de nuevo.");
      return;
    }
    const count = data?.affected ?? erasing.ids.length;
    setDone(`${formatNumber(count)} ${count === 1 ? "contacto eliminado" : "contactos eliminados"} de la agenda y de todas sus listas.`);
    setSelected(new Set());
    startTransition(() => router.refresh());
  }

  async function rejoin(member: ListMember) {
    if (busy) return;
    if (!window.confirm(`${member.email} pidió no recibir más correos de «${listName}». Vuelve a suscribirlo sólo si te lo ha pedido. ¿Continuar?`)) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const response = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [member.id], action: "rejoinList", listId }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { error?: string } | null;
    setBusy(false);
    if (!response?.ok) {
      setError(data?.error ?? "No se ha podido volver a suscribir. Inténtalo de nuevo.");
      return;
    }
    setDone(`${member.email} vuelve a recibir los correos de «${listName}».`);
    startTransition(() => router.refresh());
  }

  return (
    <>
      {error ? (
        <div className="px-4 pt-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      {done ? (
        <p role="status" className="px-5 pt-3 text-sm text-success">
          {done}
        </p>
      ) : null}

      {selected.size > 0 ? (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-brand-soft bg-brand-tint px-4 py-2.5">
          <span className="mr-1 text-sm font-medium">
            {formatNumber(selected.size)} {selected.size === 1 ? "seleccionado" : "seleccionados"}
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => remove([...selected])}>
            {busy ? "Quitando…" : "Quitar de la lista"}
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() => setErasing({ ids: [...selected], who: `${formatNumber(selected.size)} ${selected.size === 1 ? "contacto" : "contactos"}` })}
          >
            Eliminar contactos
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(new Set())}>
            Cancelar
          </Button>
        </div>
      ) : null}

      {erasing ? (
        <Modal
          title="Eliminar como contacto"
          onClose={() => (busy ? undefined : setErasing(null))}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setErasing(null)}>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy} onClick={erase}>
                {busy ? "Eliminando…" : "Eliminar"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-ink-muted">
            <p>
              Se elimina a <span className="font-medium text-ink">{erasing.who}</span> de la agenda entera: sale de «{listName}» y de todas las
              demás listas, con su historial. No se puede deshacer.
            </p>
            <p>Si solo quieres sacarlo de esta lista y conservar el contacto, usa «Quitar de la lista».</p>
            <p>Las bajas, los rebotes y las quejas siguen apuntados en Bloqueados aunque se borre el contacto.</p>
          </div>
        </Modal>
      ) : null}

      <Table>
        <thead>
          <tr>
            <Th className="w-10">
              <input
                type="checkbox"
                className="size-4 accent-brand"
                aria-label="Seleccionar todos los de esta página"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(members.map((member) => member.id)))}
              />
            </Th>
            <Th>Contacto</Th>
            <Th>Universidad</Th>
            <Th>Estado</Th>
            <Th>Buzón</Th>
            <Th>En la lista desde</Th>
            <Th>
              <span className="sr-only">Acciones</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id} className={`transition-colors hover:bg-surface-2 ${selected.has(member.id) ? "bg-brand-tint" : ""}`}>
              <Td>
                <input
                  type="checkbox"
                  className="size-4 accent-brand"
                  aria-label={`Seleccionar ${member.name || member.email}`}
                  checked={selected.has(member.id)}
                  onChange={() => toggle(member.id)}
                />
              </Td>
              <Td>
                <Link href={`/contactos/${member.id}`} className="group block min-w-0">
                  <span className="block truncate text-sm font-medium group-hover:text-brand">{member.name || member.email}</span>
                  {member.name ? <span className="block truncate text-xs text-ink-faint">{member.email}</span> : null}
                </Link>
              </Td>
              <Td className="text-sm text-ink-muted">{member.company ?? "–"}</Td>
              <Td>
                <Badge tone={member.status.tone}>{member.status.label}</Badge>
              </Td>
              <Td className="whitespace-nowrap">
                {member.mailbox ? (
                  <>
                    <Badge tone={member.mailbox.tone}>{member.mailbox.label}</Badge>
                    {member.mailboxDate ? <span className="mt-0.5 block text-xs text-ink-faint">{member.mailboxDate}</span> : null}
                  </>
                ) : (
                  <span className="text-xs text-ink-faint">Sin comprobar</span>
                )}
              </Td>
              <Td className="whitespace-nowrap text-xs text-ink-faint">{member.since}</Td>
              <Td className="whitespace-nowrap text-right">
                {member.optedOut ? (
                  <Button size="sm" variant="secondary" disabled={busy} aria-label={`Volver a suscribir a ${member.name || member.email}`} onClick={() => rejoin(member)}>
                    Volver a suscribir
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" disabled={busy} aria-label={`Quitar a ${member.name || member.email} de la lista`} onClick={() => remove([member.id])}>
                  Quitar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger"
                  disabled={busy}
                  aria-label={`Eliminar a ${member.name || member.email} como contacto`}
                  onClick={() => setErasing({ ids: [member.id], who: member.name || member.email })}
                >
                  Eliminar
                </Button>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
