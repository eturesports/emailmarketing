import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { CONTACT_STATUS, VERIFICATION } from "@/lib/constants";
import { safeEqual } from "@/lib/crypto";
import { removeMemberships } from "@/lib/list-membership";
import { isValidEmail, normalizeEmail } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  action: z.enum(["preview", "bounced", "block"]),
  emails: z.array(z.string().max(320)).min(1).max(2_000),
});

const MANUAL_REASON = "Rebotado manualmente: rebotó en envíos anteriores";

/**
 * Retirar direcciones sin pasar por la pantalla, para un encargo puntual.
 *
 * Sólo marca como rebotadas (y saca de las listas) o bloquea: no borra ni
 * añade contactos. Está cerrado salvo que el servidor tenga AUTOMATION_KEY y
 * AUTOMATION_UNTIL (una fecha): pasada esa fecha deja de responder aunque la
 * clave siga puesta.
 */
export async function POST(request: NextRequest) {
  const key = process.env.AUTOMATION_KEY ?? "";
  const until = Date.parse(process.env.AUTOMATION_UNTIL ?? "");
  if (key.length < 32 || !(until > Date.now())) return NextResponse.json({ error: "Cerrado." }, { status: 503 });
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ") || !safeEqual(header.slice(7), key)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
  const { action } = parsed.data;
  const emails = [...new Set(parsed.data.emails.map(normalizeEmail).filter(isValidEmail))];

  const contacts = await prisma.contact.findMany({ where: { email: { in: emails } }, select: { id: true, status: true, _count: { select: { memberships: true } } } });
  const ids = contacts.map((contact) => contact.id);
  const summary = {
    given: emails.length,
    contacts: contacts.length,
    inLists: contacts.filter((contact) => contact._count.memberships > 0).length,
    active: contacts.filter((contact) => contact.status === CONTACT_STATUS.SUBSCRIBED).length,
  };
  if (action === "preview") return NextResponse.json(summary);

  // Quien ya constaba como baja o queja conserva su estado: es más fuerte.
  const status = action === "bounced" ? CONTACT_STATUS.BOUNCED : CONTACT_STATUS.UNSUBSCRIBED;
  const [blocked, changed] = await prisma.$transaction([
    prisma.suppression.createMany({ data: emails.map((email) => ({ email, status })), skipDuplicates: true }),
    prisma.contact.updateMany({
      where: { id: { in: ids }, status: CONTACT_STATUS.SUBSCRIBED },
      data:
        action === "bounced"
          ? { status, bouncedAt: new Date(), verification: VERIFICATION.INVALID, verificationReason: MANUAL_REASON, verifiedAt: new Date() }
          : { status, unsubscribedAt: new Date() },
    }),
  ]);
  const removed = action === "bounced" ? await removeMemberships({ contactId: { in: ids } }) : 0;
  return NextResponse.json({ ...summary, blocked: blocked.count, changed: changed.count, removed });
}
