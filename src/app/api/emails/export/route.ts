import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { RECIPIENT_STATUS_LABELS, type RecipientStatus } from "@/lib/constants";
import { csvCell } from "@/lib/import";
import { emailWhere, parseEmailFilter } from "@/lib/mail-log";
import { currentDay } from "@/lib/utils";

export const dynamic = "force-dynamic";

const LIMIT = 50_000;
const stamp = (date: Date | null) => date?.toISOString() ?? "";

/** Descarga los correos enviados, con el filtro de la pantalla, en CSV para Excel. */
export async function GET(request: NextRequest) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "No has iniciado sesión." }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const rows = await prisma.recipient.findMany({
    where: emailWhere(parseEmailFilter(params.get("ver") ?? undefined), params.get("q") ?? undefined),
    orderBy: [{ sentAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    take: LIMIT,
    include: { contact: { select: { email: true } }, campaign: { select: { name: true } } },
  });

  const lines = [["Destinatario", "Campaña", "Estado", "Enviado", "Aperturas", "Clics", "Primera apertura", "Rebotado", "Baja", "Error"]];
  for (const row of rows) {
    lines.push([
      row.contact.email,
      row.campaign.name,
      RECIPIENT_STATUS_LABELS[row.status as RecipientStatus] ?? row.status,
      stamp(row.sentAt),
      String(row.openCount),
      String(row.clickCount),
      stamp(row.firstOpenedAt),
      stamp(row.bouncedAt),
      stamp(row.unsubscribedAt),
      row.error ?? "",
    ]);
  }

  // El BOM hace que Excel abra el fichero como UTF-8 y no rompa los acentos.
  return new NextResponse(`\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="correos-eture-${currentDay()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
