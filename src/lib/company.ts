import { Prisma } from "@prisma/client";
import { prisma } from "./db";

/** «Example College» y « example college» son la misma empresa. */
export function companyKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Pone de acuerdo el nombre de empresa de cada contacto con su ficha de empresa.
 *
 * El contacto guarda el nombre como texto (lo escriben la importación, el
 * formulario y las plantillas); la ficha se crea sola la primera vez que
 * aparece un nombre. Se puede llamar las veces que haga falta: no duplica.
 * Con `contactIds` sólo mira esos contactos.
 */
export async function syncCompanies(contactIds?: string[]): Promise<void> {
  if (contactIds && contactIds.length === 0) return;
  const only = contactIds ? Prisma.sql`AND c."id" IN (${Prisma.join(contactIds)})` : Prisma.empty;

  await prisma.$transaction([
    prisma.$executeRaw`
      INSERT INTO "Company" ("id", "name", "nameKey", "updatedAt")
      SELECT gen_random_uuid()::text, min(btrim(c."company")), lower(btrim(c."company")), CURRENT_TIMESTAMP
      FROM "Contact" c
      WHERE c."company" IS NOT NULL AND btrim(c."company") <> '' ${only}
      GROUP BY lower(btrim(c."company"))
      ON CONFLICT ("nameKey") DO NOTHING`,
    prisma.$executeRaw`
      UPDATE "Contact" c SET "companyId" = co."id"
      FROM "Company" co
      WHERE co."nameKey" = lower(btrim(c."company")) AND c."companyId" IS DISTINCT FROM co."id" ${only}`,
    prisma.$executeRaw`
      UPDATE "Contact" c SET "companyId" = NULL
      WHERE c."companyId" IS NOT NULL AND (c."company" IS NULL OR btrim(c."company") = '') ${only}`,
  ]);
}
