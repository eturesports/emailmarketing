import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { RANGES, dailyStats, parseRange, rateSeries, topCampaigns, topContacts, topLinks, totalsOf } from "@/lib/analytics";
import { formatDate, formatNumber, formatPercent, rate, truncate } from "@/lib/utils";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { LineChart } from "@/components/charts";
import { AutoSelect } from "@/components/auto-select";
import { IconChart } from "@/components/icons";
import { LiveRefresh } from "@/components/live-refresh";

export const metadata: Metadata = { title: "Analíticas" };
export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ rango?: string; campana?: string; remitente?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const range = parseRange(params.rango);
  const [campaignOptions, senderOptions] = await Promise.all([
    prisma.campaign.findMany({ where: { startedAt: { not: null } }, orderBy: { startedAt: "desc" }, take: 100, select: { id: true, name: true } }),
    prisma.sender.findMany({ orderBy: { label: "asc" }, select: { id: true, label: true, fromEmail: true } }),
  ]);
  // Un valor que no corresponde a nada se ignora, en vez de dejar la página vacía.
  const filter = {
    campaignId: campaignOptions.find((entry) => entry.id === params.campana)?.id,
    senderId: senderOptions.find((entry) => entry.id === params.remitente)?.id,
  };
  const until = new Date();
  const since = new Date(until.getTime() - range.days * 86_400_000);

  const [days, links, contacts, campaigns] = await Promise.all([
    dailyStats({ since, ...filter }, until),
    topLinks(since, 8, filter),
    topContacts(since, 8, filter),
    topCampaigns(since, 8, filter),
  ]);
  const totals = totalsOf(days);
  const labels: [string, string] = [formatDate(since), formatDate(until)];
  let running = 0;
  const cumulative = days.map((day) => (running += day.sent));

  const rates = [
    { label: "Tasa de apertura", value: rate(totals.opened, totals.sent), series: rateSeries(days, "opened"), hint: "De cada 100 correos enviados, cuántos se abrieron." },
    { label: "Tasa de clic", value: rate(totals.clicked, totals.sent), series: rateSeries(days, "clicked"), hint: "De cada 100 enviados, en cuántos se pulsó algún enlace." },
    { label: "Clics sobre aperturas", value: rate(totals.clicked, totals.opened), series: rateSeries(days, "clicked", "opened"), hint: "De quienes abrieron, cuántos pulsaron un enlace." },
    { label: "Tasa de bajas", value: rate(totals.unsubscribed, totals.sent), series: rateSeries(days, "unsubscribed"), hint: "Cuántos pidieron no recibir más correos." },
    { label: "Tasa de rebote", value: rate(totals.bounced, totals.sent), series: rateSeries(days, "bounced"), hint: "Correos devueltos porque la dirección no existe o no acepta mensajes." },
    {
      label: "Tasa de entrega",
      value: totals.sent > 0 ? 100 - rate(totals.bounced, totals.sent) : 0,
      series: days.map((day) => (day.sent > 0 ? (1 - day.bounced / day.sent) * 100 : 0)),
      hint: "Correos que llegaron a su destino.",
    },
  ];

  return (
    <>
      <LiveRefresh />
      <PageHeader title="Analíticas" description={`Resultados de los correos enviados del ${labels[0]} al ${labels[1]}.`} />
      <form action="/analiticas" className="mb-6 grid gap-2 sm:grid-cols-3">
        <AutoSelect name="rango" defaultValue={range.key} aria-label="Periodo">
          {RANGES.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </AutoSelect>
        <AutoSelect name="campana" defaultValue={filter.campaignId ?? ""} aria-label="Campaña">
          <option value="">Todas las campañas</option>
          {campaignOptions.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </AutoSelect>
        <AutoSelect name="remitente" defaultValue={filter.senderId ?? ""} aria-label="Remitente">
          <option value="">Todos los remitentes</option>
          {senderOptions.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.fromEmail}
            </option>
          ))}
        </AutoSelect>
      </form>

      {totals.sent === 0 ? (
        <Card>
          <EmptyState
            icon={<IconChart size={22} />}
            title="Todavía no hay envíos en este periodo"
            description="Cuando salga una campaña, aquí verás cuántos correos se abren, en cuáles se pulsa y cuáles rebotan."
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <p className="text-xs font-medium text-ink-muted">Correos enviados</p>
              <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(totals.sent)}</p>
              <LineChart className="mt-4" values={cumulative} labels={labels} height={120} title="Correos enviados, acumulado" />
            </Card>
            <div className="grid gap-4">
              <Card className="p-5">
                <p className="text-xs font-medium text-ink-muted">Aperturas</p>
                <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(totals.opened)}</p>
                <p className="mt-1 text-xs text-ink-faint">Correos abiertos al menos una vez.</p>
              </Card>
              <Card className="p-5">
                <p className="text-xs font-medium text-ink-muted">Clics</p>
                <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(totals.clicked)}</p>
                <p className="mt-1 text-xs text-ink-faint">Correos en los que se pulsó algún enlace.</p>
              </Card>
            </div>
          </div>

          <h2 className="mb-3 mt-8 text-base font-medium">Rendimiento</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rates.map((entry) => (
              <Card key={entry.label} className="p-5">
                <p className="text-xs font-medium text-ink-muted">{entry.label}</p>
                <p className="mt-1 text-2xl font-medium tabular-nums">{formatPercent(entry.value)}</p>
                <LineChart className="mt-3" values={entry.series} labels={labels} height={64} title={entry.label} />
                <p className="mt-2 text-xs text-ink-faint">{entry.hint}</p>
              </Card>
            ))}
          </div>

          <h2 className="mb-3 mt-8 text-base font-medium">Lo que más interesa</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader title="Enlaces más pulsados" description="Por número de clics." />
              <Ranking
                empty="Nadie ha pulsado un enlace todavía."
                rows={links.map((link) => ({ key: link.url, label: truncate(link.url.replace(/^https?:\/\/(www\.)?/, ""), 34), title: link.url, href: link.url, value: formatNumber(link.clicks) }))}
              />
            </Card>
            <Card>
              <CardHeader title="Contactos más activos" description="Aperturas y clics sumados." />
              <Ranking
                empty="Todavía no hay aperturas ni clics."
                rows={contacts.map((contact) => ({ key: contact.id, label: truncate(contact.email, 34), title: contact.email, href: `/contactos/${contact.id}`, value: formatNumber(contact.interactions) }))}
              />
            </Card>
            <Card>
              <CardHeader title="Mejores campañas" description="Por tasa de apertura." />
              <Ranking
                empty="Todavía no hay campañas enviadas."
                rows={campaigns.map((campaign) => ({ key: campaign.id, label: truncate(campaign.name, 34), title: campaign.name, href: `/campanas/${campaign.id}`, value: `${Math.round(campaign.openRate)} %`, bar: campaign.openRate }))}
              />
            </Card>
          </div>
          <p className="mt-4 text-xs text-ink-faint">
            Las aperturas se cuentan con una imagen invisible: los programas que bloquean imágenes no se cuentan y algunos que las
            cargan solos sí. Tómalas como orientación. No se miden respuestas: llegan al buzón de «Responder a».
          </p>
        </>
      )}
    </>
  );
}

type RankRow = { key: string; label: string; title: string; href: string; value: string; bar?: number };

function Ranking({ rows, empty }: { rows: RankRow[]; empty: string }) {
  if (rows.length === 0) return <p className="px-5 py-6 text-sm text-ink-faint">{empty}</p>;
  return (
    <ul className="divide-y divide-line-soft">
      {rows.map((row) => (
        <li key={row.key} className="px-5 py-2.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <Link href={row.href} title={row.title} className="min-w-0 truncate text-brand hover:underline">
              {row.label}
            </Link>
            <span className="shrink-0 font-medium tabular-nums">{row.value}</span>
          </div>
          {row.bar !== undefined ? (
            <div className="mt-1.5 h-1 rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, row.bar)}%` }} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
