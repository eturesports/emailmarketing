import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Tools } from "@/components/tools";

export const metadata: Metadata = { title: "Herramientas" };

export default async function ToolsPage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Herramientas" description="Comprobaciones rápidas para antes de enviar. No gastan envíos ni guardan nada." />
      <Tools />
    </>
  );
}
