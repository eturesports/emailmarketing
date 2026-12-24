import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;
    // Una campaña sin enviar que la usa se quedaría sin destinatarios, o los perdería a medias.
    const inUse = await prisma.campaign.findFirst({
      where: { views: { some: { viewId: id } }, status: { not: CAMPAIGN_STATUS.SENT } },
      select: { name: true },
    });
    if (inUse) {
      throw new ApiError(409, `La campaña «${inUse.name}» envía a esta vista. Quítala de la campaña antes de borrarla.`);
    }
    await prisma.savedView.deleteMany({ where: { id } });
    return { ok: true };
  });
}
