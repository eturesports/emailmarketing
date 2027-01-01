import type { Prisma } from "@prisma/client";
import { OUTSIDE_SCHEDULE, RATE_REACHED } from "@/lib/campaign-core";
import type { Metadata } from "next";
import { CampaignActions } from "@/components/campaign-actions";
import { CampaignSchedule } from "@/components/campaign-schedule";
import { parseSheetSource, sheetFieldKeys } from "@/lib/sheet-source";
import { parseAutopilot } from "@/lib/autopilot";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { viewWhere } from "@/lib/contact-filter";
import { requireUser } from "@/lib/auth";
import { getCapacity } from "@/lib/quota";
import { transportReadiness } from "@/lib/transport";
import { TRANSPORT, TRANSPORT_LIMITS, type Transport } from "@/lib/constants";
import { CampaignEditor } from "@/components/campaign-editor";
import { CampaignReport } from "@/components/campaign-report";
import { PageHeader, StatusBadge } from "@/components/ui";
import { IconChevronLeft } from "@/components/icons";
import {
  CAMPAIGN_STATUS,
  CONTACT_STATUS,
  VERIFICATION,
  CAMPAIGN_STATUS_LABELS,
  EVENT_TYPE,
  RECIPIENT_STATUS,
  type CampaignStatus,
} from "@/lib/constants";
import { CONSENT_FILTER } from "@/lib/consent";
import { parseCustomFields } from "@/lib/merge";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Campaña" };
export const dynamic = "force-dynamic";

/** Estados en los que la campaña todavía se puede editar. */
const EDITABLE = new Set<string>([CAMPAIGN_STATUS.DRAFT, CAMPAIGN_STATUS.SCHEDULED]);

/** Qué destinatarios enseña el informe al pulsar en cada cifra. */
const REPORT_VIEWS: Record<string, Prisma.RecipientWhereInput> = {
  abiertos: { openCount: { gt: 0 } },
  clics: { clickCount: { gt: 0 } },
  bajas: { unsubscribedAt: { not: null } },
  rebotes: { bouncedAt: { not: null } },
  fallos: { status: RECIPIENT_STATUS.FAILED },
};

export default async function CampaignDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ver?: string }> }) {
  const asked = (await searchParams).ver ?? "";
  const view = asked in REPORT_VIEWS ? asked : null;
  const user = await requireUser();
  const { id } = await params;

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { lists: true, views: true, senders: true, steps: { orderBy: { position: "asc" } }, sender: true },
  });
  if (!campaign) notFound();

  const editable = EDITABLE.has(campaign.status);

  const statusLabel = CAMPAIGN_STATUS_LABELS[campaign.status as CampaignStatus] ?? campaign.status;
  const description =
    campaign.status === CAMPAIGN_STATUS.SCHEDULED && campaign.scheduledAt
      ? `Programada para el ${formatDateTime(campaign.scheduledAt)}`
      : campaign.completedAt
        ? `Enviada el ${formatDateTime(campaign.completedAt)}`
        : campaign.subject || "Sin asunto";

  const back = (
    <Link href="/campanas" className="tap mb-4 inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand">
      <IconChevronLeft size={14} />
      Volver a campañas
    </Link>
  );

  const header = (
    <>
      <Link
        href="/campanas"
        className="mb-4 inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand"
      >
        <IconChevronLeft size={14} />
        Volver a campañas
      </Link>

      <PageHeader
        title={campaign.name}
        description={
          campaign.status === CAMPAIGN_STATUS.SCHEDULED && campaign.scheduledAt
            ? `Programada para el ${formatDateTime(campaign.scheduledAt)}`
            : campaign.completedAt
              ? `Enviada el ${formatDateTime(campaign.completedAt)}`
              : (campaign.subject || "Sin asunto")
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={campaign.status}
              kind="campaign"
              label={CAMPAIGN_STATUS_LABELS[campaign.status as CampaignStatus] ?? campaign.status}
            />
            {campaign.status === CAMPAIGN_STATUS.SENDING || campaign.status === CAMPAIGN_STATUS.PAUSED ? (
              <CampaignSchedule
                id={campaign.id}
                autopilot={parseAutopilot(campaign.autopilot)}
                businessHoursOnly={campaign.businessHoursOnly}
                ratePerHour={campaign.sendRatePerHour}
                remaining={Math.max(0, campaign.totalRecipients - campaign.sentCount - campaign.failedCount)}
              />
            ) : null}
            <CampaignActions id={campaign.id} name={campaign.name} afterDelete="/campanas" />
          </div>
        }
      />
    </>
  );

  if (editable) {
    const savedViews = await prisma.savedView.findMany({ orderBy: { createdAt: "asc" } });
    // Cuántos de cada vista recibirían hoy el correo: suscritos, con permiso y con dirección válida.
    const viewCounts = await Promise.all(
      savedViews.map((view) =>
        prisma.contact.count({
          where: {
            AND: [
              viewWhere(view.query),
              { status: CONTACT_STATUS.SUBSCRIBED, verification: { not: VERIFICATION.INVALID }, ...CONSENT_FILTER },
            ],
          },
        }),
      ),
    );

    const [lists, senderAccounts, sampleContacts] = await Promise.all([
      prisma.contactList.findMany({
        // La lista interna de una hoja enlazada no se elige a mano.
        where: { sheetCampaignId: null },
        orderBy: { name: "asc" },
        include: {
          _count: {
            select: {
              memberships: {
                where: {
                  contact: {
                    status: CONTACT_STATUS.SUBSCRIBED,
                    verification: { not: VERIFICATION.INVALID },
                    ...CONSENT_FILTER,
                  },
                },
              },
            },
          },
        },
      }),
      prisma.sender.findMany({ where: { isActive: true }, orderBy: { label: "asc" }, include: { user: true } }),
      // Muestra pequeña sólo para ofrecer los campos personalizados como
      // botones de inserción en el editor.
      prisma.contact.findMany({ select: { customFields: true }, take: 50, orderBy: { updatedAt: "desc" } }),
    ]);

    // Por qué una lista alcanza a menos gente de la que tiene: se cuenta a quién
    // deja fuera cada motivo, para decirlo en «Elegir destinatarios».
    const leftRows = await prisma.$queryRaw<{ listId: string; total: number; noConsent: number; notSubscribed: number; invalid: number }[]>`
      SELECT m."listId",
             COUNT(*)::int AS total,
             (COUNT(*) FILTER (WHERE c."status" = 'SUBSCRIBED' AND (c."consentSource" IS NULL OR c."consentAt" IS NULL)))::int AS "noConsent",
             (COUNT(*) FILTER (WHERE c."status" <> 'SUBSCRIBED'))::int AS "notSubscribed",
             (COUNT(*) FILTER (WHERE c."status" = 'SUBSCRIBED' AND c."verification" = 'INVALID'))::int AS invalid
      FROM "ListMembership" m JOIN "Contact" c ON c."id" = m."contactId"
      GROUP BY m."listId"`;
    const leftOut = new Map(leftRows.map((row) => [row.listId, row]));


    // Capacidad restante de cada cuenta en la ventana móvil de 24 h, para poder
    // mostrar en el editor cuántos correos caben ahora mismo.
    const capacity = await getCapacity(senderAccounts);
    const senders = capacity.map((entry, index) => {
      const readiness = transportReadiness(senderAccounts[index]);
      const transport = entry.sender.transport as Transport;
      return {
        id: entry.sender.id,
        email: entry.sender.fromEmail,
        name: entry.sender.label,
        isResend: transport === TRANSPORT.RESEND,
        quotaKey: entry.quotaKey,
        transportLabel: TRANSPORT_LIMITS[transport]?.label ?? transport,
        used: entry.used,
        limit: entry.limit,
        remaining: readiness.ready ? entry.remaining : 0,
        ready: readiness.ready,
        reason: readiness.reason ?? null,
      };
    });

    // La hoja enlazada: de dónde salen los destinatarios cuando no hay listas.
    const sheetSource = parseSheetSource(campaign.sheetSource);
    const sheetList = sheetSource
      ? await prisma.contactList.findUnique({ where: { sheetCampaignId: id }, select: { id: true } })
      : null;
    const sheetSendable = sheetList
      ? await prisma.listMembership.count({
          where: {
            listId: sheetList.id,
            optedOutAt: null,
            contact: { status: CONTACT_STATUS.SUBSCRIBED, verification: { not: VERIFICATION.INVALID }, ...CONSENT_FILTER },
          },
        })
      : 0;

    const customFieldKeys = [
      ...new Set([
        ...(sheetSource ? sheetFieldKeys(sheetSource.mapping) : []),
        ...sampleContacts.flatMap((contact) => Object.keys(parseCustomFields(contact.customFields))),
      ]),
    ].slice(0, 24);

    return (
      <>
        {back}
        <CampaignEditor
          statusLabel={statusLabel}
          description={campaign.status === CAMPAIGN_STATUS.SCHEDULED ? description : "Borrador: no sale nada hasta que pulses «Enviar correos»."}
          campaign={{
            id: campaign.id,
            name: campaign.name,
            subject: campaign.subject,
            html: campaign.html,
            previewText: campaign.previewText,
            fromName: campaign.fromName,
            replyTo: campaign.replyTo,
            trackOpens: campaign.trackOpens,
            trackClicks: campaign.trackClicks,
            includeUnsubscribe: campaign.includeUnsubscribe,
            includeSignature: campaign.includeSignature,
            businessHoursOnly: campaign.businessHoursOnly,
            autopilot: parseAutopilot(campaign.autopilot),
            sendRatePerHour: campaign.sendRatePerHour,
            status: campaign.status,
            scheduledAt: campaign.scheduledAt?.toISOString() ?? null,
            listIds: campaign.lists.map((entry) => entry.listId).filter((listId) => listId !== sheetList?.id),
            viewIds: campaign.views.map((entry) => entry.viewId),
            senderIds: campaign.senders.map((entry) => entry.senderId),
            totalRecipients: campaign.totalRecipients,
          }}
          lists={lists.map((list) => ({
            id: list.id,
            name: list.name,
            color: list.color,
            contactCount: list._count.memberships,
            left: leftOut.get(list.id) ?? null,
          }))}
          views={savedViews.map((view, index) => ({ id: view.id, name: view.name, contactCount: viewCounts[index] }))}
          senders={senders}
          steps={campaign.steps.map((step) => ({
            id: step.id,
            position: step.position,
            delayHours: step.delayHours,
            condition: step.condition,
            subject: step.subject,
            html: step.html,
            senderId: step.senderId,
            isActive: step.isActive,
          }))}
          customFieldKeys={customFieldKeys}
          sheet={
            sheetSource
              ? {
                  url: sheetSource.url,
                  title: sheetSource.title,
                  tab: sheetSource.tab,
                  people: sheetSource.people,
                  invalid: sheetSource.invalid,
                  sendable: sheetSendable,
                  syncedAt: sheetSource.syncedAt,
                }
              : null
          }
          senderEmail={campaign.sender.fromEmail}
        />
      </>
    );
  }

  const [recipients, viewTotal, pendingCount, clickEvents] = await Promise.all([
    prisma.recipient.findMany({
      where: { campaignId: id, ...(view ? REPORT_VIEWS[view] : {}) },
      include: { contact: { select: { email: true, firstName: true, lastName: true } } },
      orderBy: [{ sentAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      take: view ? 1000 : 200,
    }),
    view ? prisma.recipient.count({ where: { campaignId: id, ...REPORT_VIEWS[view] } }) : Promise.resolve(0),
    prisma.recipient.count({
      where: { campaignId: id, status: { in: [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.SENDING] } },
    }),
    prisma.event.groupBy({
      by: ["url"],
      where: { campaignId: id, type: EVENT_TYPE.CLICK, url: { not: null } },
      _count: { url: true },
      orderBy: { _count: { url: "desc" } },
      take: 8,
    }),
  ]);

  return (
    <>
      {header}
      <CampaignReport
        view={view}
        viewTotal={viewTotal}
        resumeAt={campaign.status === CAMPAIGN_STATUS.PAUSED ? (campaign.resumeAt?.toISOString() ?? null) : null}
        campaign={{
          id: campaign.id,
          name: campaign.name,
          status: campaign.status,
          totalRecipients: campaign.totalRecipients,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          openCount: campaign.openCount,
          clickCount: campaign.clickCount,
          unsubCount: campaign.unsubCount,
          bounceCount: campaign.bounceCount,
          // Esperar a su horario no es un aviso: el horario ya se ve en la campaña.
          lastError: campaign.lastError?.startsWith(OUTSIDE_SCHEDULE) || campaign.lastError?.startsWith(RATE_REACHED) ? null : campaign.lastError,
        }}
        recipients={recipients.map((recipient) => ({
          id: recipient.id,
          email: recipient.contact.email,
          name: [recipient.contact.firstName, recipient.contact.lastName].filter(Boolean).join(" "),
          status: recipient.status,
          sentAt: recipient.sentAt?.toISOString() ?? null,
          openCount: recipient.openCount,
          clickCount: recipient.clickCount,
          error: recipient.error,
        }))}
        topLinks={clickEvents
          .filter((entry) => entry.url)
          .map((entry) => ({ url: entry.url!, clicks: entry._count.url }))}
        pendingCount={pendingCount}
        hasFollowUps={campaign.steps.some((step) => step.isActive)}
      />
    </>
  );
}
