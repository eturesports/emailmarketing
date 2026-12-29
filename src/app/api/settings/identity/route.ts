import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { getMailIdentity, setMailIdentity } from "@/lib/settings";

export const dynamic = "force-dynamic";

const schema = z.object({
  company: z.string().trim().min(2).max(120),
  address: z.string().trim().min(10).max(300),
  /** Frase del pie de cada marca; vacía vuelve a la habitual. */
  reasons: z.object({ ETURE: z.string().trim().max(300), ERST: z.string().trim().max(300) }).partial().optional(),
});

/** Empresa y dirección postal que cierran cada correo. */
export async function PATCH(request: NextRequest) {
  return handleApi(async () => {
    await requireApiAdmin();

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Escribe el nombre de la empresa y la dirección postal completa.");

    await setMailIdentity(parsed.data);
    return getMailIdentity();
  });
}
