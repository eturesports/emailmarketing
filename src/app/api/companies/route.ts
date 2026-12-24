import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { companyKey } from "@/lib/company";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1).max(160),
  website: z.string().trim().max(200).optional(),
  country: z.string().trim().max(80).optional(),
});

export async function POST(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();

    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Escribe el nombre de la empresa.");

    const nameKey = companyKey(parsed.data.name);
    if (await prisma.company.findUnique({ where: { nameKey } })) {
      throw new ApiError(409, "Ya existe una empresa con ese nombre.");
    }

    const company = await prisma.company.create({
      data: {
        name: parsed.data.name,
        nameKey,
        website: parsed.data.website || null,
        country: parsed.data.country || null,
      },
    });
    return { company };
  });
}
