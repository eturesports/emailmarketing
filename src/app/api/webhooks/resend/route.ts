import { NextResponse, type NextRequest } from "next/server";
import { getResendWebhookSecret } from "@/lib/settings";
import { verifyResendWebhook, type ResendWebhookEvent } from "@/lib/resend";
import { handleResendEvent } from "@/lib/resend-events";

export const dynamic = "force-dynamic";

/**
 * Webhook de Resend.
 *
 * Es la pieza que Gmail no puede dar: cuando un correo rebota de forma
 * permanente o alguien lo marca como spam, Resend lo notifica aquí y el
 * contacto se retira solo de futuros envíos. Sin esto, la base se degrada
 * campaña a campaña y la reputación del dominio con ella.
 *
 * Configúralo en Resend → Webhooks apuntando a
 * `{APP_URL}/api/webhooks/resend`, y pega el secreto en Ajustes.
 */
export async function POST(request: NextRequest) {
  const secret = await getResendWebhookSecret();
  if (!secret) {
    return NextResponse.json({ error: "El webhook de Resend no está configurado." }, { status: 503 });
  }

  // La firma se calcula sobre el cuerpo tal cual llegó, así que hay que leerlo
  // como texto antes de convertirlo a JSON.
  const rawBody = await request.text();

  const valid = verifyResendWebhook(
    secret,
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    rawBody,
  );

  if (!valid) {
    return NextResponse.json({ error: "Firma no válida." }, { status: 401 });
  }

  let event: ResendWebhookEvent;
  try {
    event = JSON.parse(rawBody) as ResendWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Cuerpo no válido." }, { status: 400 });
  }

  try {
    await handleResendEvent(event);
  } catch (error) {
    console.error("[webhook/resend]", error);
    // Con un 500 Resend lo reintenta más tarde. Perder el aviso de un rebote o de
    // una queja dejaría al contacto en la lista y al freno sin datos.
    return NextResponse.json({ error: "No se ha podido procesar el aviso." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
