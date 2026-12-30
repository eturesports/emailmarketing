import type { Prisma } from "@prisma/client";
import { CONSENT_FILTER } from "./consent";
import { VERIFIED_BY_KICKBOX } from "./constants";
import { CONTACT_SORTS, FILTER_FIELDS, parseConditions, type ContactSort } from "./contact-view";

export type ContactFilters = { q?: string; status?: string; listId?: string; verification?: string; consent?: string; companyId?: string; kind?: string; f?: string | string[] | null };

/** Filtro de la tabla de contactos, el buscador y la exportación. */
export function contactWhere({ q, status, listId, verification, consent, companyId, kind, f }: ContactFilters): Prisma.ContactWhereInput {
  const query = q?.trim();
  const contains = { contains: query, mode: "insensitive" as const };

  return {
    // Quien sólo existe por estar en una hoja enlazada a una campaña no es de la
    // agenda: no sale en la tabla, ni en las vistas, ni en la exportación.
    source: { not: "sheet" },
    ...(query
      ? { OR: [{ email: contains }, { firstName: contains }, { lastName: contains }, { company: contains }] }
      : {}),
    ...(status ? { status } : {}),
    ...(listId ? { memberships: { some: { listId } } } : {}),
    ...(verification === VERIFIED_BY_KICKBOX ? { mailboxResult: { not: null } } : verification ? { verification } : {}),
    ...(companyId ? { companyId } : {}),
    ...(kind === "NONE" ? { kind: null } : kind ? { kind } : {}),
    ...(consent === "si" ? CONSENT_FILTER : {}),
    ...(consent === "no" ? { NOT: CONSENT_FILTER } : {}),
    AND: parseConditions(f).map(conditionWhere),
  };
}

/** A quién escribe una vista guardada: sus filtros, sin columnas ni orden. */
export function viewWhere(query: string): Prisma.ContactWhereInput {
  const params = new URLSearchParams(query);
  const get = (name: string) => params.get(name) ?? undefined;
  const listId = get("listId");
  const where = contactWhere({
    q: get("q"),
    status: get("status"),
    listId,
    verification: get("verification"),
    consent: get("consent"),
    companyId: get("companyId"),
    kind: get("kind"),
    f: params.getAll("f"),
  });
  // Un segmento sobre una lista tampoco escribe a quien se dio de baja de ella.
  return listId ? { ...where, memberships: { some: { listId, optedOutAt: null } } } : where;
}

/** Una condición a medida, en el idioma de la base de datos. */
function conditionWhere({ field, op, value }: { field: string; op: string; value: string }): Prisma.ContactWhereInput {
  const definition = FILTER_FIELDS.find((candidate) => candidate.key === field)!;
  const column = definition.column;

  if (definition.kind === "date") {
    if (op === "vacio") return { [column]: null };
    if (op === "no_vacio") return { NOT: { [column]: null } };
    const day = new Date(`${value}T00:00:00.000Z`);
    return op === "antes" ? { [column]: { lt: day } } : { [column]: { gte: day } };
  }

  const empty: Prisma.ContactWhereInput = { OR: [{ [column]: null }, { [column]: "" }] };
  if (op === "vacio") return empty;
  if (op === "no_vacio") return { NOT: empty };
  if (op === "es") return { [column]: { equals: value, mode: "insensitive" } };
  const contains: Prisma.ContactWhereInput = { [column]: { contains: value, mode: "insensitive" } };
  // Un dato vacío tampoco "contiene" el texto: sin esto la base de datos lo dejaría fuera.
  return op === "no_contiene" ? { OR: [{ NOT: contains }, { [column]: null }] } : contains;
}

/** El orden de la tabla: el elegido y, a igualdad, los más recientes primero. */
export function contactOrderBy(sort: ContactSort | null): Prisma.ContactOrderByWithRelationInput[] {
  const recent: Prisma.ContactOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "asc" }];
  if (!sort) return recent;
  const column = CONTACT_SORTS[sort.key];
  const required = column === "email" || column === "status" || column === "createdAt";
  return [{ [column]: required ? sort.dir : { sort: sort.dir, nulls: "last" } }, ...recent];
}
