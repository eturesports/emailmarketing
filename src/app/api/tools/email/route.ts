import { type NextRequest } from "next/server";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { verifyEmail } from "@/lib/verify";
import { VERIFICATION_LABELS } from "@/lib/constants";

export const dynamic = "force-dynamic";

/** Comprueba una dirección suelta, sin guardarla. */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();
    const value = (request.nextUrl.searchParams.get("q") ?? "").trim();
    if (!value || value.length > 320) throw new ApiError(400, "Escribe una dirección de correo.");
    const result = await verifyEmail(value);
    return { ...result, label: VERIFICATION_LABELS[result.verification] };
  });
}
