"use client";

import { CONTACT_KINDS } from "@/lib/contact-kind";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Spinner } from "./ui";
import { NotesPanel, type NoteItem } from "./notes-panel";
import { CONTACT_STATUS, CONTACT_STATUS_LABELS, type ContactStatus } from "@/lib/constants";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Select } from "./select";

type PanelData = {
  contact: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    kind: string | null;
    company: string | null;
    companyId: string | null;
    jobTitle: string | null;
    team: string | null;
    league: string | null;
    phone: string | null;
    country: string | null;
    status: string;
    consentSource: string | null;
    consentAt: string | null;
    lastSentAt: string | null;
    createdAt: string;
    customFields: Record<string, string>;
  };
  lists: Array<{ id: string; name: string; color: string }>;
  notes: NoteItem[];
  events: Array<{ id: string; type: string; createdAt: string; campaign: { id: string; name: string } | null }>;
  canDeleteAnyNote: boolean;
};

const EDITABLE = [
  { key: "firstName", label: "Nombre" },
  { key: "lastName", label: "Apellidos" },
  { key: "company", label: "Universidad" },
  { key: "jobTitle", label: "Rol" },
  { key: "team", label: "Equipo" },
  { key: "league", label: "Liga" },
  { key: "phone", label: "Teléfono" },
  { key: "country", label: "País" },
] as const;

const EVENT_LABELS: Record<string, string> = {
  SENT: "Enviado",
  OPEN: "Abierto",
  CLICK: "Clic",
  UNSUBSCRIBE: "Baja",
  BOUNCE: "Rebote",
  FAILED: "Fallo",
};

/**
 * La ficha de un contacto en un panel lateral, sin salir de la tabla.
 * Cada dato se edita en su sitio y se guarda al salir de la casilla.
 */
export function ContactDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/contacts/${id}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error ?? "No se ha podido abrir el contacto.");
      return;
    }
    setError(null);
    setData(payload);
  }, [id]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function saveField(key: (typeof EDITABLE)[number]["key"], value: string) {
    if (!data || (data.contact[key] ?? "") === value) return;
    const response = await fetch(`/api/contacts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [key]: value || null }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setError(payload.error ?? "No se ha podido guardar el cambio.");
      return;
    }
    setSaved(key);
    setTimeout(() => setSaved((current) => (current === key ? null : current)), 1500);
    await load();
    router.refresh();
  }

  async function saveKind(kind: string) {
    const response = await fetch(`/api/contacts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: kind || null }),
    });
    if (!response.ok) {
      setError("No se ha podido guardar el tipo.");
      return;
    }
    await load();
    router.refresh();
  }

  const contact = data?.contact;
  const name = contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email : "";
  const extra = contact ? Object.entries(contact.customFields).filter(([, value]) => value) : [];

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Cerrar el panel"
        onClick={onClose}
        className="drawer-backdrop absolute inset-0 bg-ink/20"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={name ? `Contacto: ${name}` : "Contacto"}
        className="drawer-panel absolute inset-y-0 right-0 flex w-full max-w-[460px] flex-col border-l border-line bg-canvas shadow-[0_16px_50px_rgba(0,0,0,0.12)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-base font-medium text-ink">{name || "Cargando…"}</p>
            {contact ? <p className="truncate text-xs text-ink-faint">{contact.email}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link href={`/contactos/${id}`} className="text-xs text-brand hover:underline">
              Abrir ficha completa
            </Link>
            <button
              ref={closeButton}
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex size-8 items-center justify-center rounded-lg text-lg text-ink-muted hover:bg-surface-3 hover:text-ink"
            >
              ×
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error ? (
            <p className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
          ) : null}

          {!contact ? (
            error ? null : (
              <div className="flex justify-center py-16">
                <Spinner className="size-6 text-brand" />
              </div>
            )
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={contact.status === CONTACT_STATUS.SUBSCRIBED ? "success" : "neutral"}>
                  {CONTACT_STATUS_LABELS[contact.status as ContactStatus] ?? contact.status}
                </Badge>
                {data!.lists.map((list) => (
                  <span
                    key={list.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs text-ink-muted"
                  >
                    <span className="size-1.5 rounded-full" style={{ background: list.color }} />
                    {list.name}
                  </span>
                ))}
              </div>

              <dl className="space-y-0.5">
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <dt className="text-xs text-ink-muted">Tipo</dt>
                  <dd>
                    <Select bare
                      aria-label="Tipo de contacto"
                      value={contact.kind ?? ""}
                      onChange={(event) => saveKind(event.target.value)}
                      className="h-8 w-full rounded-lg border border-transparent bg-transparent px-1 text-sm text-ink hover:bg-surface-2 focus:border-brand focus:outline-none"
                    >
                      <option value="">Sin tipo</option>
                      {CONTACT_KINDS.map((kind) => (
                        <option key={kind.key} value={kind.key}>
                          {kind.label}
                        </option>
                      ))}
                    </Select>
                  </dd>
                </div>
                {EDITABLE.map((field) => (
                  <div key={`${id}-${field.key}`} className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <dt className="text-xs text-ink-muted">{field.label}</dt>
                    <dd className="flex items-center gap-2">
                      <input
                        defaultValue={contact[field.key] ?? ""}
                        placeholder="Vacío"
                        aria-label={field.label}
                        onBlur={(event) => saveField(field.key, event.target.value.trim())}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                        className="h-8 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-sm text-ink placeholder:text-ink-faint hover:bg-surface-2 focus:border-brand focus:bg-canvas focus:outline-none"
                      />
                      {saved === field.key ? <span className="shrink-0 text-xs text-success">Guardado</span> : null}
                    </dd>
                  </div>
                ))}
                {contact.companyId ? (
                  <div className="grid grid-cols-[110px_1fr] gap-2 pt-1">
                    <dt />
                    <dd className="px-2">
                      <Link href={`/empresas/${contact.companyId}`} className="text-xs text-brand hover:underline">
                        Ver la ficha de {contact.company}
                      </Link>
                    </dd>
                  </div>
                ) : null}
              </dl>

              <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-2 border-t border-line pt-4 text-sm">
                <dt className="text-xs text-ink-muted">Permiso</dt>
                <dd className="px-2 text-ink">
                  {contact.consentSource && contact.consentAt
                    ? `${contact.consentSource}, ${formatDate(contact.consentAt)}`
                    : "Sin permiso: no recibe campañas"}
                </dd>
                <dt className="text-xs text-ink-muted">Último envío</dt>
                <dd className="px-2 text-ink">{contact.lastSentAt ? formatDate(contact.lastSentAt) : "Ninguno"}</dd>
                <dt className="text-xs text-ink-muted">Alta</dt>
                <dd className="px-2 text-ink">{formatDate(contact.createdAt)}</dd>
                {extra.map(([key, value]) => (
                  <div key={key} className="contents">
                    <dt className="truncate text-xs text-ink-muted">{key}</dt>
                    <dd className="break-words px-2 text-ink">{value}</dd>
                  </div>
                ))}
              </dl>

              <NotesPanel
                target={{ contactId: id }}
                notes={data!.notes}
                canDeleteAny={data!.canDeleteAnyNote}
                onChange={load}
              />

              <section>
                <h3 className="text-sm font-medium text-ink">Actividad</h3>
                {data!.events.length === 0 ? (
                  <p className="mt-2 text-sm text-ink-faint">Todavía no se le ha enviado nada.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {data!.events.map((event) => (
                      <li key={event.id} className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-ink">
                          <span className="font-medium">{EVENT_LABELS[event.type] ?? event.type}</span>
                          {event.campaign ? (
                            <>
                              {" · "}
                              <Link href={`/campanas/${event.campaign.id}`} className="hover:text-brand">
                                {event.campaign.name}
                              </Link>
                            </>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-xs text-ink-faint">{formatDateTime(event.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
