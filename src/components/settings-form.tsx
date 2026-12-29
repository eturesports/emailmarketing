"use client";

import { BRANDS, BRAND_KEYS, type BrandKey } from "@/lib/brand";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Input, Select } from "./ui";
import { IconCheck } from "./icons";
import { ROLE_LABELS } from "@/lib/constants";
import { formatNumber } from "@/lib/utils";

export type TeamMember = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  isActive: boolean;
  /** Ha pedido acceso con una cuenta de fuera y espera respuesta. */
  pending: boolean;
  senderCount: number;
};

export type TrackingConfigView = {
  domain: string | null;
  verifiedAt: string | null;
  baseUrl: string;
  cnameTarget: string;
};

export type ResendConfigView = {
  configured: boolean;
  dailyLimit: number;
  monthlyLimit: number;
  rampEnabled: boolean;
  hasWebhookSecret: boolean;
};

export type SafetyView = { sent: number; bounced: number; complained: number; reason: string | null };

/**
 * Ajustes de la instalación.
 *
 * Todo lo relativo a *desde dónde* se envía vive en Remitentes: aquí quedan la
 * conexión con Resend (que es del equipo, no de una persona) y el control de
 * quién entra en la plataforma.
 */
export function SettingsForm({
  team,
  isAdmin,
  currentUserId,
  resendConfig,
  trackingConfig,
  mailIdentity,
  safety,
  todayLimit,
  appUrl,
}: {
  team: TeamMember[];
  isAdmin: boolean;
  currentUserId: string;
  resendConfig: ResendConfigView;
  trackingConfig: TrackingConfigView;
  mailIdentity: { company: string; address: string; reasons: Record<BrandKey, string> };
  safety: SafetyView;
  /** Tope de Resend de hoy, ya con el arranque gradual. */
  todayLimit: number;
  appUrl: string;
}) {
  const router = useRouter();

  const [tracking, setTracking] = useState(trackingConfig);
  const [trackingDomain, setTrackingDomain] = useState(trackingConfig.domain ?? "");
  const [checkingTracking, setCheckingTracking] = useState(false);
  const [trackingMessage, setTrackingMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const [resend, setResend] = useState(resendConfig);
  const [resendKey, setResendKey] = useState("");
  const [resendWebhook, setResendWebhook] = useState("");
  const [savingResend, setSavingResend] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const [identity, setIdentity] = useState(mailIdentity);
  const [savingIdentity, setSavingIdentity] = useState(false);

  async function saveIdentity(event: React.FormEvent) {
    event.preventDefault();
    setSavingIdentity(true);
    setMessage(null);

    const response = await fetch("/api/settings/identity", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(identity),
    });
    const payload = await response.json().catch(() => ({}));
    setSavingIdentity(false);

    setMessage(
      response.ok
        ? { tone: "success", text: "Pie de los correos guardado." }
        : { tone: "danger", text: payload.error ?? "No se ha podido guardar el pie." },
    );
    if (response.ok) router.refresh();
  }

  async function saveResend(event: React.FormEvent) {
    event.preventDefault();
    setSavingResend(true);
    setMessage(null);

    const response = await fetch("/api/settings/resend", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dailyLimit: resend.dailyLimit,
        monthlyLimit: resend.monthlyLimit,
        rampEnabled: resend.rampEnabled,
        // Vacío significa «no la cambies», para no obligar a reescribirla.
        ...(resendKey.trim() ? { apiKey: resendKey.trim() } : {}),
        ...(resendWebhook.trim() ? { webhookSecret: resendWebhook.trim() } : {}),
      }),
    });

    const payload = await response.json().catch(() => ({}));
    setSavingResend(false);

    if (!response.ok) {
      setMessage({ tone: "danger", text: payload.error ?? "No se ha podido guardar la configuración." });
      return;
    }

    setResend({
      configured: payload.configured,
      dailyLimit: payload.dailyLimit,
      monthlyLimit: payload.monthlyLimit,
      rampEnabled: payload.rampEnabled,
      hasWebhookSecret: payload.hasWebhookSecret,
    });
    setResendKey("");
    setResendWebhook("");
    setMessage({
      tone: "success",
      text: payload.verifiedDomains?.length
        ? `Guardado. Dominios verificados en Resend: ${payload.verifiedDomains.join(", ")}.`
        : "Configuración guardada.",
    });
    router.refresh();
  }

  async function saveTracking(payload: { domain?: string | null; verify?: boolean }) {
    setCheckingTracking(true);
    setTrackingMessage(null);

    const response = await fetch("/api/settings/tracking", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    setCheckingTracking(false);

    if (!response.ok) {
      setTrackingMessage({ tone: "danger", text: data.error ?? "No se ha podido guardar." });
      return;
    }

    setTracking({
      domain: data.domain,
      verifiedAt: data.verifiedAt,
      baseUrl: data.baseUrl,
      cnameTarget: data.cnameTarget,
    });
    setTrackingDomain(data.domain ?? "");

    if (data.verification) {
      setTrackingMessage({ tone: data.verification.ok ? "success" : "danger", text: data.verification.message });
    }
    router.refresh();
  }

  async function updateMember(id: string, changes: { role?: string; isActive?: boolean; reject?: boolean }) {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: id, ...changes }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setMessage({ tone: "danger", text: data.error ?? "No se ha podido actualizar el usuario." });
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      {isAdmin ? (
        <Card>
          <CardHeader
            title="Pie de los correos"
            description="Quién envía y desde dónde. La ley de Estados Unidos obliga a incluir la dirección postal."
            action={mailIdentity.address ? null : <Badge tone="warning">Falta la dirección</Badge>}
          />
          <form onSubmit={saveIdentity} className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
              <div>
                <label className="label" htmlFor="mailCompany">
                  Empresa
                </label>
                <Input
                  id="mailCompany"
                  value={identity.company}
                  onChange={(event) => setIdentity((current) => ({ ...current, company: event.target.value }))}
                />
              </div>
              <div>
                <label className="label" htmlFor="mailAddress">
                  Dirección postal completa
                </label>
                <Input
                  id="mailAddress"
                  value={identity.address}
                  placeholder="Calle, número, código postal, ciudad, país"
                  onChange={(event) => setIdentity((current) => ({ ...current, address: event.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-3">
              <p className="text-sm text-ink-muted">
                Frase que explica por qué llega el correo, una por marca. Si la dejas vacía va la habitual. Debajo se añaden siempre la
                empresa, la dirección y el enlace de baja.
              </p>
              {BRAND_KEYS.map((brand) => (
                <div key={brand}>
                  <label className="label" htmlFor={`mailReason-${brand}`}>
                    Frase del pie de {BRANDS[brand].label}
                  </label>
                  <Input
                    id={`mailReason-${brand}`}
                    value={identity.reasons[brand]}
                    maxLength={300}
                    placeholder={`You are receiving this email because you agreed to receive communications from ${brand === "ETURE" ? identity.company || "Eture Sports" : BRANDS[brand].label}.`}
                    onChange={(event) =>
                      setIdentity((current) => ({ ...current, reasons: { ...current.reasons, [brand]: event.target.value } }))
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="secondary" disabled={savingIdentity}>
                {savingIdentity ? "Guardando…" : "Guardar pie"}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader
            title="Dominio de seguimiento"
            description="Desde qué dominio salen el píxel, los enlaces y la página de baja de tus campañas."
            action={
              tracking.verifiedAt ? (
                <Badge tone="success">
                  <IconCheck size={13} />
                  Verificado
                </Badge>
              ) : tracking.domain ? (
                <Badge tone="warning">Sin verificar</Badge>
              ) : (
                <Badge tone="neutral">Sin configurar</Badge>
              )
            }
          />

          <div className="space-y-4 p-5">
            <p className="text-xs text-ink-muted">
              Los filtros antispam comparan el dominio de los enlaces con el del remitente. Ahora mismo tus enlaces
              salen de{" "}
              <code className="rounded bg-surface-3 px-1 font-mono text-xs text-brand">{tracking.baseUrl}</code>,
              que no concuerda con <strong className="text-ink">eturesports.com</strong>. Con un subdominio propio
              (<code className="rounded bg-surface-3 px-1 font-mono text-xs">link.eturesports.com</code>) quedan
              alineados.
            </p>

            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1">
                <label className="label" htmlFor="trackingDomain">
                  Subdominio
                </label>
                <Input
                  id="trackingDomain"
                  value={trackingDomain}
                  onChange={(event) => setTrackingDomain(event.target.value)}
                  placeholder="link.eturesports.com"
                />
              </div>

              <Button
                type="button"
                variant="secondary"
                disabled={checkingTracking || !trackingDomain.trim()}
                onClick={() => saveTracking({ domain: trackingDomain.trim() })}
              >
                {checkingTracking ? "Comprobando…" : "Guardar y verificar"}
              </Button>

              {tracking.domain ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={checkingTracking}
                  onClick={() => saveTracking({ verify: true })}
                >
                  Volver a comprobar
                </Button>
              ) : null}

              {tracking.domain ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={checkingTracking}
                  onClick={() => {
                    if (confirm("¿Quitar el dominio propio? Los enlaces volverán a salir del dominio de la aplicación.")) {
                      saveTracking({ domain: null });
                    }
                  }}
                >
                  Quitar
                </Button>
              ) : null}
            </div>

            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <p className="text-xs font-medium text-ink-muted">Registro DNS que hay que crear</p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[420px] text-xs">
                  <thead>
                    <tr className="text-ink-faint">
                      <th className="pb-1 text-left font-medium">Tipo</th>
                      <th className="pb-1 text-left font-medium">Nombre</th>
                      <th className="pb-1 text-left font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-ink">
                    <tr>
                      <td className="py-1 pr-4">CNAME</td>
                      <td className="py-1 pr-4">{(trackingDomain || "link.eturesports.com").split(".")[0]}</td>
                      <td className="py-1">{tracking.cnameTarget}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-ink-faint">
                Después, da de alta el subdominio en tu hosting para que emita el certificado HTTPS. La verificación
                comprueba justo eso: que <code className="font-mono">https://{trackingDomain || "tu-subdominio"}</code>{" "}
                responde y es esta aplicación.
              </p>
            </div>

            {trackingMessage ? <Alert tone={trackingMessage.tone}>{trackingMessage.text}</Alert> : null}

            {tracking.domain && !tracking.verifiedAt ? (
              <Alert tone="warning">
                Mientras no se verifique, los enlaces seguirán saliendo del dominio de la aplicación. Es a propósito:
                un CNAME a medias dejaría enlaces rotos dentro de correos ya enviados.
              </Alert>
            ) : null}
          </div>
        </Card>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader
            title="Resend"
            description="La vía de las campañas. Es común a todo el equipo."
            action={
              resend.configured ? (
                <Badge tone="success">
                  <IconCheck size={13} />
                  Conectado
                </Badge>
              ) : (
                <Badge tone="neutral">Sin configurar</Badge>
              )
            }
          />

          <form onSubmit={saveResend} className="space-y-4 p-5">
            <p className="text-xs text-ink-muted">
              Se paga por correo enviado, no por contacto. El dominio del remitente tiene que estar verificado en
              Resend. Los remitentes se crean en{" "}
              <a href="/remitentes" className="text-brand hover:underline">
                Remitentes
              </a>
              .
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="resendKey">
                  Clave de API
                </label>
                <Input
                  id="resendKey"
                  type="password"
                  autoComplete="off"
                  value={resendKey}
                  onChange={(event) => setResendKey(event.target.value)}
                  placeholder={resend.configured ? "•••••••• (guardada)" : "re_..."}
                />
                <p className="mt-1 text-xs text-ink-faint">
                  Se valida contra Resend antes de guardarla y se almacena cifrada.
                </p>
              </div>

              <div>
                <label className="label" htmlFor="resendLimit">
                  Tope diario
                </label>
                <Input
                  id="resendLimit"
                  type="number"
                  min={1}
                  value={resend.dailyLimit}
                  onChange={(event) => setResend((current) => ({ ...current, dailyLimit: Number(event.target.value) }))}
                />
              </div>

              <div>
                <label className="label" htmlFor="resendMonthly">
                  Tope de campañas cada 30 días
                </label>
                <Input
                  id="resendMonthly"
                  type="number"
                  min={1}
                  value={resend.monthlyLimit}
                  onChange={(event) =>
                    setResend((current) => ({ ...current, monthlyLimit: Number(event.target.value) }))
                  }
                />
                <p className="mt-1 text-xs text-ink-faint">
                  Déjalo por debajo del plan: el CRM usa la misma cuenta y se quedaría sin correos.
                </p>
              </div>
            </div>

            <Checkbox
              label="Arranque gradual"
              description="150 correos el primer día y sube cada día de envío. Quitarlo antes de tiempo lleva los correos a spam."
              checked={resend.rampEnabled}
              onChange={(event) => setResend((current) => ({ ...current, rampEnabled: event.target.checked }))}
            />

            <Alert tone={safety.reason ? "danger" : "info"}>
              Tope de hoy: <strong>{formatNumber(todayLimit)}</strong> correos. Últimos 30 días:{" "}
              {formatNumber(safety.sent)} enviados, {formatNumber(safety.bounced)} rebotes y{" "}
              {formatNumber(safety.complained)} quejas.{" "}
              {safety.reason ?? "Las campañas se paran solas antes de llegar a los límites de Resend."}
            </Alert>

            <div className="border-t border-line pt-4">
              <label className="label" htmlFor="resendWebhook">
                Secreto del webhook
              </label>
              <Input
                id="resendWebhook"
                type="password"
                autoComplete="off"
                value={resendWebhook}
                onChange={(event) => setResendWebhook(event.target.value)}
                placeholder={resend.hasWebhookSecret ? "•••••••• (guardado)" : "whsec_..."}
              />
              <p className="mt-1 text-xs text-ink-faint">
                Crea el webhook en Resend apuntando a{" "}
                <code className="rounded bg-surface-3 px-1 font-mono text-xs text-brand">
                  {appUrl}/api/webhooks/resend
                </code>{" "}
                con los eventos <strong>bounced</strong>, <strong>complained</strong>, <strong>suppressed</strong> y{" "}
                <strong>failed</strong>. Es lo que permite retirar solos
                a los contactos que rebotan o marcan el correo como spam — algo que Gmail no informa.
              </p>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="secondary" disabled={savingResend}>
                {savingResend ? "Comprobando…" : "Guardar configuración de Resend"}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader title="Equipo" description="Quién puede entrar en la plataforma y con qué permisos." />
          <ul className="divide-y divide-line-soft">
            {team.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {member.name ?? member.email}
                    {member.id === currentUserId ? <span className="ml-2 text-xs text-ink-faint">(tú)</span> : null}
                  </p>
                  <p className="truncate text-xs text-ink-faint">
                    {member.email}
                    {member.senderCount > 0 ? ` · ${formatNumber(member.senderCount)} remitente(s)` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {member.pending ? (
                    <Badge tone="warning">Pide acceso</Badge>
                  ) : member.isActive ? null : (
                    <Badge tone="danger">Desactivado</Badge>
                  )}

                  <Select
                    value={member.role}
                    aria-label={`Rol de ${member.email}`}
                    className="w-auto py-1 text-xs"
                    onChange={(event) => updateMember(member.id, { role: event.target.value })}
                  >
                    {Object.entries(ROLE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>

                  {member.pending ? (
                    <>
                      <Button type="button" size="sm" onClick={() => updateMember(member.id, { isActive: true })}>
                        Aprobar
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => updateMember(member.id, { reject: true })}>
                        Rechazar
                      </Button>
                    </>
                  ) : member.id === currentUserId ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant={member.isActive ? "ghost" : "success"}
                      onClick={() => updateMember(member.id, { isActive: !member.isActive })}
                    >
                      {member.isActive ? "Desactivar" : "Activar"}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">
            Las cuentas de un dominio autorizado (variable <code className="font-mono">ALLOWED_DOMAINS</code>) entran
            directamente. Cualquier otra cuenta de Google puede pedir acceso al iniciar sesión: aparece aquí como «Pide
            acceso» y no ve nada hasta que el propietario la aprueba. Al entrar se les crea automáticamente un remitente
            con su propia dirección. Desactivar a alguien inhabilita también sus remitentes.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
