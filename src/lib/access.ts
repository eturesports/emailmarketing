/**
 * Quién entra en la plataforma.
 *
 * Las cuentas de un dominio autorizado entran directamente. Cualquier otra
 * cuenta de Google puede pedir acceso: queda pendiente, sin sesión y sin ver
 * nada, hasta que el propietario la aprueba en Ajustes.
 */
export type AccessDecision =
  /** Entra: abre sesión. */
  | "enter"
  /** Cuenta de fuera que entra por primera vez: se registra su solicitud. */
  | "request"
  /** Ya lo pidió y el propietario aún no ha contestado. */
  | "pending"
  /** Rechazada, desactivada o sin permiso. */
  | "blocked"
  /** Demasiadas solicitudes sin contestar: no se admiten más. */
  | "full";

/** Tope de solicitudes sin contestar, para que nadie llene la lista desde fuera. */
export const MAX_PENDING_REQUESTS = 50;

export type AccessState = { isActive: boolean; accessRequestedAt: Date | null; accessApprovedAt: Date | null };

export function isPending(user: AccessState): boolean {
  return !user.isActive && user.accessRequestedAt !== null && user.accessApprovedAt === null;
}

export function accessDecision(input: {
  /** La dirección está en un dominio o en la lista de direcciones autorizadas. */
  allowed: boolean;
  existing: AccessState | null;
  pendingCount: number;
}): AccessDecision {
  const { allowed, existing, pendingCount } = input;

  if (!existing) {
    if (allowed) return "enter";
    return pendingCount >= MAX_PENDING_REQUESTS ? "full" : "request";
  }
  if (!existing.isActive) return isPending(existing) ? "pending" : "blocked";
  return allowed || existing.accessApprovedAt !== null ? "enter" : "blocked";
}
