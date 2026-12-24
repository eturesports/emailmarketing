import type { Prisma } from "@prisma/client";
import { CONSENT_FILTER } from "./consent";

export type ContactFilters = { q?: string; status?: string; listId?: string; verification?: string; consent?: string; companyId?: string };

/** Filtro de la tabla de contactos, el buscador y la exportación. */
export function contactWhere({ q, status, listId, verification, consent, companyId }: ContactFilters): Prisma.ContactWhereInput {
  const query = q?.trim();
  const contains = { contains: query, mode: "insensitive" as const };

  return {
    ...(query
      ? { OR: [{ email: contains }, { firstName: contains }, { lastName: contains }, { company: contains }] }
      : {}),
    ...(status ? { status } : {}),
    ...(listId ? { memberships: { some: { listId } } } : {}),
    ...(verification ? { verification } : {}),
    ...(companyId ? { companyId } : {}),
    ...(consent === "si" ? CONSENT_FILTER : {}),
    ...(consent === "no" ? { NOT: CONSENT_FILTER } : {}),
  };
}
