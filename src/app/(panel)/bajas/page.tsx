import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { CONTACT_STATUS, CONTACT_STATUS_LABELS } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Pager } from "@/components/charts";
import { ContactTabs } from "@/components/contact-tabs";
import { ContactActions } from "@/components/contact-actions";

export const metadata: Metadata = { title: "Bajas" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;

export default async function UnsubscribersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const user = await requireUser();
  const page = Math.max(1, Number.parseInt((await searchParams).pagina ?? "1", 10) || 1);
  const where = { status: CONTACT_STATUS.UNSUBSCRIBED };

  const [total, rows] = await Promise.all([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      orderBy: { unsubscribedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, email: true, status: true, unsubscribedAt: true, updatedAt: true },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Contactos"
        description={`${formatNumber(total)} ${total === 1 ? "contacto ha" : "contactos han"} pedido no recibir más correos.`}
        action={<ContactActions canDelete={isAdmin(user)} />}
      />
      <ContactTabs current="bajas" />

      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nadie se ha dado de baja" description="Quien pulse el enlace de baja de un correo aparecerá aquí y dejará de recibir envíos." />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Dirección</Th>
                  <Th>Estado</Th>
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
                      <StatusBadge kind="contact" status={row.status} label={CONTACT_STATUS_LABELS.UNSUBSCRIBED} />
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(row.unsubscribedAt ?? row.updatedAt)}</Td>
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
