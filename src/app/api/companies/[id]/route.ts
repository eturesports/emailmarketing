import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { companyKey } from "@/lib/company";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  website: z.string().trim().max(200).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
  about: z.string().trim().max(2000).nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) throw new ApiError(404, "La empresa no existe.");

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Los datos de la empresa no son válidos.");

    const { name, website, country, about } = parsed.data;
    const nameKey = companyKey(name);
    const clash = await prisma.company.findUnique({ where: { nameKey } });
    if (clash && clash.id !== id) throw new ApiError(409, "Ya existe otra empresa con ese nombre.");

    // El nombre vive también en cada contacto: cambian a la vez o la próxima
    // sincronización volvería a crear la empresa con el nombre antiguo.
    const [updated] = await prisma.$transaction([
      prisma.company.update({
        where: { id },
        data: { name, nameKey, website: website || null, country: country || null, about: about || null },
      }),
      prisma.contact.updateMany({ where: { companyId: id }, data: { company: name } }),
    ]);
    return { company: updated };
  });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) throw new ApiError(404, "La empresa no existe.");

    // Los contactos se quedan, sin empresa.
    await prisma.$transaction([
      prisma.contact.updateMany({ where: { companyId: id }, data: { company: null, companyId: null } }),
      prisma.company.delete({ where: { id } }),
    ]);
    return { ok: true };
  });
}
