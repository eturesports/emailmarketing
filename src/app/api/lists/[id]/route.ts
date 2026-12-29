import { type NextRequest } from "next/server";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { deleteContacts } from "@/lib/suppression";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, isAdmin, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  publicName: z.string().max(80).nullable().optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

const membersSchema = z.object({
  add: z.array(z.string()).optional(),
  remove: z.array(z.string()).optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Datos no válidos.");

    if (parsed.data.name) {
      const clash = await prisma.contactList.findUnique({ where: { name: parsed.data.name } });
      if (clash && clash.id !== id) throw new ApiError(409, "Ya existe otra lista con ese nombre.");
    }

    const list = await prisma.contactList.update({ where: { id }, data: parsed.data });
    return { list };
  });
}

/** Añade o quita contactos de la lista. */
export async function POST(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const list = await prisma.contactList.findUnique({ where: { id } });
    if (!list) throw new ApiError(404, "La lista no existe.");

    const parsed = membersSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Datos no válidos.");

    const { add = [], remove = [] } = parsed.data;
    let added = 0;

    if (add.length > 0) {
      const existing = await prisma.listMembership.findMany({
        where: { listId: id, contactId: { in: add } },
        select: { contactId: true },
      });
      const known = new Set(existing.map((entry) => entry.contactId));
      const missing = add.filter((contactId) => !known.has(contactId));

      if (missing.length > 0) {
        await prisma.listMembership.createMany({
          data: missing.map((contactId) => ({ listId: id, contactId })),
        });
      }
      added = missing.length;
    }

    let removed = 0;
    if (remove.length > 0) {
      const result = await prisma.listMembership.deleteMany({
        where: { listId: id, contactId: { in: remove } },
      });
      removed = result.count;
    }

    return { added, removed };
  });
}

/**
 * Elimina una lista por completo. Sale también de las campañas que la usaban,
 * salvo que alguna esté programada o enviándose. Con `?contacts=1` se borran
 * además los contactos que sólo estaban en esta lista (quien está en otra se
 * queda); las bajas y los rebotes se siguen recordando.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;
    const withContacts = request.nextUrl.searchParams.get("contacts") === "1";

    const list = await prisma.contactList.findUnique({
      where: { id },
      include: { campaignLists: { include: { campaign: { select: { name: true, status: true } } } } },
    });
    if (!list || list.sheetCampaignId) throw new ApiError(404, "La lista no existe.");

    const live = list.campaignLists.filter((entry) =>
      [CAMPAIGN_STATUS.SENDING, CAMPAIGN_STATUS.SCHEDULED, CAMPAIGN_STATUS.PAUSED].includes(entry.campaign.status as never),
    );
    if (live.length > 0) {
      throw new ApiError(
        409,
        `No se puede eliminar ahora: la usa una campaña programada o a medio enviar (${live.map((entry) => entry.campaign.name).join(", ")}). Espera a que termine o cancélala.`,
      );
    }
    if (withContacts && !isAdmin(user)) throw new ApiError(403, "Sólo un administrador puede borrar contactos.");

    let deletedContacts = 0;
    if (withContacts) {
      const only = await prisma.contact.findMany({
        where: { memberships: { some: { listId: id }, every: { listId: id } } },
        select: { id: true },
      });
      for (let start = 0; start < only.length; start += 1000) {
        deletedContacts += await deleteContacts(only.slice(start, start + 1000).map((contact) => contact.id));
      }
    }

    await prisma.contactList.delete({ where: { id } });
    return { ok: true, deletedContacts };
  });
}
