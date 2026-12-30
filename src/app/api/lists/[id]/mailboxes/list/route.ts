import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { createListOfExisting } from "@/lib/mailbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ name: z.string().trim().min(1, "Escribe un nombre para la lista.").max(120) });

/** Crea una lista aparte con los contactos cuyo buzón existe. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Datos no válidos.");
    const [list, clash] = await Promise.all([
      prisma.contactList.findUnique({ where: { id }, select: { id: true } }),
      prisma.contactList.findUnique({ where: { name: parsed.data.name }, select: { id: true } }),
    ]);
    if (!list) throw new ApiError(404, "La lista no existe.");
    if (clash) throw new ApiError(409, "Ya existe otra lista con ese nombre.");
    const created = await createListOfExisting(id, parsed.data.name);
    if (created.count === 0) throw new ApiError(400, "No queda nadie: los que existen ya han recibido una campaña en los últimos 30 días.");
    return created;
  });
}
