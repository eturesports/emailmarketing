import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Card, CardHeader, LinkButton, PageHeader } from "@/components/ui";
import { SendersManager } from "@/components/senders-manager";
import { aggregateCapacity, getCapacity } from "@/lib/quota";
import { transportReadiness } from "@/lib/transport";
import { getTrackingBaseUrl, hasResendApiKey } from "@/lib/settings";
import { TRANSPORT_LIMITS, type Transport } from "@/lib/constants";

export const metadata: Metadata = { title: "Remitentes" };
export const dynamic = "force-dynamic";

export default async function SendersPage() {
  const user = await requireUser();
  const trackingHost = new URL(await getTrackingBaseUrl()).host;
  const erstHost = new URL(await getTrackingBaseUrl("ERST")).host;

  const [senders, accounts, resendConfigured] = await Promise.all([
    prisma.sender.findMany({
      orderBy: [{ isActive: "desc" }, { label: "asc" }],
      include: { user: true },
    }),
    prisma.user.findMany({ where: { isActive: true }, orderBy: { email: "asc" } }),
    hasResendApiKey(),
  ]);

  const capacity = await getCapacity(senders);

  const rows = capacity.map((entry, index) => {
    const sender = senders[index];
    const readiness = transportReadiness(sender);
    const transport = sender.transport as Transport;

    return {
      id: sender.id,
      label: sender.label,
      fromEmail: sender.fromEmail,
      fromName: sender.fromName,
      replyTo: sender.replyTo,
      signatureHtml: sender.signatureHtml,
      brand: sender.brand,
      transport,
      transportLabel: TRANSPORT_LIMITS[transport]?.label ?? transport,
      userEmail: sender.user?.email ?? null,
      smtpUser: sender.smtpUser,
      hasSmtpPassword: Boolean(sender.smtpPassword),
      isActive: sender.isActive,
      dailyQuota: sender.dailyQuota,
      sendRatePerHour: sender.sendRatePerHour,
      quotaKey: entry.quotaKey,
      used: entry.used,
      limit: entry.limit,
      remaining: readiness.ready ? Math.max(0, entry.limit - entry.used) : 0,
      ready: readiness.ready,
      reason: readiness.reason ?? null,
    };
  });

  // Los totales se agregan por clave de cuota: dos alias de la misma cuenta no
  // suman dos veces el mismo límite.
  const usable = capacity.filter((_, index) => rows[index].isActive && rows[index].ready);
  const totals = aggregateCapacity(usable);

  return (
    <>
      <PageHeader
        title="Remitentes"
        description="Las direcciones desde las que sale el correo. Cuantas más, más capacidad tienen las campañas."
      />

      <SendersManager
        senders={rows}
        accounts={accounts.map((account) => ({
          id: account.id,
          email: account.email,
          name: account.name,
          authorized: Boolean(account.refreshToken || account.accessToken),
        }))}
        resendConfigured={resendConfigured}
        totalRemaining={totals.remaining}
        totalLimit={totals.limit}
      />

      <h2 className="mb-3 mt-10 text-base font-medium">Más ajustes</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Dominio de seguimiento" description="La dirección por la que pasan los enlaces y la imagen que cuenta las aperturas." />
          <div className="space-y-3 p-5 text-sm text-ink-muted">
            <p>
              Los enlaces de vuestras campañas pasan por <strong className="text-ink">{trackingHost}</strong>, un dominio vuestro. Así los
              filtros de correo ven vuestro nombre y no el de una herramienta compartida con otros remitentes. Se puede cambiar por otro
              dominio propio en Cuenta.
            </p>
            <p>
              Los de los remitentes con la marca European Recruiting pasan por <strong className="text-ink">{erstHost}</strong>
              {erstHost === trackingHost ? ", hasta que su dominio propio esté conectado." : ", su dominio propio, y ahí se abre también su página de baja."}
            </p>
            <p>Qué aperturas se cuentan (todas, o sin las de programas automáticos) se decide en Cuenta.</p>
            <LinkButton href="/ajustes" variant="secondary">
              Abrir los ajustes de seguimiento
            </LinkButton>
          </div>
        </Card>
      </div>
    </>
  );
}
