import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { runImport } from "@/lib/import";
import { IMPORT_CHUNK_ROWS } from "@/lib/spreadsheet";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({
  filename: z.string().max(260),
  rows: z.array(z.record(z.string(), z.string())).max(IMPORT_CHUNK_ROWS),
  mapping: z.record(z.string(), z.string()),
  listIds: z.array(z.string()).default([]),
  updateExisting: z.boolean().default(true),
  verify: z.boolean().default(true),
  kind: z.enum(["COACH", "PLAYER", "PARENT"]).nullable().optional(),
  consentSource: z.string().max(200).optional(),
  dateOrder: z.enum(["DMY", "MDY"]),
  jobId: z.string().optional(),
  rowOffset: z.number().int().min(0).default(0),
});

/** Importa una tanda de filas con el mapeo confirmado. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await requireApiUser();

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Los datos de la importación no son válidos.");
    }

    const { rows, mapping } = parsed.data;
    if (rows.length === 0) throw new ApiError(400, "No hay filas que importar.");

    if (!Object.values(mapping).includes("email")) {
      throw new ApiError(400, "Tienes que indicar qué columna contiene el email.");
    }

    return runImport({ ...parsed.data, userId: user.id });
  });
}
