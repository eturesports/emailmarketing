import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, isAdmin, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { setContactLists } from "@/lib/list-membership";
import { isValidEmail, normalizeEmail } from "@/lib/utils";
import { CONTACT_STATUS, VERIFICATION } from "@/lib/constants";
import { deleteContacts, isRetired, suppress, suppressionFor } from "@/lib/suppression";
import { parseConsentDate } from "@/lib/consent";
import { syncCompanies } from "@/lib/company";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  email: z.string().min(3).optional(),
  firstName: z.string().max(120).nullable().optional(),
  lastName: z.string().max(120).nullable().optional(),
  kind: z.enum(["COACH", "PLAYER", "PARENT"]).nullable().optional(),
  company: z.string().max(160).nullable().optional(),
  jobTitle: z.string().max(160).nullable().optional(),
  team: z.string().max(160).nullable().optional(),
  league: z.string().max(160).nullable().optional(),
  phone: z.string().max(60).nullable().optional(),
  country: z.string().max(80).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  status: z.enum(["SUBSCRIBED", "UNSUBSCRIBED", "BOUNCED", "COMPLAINED"]).optional(),
  /** El estado que se veía al cambiarlo. Si ya es otro, el cambio se rechaza. */
  previousStatus: z.string().optional(),
  customFields: z.record(z.string(), z.string()).optional(),
  listIds: z.array(z.string()).optional(),
  consentSource: z.string().max(200).nullable().optional(),
  /** AAAA-MM-DD */
  consentAt: z.string().nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

/** Lo que enseña el panel lateral de un contacto: sus datos, listas, notas y últimos correos. */
export async function GET(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;

    const contact = await prisma.contact.findUnique({
      where: { id },
      include: {
        memberships: { include: { list: { select: { id: true, name: true, color: true } } } },
        noteItems: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true, email: true } } } },
        events: {
          orderBy: { createdAt: "desc" },
          take: 12,
          include: { campaign: { select: { id: true, name: true } } },
        },
      },
    });
    if (!contact) throw new ApiError(404, "El contacto no existe.");

    return {
      contact: {
        id: contact.id,
        email: contact.email,
        firstName: contact.firstName,
        lastName: contact.lastName,
        kind: contact.kind,
        company: contact.company,
        companyId: contact.companyId,
        jobTitle: contact.jobTitle,
        team: contact.team,
        league: contact.league,
        phone: contact.phone,
        country: contact.country,
        status: contact.status,
        consentSource: contact.consentSource,
        consentAt: contact.consentAt,
        lastSentAt: contact.lastSentAt,
        createdAt: contact.createdAt,
        customFields: safeFields(contact.customFields),
      },
      lists: contact.memberships.map((membership) => membership.list),
      notes: contact.noteItems.map((note) => ({
        id: note.id,
        body: note.body,
        author: note.author?.name ?? note.author?.email ?? null,
        createdAt: note.createdAt,
        mine: note.authorId === user.id,
      })),
      events: contact.events.map((event) => ({
        id: event.id,
        type: event.type,
        createdAt: event.createdAt,
        campaign: event.campaign,
      })),
      canDeleteAnyNote: isAdmin(user),
    };
  });
}

function safeFields(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    const user = await requireApiUser();
    const { id } = await params;

    const contact = await prisma.contact.findUnique({ where: { id } });
    if (!contact) throw new ApiError(404, "El contacto no existe.");

    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Los datos del contacto no son válidos.");

    const { listIds, customFields, email, status, previousStatus, consentAt, ...fields } = parsed.data;

    if (status && status !== contact.status) {
      if (previousStatus !== contact.status) {
        throw new ApiError(409, "El estado de este contacto ha cambiado mientras lo editabas. Recarga la página.");
      }
      if (contact.status === CONTACT_STATUS.COMPLAINED && !isAdmin(user)) {
        throw new ApiError(403, "Marcó un correo como spam: sólo un administrador puede cambiar su estado.");
      }
    }

    if (email !== undefined) {
      const normalized = normalizeEmail(email);
      if (!isValidEmail(normalized)) throw new ApiError(400, "La dirección de correo no tiene un formato válido.");

      const clash = await prisma.contact.findUnique({ where: { email: normalized } });
      if (clash && clash.id !== id) throw new ApiError(409, "Otro contacto ya usa esa dirección de correo.");

      if (normalized !== contact.email) {
        if (await suppressionFor(normalized)) {
          throw new ApiError(409, "Esa dirección se dio de baja, rebotó o marcó un correo como spam.");
        }
        // La dirección antigua queda libre: que no se olvide por qué no se le escribe.
        if (isRetired(contact.status)) await suppress(contact.email, contact.status);
      }
    }

    const consentDate = consentAt ? parseConsentDate(consentAt, "DMY") : null;
    if (consentAt && !consentDate) throw new ApiError(400, "La fecha del permiso no es válida o está en el futuro.");

    const updated = await prisma.contact.update({
      where: { id },
      data: {
        ...fields,
        ...(consentAt !== undefined ? { consentAt: consentDate } : {}),
        ...(email !== undefined ? { email: normalizeEmail(email) } : {}),
        // Lo que se comprobó era la dirección antigua.
        ...(email !== undefined && normalizeEmail(email) !== contact.email
          ? { verification: VERIFICATION.UNKNOWN, verificationReason: null, verifiedAt: null, mailboxResult: null, mailboxCheckedAt: null }
          : {}),
        ...(customFields ? { customFields: JSON.stringify(customFields) } : {}),
        ...(status && status !== contact.status
          ? {
              status,
              // Marcar la fecha del cambio de estado permite distinguir después
              // una baja voluntaria de un contacto que nunca llegó a suscribirse.
              unsubscribedAt: status === CONTACT_STATUS.UNSUBSCRIBED ? new Date() : null,
              bouncedAt: status === CONTACT_STATUS.BOUNCED ? new Date() : contact.bouncedAt,
            }
          : {}),
      },
    });

    if (fields.company !== undefined) await syncCompanies([id]);

    if (listIds) await setContactLists(id, listIds);

    return { contact: updated };
  });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return handleApi(async () => {
    await requireApiUser();
    const { id } = await params;

    const contact = await prisma.contact.findUnique({ where: { id } });
    if (!contact) throw new ApiError(404, "El contacto no existe.");

    await deleteContacts([id]);
    return { ok: true };
  });
}
