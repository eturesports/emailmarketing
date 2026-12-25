import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { csvCell } from "@/lib/import";
import { EVENT_LABELS, parseEventType } from "@/lib/mail-log";
import { currentDay } from "@/lib/utils";

export const dynamic = "force-dynamic";

const LIMIT = 50_000;

/** Descarga el registro de eventos en CSV para Excel. */
export async function GET(request: NextRequest) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "No has iniciado sesión." }, { status: 401 });

  const type = parseEventType(request.nextUrl.searchParams.get("tipo") ?? undefined);
  const events = await prisma.event.findMany({
    where: type ? { type } : {},
    orderBy: { createdAt: "desc" },
    take: LIMIT,
    include: { contact: { select: { email: true } }, campaign: { select: { name: true } } },
  });

  const lines = [["Fecha", "Tipo", "Contacto", "Campaña", "Enlace", "Detalle"]];
  for (const event of events) {
    lines.push([
      event.createdAt.toISOString(),
      EVENT_LABELS[event.type] ?? event.type,
      event.contact?.email ?? "",
      event.campaign?.name ?? "",
      event.url ?? "",
      event.meta ?? "",
    ]);
  }

  return new NextResponse(`\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="eventos-eture-${currentDay()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
