import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { CONTACT_STATUS, EVENT_TYPE } from "@/lib/constants";
import { countBouncedInLists } from "@/lib/bounces";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { Card, EmptyState, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { Pager } from "@/components/charts";
import { ContactTabs } from "@/components/contact-tabs";
import { RetireButtons } from "@/components/address-remover";

export const metadata: Metadata = { title: "Rebotes" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;

export default async function BouncesPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const user = await requireUser();
  const page = Math.max(1, Number.parseInt((await searchParams).pagina ?? "1", 10) || 1);
  const where = { status: CONTACT_STATUS.BOUNCED };

  const [total, inLists, rows] = await Promise.all([
    prisma.contact.count({ where }),
    countBouncedInLists(),
    prisma.contact.findMany({
      where,
      orderBy: [{ bouncedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        email: true,
        bouncedAt: true,
        updatedAt: true,
        memberships: { select: { list: { select: { name: true } } } },
        events: {
          where: { type: EVENT_TYPE.BOUNCE },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { meta: true, campaign: { select: { id: true, name: true } } },
        },
      },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Contactos"
        description={`${formatNumber(total)} ${total === 1 ? "dirección ha rebotado" : "direcciones han rebotado"}. Ya no reciben ningún envío.`}
        action={
          total > 0 ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <LinkButton href={`/api/contacts/export?status=${CONTACT_STATUS.BOUNCED}`} variant="ghost" prefetch={false}>
                Descargar CSV
              </LinkButton>
              <RetireButtons source={{ source: "bounced" }} contacts={total} inLists={inLists} canDelete={isAdmin(user)} />
            </div>
          ) : undefined
        }
      />
      <ContactTabs current="rebotes" />

      {total > 0 ? (
        <p className="mb-3 text-sm text-ink-muted">
          {inLists === 0
            ? "Ninguno sigue apuntado en una lista."
            : `${formatNumber(inLists)} ${inLists === 1 ? "sigue apuntado" : "siguen apuntados"} en alguna lista.`}{" "}
          Con el CSV puedes borrarlos también de tu hoja de Google, para que no vuelvan en la próxima importación.
        </p>
      ) : null}

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            title="Ningún correo ha rebotado"
            description="Cuando una dirección no exista o rechace el correo, aparecerá aquí y dejará de recibir envíos."
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Dirección</Th>
                  <Th>Motivo</Th>
                  <Th>Campaña</Th>
                  <Th>Listas</Th>
                  <Th>Fecha</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const bounce = row.events[0];
                  return (
                    <tr key={row.id} className="hover:bg-surface-2">
                      <Td>
                        <Link href={`/contactos/${row.id}`} className="font-medium text-ink hover:text-brand">
                          {row.email}
                        </Link>
                      </Td>
                      <Td className="max-w-xs text-ink-muted">{bounce?.meta ?? "El correo ha rebotado."}</Td>
                      <Td>
                        {bounce?.campaign ? (
                          <Link href={`/campanas/${bounce.campaign.id}`} className="hover:text-brand">
                            {bounce.campaign.name}
                          </Link>
                        ) : (
                          <span className="text-ink-faint">–</span>
                        )}
                      </Td>
                      <Td className="text-ink-muted">
                        {row.memberships.length === 0 ? <span className="text-ink-faint">Ninguna</span> : row.memberships.map((entry) => entry.list.name).join(", ")}
                      </Td>
                      <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(row.bouncedAt ?? row.updatedAt)}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => `/rebotes?pagina=${target}`} />
          </>
        )}
      </Card>
    </>
  );
}
