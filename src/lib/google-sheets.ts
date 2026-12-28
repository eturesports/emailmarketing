/**
 * Lectura de hojas de cálculo de Google con el permiso de quien ha iniciado
 * sesión: sólo se lee lo que esa persona ya puede abrir en Drive.
 */
import type { User } from "@prisma/client";
import { google } from "googleapis";
import { ApiError } from "./auth";
import { SHEETS_SCOPE, getAuthenticatedClient } from "./google";

async function sheetsFor(user: User) {
  if (!user.grantedScopes?.includes(SHEETS_SCOPE)) {
    throw new ApiError(
      409,
      "Falta el permiso para leer hojas de Google. Cierra sesión y vuelve a entrar: Google te lo pedirá una sola vez.",
    );
  }
  return google.sheets({ version: "v4", auth: await getAuthenticatedClient(user) });
}

export type SheetTab = { title: string; rows: number };

/** El título de la hoja de cálculo y sus pestañas con datos. */
export async function readSheetTabs(user: User, spreadsheetId: string): Promise<{ title: string; tabs: SheetTab[] }> {
  const sheets = await sheetsFor(user);
  try {
    const { data } = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: "properties.title,sheets.properties(title,sheetType,hidden,gridProperties.rowCount)",
    });
    const tabs = (data.sheets ?? [])
      .map((sheet) => sheet.properties)
      .filter((properties) => properties?.sheetType === "GRID" && !properties.hidden && properties.title)
      .map((properties) => ({ title: properties!.title!, rows: properties!.gridProperties?.rowCount ?? 0 }));
    if (tabs.length === 0) throw new ApiError(400, "Esa hoja de cálculo no tiene ninguna pestaña con datos.");
    return { title: data.properties?.title ?? "Hoja de Google", tabs };
  } catch (error) {
    throw explainSheetError(error);
  }
}

/** `count` filas de una pestaña a partir de `offset` (desde 0), como texto. */
export async function readSheetRows(
  user: User,
  spreadsheetId: string,
  tab: string,
  offset: number,
  count: number,
): Promise<string[][]> {
  const sheets = await sheetsFor(user);
  const name = `'${tab.replace(/'/g, "''")}'`;
  try {
    const { data } = await sheets.spreadsheets.values.get(
      { spreadsheetId, range: `${name}!${offset + 1}:${offset + count}`, valueRenderOption: "FORMATTED_VALUE" },
      // Se corta antes que la función, para poder decir por qué.
      { timeout: 270_000 },
    );
    return (data.values ?? []) as string[][];
  } catch (error) {
    throw explainSheetError(error);
  }
}

const SLOW_SHEET =
  "Google tarda demasiado en devolver esa pestaña: la hoja es muy grande. Copia la pestaña a una hoja de cálculo nueva (solo con esos datos) y usa ese enlace.";

/** Los errores de Google, dichos para quien lee la hoja. */
export function explainSheetError(error: unknown): unknown {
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
