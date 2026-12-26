import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { NewCampaignStart } from "@/components/new-campaign-start";

export const metadata: Metadata = { title: "Nueva campaña" };
export const dynamic = "force-dynamic";

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ listId?: string; templateId?: string }>;
}) {
  await requireUser();
  const params = await searchParams;

  return (
    <>
      <PageHeader title="Nueva campaña" />
      <NewCampaignStart listId={params.listId} templateId={params.templateId} />
    </>
  );
}
