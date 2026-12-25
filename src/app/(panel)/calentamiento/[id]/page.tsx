import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { RESEND_KEY } from "@/lib/quota";
import { RAMP_STEPS, rampLimit } from "@/lib/ramp";
import { isRampEnabled } from "@/lib/settings";
import { HEALTH_DAYS, scoreHistory, senderHealth } from "@/lib/sender-health";
import { warmupStatus } from "@/lib/warmup-status";
import { formatDate, formatDateTime, formatNumber, formatPercent, rate } from "@/lib/utils";
import { Alert, Badge, Card, LinkButton } from "@/components/ui";
import { Gauge, LineChart } from "@/components/charts";
import { Diagnostics } from "@/components/diagnostics";
import { IconChevronLeft } from "@/components/icons";

export const metadata: Metadata = { title: "Calentamiento" };
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export default async function WarmupAccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ revisar?: string }> }) {
  await requireUser();
  const { id } = await params;
  const sender = await prisma.sender.findUnique({
    where: { id },
    select: { id: true, label: true, fromEmail: true, transport: true, isActive: true, createdAt: true },
  });
  if (!sender) notFound();

  const [health, enabled, logs] = await Promise.all([
    senderHealth(sender, { fresh: (await searchParams).revisar === "1" }),
    isRampEnabled(),
    prisma.sendLog.findMany({ where: { quotaKey: RESEND_KEY }, select: { hour: true, count: true } }),
  ]);
  const history = await scoreHistory(sender.id);

  const byDay = new Map<string, number>();
  for (const row of logs) byDay.set(row.hour.slice(0, 10), (byDay.get(row.hour.slice(0, 10)) ?? 0) + row.count);
  const finished = !Number.isFinite(rampLimit(byDay, new Date().toISOString().slice(0, 10)));
  const status = warmupStatus(sender, enabled, finished);

  const { checks, issues, score, verdict, days, totals, complained, since, until } = health;
  const labels: [string, string] = [formatDate(since), formatDate(until)];

  return (
    <>
      <Link href="/calentamiento" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink">
        <IconChevronLeft size={16} /> Calentamiento
      </Link>
      <p className="text-xs font-medium text-ink-faint">Calentamiento de la cuenta</p>
      <h1 className="mt-1 break-all text-2xl font-medium" style={{ textTransform: "none" }}>{sender.fromEmail}</h1>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <dt className="text-ink-faint">Creada</dt>
          <dd>{formatDateTime(sender.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-ink-faint">Estado</dt>
          <dd>
            <Badge tone={status.tone}>{status.label}</Badge>
          </dd>
        </div>
      </dl>

      {status.tone === "warning" ? (
        <div className="mt-4">
        <Alert tone="warning">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{status.text}</span>
            <LinkButton href="/ajustes" size="sm">
              Activarlo
            </LinkButton>
          </div>
        </Alert>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">{status.text}</p>
      )}

      <h2 className="mb-3 mt-8 text-base font-medium">Resumen</h2>
      <Card className="grid gap-6 p-5 sm:grid-cols-[auto_1fr_auto] sm:divide-x sm:divide-line-soft">
        <div>
          <p className="mb-2 text-sm font-medium">Reputación</p>
          <Gauge value={score} tone={verdict.tone} size={150} />
        </div>
        <div className="sm:pl-6">
          <p className="mb-2 text-sm font-medium">Actividad ({HEALTH_DAYS} días)</p>
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <Figure label="Correos enviados" value={formatNumber(totals.sent)} />
            <Figure label="Rebotes" value={formatNumber(totals.bounced)} />
            <Figure label="Tasa de quejas" value={formatPercent(rate(complained, totals.sent), 2)} />
          </dl>
        </div>
        <div className="sm:pl-6">
          <p className="mb-2 text-sm font-medium">Diagnóstico</p>
          <dl className="flex gap-x-8">
            <Figure label="Comprobaciones" value={String(checks.length)} />
            <Figure label="Avisos" value={String(issues)} />
          </dl>
        </div>
      </Card>

      <h2 className="mb-3 mt-8 text-base font-medium">Actividad</h2>
      <Card className="p-5">
        {totals.sent === 0 ? (
          <p className="py-8 text-center text-sm text-ink-faint">Todavía no hay datos: esta cuenta no ha enviado nada en {HEALTH_DAYS} días.</p>
        ) : (
          <LineChart values={days.map((day) => day.sent)} labels={labels} height={140} title="Correos enviados por día" />
        )}
      </Card>

      <h2 className="mb-3 mt-8 text-base font-medium">Reputación</h2>
      <Card className="p-5">
        {history.length < 2 ? (
          <p className="py-8 text-center text-sm text-ink-faint">
            Hoy: {score} de 100. La evolución se dibuja según pasan los días; se guarda una puntuación por día.
          </p>
        ) : (
          <LineChart
            values={history.map((row) => row.score)}
            labels={[formatDate(new Date(history[0].day)), formatDate(new Date(history[history.length - 1].day))]}
            height={140}
            title="Puntuación de entrega por día"
          />
        )}
        <p className="mt-3 text-xs text-ink-faint">
          Puntuación orientativa nuestra, con la configuración del dominio y vuestros rebotes y quejas. Gmail y Outlook no publican la
          que os asignan. El calentamiento sube aquí {formatNumber(RAMP_STEPS[0])} correos el primer día hasta {formatNumber(RAMP_STEPS[RAMP_STEPS.length - 1])}.
        </p>
      </Card>

      <Diagnostics
        checks={checks}
        issues={issues}
        action={
          <Link href={`/calentamiento/${sender.id}?revisar=1`} prefetch={false} className="text-sm text-brand hover:underline">
            Comprobar de nuevo
          </Link>
        }
      />
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-2xl font-medium tabular-nums">{value}</dd>
    </div>
  );
}
