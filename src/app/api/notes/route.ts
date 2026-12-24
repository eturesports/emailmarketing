import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    body: z.string().trim().min(1).max(4000),
    contactId: z.string().optional(),
    companyId: z.string().optional(),
  })
  .refine((data) => Boolean(data.contactId) !== Boolean(data.companyId));

export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Escribe la nota antes de guardarla.");

    const { body, contactId, companyId } = parsed.data;
    const target = contactId
      ? await prisma.contact.findUnique({ where: { id: contactId }, select: { id: true } })
      : await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!target) throw new ApiError(404, "Esa ficha ya no existe.");

    const note = await prisma.note.create({ data: { body, contactId, companyId, authorId: user.id } });
    return { note };
  });
}
