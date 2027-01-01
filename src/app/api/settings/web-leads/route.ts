import { ApiError, requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { getWebLeadsState, syncWebLeads } from "@/lib/web-leads";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Lee ahora las altas de la web, sin esperar al cuarto de hora. */
export async function POST() {
  return handleApi(async () => {
    await requireApiAdmin();
    let result;
    try {
      result = await syncWebLeads(true);
    } catch (error) {
      throw new ApiError(502, error instanceof Error ? error.message : "No se han podido leer las altas de la web.");
    }
    if (!result) throw new ApiError(409, "La conexión con la web aún no está configurada.");
    return { ...result, state: await getWebLeadsState() };
  });
}
