import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { Badge, Card, CardHeader, PageHeader, StatCard } from "@/components/ui";
import { IconChevronLeft } from "@/components/icons";
import { CompanyEditor } from "@/components/company-forms";
import { NotesPanel } from "@/components/notes-panel";
import { CONTACT_STATUS, CONTACT_STATUS_LABELS, EVENT_TYPE, type ContactStatus } from "@/lib/constants";
import { formatDate, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Ficha de empresa" };
export const dynamic = "force-dynamic";

const SHOWN = 25;

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const [company, contacts, total, subscribed, activity] = await Promise.all([
    prisma.company.findUnique({
      where: { id },
      include: { notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true, email: true } } } } },
    }),
    prisma.contact.findMany({
      where: { companyId: id },
      orderBy: [{ lastName: "asc" }, { email: "asc" }],
      take: SHOWN,
      select: { id: true, email: true, firstName: true, lastName: true, jobTitle: true, status: true, lastSentAt: true },
    }),
    prisma.contact.count({ where: { companyId: id } }),
    prisma.contact.count({ where: { companyId: id, status: CONTACT_STATUS.SUBSCRIBED } }),
    prisma.event.groupBy({
      by: ["type"],
      where: { contact: { companyId: id }, type: { in: [EVENT_TYPE.SENT, EVENT_TYPE.OPEN, EVENT_TYPE.CLICK] } },
      _count: { _all: true },
    }),
  ]);

  if (!company) notFound();

  const count = (type: string) => activity.find((row) => row.type === type)?._count._all ?? 0;

  return (
    <>
      <Link href="/empresas" className="mb-4 inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand">
        <IconChevronLeft size={14} />
        Volver a empresas
      </Link>

      <PageHeader title={company.name} description={company.website ?? "Empresa, universidad o club"} />

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Contactos" value={formatNumber(total)} sub={`${formatNumber(subscribed)} suscritos`} />
          <StatCard label="Correos enviados" value={formatNumber(count(EVENT_TYPE.SENT))} />
          <StatCard label="Aperturas" value={formatNumber(count(EVENT_TYPE.OPEN))} tone="success" />
          <StatCard label="Clics" value={formatNumber(count(EVENT_TYPE.CLICK))} tone="brand" />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <CompanyEditor
            company={{
              id: company.id,
              name: company.name,
              website: company.website,
              country: company.country,
              about: company.about,
            }}
            contactCount={total}
          />
          <NotesPanel
            target={{ companyId: company.id }}
            canDeleteAny={isAdmin(user)}
            notes={company.notes.map((note) => ({
              id: note.id,
              body: note.body,
              author: note.author?.name ?? note.author?.email ?? null,
              createdAt: note.createdAt.toISOString(),
              mine: note.authorId === user.id,
            }))}
          />
        </div>

        <Card>
          <CardHeader
            title="Personas"
            description="Los contactos de esta empresa."
            action={
              total > 0 ? (
                <Link href={`/contactos?companyId=${company.id}`} className="text-xs text-brand hover:underline">
                  Ver los {formatNumber(total)} en Contactos
                </Link>
              ) : null
            }
          />
          {contacts.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-faint">
              Todavía no hay contactos. Escribe el nombre de esta empresa en la ficha de un contacto para enlazarlo.
            </p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {contacts.map((contact) => {
                const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
                return (
                  <li key={contact.id} className="flex items-center justify-between gap-4 px-5 py-3">
                    <Link href={`/contactos/${contact.id}`} className="group min-w-0">
                      <span className="block truncate text-sm font-medium text-ink group-hover:text-brand">
                        {name || contact.email}
                      </span>
                      <span className="block truncate text-xs text-ink-faint">
                        {[contact.jobTitle, name ? contact.email : null].filter(Boolean).join(" · ")}
                      </span>
                    </Link>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-xs text-ink-faint">
                        {contact.lastSentAt ? `Último envío ${formatDate(contact.lastSentAt)}` : "Sin envíos"}
                      </span>
                      <Badge tone={contact.status === CONTACT_STATUS.SUBSCRIBED ? "success" : "neutral"}>
                        {CONTACT_STATUS_LABELS[contact.status as ContactStatus] ?? contact.status}
                      </Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
