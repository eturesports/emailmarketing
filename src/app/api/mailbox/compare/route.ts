import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { CONTACT_STATUS } from "@/lib/constants";
import { COMPARE_MAX, compareMailboxServices } from "@/lib/mailbox";
import { getConnectedMailboxServices } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const schema = z.object({ listId: z.string().min(1), count: z.number().int().min(1).max(COMPARE_MAX) });

/** Comprueba una muestra al azar de una lista con todos los servicios conectados. Gasta créditos en cada uno. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    await requireApiAdmin();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Elige una lista y cuántas direcciones comparar.");
    if ((await getConnectedMailboxServices()).length < 2) throw new ApiError(409, "Conecta al menos dos servicios en Ajustes para compararlos.");

    const { listId, count } = parsed.data;
    const members = await prisma.$queryRaw<{ id: string; email: string }[]>`
      SELECT c."id", c."email" FROM "ListMembership" m JOIN "Contact" c ON c."id" = m."contactId"
      WHERE m."listId" = ${listId} AND c."status" = ${CONTACT_STATUS.SUBSCRIBED}
      ORDER BY random() LIMIT ${count}`;
    if (members.length === 0) throw new ApiError(400, "Esa lista no tiene contactos suscritos que comprobar.");

    return compareMailboxServices(members.map((member) => ({ email: member.email, contactId: member.id })));
  });
}
