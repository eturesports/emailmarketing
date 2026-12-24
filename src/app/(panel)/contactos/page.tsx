import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ContactsTable, NewContactForm } from "@/components/contacts-table";
import { contactWhere } from "@/lib/contact-filter";
import { hasConsent } from "@/lib/consent";
import { formatNumber } from "@/lib/utils";
import { parseColumns } from "@/lib/contact-view";

export const metadata: Metadata = { title: "Contactos" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; listId?: string; verification?: string; consent?: string; companyId?: string; cols?: string; page?: string }>;
}) {
  await requireUser();

  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const status = params.status ?? "";
  const listId = params.listId ?? "";
  const verification = params.verification ?? "";
  const consent = params.consent ?? "";
  const companyId = params.companyId ?? "";
  const columns = parseColumns(params.cols);
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const where = contactWhere({ q, status, listId, verification, consent, companyId });

  const [contacts, total, lists, views, company] = await Promise.all([
    prisma.contact.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { memberships: { include: { list: { select: { id: true, name: true, color: true } } } } },
    }),
    prisma.contact.count({ where }),
    prisma.contactList.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.savedView.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, query: true } }),
    companyId ? prisma.company.findUnique({ where: { id: companyId }, select: { id: true, name: true } }) : null,
  ]);

  return (
    <>
      <PageHeader
        title="Contactos"
        description={`${formatNumber(total)} contacto(s) ${q || status || listId || verification || consent || companyId ? "que coinciden con el filtro" : "en la base de datos"}.`}
        action={<NewContactForm lists={lists} />}
      />

      <ContactsTable
        contacts={contacts.map((contact) => ({
          id: contact.id,
          email: contact.email,
          firstName: contact.firstName,
          lastName: contact.lastName,
          company: contact.company,
          companyId: contact.companyId,
          jobTitle: contact.jobTitle,
          phone: contact.phone,
          country: contact.country,
          consentSource: contact.consentSource,
          lastSentAt: contact.lastSentAt?.toISOString() ?? null,
          status: contact.status,
          hasConsent: hasConsent(contact),
          verification: contact.verification,
          verificationReason: contact.verificationReason,
          createdAt: contact.createdAt.toISOString(),
          lists: contact.memberships.map((membership) => membership.list),
        }))}
        lists={lists}
        filters={{ q, status, listId, verification, consent, companyId }}
        columns={columns}
        views={views}
        company={company}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
      />
    </>
  );
}
