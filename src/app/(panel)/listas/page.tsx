import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ContactTabs } from "@/components/contact-tabs";
import { ListsManager } from "@/components/lists-manager";

export const metadata: Metadata = { title: "Listas" };
export const dynamic = "force-dynamic";

export default async function ListsPage() {
  const user = await requireUser();

  const lists = await prisma.contactList.findMany({
    where: { sheetCampaignId: null },
    orderBy: { name: "asc" },
    include: { _count: { select: { memberships: true, campaignLists: true } } },
  });

  return (
    <>
      <PageHeader
        title="Contactos"
        description="Agrupa contactos para segmentar tus campañas: prensa, patrocinadores, comunidad…"
      />
      <ContactTabs current="listas" />

      <ListsManager
        canDeleteContacts={isAdmin(user)}
        lists={lists.map((list) => ({
          id: list.id,
          name: list.name,
          description: list.description,
          publicName: list.publicName,
          color: list.color,
          contactCount: list._count.memberships,
          campaignCount: list._count.campaignLists,
        }))}
      />
    </>
  );
}
