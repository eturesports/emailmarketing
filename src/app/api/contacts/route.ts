import { type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { isValidEmail, normalizeEmail } from "@/lib/utils";
import { CONTACT_STATUS } from "@/lib/constants";
import { contactWhere } from "@/lib/contact-filter";
import { retiredFields, suppressionFor } from "@/lib/suppression";
import { parseConsentDate } from "@/lib/consent";
import { syncCompanies } from "@/lib/company";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  email: z.string().min(3),
  firstName: z.string().max(120).optional(),
  lastName: z.string().max(120).optional(),
  kind: z.enum(["COACH", "PLAYER", "PARENT"]).optional(),
  company: z.string().max(160).optional(),
  jobTitle: z.string().max(160).optional(),
  team: z.string().max(160).optional(),
  league: z.string().max(160).optional(),
  phone: z.string().max(60).optional(),
  country: z.string().max(80).optional(),
  notes: z.string().max(2000).optional(),
  customFields: z.record(z.string(), z.string()).optional(),
  listIds: z.array(z.string()).optional(),
  consentSource: z.string().max(200).optional(),
  /** AAAA-MM-DD */
  consentAt: z.string().optional(),
});

/** Búsqueda paginada de contactos, usada por los selectores del panel. */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();

    const params = request.nextUrl.searchParams;
    const query = params.get("q")?.trim() ?? "";
    const status = params.get("status") ?? "";
    const listId = params.get("listId") ?? "";
    const notInList = params.get("notInList") ?? "";
    const take = Math.min(200, Math.max(1, Number.parseInt(params.get("take") ?? "50", 10) || 50));

    const contacts = await prisma.contact.findMany({
      where: {
        ...contactWhere({ q: query, status, listId }),
        // Para añadir a una lista: sólo quien aún no está en ella.
        ...(notInList ? { memberships: { none: { listId: notInList } } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, email: true, firstName: true, lastName: true, company: true, status: true },
    });

    return { contacts };
  });
}

export async function POST(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();

    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Los datos del contacto no son válidos.");

    const { listIds = [], customFields, consentSource, consentAt, ...fields } = parsed.data;
    const email = normalizeEmail(fields.email);

    if (!isValidEmail(email)) throw new ApiError(400, "La dirección de correo no tiene un formato válido.");

    const existing = await prisma.contact.findUnique({ where: { email } });
    if (existing) throw new ApiError(409, "Ya existe un contacto con esa dirección de correo.");

    const retired = await suppressionFor(email);
    const contact = await prisma.contact.create({
      data: {
        ...fields,
        email,
        ...(retired ? retiredFields(retired) : { status: CONTACT_STATUS.SUBSCRIBED }),
        source: "manual",
        consentSource: consentSource?.trim() || null,
        consentAt: consentAt ? parseConsentDate(consentAt, "DMY") : null,
        customFields: JSON.stringify(customFields ?? {}),
      },
    });

    await syncCompanies([contact.id]);

    if (listIds.length > 0) {
      await prisma.listMembership.createMany({
        data: listIds.map((listId) => ({ listId, contactId: contact.id })),
      });
    }

    return { contact };
  });
}
