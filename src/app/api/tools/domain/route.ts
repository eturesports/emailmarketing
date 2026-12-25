import { type NextRequest } from "next/server";
import { ApiError, requireApiUser } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { deliverabilityScore, diagnose, lookupDomain } from "@/lib/deliverability";
import { isValidEmail } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** Comprueba SPF, DKIM, DMARC y listas negras de un dominio o de una dirección. */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    await requireApiUser();
    const value = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
    const email = isValidEmail(value) ? value : null;
    const domain = email ? email.split("@")[1] : value.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!DOMAIN.test(domain)) throw new ApiError(400, "Escribe un dominio (ejemplo.com) o una dirección de correo.");

    const facts = await lookupDomain(domain, { fresh: true });
    // Sin dirección no tiene sentido opinar sobre si el buzón es genérico.
    const checks = diagnose(email ?? `persona@${domain}`, facts).filter((check) => email || check.id !== "role");
    return { domain, score: deliverabilityScore(checks), checks };
  });
}
