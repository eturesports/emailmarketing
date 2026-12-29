import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { duplicateCampaign } from "@/lib/campaign-duplicate";

export const dynamic = "force-dynamic";

const schema = z.object({ ids: z.array(z.string().min(1)).min(1).max(50) });

/** Duplica una o varias campañas. Las copias nacen como borradores. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Elige al menos una campaña.");

    const campaigns: { id: string; name: string }[] = [];
    // De una en una, para que dos copias de la misma no cojan el mismo nombre.
    for (const id of [...new Set(parsed.data.ids)]) {
      const copy = await duplicateCampaign(id, user.id);
      if (copy) campaigns.push(copy);
    }
    if (campaigns.length === 0) throw new ApiError(404, "No se ha encontrado la campaña.");
    return { campaigns };
  });
}
