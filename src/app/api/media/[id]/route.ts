import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

/**
 * Sirve una imagen de correo. Es pública, como cualquier imagen de un correo, y
 * no cambia nunca (su dirección es la huella de su contenido), así que la
 * caché la guarda para siempre y casi ninguna visita llega hasta aquí.
 */
export async function GET(_request: NextRequest, { params }: Params) {
  const id = (await params).id.replace(/\.[a-z]+$/i, "");
  const image = /^[a-f0-9]{32}$/.test(id) ? await prisma.mailImage.findUnique({ where: { id } }) : null;

  if (!image) {
    return new NextResponse("No encontrada", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  }
  return new NextResponse(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.mime,
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
