import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { MailboxServiceError, kickboxBalance } from "@/lib/mailbox";
import { setKickboxApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** `null` quita la clave. */
const schema = z.object({ apiKey: z.string().trim().min(1).max(200).nullable() });

/** La clave de Kickbox. Se prueba antes de guardarla y nunca se devuelve. */
export async function PATCH(request: NextRequest) {
  return handleApi(async () => {
    await requireApiAdmin();
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Escribe la clave de Kickbox.");

    const { apiKey } = parsed.data;
    let balance: number | null = null;
    if (apiKey) {
      try {
        balance = await kickboxBalance(apiKey);
      } catch (error) {
        if (error instanceof MailboxServiceError) throw new ApiError(400, error.message);
        throw error;
      }
    }
    await setKickboxApiKey(apiKey);
    return { configured: apiKey !== null, balance };
  });
}
