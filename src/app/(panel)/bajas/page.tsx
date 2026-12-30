import type { Metadata } from "next";
import Link from "next/link";
import { isAdmin, requireUser } from "@/lib/auth";
import { CONTACT_STATUS } from "@/lib/constants";
import { listUnsubscribed } from "@/lib/list-membership";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { Badge, Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Pager } from "@/components/charts";
import { ContactTabs } from "@/components/contact-tabs";
import { LiveRefresh } from "@/components/live-refresh";
import { ContactActions } from "@/components/contact-actions";

export const metadata: Metadata = { title: "Bajas" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;

export default async function UnsubscribersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const user = await requireUser();
  const page = Math.max(1, Number.parseInt((await searchParams).pagina ?? "1", 10) || 1);
  const { total, rows } = await listUnsubscribed((page - 1) * PAGE_SIZE, PAGE_SIZE);

  return (
    <>
      <PageHeader
        title="Contactos"
        description={`${formatNumber(total)} ${total === 1 ? "contacto ha" : "contactos han"} pedido no recibir más correos, de una lista o de todas.`}
        action={<ContactActions canDelete={isAdmin(user)} />}
      />
      <LiveRefresh seconds={20} />
      <ContactTabs current="bajas" />

      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nadie se ha dado de baja" description="Quien pulse el enlace de baja de un correo aparecerá aquí y dejará de recibir los de esa lista, o todos si así lo elige." />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Dirección</Th>
                  <Th>Baja de</Th>
                  <Th>Fecha de la baja</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-2">
                    <Td>
                      <Link href={`/contactos/${row.id}`} className="font-medium text-ink hover:text-brand">
                        {row.email}
                      </Link>
                    </Td>
                    <Td>
                      {row.lists.length === 0 ? (
                        <StatusBadge kind="contact" status={CONTACT_STATUS.UNSUBSCRIBED} label="Todos los correos" />
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {row.lists.map((list) => (
                            <Link key={list.id} href={`/listas/${list.id}?q=${encodeURIComponent(row.email)}`}>
                              <Badge tone="warning">Lista {list.name}</Badge>
                            </Link>
                          ))}
                        </span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(row.at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/bajas?pagina=${target}`} />
          </>
        )}
      </Card>
    </>
  );
}
