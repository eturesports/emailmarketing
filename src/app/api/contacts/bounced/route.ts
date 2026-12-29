import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { removeBouncedFromLists } from "@/lib/bounces";

export const dynamic = "force-dynamic";

const schema = z.object({ listId: z.string().optional() });

/** Quita de las listas (de todas, o de una) a los contactos rebotados. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError(400, "Petición no válida.");
    return { removed: await removeBouncedFromLists(parsed.data.listId) };
  });
}
