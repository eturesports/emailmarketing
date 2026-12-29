"use client";

import { DEVICE_OPTIONS, EmailPreview, ViewTabs, type PreviewDevice } from "./email-preview";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Input, PageHeader, Select, Spinner, StatusBadge } from "./ui";
import { IconCalendar, IconCheck, IconChevronDown, IconClose, IconDots, IconPlus, IconSend, IconSliders } from "./icons";
import { MERGE_FIELDS } from "@/lib/constants";
import { SequenceEditor, type SequenceStepView } from "./sequence-editor";
import { formatNumber } from "@/lib/utils";
import { AUTOPILOT_DAYS, AUTOPILOT_ZONES, type Autopilot, allDayAutopilot, defaultAutopilot, hourLabel } from "@/lib/autopilot";
import { AutopilotEditor, autopilotProblem } from "./autopilot-editor";
import { Modal, Switch } from "./modal";
import { RichEditor } from "./rich-editor";
import { type LeftOut, RecipientsDialog } from "./recipients-dialog";
import type { SheetInfo } from "./sheet-recipients";

export type EditableCampaign = {
  id: string;
  name: string;
  subject: string;
  html: string;
  previewText: string | null;
  fromName: string | null;
  replyTo: string | null;
  trackOpens: boolean;
  trackClicks: boolean;
  includeUnsubscribe: boolean;
  includeSignature: boolean;
  businessHoursOnly: boolean;
  autopilot: Autopilot | null;
  sendRatePerHour: number;
  status: string;
  scheduledAt: string | null;
  listIds: string[];
  viewIds: string[];
  senderIds: string[];
  totalRecipients: number;
};

type ListOption = { id: string; name: string; color: string; contactCount: number; left?: LeftOut | null };
export type ViewOption = { id: string; name: string; contactCount: number };

export type SenderOption = {
  id: string;
  email: string;
  name: string | null;
  transportLabel: string;
  isResend: boolean;
  /** Las cuentas con la misma clave comparten tope (todo lo que sale por Resend, por ejemplo). */
  quotaKey: string;
  used: number;
  limit: number;
  remaining: number;
  ready: boolean;
  reason: string | null;
};

/** Nombre con el que nace un borrador desde «Nueva campaña». */
const UNTITLED = "Nueva campaña";

type Schedule = Pick<EditableCampaign, "businessHoursOnly" | "autopilot" | "sendRatePerHour">;

/** Una línea que resume cuándo sale la campaña. */
function scheduleSummary({ businessHoursOnly, autopilot }: Schedule): string {
  if (!autopilot) return businessHoursOnly ? "Lunes a viernes, de 10:00 a 18:00 de Nueva York" : "A cualquier hora, todos los días";
  const on = autopilot.days.map((day, index) => ({ ...day, name: AUTOPILOT_DAYS[index] })).filter((day) => day.on);
  if (on.length === 0) return "Sin días de envío";
  const sameHours = on.every((day) => day.from === on[0].from && day.to === on[0].to);
  const hours = sameHours ? (on[0].from === 0 && on[0].to === 24 ? "a cualquier hora" : `de ${hourLabel(on[0].from)} a ${hourLabel(on[0].to)}`) : "con horas distintas";
  const zone = AUTOPILOT_ZONES.find((entry) => entry.id === autopilot.timezone)?.label.replace(/^.*\((.*)\)$/, "$1") ?? autopilot.timezone;
  const cap = autopilot.maxPerDay ? `, hasta ${formatNumber(autopilot.maxPerDay)} al día` : "";
  return `${on.length === 7 ? "Todos los días" : `${on.length} ${on.length === 1 ? "día" : "días"} por semana`}, ${hours} (${zone})${cap}`;
}

export function CampaignEditor({
  campaign: initial,
  lists,
  views,
  senders,
  steps,
  customFieldKeys,
  sheet,
  senderEmail,
  statusLabel,
  description,
}: {
  campaign: EditableCampaign;
  lists: ListOption[];
  views: ViewOption[];
  senders: SenderOption[];
  steps: SequenceStepView[];
  customFieldKeys: string[];
  /** Hoja de Google enlazada: sus personas son destinatarios sin pasar por Contactos. */
  sheet: SheetInfo | null;
  senderEmail: string;
  statusLabel: string;
  description: string;
  /** Firma guardada por quien está editando. */
}) {
  const router = useRouter();
  const [campaign, setCampaign] = useState(initial);
  const [showRecipients, setShowRecipients] = useState(false);
  const [showSenders, setShowSenders] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showFields, setShowFields] = useState(false);
  const [showSchedule, setShowSchedule] = useState(initial.status === "SCHEDULED");
  const [showSequence, setShowSequence] = useState(steps.length > 0);
  /** Campos de una hoja recién añadida, para ofrecerlos sin recargar. */
  const [extraFields, setExtraFields] = useState<string[]>([]);
  /** Copia de trabajo del horario mientras su ventana está abierta. */
  const [scheduleDraft, setScheduleDraft] = useState<{ autopilot: Autopilot; sendRatePerHour: number } | null>(null);
  const sendersBox = useRef<HTMLDivElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "danger" | "warning" | "info"; text: string } | null>(
    null,
  );
  const [testEmail, setTestEmail] = useState(senderEmail);
  const [scheduleAt, setScheduleAt] = useState("");

  // La hora local sólo la conoce el navegador: calcularla en el servidor (que va
  // en UTC) enseñaría otra.
  useEffect(() => {
    if (initial.scheduledAt) setScheduleAt(toLocalInputValue(new Date(initial.scheduledAt)));
  }, [initial.scheduledAt]);
  const [showPreview, setShowPreview] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>("desktop");

  const reach = useMemo(
    () =>
      lists.filter((list) => campaign.listIds.includes(list.id)).reduce((total, list) => total + list.contactCount, 0) +
      views.filter((view) => campaign.viewIds.includes(view.id)).reduce((total, view) => total + view.contactCount, 0) +
      (sheet?.sendable ?? 0),
    [lists, views, campaign.listIds, campaign.viewIds, sheet],
  );

  // Si no se elige ninguna cuenta, envía sólo quien creó la campaña. El techo
  // de la campaña es la suma de lo que le queda a cada cuenta del grupo: el
  // límite de Google es por cuenta, así que sumar cuentas sube el techo.
  const activePool = useMemo(() => {
    const chosen = senders.filter((sender) => campaign.senderIds.includes(sender.id));
    if (chosen.length > 0) return chosen;
    return senders.filter((sender) => sender.email === senderEmail);
  }, [senders, campaign.senderIds, senderEmail]);

  // Un tope compartido cuenta una sola vez, y entero: no se reparte con las
  // cuentas que esta campaña no usa.
  const pool = useMemo(() => {
    const byKey = new Map<string, { used: number; limit: number }>();
    for (const sender of activePool) {
      if (!sender.ready) continue;
      const seen = byKey.get(sender.quotaKey);
      byKey.set(sender.quotaKey, { used: sender.used, limit: seen ? Math.min(seen.limit, sender.limit) : sender.limit });
    }
    let limit = 0;
    let remaining = 0;
    for (const entry of byKey.values()) {
      limit += entry.limit;
      remaining += Math.max(0, entry.limit - entry.used);
    }
    return { limit, remaining };
  }, [activePool]);
  const poolRemaining = pool.remaining;
  const poolLimit = pool.limit;
  const usesResend = activePool.some((sender) => sender.isResend);
  const mixed = usesResend && activePool.some((sender) => !sender.isResend);
  const notReady = activePool.filter((sender) => !sender.ready);

  // Aviso del navegador si se intenta salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;

    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function update<K extends keyof EditableCampaign>(key: K, value: EditableCampaign[K]) {
    setCampaign((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }

  function toggleSender(id: string) {
    update(
      "senderIds",
      campaign.senderIds.includes(id)
        ? campaign.senderIds.filter((value) => value !== id)
        : [...campaign.senderIds, id],
    );
  }

  function toggleView(id: string) {
    update(
      "viewIds",
      campaign.viewIds.includes(id) ? campaign.viewIds.filter((value) => value !== id) : [...campaign.viewIds, id],
    );
  }

  function toggleList(id: string) {
    update(
      "listIds",
      campaign.listIds.includes(id) ? campaign.listIds.filter((value) => value !== id) : [...campaign.listIds, id],
    );
  }

  // Los desplegables se cierran al pulsar fuera o con Escape.
  useEffect(() => {
    if (!showSenders && !showMenu) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
      } else {
        const target = event.target as Node;
        if (sendersBox.current?.contains(target) || menuBox.current?.contains(target)) return;
      }
      setShowSenders(false);
      setShowMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [showSenders, showMenu]);

  // Una campaña recién creada toma el asunto como nombre, hasta que se le ponga otro.
  const effectiveName =
    campaign.name.trim() === UNTITLED && campaign.subject.trim() ? campaign.subject.trim().slice(0, 160) : campaign.name;

  async function save(silent = false): Promise<boolean> {
    setSaving(true);
    if (!silent) setMessage(null);

    const response = await fetch(`/api/campaigns/${campaign.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: effectiveName,
        subject: campaign.subject,
        html: campaign.html,
        previewText: campaign.previewText || null,
        fromName: campaign.fromName || null,
        replyTo: campaign.replyTo || null,
        trackOpens: campaign.trackOpens,
        trackClicks: campaign.trackClicks,
        includeUnsubscribe: campaign.includeUnsubscribe,
        includeSignature: campaign.includeSignature,
        businessHoursOnly: campaign.businessHoursOnly,
        autopilot: campaign.autopilot,
        sendRatePerHour: campaign.sendRatePerHour,
        listIds: campaign.listIds,
        viewIds: campaign.viewIds,
        senderIds: campaign.senderIds,
      }),
    });

    setSaving(false);

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setMessage({ tone: "danger", text: data.error ?? "No se han podido guardar los cambios." });
      return false;
    }

    setDirty(false);
    if (!silent) setMessage({ tone: "success", text: "Cambios guardados." });
    router.refresh();
    return true;
  }

  async function act(action: string, extra: Record<string, unknown> = {}) {
    // Guardar antes de actuar evita enviar una versión distinta de la que se
    // está viendo en pantalla.
    if (dirty && !(await save(true))) return;

    setBusy(action);
    setMessage(null);

    const response = await fetch(`/api/campaigns/${campaign.id}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });

    const payload = await response.json().catch(() => ({}));
    setBusy(null);

    if (!response.ok) {
      setMessage({ tone: "danger", text: payload.error ?? "No se ha podido completar la acción." });
      return;
    }

    if (action === "test") {
      setMessage({ tone: "success", text: payload.message ?? "Prueba enviada." });
      return;
    }
    if (payload.warning) {
      setMessage({ tone: "warning", text: payload.warning });
    }

    router.refresh();
  }

  async function remove() {
    if (!confirm(`¿Borrar la campaña "${campaign.name}"?`)) return;

    const response = await fetch(`/api/campaigns/${campaign.id}`, { method: "DELETE" });
    if (response.ok) {
      router.push("/campanas");
      return;
    }
    const data = await response.json().catch(() => ({}));
    setMessage({ tone: "danger", text: data.error ?? "No se ha podido borrar la campaña." });
  }

  const canSend = campaign.subject.trim() && campaign.html.trim() && campaign.listIds.length + campaign.viewIds.length + (sheet?.syncedAt ? 1 : 0) > 0;
  const isScheduled = initial.status === "SCHEDULED";

  const tracking = campaign.trackOpens || campaign.trackClicks;
  const chosenLists = lists.filter((list) => campaign.listIds.includes(list.id));
  const chosenViews = views.filter((view) => campaign.viewIds.includes(view.id));
  const mergeFields = [
    ...MERGE_FIELDS.map((field) => ({ key: field.key as string, label: field.label as string })),
    ...[...new Set([...customFieldKeys, ...extraFields])].map((key) => ({ key, label: key })),
  ];
  const fromLabel = (sender: SenderOption) => `${campaign.fromName || sender.name || sender.email} <${sender.email}>`;

  function send() {
    if (confirm(`Se enviará a unos ${formatNumber(reach)} contactos reales. ¿Continuar?`)) act("send");
  }

  return (
    <>
      <PageHeader
        title={effectiveName.trim() || "Campaña sin nombre"}
        description={description}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={initial.status} kind="campaign" label={statusLabel} />
            <Button type="button" variant="secondary" onClick={() => setShowPreview(true)}>
              Ver vista previa
            </Button>
            <Button type="button" disabled={!canSend || busy === "send"} onClick={send}>
              {busy === "send" ? <Spinner /> : <IconSend size={16} />}
              Enviar correos
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <Card className="overflow-visible">
            <div className="space-y-1 px-5 pb-3 pt-4 sm:px-6">
              {/* Nombre */}
              <div className="flex items-center gap-3">
                <label htmlFor="name" className="w-16 shrink-0 text-sm text-ink-muted">
                  Nombre
                </label>
                <input
                  id="name"
                  value={campaign.name.trim() === UNTITLED ? "" : campaign.name}
                  maxLength={160}
                  onChange={(event) => update("name", event.target.value || UNTITLED)}
                  placeholder="Nombre de la campaña (si lo dejas vacío, se usa el asunto)"
                  className="tap min-w-0 flex-1 border-0 bg-transparent py-2 text-sm font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-faint"
                />
              </div>

              {/* De */}
              <div className="flex items-start gap-3">
                <span className="w-16 shrink-0 pt-2 text-sm text-ink-muted">De</span>
                <div ref={sendersBox} className="relative min-w-0 flex-1">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={showSenders}
                    onClick={() => setShowSenders((value) => !value)}
                    className="tap flex max-w-full items-center gap-1.5 rounded-lg py-1.5 text-left text-sm hover:text-brand"
                  >
                    <span className="truncate">
                      {activePool.length === 0 ? "Elige un remitente" : fromLabel(activePool[0])}
                      {activePool.length > 1 ? ` y ${activePool.length - 1} más` : ""}
                    </span>
                    <IconChevronDown size={15} className="shrink-0" />
                  </button>
                  {showSenders ? (
                    <div
                      role="listbox"
                      aria-multiselectable="true"
                      className="absolute left-0 z-20 mt-1 w-[min(34rem,calc(100vw-4rem))] rounded-2xl border border-line bg-surface p-1.5 shadow-[0_16px_50px_rgba(0,0,0,0.12)]"
                    >
                      {senders.length === 0 ? (
                        <p className="px-3 py-2 text-sm text-ink-faint">Todavía no hay remitentes.</p>
                      ) : (
                        senders.map((sender) => {
                          const chosen = activePool.some((entry) => entry.id === sender.id);
                          return (
                            <button
                              key={sender.id}
                              type="button"
                              role="option"
                              aria-selected={chosen}
                              onClick={() => toggleSender(sender.id)}
                              className="tap flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-surface-2"
                            >
                              <span className="mt-0.5 w-4 shrink-0 text-brand">{chosen ? <IconCheck size={16} /> : null}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">
                                  {sender.name ?? sender.email} &lt;{sender.email}&gt;
                                </span>
                                <span className={`block text-xs ${sender.ready ? "text-ink-faint" : "text-warning"}`}>
                                  {sender.ready
                                    ? `${sender.transportLabel} · ${formatNumber(sender.ready ? Math.max(0, sender.limit - sender.used) : 0)} de ${formatNumber(sender.limit)} disponibles en 24 h`
                                    : (sender.reason ?? "No puede enviar ahora mismo")}
                                </span>
                              </span>
                            </button>
                          );
                        })
                      )}
                      <div className="my-1 border-t border-line-soft" />
                      <p className="px-3 py-1 text-xs text-ink-faint">
                        Puedes marcar varias cuentas de la misma vía para repartir el envío.
                        {campaign.senderIds.length === 0 ? " Sin marcar ninguna, envía quien creó la campaña." : ""}
                      </p>
                      <Link href="/remitentes" className="tap flex items-center rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
                        Gestionar remitentes
                      </Link>
                    </div>
                  ) : null}
                </div>
                <div ref={menuBox} className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="Más opciones"
                    aria-haspopup="menu"
                    aria-expanded={showMenu}
                    onClick={() => setShowMenu((value) => !value)}
                    className="tap flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-3 hover:text-ink"
                  >
                    <IconDots size={18} />
                  </button>
                  {showMenu ? (
                    <div role="menu" className="absolute right-0 z-20 mt-1 w-60 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_16px_50px_rgba(0,0,0,0.12)]">
                      <button
                        type="button"
                        role="menuitem"
                        className="tap flex w-full items-center rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"
                        onClick={() => {
                          setShowFields((value) => !value);
                          setShowMenu(false);
                        }}
                      >
                        {showFields ? "Ocultar los campos extra" : "Vista previa y respuesta"}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="tap flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-surface-2"
                        onClick={() => {
                          setShowMenu(false);
                          remove();
                        }}
                      >
                        Borrar la campaña
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Para */}
              <div className="flex items-start gap-3">
                <span className="w-16 shrink-0 pt-2 text-sm text-ink-muted">Para</span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-1">
                  {chosenLists.map((list) => (
                    <span key={list.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 py-1 pl-2.5 pr-1 text-sm">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
                      <span className="truncate">{list.name}</span>
                      <span className="text-xs tabular-nums text-ink-faint">{formatNumber(list.contactCount)}</span>
                      <button type="button" aria-label={`Quitar ${list.name}`} onClick={() => toggleList(list.id)} className="flex size-5 items-center justify-center rounded-full text-ink-faint hover:bg-surface-3 hover:text-ink">
                        <IconClose size={12} />
                      </button>
                    </span>
                  ))}
                  {sheet ? (
                    <button
                      type="button"
                      onClick={() => setShowRecipients(true)}
                      title={`Hoja de Google: ${sheet.title}`}
                      className="tap inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-sm hover:border-brand-soft"
                    >
                      <span className="truncate">Hoja: {sheet.tab}</span>
                      <span className="text-xs tabular-nums text-ink-faint">{sheet.syncedAt ? formatNumber(sheet.sendable) : "sin leer"}</span>
                    </button>
                  ) : null}
                  {chosenViews.map((view) => (
                    <span key={view.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 py-1 pl-2.5 pr-1 text-sm">
                      <span className="truncate">{view.name}</span>
                      <span className="text-xs tabular-nums text-ink-faint">{formatNumber(view.contactCount)}</span>
                      <button type="button" aria-label={`Quitar ${view.name}`} onClick={() => toggleView(view.id)} className="flex size-5 items-center justify-center rounded-full text-ink-faint hover:bg-surface-3 hover:text-ink">
                        <IconClose size={12} />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowRecipients(true)}
                    className="tap inline-flex items-center rounded-lg border border-brand-soft bg-brand-tint px-2.5 py-1 text-sm font-medium text-brand hover:border-brand"
                  >
                    {chosenLists.length + chosenViews.length + (sheet ? 1 : 0) > 0 ? "Cambiar" : "Elegir destinatarios"}
                  </button>
                </div>
              </div>

              {/* Asunto */}
              <div className="flex items-center gap-3">
                <label htmlFor="subject" className="w-16 shrink-0 text-sm text-ink-muted">
                  Asunto
                </label>
                <input
                  id="subject"
                  value={campaign.subject}
                  onChange={(event) => update("subject", event.target.value)}
                  placeholder="Escribe el asunto del correo"
                  className="tap min-w-0 flex-1 border-0 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-faint"
                />
              </div>

              {showFields ? (
                <div className="grid gap-3 border-t border-line-soft pb-1 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="previewText">
                      Texto de vista previa
                    </label>
                    <Input
                      id="previewText"
                      value={campaign.previewText ?? ""}
                      onChange={(event) => update("previewText", event.target.value)}
                      placeholder="La línea que se ve en la bandeja tras el asunto"
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="fromName">
                      Nombre del remitente
                    </label>
                    <Input id="fromName" value={campaign.fromName ?? ""} onChange={(event) => update("fromName", event.target.value)} placeholder="Eture Sports" />
                  </div>
                  <div>
                    <label className="label" htmlFor="replyTo">
                      Responder a
                    </label>
                    <Input
                      id="replyTo"
                      type="email"
                      value={campaign.replyTo ?? ""}
                      onChange={(event) => update("replyTo", event.target.value)}
                      placeholder="marketing@eturesports.com"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <RichEditor
              value={campaign.html}
              onChange={(html) => update("html", html)}
              fields={mergeFields}
              onSubject={(subject) => {
                if (!campaign.subject.trim()) update("subject", subject);
              }}
            />
            <p className="border-t border-line px-5 py-2 text-xs text-ink-faint sm:px-6">
              Los datos entre llaves se cambian por los de cada contacto.{" "}
              <code className="rounded bg-surface-3 px-1 font-mono">{"{{firstName | equipo}}"}</code> pone «equipo» cuando no hay nombre.
            </p>
          </Card>

          {/* Seguimientos */}
          <div className="flex flex-col items-center">
            <span className="h-8 w-px bg-line" aria-hidden="true" />
            {showSequence ? null : (
              <Button type="button" variant="secondary" onClick={() => setShowSequence(true)}>
                <IconPlus size={16} />
                Añadir un correo de seguimiento
              </Button>
            )}
          </div>
          {showSequence ? (
            <SequenceEditor
              campaignId={campaign.id}
              steps={steps}
              senders={senders.map((sender) => ({ id: sender.id, name: sender.name ?? sender.email, email: sender.email }))}
              subject={campaign.subject}
              totalRecipients={campaign.totalRecipients || reach}
            />
          ) : null}
        </div>

        {/* Ajustes */}
        <aside className="min-w-0 space-y-5">
          {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

          <section>
            <h2 className="mb-2 text-base font-medium">Ajustes</h2>
            <ul className="divide-y divide-line-soft">
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Programar el envío</span>
                  <button
                    type="button"
                    aria-label="Programar el envío"
                    aria-expanded={showSchedule}
                    onClick={() => setShowSchedule((value) => !value)}
                    className={`tap flex size-9 items-center justify-center rounded-full hover:bg-surface-3 ${showSchedule || isScheduled ? "text-brand" : "text-ink-muted"}`}
                  >
                    <IconCalendar size={18} />
                  </button>
                </div>
                {showSchedule ? (
                  <div className="space-y-2 pb-1 pt-1">
                    <Input
                      id="scheduleAt"
                      type="datetime-local"
                      aria-label="Fecha y hora del envío"
                      value={scheduleAt}
                      onChange={(event) => setScheduleAt(event.target.value)}
                    />
                    {scheduleAt ? <p className="text-xs text-ink-faint">Hora de tu dispositivo. En Nueva York: {newYorkTime(scheduleAt)}.</p> : null}
                    {isScheduled ? (
                      <Button type="button" variant="secondary" className="w-full" disabled={busy === "cancelSchedule"} onClick={() => act("cancelSchedule")}>
                        Cancelar la programación
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full"
                        disabled={!canSend || !scheduleAt || busy === "schedule"}
                        onClick={() => act("schedule", { scheduledAt: new Date(scheduleAt).toISOString() })}
                      >
                        {busy === "schedule" ? <Spinner /> : "Programar el envío"}
                      </Button>
                    )}
                  </div>
                ) : null}
              </li>
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Piloto automático</span>
                  <button
                    type="button"
                    aria-label="Configurar el piloto automático"
                    onClick={() =>
                      setScheduleDraft({
                        // Sin horario propio, se parte del que la campaña ya tenía.
                        autopilot: campaign.autopilot ?? (campaign.businessHoursOnly ? defaultAutopilot() : allDayAutopilot()),
                        sendRatePerHour: campaign.sendRatePerHour,
                      })
                    }
                    className="tap flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-3 hover:text-ink"
                  >
                    <IconSliders size={18} />
                  </button>
                </div>
                <p className="text-xs text-ink-faint">
                  {scheduleSummary(campaign)}. {formatNumber(campaign.sendRatePerHour)} correos por hora.
                </p>
              </li>
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Registrar aperturas y clics</span>
                  <Switch
                    label="Registrar aperturas y clics"
                    checked={tracking}
                    onChange={(next) => {
                      setCampaign((current) => ({ ...current, trackOpens: next, trackClicks: next }));
                      setDirty(true);
                    }}
                  />
                </div>
              </li>
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Enlace de baja</span>
                  <Switch
                    label="Enlace de baja"
                    disabled={usesResend}
                    checked={usesResend || campaign.includeUnsubscribe}
                    onChange={(next) => update("includeUnsubscribe", next)}
                  />
                </div>
                <p className="text-xs text-ink-faint">
                  {usesResend ? "Obligatorio al enviar por Resend." : "Pie con vuestra dirección y el enlace para darse de baja."}
                </p>
              </li>
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Firma del remitente</span>
                  <Switch label="Firma del remitente" checked={campaign.includeSignature} onChange={(next) => update("includeSignature", next)} />
                </div>
                <p className="text-xs text-ink-faint">Añade al final la firma guardada en cada remitente. Se escribe en Remitentes.</p>
              </li>
            </ul>
            {!usesResend && !campaign.includeUnsubscribe ? (
              <div className="mt-2">
                <Alert tone="warning">Sin enlace de baja, un envío comercial incumple la normativa y es más probable que acabe en spam.</Alert>
              </div>
            ) : null}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-medium">Resumen</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Destinatarios</dt>
                <dd className="tabular-nums font-medium">{formatNumber(campaign.totalRecipients || reach)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Capacidad ahora (24 h)</dt>
                <dd className="tabular-nums font-medium">{formatNumber(poolRemaining)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Techo cada 24 h</dt>
                <dd className="tabular-nums font-medium">{formatNumber(poolLimit)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Seguimientos</dt>
                <dd className="tabular-nums font-medium">{steps.filter((step) => step.isActive).length}</dd>
              </div>
            </dl>

            {mixed ? <Alert tone="warning">Has mezclado remitentes de Google y de Resend. Deja sólo los de una vía en «De».</Alert> : null}
            {notReady.length > 0 ? (
              <Alert tone="warning">{notReady.length} cuenta(s) elegidas no pueden enviar ahora mismo. Míralo en «De».</Alert>
            ) : null}
            {reach > poolRemaining && poolRemaining > 0 ? (
              <Alert tone="info">
                No caben todos hoy: saldrán {formatNumber(poolRemaining)} ahora y el resto según se libere cuota, sin que tengas que hacer nada.
              </Alert>
            ) : null}
            {!canSend ? <Alert tone="info">Para enviar hacen falta un asunto, un contenido y destinatarios: una lista o una hoja de Google.</Alert> : null}
          </section>

          <section className="space-y-2">
            <label className="label" htmlFor="testEmail">
              Enviar una prueba
            </label>
            <div className="flex gap-2">
              <Input id="testEmail" type="email" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} />
              <Button type="button" variant="secondary" disabled={busy === "test" || !testEmail} onClick={() => act("test", { email: testEmail })}>
                {busy === "test" ? <Spinner /> : "Probar"}
              </Button>
            </div>
          </section>

          <Button type="button" variant="secondary" className="w-full" disabled={saving || !dirty} onClick={() => save()}>
            {saving ? "Guardando…" : dirty ? "Guardar cambios" : "Guardado"}
          </Button>
        </aside>
      </div>

      {showRecipients ? (
        <RecipientsDialog
          campaignId={campaign.id}
          sheet={sheet}
          lists={lists}
          views={views}
          listIds={campaign.listIds}
          viewIds={campaign.viewIds}
          reach={reach}
          onToggleList={toggleList}
          onToggleView={toggleView}
          onSheetFields={(newFields) => setExtraFields((current) => [...new Set([...current, ...newFields])])}
          onAddList={(id) => {
            setCampaign((current) => (current.listIds.includes(id) ? current : { ...current, listIds: [...current.listIds, id] }));
            setDirty(true);
          }}
          onClose={() => setShowRecipients(false)}
        />
      ) : null}

      {scheduleDraft ? (
        <Modal
          title="Piloto automático"
          size="lg"
          onClose={() => setScheduleDraft(null)}
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setScheduleDraft(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={autopilotProblem(scheduleDraft.autopilot) !== null}
                onClick={() => {
                  setCampaign((current) => ({ ...current, ...scheduleDraft }));
                  setDirty(true);
                  setScheduleDraft(null);
                }}
              >
                Aplicar
              </Button>
            </>
          }
        >
          <div className="space-y-4 pb-2">
            <p className="text-sm text-ink-muted">
              Enviar poco a poco y en horario de trabajo mejora la entrega: los filtros de correo desconfían de los envíos de golpe.
            </p>
            <AutopilotEditor
              autopilot={scheduleDraft.autopilot}
              ratePerHour={scheduleDraft.sendRatePerHour}
              recipients={campaign.totalRecipients || reach}
              onChange={(autopilot) => setScheduleDraft((current) => (current ? { ...current, autopilot } : current))}
              onRate={(sendRatePerHour) => setScheduleDraft((current) => (current ? { ...current, sendRatePerHour } : current))}
            />
          </div>
        </Modal>
      ) : null}

      {showPreview ? (
        <Modal title="Vista previa" size="lg" onClose={() => setShowPreview(false)} footer={<Button type="button" variant="secondary" onClick={() => setShowPreview(false)}>Cerrar</Button>}>
          <p className="mb-1 text-xs text-ink-faint">Asunto</p>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-sm font-medium">{campaign.subject || "Sin asunto"}</p>
            <ViewTabs label="Dónde se ve" value={previewDevice} onChange={setPreviewDevice} options={DEVICE_OPTIONS} />
          </div>
          <div className="overflow-hidden rounded-xl border border-line">
            <EmailPreview html={campaign.html} device={previewDevice} />
          </div>
          <p className="mt-2 text-xs text-ink-faint">
            Al enviar se añaden el pie con la dirección y el enlace de baja, y los datos entre llaves se cambian por los de cada contacto.
          </p>
        </Modal>
      ) : null}
    </>
  );
}

/** `<input type="datetime-local">` espera la hora local, sin zona horaria. */
function toLocalInputValue(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function newYorkTime(localValue: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "America/New_York",
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(localValue));
}
