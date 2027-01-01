import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/live-refresh";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { ListActions } from "@/components/list-actions";
import { Button, Card, CardHeader, EmptyState, Input, LinkButton, PageHeader } from "@/components/ui";
import { AddToList } from "@/components/add-to-list";
import { ListMembers } from "@/components/list-members";
import { IconChevronLeft, IconUsers } from "@/components/icons";
import { MailboxCheck } from "@/components/mailbox-check";
import { RetireButtons } from "@/components/address-remover";
import { CONTACT_STATUS, MAILBOX_LABELS, MAILBOX_SERVICE_LABELS, MAIN_MAILBOX_SERVICE, mailboxBadge } from "@/lib/constants";
import { listMailboxSummary, mailboxMemberWhere } from "@/lib/mailbox";
import { getMailboxService } from "@/lib/settings";
import { LIST_OPTED_OUT, LIST_STATES, listMemberWhere, listStateOf } from "@/lib/list-membership";
import { formatDate, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Detalle de lista" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;

const STATE_TONES: Record<string, "success" | "warning"> = { [CONTACT_STATUS.SUBSCRIBED]: "success", [LIST_OPTED_OUT]: "warning" };

export default async function ListDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; q?: string; estado?: string; buzon?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);

  const list = await prisma.contactList.findUnique({ where: { id } });
  if (!list) notFound();

  const search = ((await searchParams).q ?? "").trim();
  const wanted = (await searchParams).estado ?? "";
  const state = LIST_STATES.some((entry) => entry.key === wanted) ? wanted : "";
  const wantedMailbox = (await searchParams).buzon ?? "";
  const mailbox = wantedMailbox in MAILBOX_LABELS ? (wantedMailbox as keyof typeof MAILBOX_LABELS) : "";
  const memberWhere = { AND: [listMemberWhere(id, search, state), ...(mailbox ? [mailboxMemberWhere(id, mailbox)] : [])] };

  const [mailboxes, mailboxAccess, latest] = await Promise.all([
    listMailboxSummary(id),
    getMailboxService(),
    prisma.contact.aggregate({ where: { memberships: { some: { listId: id } }, mailboxResult: { not: null } }, _max: { mailboxCheckedAt: true } }),
  ]);
  const lastChecked = latest._max.mailboxCheckedAt;
  const [memberships, found, total, subscribed, campaigns, stateCounts] = await Promise.all([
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
    // Cuántos hay en cada estado con la búsqueda actual, para los botones del filtro.
    Promise.all(LIST_STATES.map((entry) => prisma.listMembership.count({ where: listMemberWhere(id, search, entry.key) }))),
  ]);

  const totalPages = Math.max(1, Math.ceil(found / PAGE_SIZE));
  const hrefFor = (target: { page?: number; q?: string; estado?: string; buzon?: string }) => {
    const query = new URLSearchParams();
    if (target.q) query.set("q", target.q);
    if (target.estado) query.set("estado", target.estado);
    if (target.buzon) query.set("buzon", target.buzon);
    if (target.page && target.page > 1) query.set("page", String(target.page));
    return `/listas/${list.id}${query.size > 0 ? `?${query}` : ""}`;
  };
  const pageHref = (target: number) => hrefFor({ page: target, q: search, estado: state, buzon: mailbox });
  const stateLabel = LIST_STATES.find((entry) => entry.key === state)?.label;
  const states = [
    { key: "", label: "Todos", count: stateCounts.reduce((sum, count) => sum + count, 0) },
    ...LIST_STATES.map((entry, index) => ({ ...entry, count: stateCounts[index] })).filter((entry) => entry.count > 0 || entry.key === state),
  ];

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
            <LinkButton href={`/importar?lista=${list.id}`} variant="secondary">
              Importar a esta lista
            </LinkButton>
            <LinkButton href={`/contactos?listId=${list.id}`} variant="secondary">
              Ver en contactos
            </LinkButton>
            <LinkButton href={`/listas/${list.id}/separar`} variant="secondary">
              Separar por correo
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

      <AddToList listId={list.id} />

      {mailboxes.missing > 0 ? (
        <Card className="mb-4 space-y-3 border-danger-soft p-4">
          <p className="text-sm">
            <span className="font-medium">
              {mailboxes.missing === 1 ? "Un buzón de esta lista no existe" : `${formatNumber(mailboxes.missing)} buzones de esta lista no existen`}, según la comprobación.
            </span>{" "}
            <span className="text-ink-muted">
              Ya no se les envía. Puedes quitarlos de la lista (siguen en Contactos) o eliminarlos del todo: su dirección queda en Bloqueados.
            </span>
          </p>
          <RetireButtons
            source={{ source: "missing", listId: list.id }}
            scope="list"
            contacts={mailboxes.missing}
            inLists={mailboxes.missing}
            canDelete={isAdmin(user)}
          />
        </Card>
      ) : null}

      {total > 0 ? (
        <MailboxCheck
          listId={list.id}
          listName={list.name}
          connected={mailboxAccess !== null}
          service={MAILBOX_SERVICE_LABELS[mailboxAccess?.service ?? MAIN_MAILBOX_SERVICE]}
          summary={mailboxes}
          lastChecked={lastChecked ? formatDate(lastChecked) : null}
          current={mailbox}
          hrefs={{
            EXISTS: hrefFor({ buzon: "EXISTS" }),
            MISSING: hrefFor({ buzon: "MISSING" }),
            DOUBTFUL: hrefFor({ buzon: "DOUBTFUL" }),
            UNCHECKED: hrefFor({ buzon: "UNCHECKED" }),
          }}
        />
      ) : null}

      <Card>
        <CardHeader
          title="Contactos de la lista"
          description={`${mailbox ? `Buzones: ${MAILBOX_LABELS[mailbox].toLowerCase()} (${formatNumber(found)}). ` : ""}${search ? `${formatNumber(found)} con «${search}». ` : ""}Página ${page} de ${totalPages}. Marca uno o varios para quitarlos de la lista o eliminarlos como contactos.`}
        />
        <form action={`/listas/${list.id}`} className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
          <label htmlFor="list-search" className="sr-only">
            Buscar en la lista
          </label>
          {state ? <input type="hidden" name="estado" value={state} /> : null}
          {mailbox ? <input type="hidden" name="buzon" value={mailbox} /> : null}
          <Input id="list-search" name="q" type="search" defaultValue={search} placeholder="Buscar por nombre, correo o universidad" className="min-w-0 flex-1" />
          <Button type="submit" variant="secondary">
            Buscar
          </Button>
          {search ? (
            <Link href={hrefFor({ estado: state, buzon: mailbox })} className="text-sm text-brand hover:underline">
              Quitar búsqueda
            </Link>
          ) : null}
        </form>
        {total > 0 ? (
          <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-2 border-b border-line-soft px-4 py-3">
            {states.map((entry) => (
              <Link
                key={entry.key}
                href={hrefFor({ q: search, estado: entry.key })}
                aria-current={entry.key === state ? "true" : undefined}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  entry.key === state ? "border-brand bg-brand-tint font-medium text-brand" : "border-line text-ink-muted hover:bg-surface-2"
                }`}
              >
                {entry.label} <span className="tabular-nums">{formatNumber(entry.count)}</span>
              </Link>
            ))}
          </nav>
        ) : null}

        {memberships.length === 0 && total > 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-muted">
            Nadie en esta lista{mailbox ? ` está en «${MAILBOX_LABELS[mailbox]}»${search || stateLabel ? " y" : ""}` : ""}{search ? ` coincide con «${search}»` : ""}{stateLabel ? ` ${search ? "y está" : "está"} como «${stateLabel}»` : ""}.
          </p>
        ) : memberships.length === 0 ? (
          <EmptyState
            icon={<IconUsers size={28} />}
            title="La lista está vacía"
            description="Búscalos arriba para añadirlos, o importa un CSV directamente a esta lista."
            action={
              <Link href="/importar" className="text-sm text-brand hover:underline">
                Importar contactos →
              </Link>
            }
          />
        ) : (
          <>
            <ListMembers
              // Al cambiar de filtro o página se vacía la selección: nada marcado queda oculto.
              key={`${state}|${mailbox}|${search}|${page}`}
              listId={list.id}
              listName={list.name}
              members={memberships.map(({ contact, addedAt, optedOutAt }) => ({
                id: contact.id,
                email: contact.email,
                name: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
                company: contact.company,
                status: {
                  label: LIST_STATES.find((entry) => entry.key === listStateOf(contact.status, optedOutAt))?.label ?? contact.status,
                  tone: STATE_TONES[listStateOf(contact.status, optedOutAt)] ?? ("neutral" as const),
                },
                optedOut: listStateOf(contact.status, optedOutAt) === LIST_OPTED_OUT,
                mailbox: mailboxBadge(contact.mailboxResult, contact.mailboxService),
                mailboxDate: contact.mailboxResult && contact.mailboxCheckedAt ? formatDate(contact.mailboxCheckedAt) : null,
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
