import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { EVENT_LABELS, describeEvent, parseEventType } from "@/lib/mail-log";
import { formatDateTime } from "@/lib/utils";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { LinkTabs, Pager } from "@/components/charts";
import { IconBolt, IconDownload } from "@/components/icons";
import { LiveRefresh } from "@/components/live-refresh";

export const metadata: Metadata = { title: "Eventos" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const TONES: Record<string, "info" | "brand" | "warning" | "danger" | "neutral" | "success"> = {
  OPEN: "info",
  CLICK: "brand",
  UNSUBSCRIBE: "neutral",
  BOUNCE: "warning",
  FAILED: "danger",
  SENT: "success",
};

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ tipo?: string; pagina?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const type = parseEventType(params.tipo);
  const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const where = type ? { type } : {};

  const [total, events] = await Promise.all([
    prisma.event.count({ where }),
    prisma.event.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { contact: { select: { id: true, email: true } }, campaign: { select: { id: true, name: true } } },
    }),
  ]);

  const tabs = [{ key: "todos", label: "Todos", href: "/eventos" }].concat(
    Object.entries(EVENT_LABELS).map(([key, label]) => ({ key, label, href: `/eventos?tipo=${key}` })),
  );

  return (
    <>
      <LiveRefresh />
      <PageHeader
        title="Eventos"
        description="El registro completo, en orden: cada apertura, clic, baja, rebote y error."
        action={
          <LinkButton href={`/api/events/export${type ? `?tipo=${type}` : ""}`} variant="secondary" prefetch={false}>
            <IconDownload size={16} /> Exportar
          </LinkButton>
        }
      />
      <LinkTabs current={type ?? "todos"} tabs={tabs} />

      <Card>
        {events.length === 0 ? (
          <EmptyState icon={<IconBolt size={22} />} title="Todavía no hay eventos" description="Aquí queda anotado todo lo que ocurre con los correos enviados." />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Evento</Th>
                  <Th>Tipo</Th>
                  <Th>Campaña</Th>
                  <Th>Fecha</Th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="hover:bg-surface-2">
                    <Td>
                      {event.contact ? (
                        <Link href={`/contactos/${event.contact.id}`} className="text-ink hover:text-brand">
                          {describeEvent(event, event.contact.email)}
                        </Link>
                      ) : (
                        describeEvent(event, null)
                      )}
                      {event.type !== "CLICK" && event.meta ? <p className="text-xs text-ink-faint">{event.meta.slice(0, 120)}</p> : null}
                    </Td>
                    <Td>
                      <Badge tone={TONES[event.type] ?? "neutral"}>{EVENT_LABELS[event.type] ?? event.type}</Badge>
                    </Td>
                    <Td>
                      {event.campaign ? (
                        <Link href={`/campanas/${event.campaign.id}`} className="text-ink-muted hover:text-brand">
                          {event.campaign.name.slice(0, 32)}
                        </Link>
                      ) : (
                        <span className="text-ink-faint">–</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(event.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/eventos?${new URLSearchParams({ ...(type ? { tipo: type } : {}), pagina: String(target) })}`} />
          </>
        )}
      </Card>
    </>
  );
}
