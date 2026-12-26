import { type NextRequest } from "next/server";
import { google } from "googleapis";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { SHEETS_SCOPE, getAuthenticatedClient } from "@/lib/google";
import { GOOGLE_SHEET_CHUNK_ROWS, googleSheetId } from "@/lib/spreadsheet";

export const dynamic = "force-dynamic";
// Una hoja muy grande puede tardar más de un minuto en devolver una tanda de filas.
export const maxDuration = 300;

/**
 * Lee una hoja de cálculo de Google con el permiso de quien ha iniciado sesión:
 * sólo se puede importar lo que esa persona ya puede abrir en Drive.
 *
 * Sin `tab` devuelve el título y las pestañas; con `tab` y `offset`, una tanda
 * de filas. Va por tandas porque una respuesta no puede pasar de 4,5 MB.
 */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const params = request.nextUrl.searchParams;

    const id = googleSheetId(params.get("url") ?? "");
    if (!id) throw new ApiError(400, "Ese enlace no es de una hoja de cálculo de Google.");

    if (!user.grantedScopes?.includes(SHEETS_SCOPE)) {
      throw new ApiError(
        409,
        "Falta el permiso para leer hojas de Google. Cierra sesión y vuelve a entrar: Google te lo pedirá una sola vez.",
      );
    }

    const sheets = google.sheets({ version: "v4", auth: await getAuthenticatedClient(user) });
    const tab = params.get("tab");

    try {
      if (tab === null) {
        const { data } = await sheets.spreadsheets.get({
          spreadsheetId: id,
          fields: "properties.title,sheets.properties(title,sheetType,hidden,gridProperties.rowCount)",
        });
        const tabs = (data.sheets ?? [])
          .map((sheet) => sheet.properties)
          .filter((properties) => properties?.sheetType === "GRID" && !properties.hidden && properties.title)
          .map((properties) => ({ title: properties!.title!, rows: properties!.gridProperties?.rowCount ?? 0 }));
        if (tabs.length === 0) throw new ApiError(400, "Esa hoja de cálculo no tiene ninguna pestaña con datos.");
        return { title: data.properties?.title ?? "Hoja de Google", tabs };
      }

      const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
      const name = `'${tab.replace(/'/g, "''")}'`;
      const { data } = await sheets.spreadsheets.values.get(
        {
          spreadsheetId: id,
          range: `${name}!${offset + 1}:${offset + GOOGLE_SHEET_CHUNK_ROWS}`,
          valueRenderOption: "FORMATTED_VALUE",
        },
        // Se corta antes que la función, para poder decir por qué.
        { timeout: 270_000 },
      );
      return { values: (data.values ?? []) as string[][] };
    } catch (error) {
      throw explain(error);
    }
  });
}

const SLOW_SHEET =
  "Google tarda demasiado en devolver esa pestaña: la hoja es muy grande. Copia la pestaña a una hoja de cálculo nueva (solo con esos datos) y usa ese enlace.";

/** Los errores de Google, dichos para quien importa. */
function explain(error: unknown): unknown {
  if (error instanceof ApiError) return error;
  const status = (error as { code?: number; status?: number }).code ?? (error as { status?: number }).status;
  const message = error instanceof Error ? error.message : "";

  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(message)) {
    return new ApiError(
      502,
      "La API de Google Sheets no está activada en el proyecto de Google Cloud de la aplicación. Hay que activarla una vez.",
    );
  }
  if (/insufficient.*scope|insufficient authentication/i.test(message)) {
    return new ApiError(409, "Falta el permiso para leer hojas de Google. Cierra sesión y vuelve a entrar.");
  }
  if (status === 403 || status === 404) {
    return new ApiError(404, "Tu cuenta de Google no puede abrir esa hoja. Pide que la compartan contigo y prueba otra vez.");
  }
  if (/exceeds grid limits/i.test(message)) return new ApiError(400, "Esa pestaña no tiene más filas.");
  if (/timeout|ETIMEDOUT|ECONNRESET|socket hang up/i.test(message) || status === 503 || status === 504) {
    return new ApiError(504, SLOW_SHEET);
  }
  if (status === 429) return new ApiError(429, "Google ha limitado las lecturas por un momento. Espera un minuto y prueba otra vez.");
  return error;
}
