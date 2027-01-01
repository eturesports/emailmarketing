import type { Metadata } from "next";
import { WebLeadsCard } from "@/components/web-leads-card";
import { getWebLeadsState } from "@/lib/web-leads";
import { MAILBOX_SERVICES, MAILBOX_SERVICE_LABELS } from "@/lib/constants";
import { isPending } from "@/lib/access";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { TrackingModeForm } from "@/components/tracking-mode-form";
import { MailboxServicesForm } from "@/components/mailbox-services-form";
import { SettingsForm } from "@/components/settings-form";
import { env } from "@/lib/env";
import { aggregateCapacity, getCapacity, getResendCeiling } from "@/lib/quota";
import { getSafetyStatus } from "@/lib/safety";
import { getConnectedMailboxServices, getMailboxService, getMailIdentity, getResendConfig, getTrackingConfig, getTrackingMode } from "@/lib/settings";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Ajustes" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const admin = isAdmin(user);

  const [team, senders, resendConfig, trackingConfig, mailIdentity, safety, todayLimit] = await Promise.all([
    admin
      ? prisma.user.findMany({
          orderBy: [{ role: "asc" }, { email: "asc" }],
          include: { _count: { select: { senders: true } } },
        })
      : Promise.resolve([]),
    prisma.sender.findMany({ where: { isActive: true } }),
    getResendConfig(),
    getTrackingConfig(),
    getMailIdentity(),
    getSafetyStatus(),
    getResendCeiling(),
  ]);

  const [trackingMode, mailboxConnected, mailboxInUse] = await Promise.all([getTrackingMode(), getConnectedMailboxServices(), getMailboxService()]);
  const webLeads = await getWebLeadsState();
  const capacity = await getCapacity(senders);
  const { limit: ceiling } = aggregateCapacity(capacity);

  return (
    <>
      <PageHeader title="Ajustes" description="Conexión con Resend, equipo y datos de la instalación." />

      <SettingsForm
        team={team.map((member) => ({
          id: member.id,
          email: member.email,
          name: member.name,
          role: member.role,
          isActive: member.isActive,
          pending: isPending(member),
          senderCount: member._count.senders,
        }))}
        isAdmin={admin}
        currentUserId={user.id}
        resendConfig={resendConfig}
        trackingConfig={trackingConfig}
        mailIdentity={mailIdentity}
        safety={safety}
        todayLimit={todayLimit}
        appUrl={env.appUrl}
      />

      <Card className="mt-4">
        <CardHeader
          title="Qué aperturas y clics cuentan"
          description="Los filtros de seguridad de muchas empresas abren los correos y pulsan sus enlaces antes que nadie."
        />
        <TrackingModeForm initial={trackingMode} canEdit={admin} />
      </Card>

      <Card className="mt-4">
        <CardHeader title="Altas de la web" description="La lista de todas las personas que se registran en eturesports.com." />
        <WebLeadsCard
          canEdit={admin}
          connected={webLeads.connected}
          error={webLeads.error}
          listId={webLeads.listId}
          lastAt={webLeads.lastAt ? webLeads.lastAt.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: env.timezone }) : null}
        />
      </Card>

      <Card className="mt-4">
        <CardHeader
          title="Comprobar buzones"
          description="Evita rebotes: un servicio externo dice si el buzón existe justo antes de enviar. Conecta uno, o varios para compararlos en Verificación."
        />
        <MailboxServicesForm
          canEdit={admin}
          inUse={mailboxInUse?.service ?? null}
          services={MAILBOX_SERVICES.map((id) => ({
            id,
            label: MAILBOX_SERVICE_LABELS[id],
            configured: mailboxConnected.some((entry) => entry.service === id),
            note:
              id === "kickbox"
                ? "La clave se crea en kickbox.com, en API Keys, de tipo Production."
                : id === "debounce"
                  ? "La clave se crea en app.debounce.io, en API. Al registrarse da 100 comprobaciones gratis."
                  : "La clave se crea en app.emailable.com, en API. Tiene que ser la secreta que empieza por live_: la que empieza por test_ no comprueba de verdad.",
          }))}
        />
      </Card>

      <Card className="mt-4">
        <CardHeader
          title="Capacidad de envío"
          description="Suma de lo que pueden enviar todos los remitentes activos."
        />
        <div className="p-5">
          <p className="text-2xl font-medium tabular-nums text-brand">{formatNumber(ceiling)}</p>
          <p className="mt-1 text-sm text-ink-muted">
            correos cada 24 h, repartidos entre {senders.length} remitente(s).
          </p>
          <p className="mt-3 text-xs text-ink-faint">
            Los proveedores limitan por cuenta, no por dominio. Para subir esta cifra: pasar remitentes al relay SMTP
            (de 2.000 a 10.000 cada uno), añadir más remitentes en{" "}
            <Link href="/remitentes" className="text-brand hover:underline">
              Remitentes
            </Link>{" "}
            o usar Resend, que no impone techo por dirección.
          </p>
        </div>
      </Card>

      <Card className="mt-4">
        <CardHeader title="Instalación" description="Datos de configuración del servidor (sólo lectura)." />
        <dl className="divide-y divide-line-soft text-sm">
          <Row
            label="URL pública"
            value={env.appUrl}
            hint="Debe ser accesible desde internet para el seguimiento, las bajas y los webhooks."
          />
          <Row
            label="Zona horaria"
            value={env.timezone}
            hint="Se usa para programar envíos y mostrar fechas. La cuota va por ventana móvil de 24 h."
          />
          <Row
            label="Dominios autorizados"
            value={env.allowedDomains.length > 0 ? env.allowedDomains.join(", ") : env.isProduction ? "Ninguno: sólo ALLOWED_EMAILS" : "Sin restricción"}
            hint="Variable ALLOWED_DOMAINS del fichero .env."
          />
          <Row
            label="Worker de envío"
            value={env.cronSecret ? "Configurado" : "Sin configurar"}
            hint={
              env.cronSecret
                ? "Llama periódicamente a /api/cron para vaciar la cola y encolar los seguimientos."
                : "Define CRON_SECRET para que los envíos programados y los seguimientos se procesen solos."
            }
          />
        </dl>
      </Card>
    </>
  );
}

function Row({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
      <div>
        <dt className="font-medium text-ink">{label}</dt>
        <p className="text-xs text-ink-faint">{hint}</p>
      </div>
      <dd className="font-mono text-xs text-ink-muted">{value}</dd>
    </div>
  );
}
