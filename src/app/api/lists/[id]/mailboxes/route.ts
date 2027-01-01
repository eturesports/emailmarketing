import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { withWorkerLock } from "@/lib/lock";
import { MailboxPendingError, MailboxServiceError, checkListMailboxes, listMailboxSummary, mailboxBalance } from "@/lib/mailbox";
import { getMailboxService } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cuántas direcciones comprobar como mucho en esta tanda. */
const schema = z.object({ limit: z.number().int().min(1).max(100_000) });

type Params = { params: Promise<{ id: string }> };

async function open(params: Params["params"]): Promise<string> {
  await requireApiUser();
  const { id } = await params;
  if (!(await prisma.contactList.findUnique({ where: { id }, select: { id: true } }))) throw new ApiError(404, "La lista no existe.");
  return id;
}

/** Una avería del servicio se cuenta tal cual a quien ha pulsado el botón. */
async function explained<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MailboxServiceError) throw new ApiError(error.fatal ? 409 : 503, error.message.replace("El envío espera y lo vuelve a intentar solo.", error instanceof MailboxPendingError ? "Vuelve a pulsar en un par de minutos: lo ya comprobado está guardado y repetir no gasta más créditos." : "Vuelve a intentarlo: lo ya comprobado está guardado."));
    throw error;
  }
}

/** Lo que costaría comprobar la lista, sin gastar nada. */
export async function GET(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const id = await open(params);
    const access = await getMailboxService();
    if (!access) throw new ApiError(409, "Falta la clave de Emailable. Un administrador puede añadirla en Ajustes.");
    const [summary, balance] = await Promise.all([listMailboxSummary(id), explained(() => mailboxBalance(access))]);
    return { summary, balance };
  });
}

/** Comprueba una tanda. La pantalla la repite hasta llegar a las que se pidieron. */
export async function POST(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const id = await open(params);
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Indica cuántas direcciones quieres comprobar.");
    // El mismo cerrojo que el envío: dos tandas a la vez pagarían dos veces por la misma dirección.
    const checked = await withWorkerLock(30_000, () => explained(() => checkListMailboxes(id, parsed.data.limit)));
    return { busy: checked === null, checked: checked ?? 0, summary: await listMailboxSummary(id) };
  });
}
