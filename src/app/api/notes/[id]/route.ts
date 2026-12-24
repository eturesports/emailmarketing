import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { ApiError, isAdmin, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;

    const note = await prisma.note.findUnique({ where: { id } });
    if (!note) throw new ApiError(404, "La nota ya no existe.");
    if (note.authorId !== user.id && !isAdmin(user)) {
      throw new ApiError(403, "Sólo quien la escribió o un administrador puede borrarla.");
    }

    await prisma.note.delete({ where: { id } });
    return { ok: true };
  });
}
