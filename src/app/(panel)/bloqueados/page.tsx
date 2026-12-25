import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { CONTACT_STATUS_LABELS, type ContactStatus } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { Card, CardHeader, EmptyState, Input, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Pager } from "@/components/charts";
import { ContactTabs } from "@/components/contact-tabs";
import { BlockForm } from "@/components/block-form";

export const metadata: Metadata = { title: "Bloqueados" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;

export default async function BlockedPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string }> }) {
  await requireUser();
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const where = q ? { email: { contains: q, mode: "insensitive" as const } } : {};

  const [total, rows] = await Promise.all([
    prisma.suppression.count({ where }),
    prisma.suppression.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);

  return (
    <>
      <PageHeader
        title="Bloqueados"
        description="Direcciones que no reciben nada, pase lo que pase: bajas, rebotes, quejas y las que añadas a mano."
      />
      <ContactTabs current="bloqueados" />

      <Card>
        <BlockForm />
      </Card>

      <Card className="mt-4">
        <CardHeader
          title={`${formatNumber(total)} ${total === 1 ? "dirección" : "direcciones"}`}
          description="Se recuerdan aunque el contacto se borre, para que una importación posterior no lo vuelva a suscribir."
          action={
            <form action="/bloqueados">
              <Input name="q" defaultValue={q} placeholder="Buscar" aria-label="Buscar dirección bloqueada" className="w-56" />
            </form>
          }
        />
        {rows.length === 0 ? (
          <EmptyState title={q ? "Ninguna dirección coincide" : "No hay ninguna dirección bloqueada"} description={q ? "Prueba con otra búsqueda." : "Las bajas y los rebotes aparecerán aquí solos."} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Dirección</Th>
                  <Th>Motivo</Th>
                  <Th>Desde</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.email} className="hover:bg-surface-2">
                    <Td className="font-medium">{row.email}</Td>
                    <Td>
                      <StatusBadge kind="contact" status={row.status} label={CONTACT_STATUS_LABELS[row.status as ContactStatus] ?? row.status} />
                    </Td>
                    <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(row.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/bloqueados?${new URLSearchParams({ ...(q ? { q } : {}), pagina: String(target) })}`} />
          </>
        )}
      </Card>
    </>
  );
}
