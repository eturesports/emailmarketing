import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { withWorkerLock } from "@/lib/lock";
import { MailboxServiceError, checkListMailboxes, kickboxBalance, listMailboxSummary } from "@/lib/mailbox";
import { getKickboxApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

async function open(params: Params["params"]): Promise<string> {
  await requireApiUser();
  const { id } = await params;
  if (!(await prisma.contactList.findUnique({ where: { id }, select: { id: true } }))) throw new ApiError(404, "La lista no existe.");
  return id;
}

/** Una avería de Kickbox se cuenta tal cual a quien ha pulsado el botón. */
async function explained<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MailboxServiceError) throw new ApiError(error.fatal ? 409 : 503, error.message.replace("El envío espera y lo vuelve a intentar solo.", "Vuelve a intentarlo: lo ya comprobado está guardado."));
    throw error;
  }
}

/** Lo que costaría comprobar la lista, sin gastar nada. */
export async function GET(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const id = await open(params);
    const apiKey = await getKickboxApiKey();
    if (!apiKey) throw new ApiError(409, "Falta la clave de Kickbox. Un administrador puede añadirla en Ajustes.");
    const [summary, balance] = await Promise.all([listMailboxSummary(id), explained(() => kickboxBalance(apiKey))]);
    return { summary, balance };
  });
}

/** Comprueba una tanda. La pantalla la repite hasta que no quede nadie. */
export async function POST(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const id = await open(params);
    // El mismo cerrojo que el envío: dos tandas a la vez pagarían dos veces por la misma dirección.
    const done = await withWorkerLock(30_000, async () => {
      await explained(() => checkListMailboxes(id));
      return true;
    });
    return { busy: done === null, summary: await listMailboxSummary(id) };
  });
}
