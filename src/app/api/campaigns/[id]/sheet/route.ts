import { type NextRequest } from "next/server";
import { buildQueue } from "@/lib/sender";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { readSheetRows } from "@/lib/google-sheets";
import { googleSheetId } from "@/lib/spreadsheet";
import {
  MAX_SHEET_ROWS,
  SHEET_SYNC_ROWS,
  clearSheetPeople,
  ensureSheetList,
  parseSheetSource,
  saveSheetPeople,
  sheetPeople,
  sheetSourceSchema,
} from "@/lib/sheet-source";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("link"),
    source: sheetSourceSchema.omit({ syncedAt: true, people: true, invalid: true }),
  }),
  z.object({ action: z.literal("sync"), offset: z.number().int().min(0) }),
  z.object({ action: z.literal("unlink") }),
]);

/**
 * La hoja de Google de una campaña: enlazarla, leerla por tandas y soltarla.
 * Sólo mientras la campaña es un borrador (o está pausada o programada sin
 * haber empezado): con el envío en marcha los destinatarios ya no cambian.
 */
export async function POST(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new ApiError(404, "La campaña no existe.");
    if (campaign.status !== CAMPAIGN_STATUS.DRAFT) {
      throw new ApiError(409, "La hoja sólo se puede cambiar mientras la campaña es un borrador.");
    }

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Datos no válidos.");
    const body = parsed.data;

    if (body.action === "unlink") {
      await prisma.contactList.deleteMany({ where: { sheetCampaignId: id } });
      await prisma.sheetRow.deleteMany({ where: { campaignId: id } });
      await prisma.campaign.update({ where: { id }, data: { sheetSource: Prisma.DbNull } });
      await buildQueue(id);
      return { ok: true };
    }

    if (body.action === "link") {
      const { source } = body;
      if (!googleSheetId(source.url)) throw new ApiError(400, "Ese enlace no es de una hoja de cálculo de Google.");
      const targets = Object.values(source.mapping);
      if (!targets.includes("email")) throw new ApiError(400, "Indica qué columna contiene el email.");
      if (!targets.includes("consentAt") && !source.consentDate) {
        throw new ApiError(400, "Indica la fecha del permiso de estas personas.");
      }

      // Otra hoja u otra pestaña: lo leído de la anterior deja de valer.
      await clearSheetPeople(id);
      const listId = await ensureSheetList(id);
      await prisma.campaign.update({
        where: { id },
        data: { sheetSource: { ...source, syncedAt: null, people: 0, invalid: 0 } },
      });
      return { ok: true, listId };
    }

    const source = parseSheetSource(campaign.sheetSource);
    if (!source) throw new ApiError(400, "Esta campaña no tiene una hoja enlazada.");
    const spreadsheetId = googleSheetId(source.url);
    if (!spreadsheetId) throw new ApiError(400, "El enlace de la hoja ya no es válido.");

    const listId = await ensureSheetList(id);
    // La primera tanda empieza de cero: quien ya no está en la hoja no se queda dentro.
    if (body.offset === 0) await clearSheetPeople(id);

    const values = await readSheetRows(user, spreadsheetId, source.tab, body.offset, SHEET_SYNC_ROWS);
    const { people, invalid } = sheetPeople(values, body.offset, source);
    const saved = await saveSheetPeople(id, listId, people, source.consentSource);

    const next = body.offset + SHEET_SYNC_ROWS;
    // Google no devuelve las filas vacías del final: una tanda sin nada es el final.
    const done = values.length === 0 || next >= Math.min(source.gridRows, MAX_SHEET_ROWS);
    const total = await prisma.sheetRow.count({ where: { campaignId: id } });
    await prisma.campaign.update({
      where: { id },
      data: {
        sheetSource: {
          ...source,
          people: total,
          invalid: (body.offset === 0 ? 0 : source.invalid) + invalid,
          syncedAt: done ? new Date().toISOString() : null,
        },
      },
    });

    // Con la hoja leída entera se rehace la cola: así la vista previa y el
    // recuento de destinatarios ya salen con estas personas.
    const queue = done ? await buildQueue(id) : null;

    return { ok: true, done, next, sendable: queue?.total ?? null, read: Math.min(next, source.gridRows), people: total, withoutConsent: saved.withoutConsent };
  });
}
