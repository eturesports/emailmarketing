"use client";

import { useState } from "react";
import { formatNumber } from "@/lib/utils";
import { Alert, Badge, Button, Input } from "./ui";

export type MailboxServiceState = { id: string; label: string; configured: boolean; note: string };

/** Conectar los servicios que dicen si un buzón existe y elegir con cuál se comprueba. */
export function MailboxServicesForm({ services: initial, inUse: initialUse, canEdit }: { services: MailboxServiceState[]; inUse: string | null; canEdit: boolean }) {
  const [services, setServices] = useState(initial);
  const [inUse, setInUse] = useState(initialUse);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function send(service: MailboxServiceState, body: { apiKey?: string | null; use?: boolean }) {
    setBusy(service.id);
    setNotice(null);
    const response = await fetch("/api/settings/mailbox", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ service: service.id, ...body }),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setBusy(null);
    if (!response?.ok) return setNotice({ tone: "danger", text: data?.error ?? "No se ha podido guardar." });
    setServices((current) => current.map((entry) => (entry.id === service.id ? { ...entry, configured: data.configured } : entry)));
    setInUse(data.inUse);
    setKeys((current) => ({ ...current, [service.id]: "" }));
    setNotice({
      tone: "success",
      text: body.use
        ? `Los buzones se comprueban ahora con ${service.label}.`
        : !data.configured
          ? `Clave de ${service.label} quitada.`
          : data.balance === null
            ? `Clave de ${service.label} guardada.`
            : `Clave de ${service.label} guardada. Quedan ${formatNumber(data.balance)} créditos.`,
    });
  }

  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-ink-muted">
        Se activa en el horario de cada campaña. El servicio en uso recibe la dirección de cada persona a la que se va a escribir y gasta
        un crédito por cada una. El resultado vale 90 días, lo haya dado uno u otro.
      </p>
      <ul className="divide-y divide-line-soft rounded-xl border border-line">
        {services.map((service) => {
          const using = inUse === service.id;
          const value = keys[service.id] ?? "";
          const working = busy === service.id;
          return (
            <li key={service.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{service.label}</span>
                <Badge tone={service.configured ? "success" : "neutral"}>{service.configured ? "Conectado" : "Sin conectar"}</Badge>
                {using ? <Badge tone="brand">En uso</Badge> : null}
                {service.configured && !using ? (
                  <Button type="button" size="sm" variant="secondary" className="ml-auto" disabled={!canEdit || busy !== null} onClick={() => send(service, { use: true })}>
                    Usar este
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-ink-muted">{service.note}</p>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(service, { apiKey: value });
                }}
              >
                <Input
                  type="password"
                  autoComplete="off"
                  aria-label={`Clave de ${service.label}`}
                  placeholder={service.configured ? "Escribe otra para cambiarla" : `Clave de la API de ${service.label}`}
                  className="min-w-0 flex-1"
                  value={value}
                  disabled={!canEdit || busy !== null}
                  onChange={(event) => setKeys((current) => ({ ...current, [service.id]: event.target.value }))}
                />
                <Button type="submit" variant="secondary" disabled={!canEdit || busy !== null || value.trim() === ""}>
                  {working ? "Comprobando…" : "Guardar clave"}
                </Button>
                {service.configured ? (
                  <Button type="button" variant="ghost" disabled={!canEdit || busy !== null} onClick={() => send(service, { apiKey: null })}>
                    Quitar
                  </Button>
                ) : null}
              </form>
            </li>
          );
        })}
      </ul>
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
    </div>
  );
}
