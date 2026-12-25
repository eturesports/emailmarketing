import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { rateSeries } from "@/lib/analytics";
import { scoreHistory, senderHealth } from "@/lib/sender-health";
import { Diagnostics } from "@/components/diagnostics";
import { AutoSelect } from "@/components/auto-select";
import { dmarcPolicy } from "@/lib/deliverability";
import { formatDate, formatPercent, rate } from "@/lib/utils";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { Gauge, LineChart } from "@/components/charts";
import { IconGauge } from "@/components/icons";

export const metadata: Metadata = { title: "Entregabilidad" };
export const dynamic = "force-dynamic";
// Las consultas DNS de un dominio lento pueden tardar unos segundos.
export const maxDuration = 30;

const DAYS = 30;

export default async function DeliverabilityPage({ searchParams }: { searchParams: Promise<{ remitente?: string; revisar?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const senders = await prisma.sender.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, label: true, fromEmail: true } });

  if (senders.length === 0) {
    return (
      <>
        <PageHeader title="Entregabilidad" description="Comprueba que tus correos están bien configurados para llegar a la bandeja de entrada." />
        <Card>
          <EmptyState
            icon={<IconGauge size={22} />}
            title="Primero hace falta un remitente"
            description="El diagnóstico se hace sobre la dirección desde la que envías."
            action={<LinkButton href="/remitentes">Crear un remitente</LinkButton>}
          />
        </Card>
      </>
    );
  }

  const sender = senders.find((entry) => entry.id === params.remitente) ?? senders[0];
  const health = await senderHealth(sender, { fresh: params.revisar === "1" });
  const { domain, facts, checks, issues, score, verdict, days, totals, complained, since, until } = health;
  const history = await scoreHistory(sender.id, DAYS);
  const labels: [string, string] = [formatDate(since), formatDate(until)];
  const policy = dmarcPolicy(facts.dmarc);

  const config: Array<{ title: string; text: string; badge: string; tone: "success" | "warning" | "danger" | "neutral" }> = [
    {
      title: "Registros MX",
      text: "Dirigen el correo entrante a vuestro servidor, para que las respuestas lleguen.",
      ...state(facts.mx === null ? undefined : facts.mx.length > 0, "Activos", "No hay", "warning"),
    },
    {
      title: "SPF",
      text: "Demuestra que el correo sale de un servidor autorizado, lo que reduce el riesgo de spam.",
      ...state(facts.spf === undefined ? undefined : Boolean(facts.spf), "Verificado", "Falta", "danger"),
    },
    {
      title: "DKIM",
      text: "Firma cada correo para que quien lo recibe pueda confirmar que es vuestro.",
      ...state(facts.dkimSelector === undefined ? undefined : Boolean(facts.dkimSelector), "Activo", "Falta", "danger"),
    },
    {
      title: "DMARC",
      text: "Impide que otros se hagan pasar por vuestro dominio y dice qué hacer con esos correos.",
      ...(facts.dmarc === undefined
        ? state(undefined, "", "", "danger")
        : policy === "none"
          ? { badge: "Parcial", tone: "warning" as const }
          : state(Boolean(policy), "Activo", "Falta", "danger")),
    },
    {
      title: "Listas negras",
      text: "Si el dominio aparece en una, muchos correos no llegarán a su destino.",
      ...state(facts.blocklists === null ? undefined : facts.blocklists.length === 0, "Limpio", "En lista", "danger"),
    },
  ];

  const metrics: Array<{ label: string; value: number; series: number[] | null; plain?: boolean }> = [
    { label: "Puntuación de entrega", value: score, series: history.length > 1 ? history.map((row) => row.score) : null, plain: true },
    { label: "Tasa de apertura", value: rate(totals.opened, totals.sent), series: rateSeries(days, "opened") },
    { label: "Tasa de clic", value: rate(totals.clicked, totals.sent), series: rateSeries(days, "clicked") },
    { label: "Clics sobre aperturas", value: rate(totals.clicked, totals.opened), series: rateSeries(days, "clicked", "opened") },
    { label: "Tasa de bajas", value: rate(totals.unsubscribed, totals.sent), series: rateSeries(days, "unsubscribed") },
    { label: "Tasa de rebote", value: rate(totals.bounced, totals.sent), series: rateSeries(days, "bounced") },
    { label: "Tasa de quejas", value: rate(complained, totals.sent), series: null },
  ];

  return (
    <>
      <PageHeader
        title="Entregabilidad"
        description={`Diagnóstico de ${sender.fromEmail}: configuración del dominio y resultados de los últimos ${DAYS} días.`}
        action={
          <form action="/entregabilidad" className="w-72 max-w-full">
            <AutoSelect name="remitente" defaultValue={sender.id} aria-label="Remitente">
              {senders.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.fromEmail}
                </option>
              ))}
            </AutoSelect>
          </form>
        }
      />
      <Card className="flex flex-wrap items-center gap-8 p-6">
        <div>
          <p className="mb-3 text-sm font-medium">Puntuación de entrega</p>
          <Gauge value={score} tone={verdict.tone} />
        </div>
        <div className="min-w-0 flex-1 basis-72">
          <Badge tone={verdict.tone}>{verdict.label}</Badge>
          <p className="mt-3 text-sm text-ink">{verdict.text}</p>
          <p className="mt-3 text-xs text-ink-faint">
            Es una puntuación orientativa nuestra, calculada con las {checks.length} comprobaciones de abajo ({issues} con avisos) y
            con vuestros rebotes y quejas. Gmail y Outlook no publican la reputación que os asignan.
          </p>
          <Link href="/calentamiento" className="mt-3 inline-block text-sm text-brand hover:underline">
            Ver el calentamiento del dominio
          </Link>
        </div>
      </Card>

      <h2 className="mb-3 mt-8 text-base font-medium">Configuración del dominio {domain}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {config.map((entry) => (
          <Card key={entry.title} className="p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{entry.title}</h3>
              <Badge tone={entry.tone}>{entry.badge}</Badge>
            </div>
            <p className="mt-2 text-sm text-ink-muted">{entry.text}</p>
          </Card>
        ))}
      </div>

      <h2 className="mb-3 mt-8 text-base font-medium">Resultados de este remitente</h2>
      {totals.sent === 0 ? (
        <Card className="mb-4 p-5 text-sm text-ink-muted">Este remitente no ha enviado nada en los últimos {DAYS} días.</Card>
      ) : null}
      {(
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {metrics.map((entry) => (
            <Card key={entry.label} className="p-5">
              <p className="text-xs font-medium text-ink-muted">{entry.label}</p>
              <p className="mt-1 text-2xl font-medium tabular-nums">{entry.plain ? entry.value : formatPercent(entry.value, entry.label === "Tasa de quejas" ? 2 : 1)}</p>
              {entry.series ? (
                <LineChart className="mt-3" values={entry.series} labels={labels} height={56} title={entry.label} />
              ) : (
                <p className="mt-3 text-xs text-ink-faint">
                  {entry.plain ? "La evolución aparecerá según pasen los días." : "Por encima del 0,1 % Gmail empieza a mandar a spam."}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}

      <Diagnostics
        checks={checks}
        issues={issues}
        action={
          <Link href={`/entregabilidad?remitente=${sender.id}&revisar=1`} prefetch={false} className="text-sm text-brand hover:underline">
            Comprobar de nuevo
          </Link>
        }
      />
    </>
  );
}

function state(ok: boolean | undefined, good: string, bad: string, badTone: "warning" | "danger") {
  if (ok === undefined) return { badge: "Sin comprobar", tone: "neutral" as const };
  return ok ? { badge: good, tone: "success" as const } : { badge: bad, tone: badTone };
}
