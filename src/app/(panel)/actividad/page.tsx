import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ACTIVITY_TABS, activityWhere, parseActivityTab } from "@/lib/mail-log";
import { formatRelative, truncate } from "@/lib/utils";
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { LinkTabs, Pager } from "@/components/charts";
import { IconActivity } from "@/components/icons";
import { LiveRefresh } from "@/components/live-refresh";

export const metadata: Metadata = { title: "Actividad" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ ver?: string; pagina?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const tab = parseActivityTab(params.ver);
  const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const where = activityWhere(tab);

  const [total, rows] = await Promise.all([
    prisma.recipient.count({ where }),
    prisma.recipient.findMany({
      where,
      // La última apertura es lo más reciente que se sabe de casi todos; quien sólo
      // se dio de baja va detrás, por su fecha de envío.
      orderBy: [
        tab === "bajas" ? { unsubscribedAt: "desc" } : { lastOpenedAt: { sort: "desc", nulls: "last" } },
        { sentAt: "desc" },
      ],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        contact: { select: { id: true, email: true } },
        campaign: { select: { id: true, name: true, subject: true } },
        step: { select: { subject: true } },
      },
    }),
  ]);

  return (
    <>
      <LiveRefresh />
      <PageHeader title="Actividad" description="Quién ha abierto, pulsado o se ha dado de baja, empezando por lo más reciente." />
      <LinkTabs current={tab} tabs={ACTIVITY_TABS.map((entry) => ({ key: entry.key, label: entry.label, href: `/actividad?ver=${entry.key}` }))} />

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<IconActivity size={22} />}
            title="Todavía no hay actividad"
            description="En cuanto alguien abra un correo o pulse un enlace, aparecerá aquí."
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Destinatario</Th>
                  <Th>Correo</Th>
                  <Th>Qué ha hecho</Th>
                  <Th>{tab === "bajas" ? "Baja" : "Última apertura"}</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-2">
                    <Td>
                      <Link href={`/contactos/${row.contact.id}`} className="font-medium text-ink hover:text-brand">
                        {truncate(row.contact.email, 36)}
                      </Link>
                    </Td>
                    <Td>
                      <Link href={`/campanas/${row.campaign.id}`} className="text-ink-muted hover:text-brand" title={row.campaign.name}>
                        {truncate(row.step?.subject || row.campaign.subject || row.campaign.name, 44)}
                      </Link>
                    </Td>
                    <Td>
                      <span className="flex flex-wrap gap-1.5">
                        {row.openCount > 0 ? <Badge tone="info">{row.openCount === 1 ? "1 apertura" : `${row.openCount} aperturas`}</Badge> : null}
                        {row.clickCount > 0 ? <Badge tone="brand">{row.clickCount === 1 ? "1 clic" : `${row.clickCount} clics`}</Badge> : null}
                        {row.unsubscribedAt ? <Badge tone="warning">Baja</Badge> : null}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">
                      {formatRelative(tab === "bajas" ? row.unsubscribedAt : (row.lastOpenedAt ?? row.firstClickedAt ?? row.unsubscribedAt))}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/actividad?ver=${tab}&pagina=${target}`} />
          </>
        )}
      </Card>
    </>
  );
}
