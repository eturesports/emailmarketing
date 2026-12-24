import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { cleanViewQuery } from "@/lib/contact-view";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(60), query: z.string().max(600) });

export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Ponle un nombre a la vista.");

    const view = await prisma.savedView.create({
      data: { name: parsed.data.name, query: cleanViewQuery(parsed.data.query), createdById: user.id },
    });
    return { view };
  });
}
