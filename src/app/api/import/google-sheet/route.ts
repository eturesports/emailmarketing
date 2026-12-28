import { type NextRequest } from "next/server";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { readSheetRows, readSheetTabs } from "@/lib/google-sheets";
import { GOOGLE_SHEET_CHUNK_ROWS, googleSheetId } from "@/lib/spreadsheet";

export const dynamic = "force-dynamic";
// Una hoja muy grande puede tardar más de un minuto en devolver una tanda de filas.
export const maxDuration = 300;

/**
 * Lee una hoja de cálculo de Google con el permiso de quien ha iniciado sesión.
 *
 * Sin `tab` devuelve el título y las pestañas; con `tab` y `offset`, una tanda
 * de filas (`limit` la acorta, para mirar sólo las columnas). Va por tandas
 * porque una respuesta no puede pasar de 4,5 MB.
 */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const params = request.nextUrl.searchParams;

    const id = googleSheetId(params.get("url") ?? "");
    if (!id) throw new ApiError(400, "Ese enlace no es de una hoja de cálculo de Google.");

    const tab = params.get("tab");
    if (tab === null) return readSheetTabs(user, id);

    const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
    const asked = Number.parseInt(params.get("limit") ?? "", 10);
    const count = asked > 0 ? Math.min(asked, GOOGLE_SHEET_CHUNK_ROWS) : GOOGLE_SHEET_CHUNK_ROWS;
    return { values: await readSheetRows(user, id, tab, offset, count) };
  });
}
