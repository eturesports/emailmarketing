import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/live-refresh";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { ListActions } from "@/components/list-actions";
import { Button, Card, CardHeader, EmptyState, Input, LinkButton, PageHeader } from "@/components/ui";
import { ListMembers } from "@/components/list-members";
import { IconChevronLeft, IconUsers } from "@/components/icons";
import { CONTACT_STATUS, CONTACT_STATUS_LABELS, type ContactStatus } from "@/lib/constants";
import { formatDate, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Detalle de lista" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;

export default async function ListDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);

  const list = await prisma.contactList.findUnique({ where: { id } });
  if (!list) notFound();

  const search = ((await searchParams).q ?? "").trim();
  const memberWhere = {
    listId: id,
    ...(search
      ? {
          contact: {
            OR: [
              { email: { contains: search, mode: "insensitive" as const } },
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              { company: { contains: search, mode: "insensitive" as const } },
            ],
          },
        }
      : {}),
  };

  const [memberships, found, total, subscribed, campaigns] = await Promise.all([
    prisma.listMembership.findMany({
      where: memberWhere,
      include: { contact: true },
      orderBy: { addedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.listMembership.count({ where: memberWhere }),
    prisma.listMembership.count({ where: { listId: id } }),
    prisma.listMembership.count({ where: { listId: id, optedOutAt: null, contact: { status: CONTACT_STATUS.SUBSCRIBED } } }),
    prisma.campaignList.findMany({
      where: { listId: id },
      include: { campaign: { select: { id: true, name: true, status: true, sentCount: true } } },
      take: 10,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(found / PAGE_SIZE));
  const pageHref = (target: number) => `/listas/${list.id}?page=${target}${search ? `&q=${encodeURIComponent(search)}` : ""}`;

  return (
    <>
      <LiveRefresh seconds={20} />
      <Link
        href="/listas"
        className="mb-4 inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand"
      >
        <IconChevronLeft size={14} />
        Volver a listas
      </Link>

      <PageHeader
        title={list.name}
        description={
          list.description ??
          `${formatNumber(total)} contactos, de los que ${formatNumber(subscribed)} pueden recibir campañas.`
        }
        action={
          <>
            <LinkButton href={`/contactos?listId=${list.id}`} variant="secondary">
              Ver en contactos
            </LinkButton>
            <LinkButton href={`/campanas/nueva?listId=${list.id}`}>Enviar campaña</LinkButton>
            <ListActions
              canDeleteContacts={isAdmin(user)}
              afterDelete="/listas"
              list={{ id: list.id, name: list.name, description: list.description, publicName: list.publicName, color: list.color, contactCount: total, campaignCount: campaigns.length }}
            />
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-ink-muted">Contactos</p>
          <p className="mt-1.5 text-xl font-medium tabular-nums">{formatNumber(total)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-ink-muted">Pueden recibir</p>
          <p className="mt-1.5 text-xl font-medium tabular-nums text-success">
            {formatNumber(subscribed)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-ink-muted">Campañas</p>
          <p className="mt-1.5 text-xl font-medium tabular-nums">{campaigns.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-ink-muted">Color</p>
          <div className="mt-2 flex items-center gap-2">
            <span className="size-4 rounded-full" style={{ backgroundColor: list.color }} />
            <code className="font-mono text-xs text-ink-muted">{list.color}</code>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Contactos de la lista"
          description={`${search ? `${formatNumber(found)} con «${search}». ` : ""}Página ${page} de ${totalPages}. Marca uno o varios para quitarlos de la lista.`}
        />
        <form action={`/listas/${list.id}`} className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
          <label htmlFor="list-search" className="sr-only">
            Buscar en la lista
          </label>
          <Input id="list-search" name="q" type="search" defaultValue={search} placeholder="Buscar por nombre, correo o universidad" className="min-w-0 flex-1" />
          <Button type="submit" variant="secondary">
            Buscar
          </Button>
          {search ? (
            <Link href={`/listas/${list.id}`} className="text-sm text-brand hover:underline">
              Ver todos
            </Link>
          ) : null}
        </form>

        {memberships.length === 0 && search ? (
          <p className="px-5 py-8 text-center text-sm text-ink-muted">Nadie en esta lista coincide con «{search}».</p>
        ) : memberships.length === 0 ? (
          <EmptyState
            icon={<IconUsers size={28} />}
            title="La lista está vacía"
            description="Añade contactos desde la pantalla de contactos o importando un CSV directamente a esta lista."
            action={
              <Link href="/importar" className="text-sm text-brand hover:underline">
                Importar contactos →
              </Link>
            }
          />
        ) : (
          <>
            <ListMembers
              listId={list.id}
              listName={list.name}
              members={memberships.map(({ contact, addedAt, optedOutAt }) => ({
                id: contact.id,
                email: contact.email,
                name: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
                company: contact.company,
                status:
                  optedOutAt && contact.status === CONTACT_STATUS.SUBSCRIBED
                    ? { label: "Baja de esta lista", tone: "warning" as const }
                    : {
                        label: CONTACT_STATUS_LABELS[contact.status as ContactStatus] ?? contact.status,
                        tone: contact.status === CONTACT_STATUS.SUBSCRIBED ? ("success" as const) : ("neutral" as const),
                      },
                optedOut: Boolean(optedOutAt) && contact.status === CONTACT_STATUS.SUBSCRIBED,
                since: formatDate(addedAt),
              }))}
            />

            {totalPages > 1 ? (
              <div className="flex items-center justify-end gap-2 px-4 py-3">
                {page > 1 ? (
                  <Link
                    href={pageHref(page - 1)}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-surface-2"
                  >
                    Anterior
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link
                    href={pageHref(page + 1)}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-surface-2"
                  >
                    Siguiente
                  </Link>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </Card>

      {campaigns.length > 0 ? (
        <Card className="mt-4">
          <CardHeader title="Campañas que usan esta lista" />
          <ul className="divide-y divide-line-soft">
            {campaigns.map(({ campaign }) => (
              <li key={campaign.id}>
                <Link
                  href={`/campanas/${campaign.id}`}
                  className="flex items-center justify-between px-5 py-3 text-sm transition-colors hover:bg-surface-2"
                >
                  <span className="truncate">{campaign.name}</span>
                  <span className="shrink-0 text-xs text-ink-faint">
                    {formatNumber(campaign.sentCount)} enviados
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
