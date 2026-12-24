import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { IconBuilding, IconSearch } from "@/components/icons";
import { NewCompanyForm } from "@/components/company-forms";
import { formatDate, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Empresas" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireUser();

  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};

  const [companies, total] = await Promise.all([
    prisma.company.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { _count: { select: { contacts: true } } },
    }),
    prisma.company.count({ where }),
  ]);

  // El último correo enviado a alguien de cada empresa, en una sola consulta.
  const lastSent = await prisma.contact.groupBy({
    by: ["companyId"],
    where: { companyId: { in: companies.map((company) => company.id) } },
    _max: { lastSentAt: true },
  });
  const lastSentBy = new Map(lastSent.map((row) => [row.companyId, row._max.lastSentAt]));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (target: number) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    if (target > 1) next.set("page", String(target));
    return `/empresas${next.toString() ? `?${next}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Empresas"
        description={`${formatNumber(total)} empresa(s), universidades o clubes ${q ? "que coinciden con la búsqueda" : "con ficha"}.`}
        action={<NewCompanyForm />}
      />

      <div className="space-y-4">
        <Card className="p-3">
          <form action="/empresas" className="relative">
            <IconSearch
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <input
              name="q"
              defaultValue={q}
              placeholder="Buscar por nombre…"
              aria-label="Buscar empresas"
              className="field pl-9"
            />
          </form>
        </Card>

        <Card className="overflow-hidden">
          {companies.length === 0 ? (
            <EmptyState
              icon={<IconBuilding size={28} />}
              title={q ? "Ninguna empresa coincide" : "Todavía no hay empresas"}
              description={
                q
                  ? "Prueba con otro nombre."
                  : "Se crean solas al importar contactos con la columna de empresa, o añádelas a mano."
              }
            />
          ) : (
            <>
              <Table>
                <thead>
                  <tr>
                    <Th>Empresa</Th>
                    <Th>Contactos</Th>
                    <Th>País</Th>
                    <Th>Último envío</Th>
                    <Th>Alta</Th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((company) => (
                    <tr key={company.id} className="transition-colors hover:bg-surface-2">
                      <Td>
                        <Link href={`/empresas/${company.id}`} className="group block min-w-0">
                          <span className="block truncate text-sm font-medium text-ink group-hover:text-brand">
                            {company.name}
                          </span>
                          {company.website ? (
                            <span className="block truncate text-xs text-ink-faint">{company.website}</span>
                          ) : null}
                        </Link>
                      </Td>
                      <Td className="text-sm tabular-nums text-ink-muted">
                        {formatNumber(company._count.contacts)}
                      </Td>
                      <Td className="text-sm text-ink-muted">{company.country ?? "—"}</Td>
                      <Td className="text-xs text-ink-faint">
                        {lastSentBy.get(company.id) ? formatDate(lastSentBy.get(company.id)) : "—"}
                      </Td>
                      <Td className="text-xs text-ink-faint">{formatDate(company.createdAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between px-4 py-3 text-xs text-ink-muted">
                  <span>
                    Página {page} de {totalPages} · {formatNumber(total)} empresas
                  </span>
                  <div className="flex gap-3">
                    {page > 1 ? (
                      <Link href={pageHref(page - 1)} className="text-brand hover:underline">
                        Anterior
                      </Link>
                    ) : null}
                    {page < totalPages ? (
                      <Link href={pageHref(page + 1)} className="text-brand hover:underline">
                        Siguiente
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </Card>
      </div>
    </>
  );
}
