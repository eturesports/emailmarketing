import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { setTrackingMode } from "@/lib/settings";

export const dynamic = "force-dynamic";

const schema = z.object({ mode: z.enum(["all", "flexible", "strict"]) });

/** Cambia qué aperturas y clics cuentan a partir de ahora. Lo ya registrado no se toca. */
export async function PATCH(request: NextRequest) {
  return handleApi(async () => {
    await requireApiAdmin();
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError(400, "Elige una de las tres opciones.");
    await setTrackingMode(parsed.data.mode);
    return { mode: parsed.data.mode };
  });
}
