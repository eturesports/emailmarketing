import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;
    await prisma.savedView.deleteMany({ where: { id } });
    return { ok: true };
  });
}
