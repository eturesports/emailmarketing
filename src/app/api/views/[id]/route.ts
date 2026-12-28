import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

const renameSchema = z.object({ name: z.string().trim().min(1).max(60) });

/** Cambia el nombre de la vista; sus filtros no se tocan. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;
    const parsed = renameSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError(400, "Escribe un nombre.");
    const updated = await prisma.savedView.updateMany({ where: { id }, data: { name: parsed.data.name } });
    if (updated.count === 0) throw new ApiError(404, "La vista no existe.");
    return { ok: true };
  });
}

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
