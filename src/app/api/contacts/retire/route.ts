import { type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireApiAdmin, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { retireAddresses } from "@/lib/bounces";
import { applyKickboxResults, parseKickboxResults } from "@/lib/kickbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  action: z.enum(["preview", "lists", "delete", "kickbox"]),
  /** Texto pegado: una dirección por línea, o un CSV; se extraen las direcciones. */
  text: z.string().max(2_000_000).optional(),
  source: z.enum(["invalid", "bounced", "missing"]).optional(),
  /** Con `missing`: solo los de esta lista. */
  listId: z.string().optional(),
});

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Retira direcciones que no existen: de las listas, o del todo. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError(400, "Petición no válida.");
    const { action, text, source, listId } = parsed.data;

    // Borrar contactos es cosa de quien administra; quitar de listas, de cualquiera.
    if (action === "delete") await requireApiAdmin();
    else await requireApiUser();

    // Un CSV de resultados de Kickbox: se cuenta o se guarda lo que dice de cada contacto.
    const kickbox = text ? parseKickboxResults(text) : null;
    if (action === "kickbox" || (action === "preview" && kickbox && !source)) {
      if (!kickbox || kickbox.length === 0) throw new ApiError(400, "No es un fichero de resultados de Emailable ni de Kickbox: faltan las columnas de dirección y resultado.");
      return { mode: "kickbox", ...(await applyKickboxResults(kickbox, action === "kickbox")) };
    }

    if (source === "missing") return retireAddresses({ source, listId }, action);
    if (source) return retireAddresses({ source }, action);

    const emails = text?.match(EMAIL) ?? [];
    if (emails.length === 0) throw new ApiError(400, "No hay ninguna dirección de correo en lo que has pegado.");
    return retireAddresses({ emails }, action);
  });
}
