import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { RECIPIENT_STATUS_LABELS, type RecipientStatus } from "@/lib/constants";
import { EMAIL_FILTERS, emailWhere, parseEmailFilter } from "@/lib/mail-log";
import { formatDateTime, truncate } from "@/lib/utils";
import { Badge, Card, EmptyState, Input, LinkButton, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { LinkTabs, Pager } from "@/components/charts";
import { IconDownload, IconInbox } from "@/components/icons";

export const metadata: Metadata = { title: "Correos enviados" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export default async function EmailsPage({ searchParams }: { searchParams: Promise<{ ver?: string; q?: string; pagina?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const filter = parseEmailFilter(params.ver);
  const q = params.q?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const where = emailWhere(filter, q);
  const query = (extra: Record<string, string>) => new URLSearchParams({ ver: filter, ...(q ? { q } : {}), ...extra }).toString();

  const [total, rows] = await Promise.all([
    prisma.recipient.count({ where }),
    prisma.recipient.findMany({
      where,
      orderBy: [{ sentAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        contact: { select: { id: true, email: true } },
        campaign: { select: { id: true, name: true } },
        step: { select: { position: true } },
      },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Correos enviados"
        description="Cada correo, uno por uno: a quién fue, en qué estado está y qué pasó con él."
        action={
          <LinkButton href={`/api/emails/export?${query({})}`} variant="secondary" prefetch={false}>
            <IconDownload size={16} /> Exportar
          </LinkButton>
        }
      />
      <LinkTabs
        current={filter}
        tabs={EMAIL_FILTERS.map((entry) => ({ key: entry.key, label: entry.label, href: `/correos?${new URLSearchParams({ ver: entry.key, ...(q ? { q } : {}) })}` }))}
      />

      <form action="/correos" className="mb-4 flex max-w-md gap-2">
        <input type="hidden" name="ver" value={filter} />
        <Input name="q" defaultValue={q} placeholder="Buscar por dirección" aria-label="Buscar por dirección" />
      </form>

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<IconInbox size={22} />}
            title={q || filter !== "todos" ? "Ningún correo coincide" : "Todavía no se ha enviado ningún correo"}
            description={q || filter !== "todos" ? "Prueba con otro filtro o borra la búsqueda." : "Cuando lances una campaña, cada correo aparecerá aquí."}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Destinatario</Th>
                  <Th>Campaña</Th>
                  <Th>Estado</Th>
                  <Th>Qué pasó</Th>
                  <Th>Enviado</Th>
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
                      <Link href={`/campanas/${row.campaign.id}`} className="text-ink-muted hover:text-brand">
                        {truncate(row.campaign.name, 32)}
                      </Link>
                      {row.step ? <span className="ml-1.5 text-xs text-ink-faint">seguimiento {row.step.position}</span> : null}
                    </Td>
                    <Td>
                      <StatusBadge kind="recipient" status={row.status} label={RECIPIENT_STATUS_LABELS[row.status as RecipientStatus] ?? row.status} />
                    </Td>
                    <Td>
                      <span className="flex flex-wrap gap-1.5">
                        {row.openCount > 0 ? <Badge tone="info">{row.openCount === 1 ? "1 apertura" : `${row.openCount} aperturas`}</Badge> : null}
                        {row.clickCount > 0 ? <Badge tone="brand">{row.clickCount === 1 ? "1 clic" : `${row.clickCount} clics`}</Badge> : null}
                        {row.bouncedAt ? <Badge tone="warning">Rebotado</Badge> : null}
                        {row.complainedAt ? <Badge tone="danger">Queja</Badge> : null}
                        {row.unsubscribedAt ? <Badge tone="neutral">Baja</Badge> : null}
                        {row.error ? <span className="text-xs text-danger" title={row.error}>{truncate(row.error, 40)}</span> : null}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">{row.sentAt ? formatDateTime(row.sentAt) : "Sin enviar"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/correos?${query({ pagina: String(target) })}`} />
          </>
        )}
      </Card>
    </>
  );
}
