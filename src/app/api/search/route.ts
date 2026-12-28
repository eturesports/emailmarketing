import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Cuántos resultados de cada tipo caben en el menú sin que haya que desplazarse. */
const PER_TYPE = 5;

export type SearchResultType = "contact" | "company" | "campaign" | "list" | "template";

export type SearchResult = {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
};

/** Se piden algunos de más para poder poner delante los que mejor encajan. */
const FETCH = PER_TYPE * 4;

/**
 * Ordena por parecido con lo escrito: primero lo que coincide entero, luego lo
 * que empieza igual y después el resto. Sin esto, «College 61» quedaba detrás
 * de «College 618» sólo por haberse editado antes.
 */
function best<T>(rows: T[], q: string, texts: (row: T) => (string | null)[]): T[] {
  const needle = q.toLowerCase();
  const score = (row: T) => {
    let value = 3;
    for (const text of texts(row)) {
      const candidate = text?.toLowerCase().trim();
      if (!candidate) continue;
      if (candidate === needle) value = Math.min(value, 0);
      else if (candidate.startsWith(needle)) value = Math.min(value, 1);
      else if (candidate.includes(needle)) value = Math.min(value, 2);
    }
    return value;
  };
  // `sort` es estable: a igual puntuación se respeta el orden de la consulta.
  return rows
    .map((row) => ({ row, value: score(row) }))
    .sort((a, b) => a.value - b.value)
    .slice(0, PER_TYPE)
    .map((entry) => entry.row);
}

export async function GET(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();

    const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
    // Con una sola letra saldría media base de datos: mejor nada.
    if (q.length < 2) return { results: [] as SearchResult[] };

    const has = (value: string) => ({ contains: value, mode: "insensitive" as const });

    // «Coach12 Smith» no está entero en ninguna columna: cada palabra tiene que
    // aparecer en alguna (nombre, apellido, correo o empresa).
    const words = q.split(/\s+/).filter(Boolean).slice(0, 5);

    // Las cinco consultas van a la vez: el menú se pinta mientras se escribe.
    const [contactRows, companyRows, campaignRows, listRows, templateRows] = await Promise.all([
      prisma.contact.findMany({
        where: {
          OR: [
            { email: has(q) },
            { company: has(q) },
            {
              AND: words.map((word) => ({
                OR: [{ firstName: has(word) }, { lastName: has(word) }, { email: has(word) }, { company: has(word) }],
              })),
            },
          ],
        },
        select: { id: true, email: true, firstName: true, lastName: true, company: true },
        orderBy: { updatedAt: "desc" },
        take: FETCH,
      }),
      prisma.company.findMany({
        where: { name: has(q) },
        select: { id: true, name: true, country: true },
        orderBy: { name: "asc" },
        take: FETCH,
      }),
      prisma.campaign.findMany({
        where: { OR: [{ name: has(q) }, { subject: has(q) }] },
        select: { id: true, name: true, subject: true },
        orderBy: { updatedAt: "desc" },
        take: FETCH,
      }),
      prisma.contactList.findMany({
        where: { name: has(q), sheetCampaignId: null },
        select: { id: true, name: true, description: true },
        orderBy: { name: "asc" },
        take: FETCH,
      }),
      prisma.template.findMany({
        where: { name: has(q), isArchived: false },
        select: { id: true, name: true, category: true },
        orderBy: { updatedAt: "desc" },
        take: FETCH,
      }),
    ]);

    const contacts = best(contactRows, q, (row) => [
      row.email,
      row.company,
      [row.firstName, row.lastName].filter(Boolean).join(" "),
    ]);
    const companies = best(companyRows, q, (row) => [row.name]);
    const campaigns = best(campaignRows, q, (row) => [row.name, row.subject]);
    const lists = best(listRows, q, (row) => [row.name]);
    const templates = best(templateRows, q, (row) => [row.name]);

    const results: SearchResult[] = [
      ...contacts.map((contact) => {
        const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
        return {
          type: "contact" as const,
          id: contact.id,
          title: name || contact.email,
          subtitle: [name ? contact.email : null, contact.company].filter(Boolean).join(" · ") || null,
          href: `/contactos/${contact.id}`,
        };
      }),
      ...companies.map((company) => ({
        type: "company" as const,
        id: company.id,
        title: company.name,
        subtitle: company.country,
        href: `/empresas/${company.id}`,
      })),
      ...campaigns.map((campaign) => ({
        type: "campaign" as const,
        id: campaign.id,
        title: campaign.name,
        subtitle: campaign.subject || null,
        href: `/campanas/${campaign.id}`,
      })),
      ...lists.map((list) => ({
        type: "list" as const,
        id: list.id,
        title: list.name,
        subtitle: list.description,
        href: `/listas/${list.id}`,
      })),
      ...templates.map((template) => ({
        type: "template" as const,
        id: template.id,
        title: template.name,
        subtitle: template.category,
        href: `/plantillas/${template.id}`,
      })),
    ];

    return { results };
  });
}
