import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { CONTACT_STATUS } from "@/lib/constants";
import { dedupeEmails } from "@/lib/email-tools";

export const dynamic = "force-dynamic";

const schema = z.object({ emails: z.string().min(3).max(200_000) });

/**
 * Bloquea direcciones a mano: no recibirán nada aunque se importen después.
 *
 * Sólo se puede añadir. Quitar de aquí a quien pidió la baja o se quejó sería
 * volver a escribirle contra su voluntad.
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError(400, "Escribe al menos una dirección.");

    const { unique, invalid } = dedupeEmails(parsed.data.emails);
    if (unique.length === 0) throw new ApiError(400, "Ninguna de las direcciones es válida.");

    const known = new Set(
      (await prisma.suppression.findMany({ where: { email: { in: unique } }, select: { email: true } })).map((row) => row.email),
    );
    const fresh = unique.filter((email) => !known.has(email));

    await prisma.$transaction([
      prisma.suppression.createMany({ data: fresh.map((email) => ({ email, status: CONTACT_STATUS.UNSUBSCRIBED })), skipDuplicates: true }),
      prisma.contact.updateMany({
        where: { email: { in: unique }, status: CONTACT_STATUS.SUBSCRIBED },
        data: { status: CONTACT_STATUS.UNSUBSCRIBED, unsubscribedAt: new Date() },
      }),
    ]);

    return { added: fresh.length, already: unique.length - fresh.length, invalid: invalid.length };
  });
}
