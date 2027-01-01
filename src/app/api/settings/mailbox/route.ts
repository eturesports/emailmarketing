import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { MAILBOX_SERVICES, MAILBOX_SERVICE_LABELS } from "@/lib/constants";
import { MailboxServiceError, mailboxBalance } from "@/lib/mailbox";
import { getMailboxKey, getMailboxService, setMailboxKey, setMailboxService } from "@/lib/settings";

export const dynamic = "force-dynamic";

const schema = z.object({
  service: z.enum(MAILBOX_SERVICES),
  /** La clave nueva; `null` la quita. Sin este campo no se toca. */
  apiKey: z.string().trim().min(1).max(200).nullable().optional(),
  /** Pasar a comprobar los buzones con este servicio. */
  use: z.boolean().optional(),
});

/** Las claves de los servicios que comprueban buzones y cuál se usa. Se prueban antes de guardarlas y nunca se devuelven. */
export async function PATCH(request: NextRequest) {
  return handleApi(async () => {
    await requireApiAdmin();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Escribe la clave del servicio.");
    const { service, apiKey, use } = parsed.data;
    const label = MAILBOX_SERVICE_LABELS[service];

    let balance: number | null = null;
    if (apiKey) {
      try {
        balance = await mailboxBalance({ service, apiKey });
      } catch (error) {
        if (error instanceof MailboxServiceError) throw new ApiError(400, error.message);
        throw error;
      }
    }
    if (apiKey !== undefined) await setMailboxKey(service, apiKey);
    if (use) {
      if (!(await getMailboxKey(service))) throw new ApiError(409, `Conecta ${label} antes de usarlo.`);
      await setMailboxService(service);
    }
    return { configured: (await getMailboxKey(service)) !== null, balance, inUse: (await getMailboxService())?.service ?? null };
  });
}
