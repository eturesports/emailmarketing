"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, Input, ProgressBar, StatCard, Table, Td, Th } from "./ui";
import { Modal } from "./modal";
import { LiveRefresh } from "./live-refresh";
import { IconCursor, IconEye, IconPause, IconPlay, IconSend } from "./icons";
import { CAMPAIGN_STATUS, RECIPIENT_STATUS_LABELS, type RecipientStatus } from "@/lib/constants";
import { formatDateTime, formatNumber, formatPercent, rate } from "@/lib/utils";
import { Select } from "./select";

export type ReportCampaign = {
  id: string;
  name: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  openCount: number;
  clickCount: number;
  unsubCount: number;
  bounceCount: number;
  lastError: string | null;
};

export type RecipientRow = {
  id: string;
  email: string;
  name: string;
  status: string;
  sentAt: string | null;
  openCount: number;
  clickCount: number;
  error: string | null;
};

export function CampaignReport({
  campaign,
  recipients,
  topLinks,
  pendingCount,
  hasFollowUps,
  view,
  viewTotal,
  resumeAt,
}: {
  /** Cuándo se reanuda sola una campaña pausada. Null, cuando tú la reanudes. */
  resumeAt: string | null;
  /** Qué cifra se ha pulsado: sólo se listan quienes hicieron eso. Null, todos. */
  view: string | null;
  /** Cuántos destinatarios hicieron eso en total. */
  viewTotal: number;
  campaign: ReportCampaign;
  recipients: RecipientRow[];
  topLinks: Array<{ url: string; clicks: number }>;
  pendingCount: number;
  /** Tiene seguimientos activos, que siguen saliendo tras el envío inicial. */
  hasFollowUps: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("");
  /** Fecha elegida en «Pausar hasta…», con la ventana abierta. */
  const [until, setUntil] = useState<string | null>(null);

  const isSending = campaign.status === CAMPAIGN_STATUS.SENDING;
  const isPaused = campaign.status === CAMPAIGN_STATUS.PAUSED;
  const isFollowingUp = campaign.status === CAMPAIGN_STATUS.SENT && (pendingCount > 0 || hasFollowUps);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    setError(null);

    const response = await fetch(`/api/campaigns/${campaign.id}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });

    const data = await response.json().catch(() => ({}));
    setBusy(null);

    if (!response.ok) {
      setError(data.error ?? "No se ha podido completar la acción.");
      return;
    }
    if (data.needsAcknowledgement) {
      const question = `${data.needsAcknowledgement}\n\nReanudar sin limpiar la lista puede costar la cuenta de Resend. ¿Has revisado los contactos y quieres seguir?`;
      if (confirm(question)) await act(action, { acknowledgeSafety: true });
      return;
    }
    router.refresh();
  }

  const views = [
    { key: null, label: "Todos", count: campaign.totalRecipients },
    { key: "abiertos", label: "Abrieron", count: campaign.openCount },
    { key: "clics", label: "Hicieron clic", count: campaign.clickCount },
    { key: "bajas", label: "Bajas", count: campaign.unsubCount },
    { key: "rebotes", label: "Rebotes", count: campaign.bounceCount },
    { key: "fallos", label: "Fallos", count: campaign.failedCount },
  ];
  const hrefOf = (key: string | null) => `/campanas/${campaign.id}${key ? `?ver=${key}` : ""}#destinatarios`;
  const current = views.find((entry) => entry.key === view) ?? views[0];

  const visible = filter ? recipients.filter((recipient) => recipient.status === filter) : recipients;

  return (
    <div className="space-y-4">
      <LiveRefresh />
      {campaign.lastError ? (
        <Alert tone="warning" title="Último aviso del envío">
          {campaign.lastError}
        </Alert>
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {until !== null ? (
        <Modal
          title={isSending ? "Pausar y reanudar otro día" : "Programar la reanudación"}
          onClose={() => setUntil(null)}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setUntil(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={busy === "pauseUntil" || !until}
                onClick={async () => {
                  await act("pauseUntil", { resumeAt: new Date(until).toISOString() });
                  setUntil(null);
                }}
              >
                {isSending ? "Pausar hasta entonces" : "Guardar fecha"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 pb-2">
            <p className="text-sm text-ink-muted">
              {isSending ? "La campaña se para ahora y vuelve a enviar sola" : "La campaña vuelve a enviar sola"} a partir de ese momento, dentro del horario que tenga cada día. Lo ya enviado no se repite.
            </p>
            <label htmlFor="resume-at" className="block text-sm font-medium">
              Reanudar el
            </label>
            <Input id="resume-at" type="datetime-local" value={until} min={toLocalInput(new Date())} onChange={(event) => setUntil(event.target.value)} />
            <p className="text-xs text-ink-faint">Hora de tu ordenador. Para cambiar las horas de cada día usa «Cambiar horario», arriba.</p>
          </div>
        </Modal>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href={hrefOf(null)} aria-label="Ver destinatarios: enviados" className="tap block rounded-card focus-visible:outline-2">
          <StatCard
            label="Enviados"
            value={formatNumber(campaign.sentCount)}
            number={{ value: campaign.sentCount }}
            sub={`de ${formatNumber(campaign.totalRecipients)} destinatarios`}
            icon={<IconSend size={16} />}
          />
        </Link>
        <Link href={hrefOf("abiertos")} aria-label="Ver destinatarios: aperturas" className="tap block rounded-card focus-visible:outline-2">
          <StatCard
            label="Aperturas"
            value={campaign.sentCount ? formatPercent(rate(campaign.openCount, campaign.sentCount)) : "—"}
            number={campaign.sentCount ? { value: rate(campaign.openCount, campaign.sentCount), kind: "percent" } : undefined}
            sub={`${formatNumber(campaign.openCount)} contactos únicos`}
            tone="success"
            icon={<IconEye size={16} />}
          />
        </Link>
        <Link href={hrefOf("clics")} aria-label="Ver destinatarios: clics" className="tap block rounded-card focus-visible:outline-2">
          <StatCard
            label="Clics"
            value={campaign.sentCount ? formatPercent(rate(campaign.clickCount, campaign.sentCount)) : "—"}
            number={campaign.sentCount ? { value: rate(campaign.clickCount, campaign.sentCount), kind: "percent" } : undefined}
            sub={`${formatNumber(campaign.clickCount)} contactos únicos`}
            tone="brand"
            icon={<IconCursor size={16} />}
          />
        </Link>
        <Link href={hrefOf("bajas")} aria-label="Ver destinatarios: bajas" className="tap block rounded-card focus-visible:outline-2">
          <StatCard
            label="Bajas"
            value={campaign.sentCount ? formatPercent(rate(campaign.unsubCount, campaign.sentCount)) : "—"}
            number={campaign.sentCount ? { value: rate(campaign.unsubCount, campaign.sentCount), kind: "percent" } : undefined}
            sub={`${formatNumber(campaign.unsubCount)} bajas · ${formatNumber(campaign.bounceCount)} rebotes · ${formatNumber(campaign.failedCount)} fallos`}
            tone={campaign.failedCount > 0 ? "warning" : "neutral"}
          />
        </Link>
      </div>

      {isSending || isPaused || isFollowingUp ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-baseline justify-between text-sm">
                <span className="font-medium">
                  {isSending ? "Enviando…" : isPaused ? "Envío pausado" : "Seguimientos en marcha"}{" "}
                  <span className="text-xs font-normal text-ink-faint">
                    quedan {formatNumber(pendingCount)} en cola
                  </span>
                </span>
                <span className="tabular-nums text-xs text-ink-muted">
                  {formatNumber(campaign.sentCount)} / {formatNumber(campaign.totalRecipients)}
                </span>
              </div>
              <ProgressBar
                value={campaign.sentCount}
                max={campaign.totalRecipients}
                label="Progreso del envío"
                tone={isPaused ? "warning" : "brand"}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {isSending || isFollowingUp ? (
                <Button variant="secondary" disabled={busy === "pause"} onClick={() => act("pause")}>
                  <IconPause size={15} />
                  Pausar
                </Button>
              ) : isPaused ? (
                <Button disabled={busy === "resume"} onClick={() => act("resume")}>
                  <IconPlay size={15} />
                  Reanudar ahora
                </Button>
              ) : null}
              {isSending || isPaused ? (
                <Button variant="secondary" onClick={() => setUntil(toLocalInput(resumeAt ? new Date(resumeAt) : nextMorning()))}>
                  {isSending ? "Pausar hasta…" : resumeAt ? "Cambiar fecha" : "Programar reanudación"}
                </Button>
              ) : null}
            </div>
          </div>

          {isPaused ? (
            <p className="mt-3 text-sm text-ink-muted">
              {resumeAt ? (
                <>
                  Se reanuda sola el <strong className="font-medium text-ink">{formatDateTime(resumeAt)}</strong>, con el horario de cada día que tenga la campaña.{" "}
                  <button type="button" className="tap text-brand hover:underline" disabled={busy === "pauseUntil"} onClick={() => act("pauseUntil", { resumeAt: null })}>
                    Quitar la fecha
                  </button>
                </>
              ) : (
                "Seguirá pausada hasta que la reanudes o le pongas una fecha. El horario de cada día se cambia arriba, en «Cambiar horario»."
              )}
            </p>
          ) : null}

          {isSending ? (
            <p className="mt-3 text-xs text-ink-faint">
              El envío continúa en segundo plano aunque cierres esta página, al ritmo configurado y respetando el tope
              diario.
            </p>
          ) : null}
        </Card>
      ) : null}

      {campaign.failedCount > 0 ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-ink-muted">
            <strong className="text-danger">{formatNumber(campaign.failedCount)}</strong> envíos fallaron.
            Puedes volver a intentarlo con ellos.
          </p>
          <Button size="sm" variant="secondary" disabled={busy === "retryFailed"} onClick={() => act("retryFailed")}>
            Reintentar fallidos
          </Button>
        </Card>
      ) : null}

      {topLinks.length > 0 ? (
        <Card>
          <CardHeader title="Enlaces más pulsados" />
          <ul className="divide-y divide-line-soft">
            {topLinks.map((link) => (
              <li key={link.url} className="flex items-center justify-between gap-4 px-5 py-3">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 truncate text-sm text-brand hover:underline"
                >
                  {link.url}
                </a>
                <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                  {formatNumber(link.clicks)} clic(s)
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <nav id="destinatarios" aria-label="Ver destinatarios por lo que hicieron" className="flex scroll-mt-20 flex-wrap gap-2">
        {views.map((entry) => (
          <Link
            key={entry.label}
            href={hrefOf(entry.key)}
            scroll={false}
            aria-current={entry.key === view ? "true" : undefined}
            className={`tap rounded-full border px-3 py-1.5 text-sm transition-colors ${
              entry.key === view ? "border-brand bg-brand-tint font-medium text-brand" : "border-line text-ink-muted hover:bg-surface-2"
            }`}
          >
            {entry.label} <span className="tabular-nums">{formatNumber(entry.count)}</span>
          </Link>
        ))}
      </nav>

      <Card>
        <CardHeader
          title={view ? `Destinatarios: ${current.label.toLowerCase()}` : "Destinatarios"}
          description={`Mostrando ${formatNumber(visible.length)} de ${formatNumber(view ? viewTotal : campaign.totalRecipients)}.`}
          action={
            <Select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              aria-label="Filtrar destinatarios por estado"
              className="w-auto py-1 text-xs"
            >
              <option value="">Todos</option>
              {Object.entries(RECIPIENT_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          }
        />

        {visible.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-faint">
            {view && !filter ? "Nadie todavía." : "No hay destinatarios con ese estado."}
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Contacto</Th>
                <Th>Estado</Th>
                <Th className="text-right">Aperturas</Th>
                <Th className="text-right">Clics</Th>
                <Th>Enviado</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((recipient) => (
                <tr key={recipient.id} className="transition-colors hover:bg-surface-2">
                  <Td>
                    <span className="block truncate text-sm">{recipient.name || recipient.email}</span>
                    {recipient.name ? (
                      <span className="block truncate text-xs text-ink-faint">{recipient.email}</span>
                    ) : null}
                  </Td>
                  <Td>
                    <Badge
                      tone={
                        recipient.status === "SENT"
                          ? "success"
                          : recipient.status === "FAILED"
                            ? "danger"
                            : recipient.status === "SKIPPED"
                              ? "warning"
                              : "neutral"
                      }
                    >
                      {RECIPIENT_STATUS_LABELS[recipient.status as RecipientStatus] ?? recipient.status}
                    </Badge>
                    {recipient.error ? (
                      <span className="mt-1 block max-w-[280px] truncate text-xs text-danger">
                        {recipient.error}
                      </span>
                    ) : null}
                  </Td>
                  <Td className="text-right text-sm tabular-nums">{recipient.openCount || "—"}</Td>
                  <Td className="text-right text-sm tabular-nums">{recipient.clickCount || "—"}</Td>
                  <Td className="text-xs text-ink-faint">{formatDateTime(recipient.sentAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        {!view && campaign.totalRecipients > recipients.length ? (
          <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">
            Se muestran los {formatNumber(recipients.length)} más recientes. Para el detalle completo, exporta los
            contactos desde{" "}
            <Link href="/contactos" className="text-brand hover:underline">
              Contactos
            </Link>
            .
          </p>
        ) : null}
      </Card>
    </div>
  );
}

/** `<input type="datetime-local">` espera la hora local, sin zona horaria. */
function toLocalInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Mañana a las 15:00, la mañana de Estados Unidos vista desde España. */
function nextMorning(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(15, 0, 0, 0);
  return date;
}
