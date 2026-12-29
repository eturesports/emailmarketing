/**
 * Las marcas con las que se escribe. Cada remitente lleva una, y de ella salen
 * el nombre que firma el pie del correo y el aspecto de la página de baja.
 *
 * `host` es el dominio propio de la marca: por él pasan sus enlaces y en él se
 * abre su página de baja, en cuanto apunta a esta aplicación (ver
 * `getTrackingBaseUrl`).
 */
export const BRANDS = {
  ETURE: { label: "Eture Sports", color: "#9f1b20", logo: "/isotipo.svg", logoWide: true, host: null },
  ERST: { label: "European Recruiting Soccer Tour", color: "#2903a6", logo: "/brands/erst.svg", logoWide: false, host: "email.europeanrecruiting.com" },
} as const;

export type BrandKey = keyof typeof BRANDS;

export const BRAND_KEYS = Object.keys(BRANDS) as BrandKey[];

export function brandKey(value: string | null | undefined): BrandKey {
  return value && value in BRANDS ? (value as BrandKey) : "ETURE";
}

/** La marca que le toca a una dirección nueva, por su dominio. */
export function brandForEmail(email: string): BrandKey {
  return /europeanrecruiting/i.test(email) ? "ERST" : "ETURE";
}

/**
 * El nombre que cierra el correo. Eture usa el de los ajustes (se puede
 * cambiar en Cuenta); las demás marcas, el suyo. La dirección postal es la misma.
 */
export function brandIdentity<T extends { company: string; address: string; reasons?: Partial<Record<BrandKey, string>> }>(
  identity: T,
  brand: string | null | undefined,
): T & { reason: string } {
  const key = brandKey(brand);
  // La frase del pie es de cada marca.
  const reason = identity.reasons?.[key] ?? "";
  return key === "ETURE" ? { ...identity, reason } : { ...identity, company: BRANDS[key].label, reason };
}
