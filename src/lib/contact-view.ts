/**
 * Columnas y vistas de la tabla de contactos.
 *
 * Sin dependencias del servidor: lo usan la página y el componente de cliente.
 */

export const CONTACT_COLUMNS = [
  { key: "empresa", label: "Empresa" },
  { key: "cargo", label: "Cargo" },
  { key: "telefono", label: "Teléfono" },
  { key: "pais", label: "País" },
  { key: "listas", label: "Listas" },
  { key: "estado", label: "Estado" },
  { key: "direccion", label: "Dirección" },
  { key: "permiso", label: "Origen del permiso" },
  { key: "ultimo", label: "Último envío" },
  { key: "alta", label: "Alta" },
] as const;

export type ContactColumn = (typeof CONTACT_COLUMNS)[number]["key"];

export const DEFAULT_COLUMNS: ContactColumn[] = ["empresa", "listas", "estado", "direccion", "alta"];

const KEYS = new Set<string>(CONTACT_COLUMNS.map((column) => column.key));

/** Las columnas pedidas en la dirección, en el orden de la tabla. Sin ninguna válida, las de siempre. */
export function parseColumns(value: string | undefined | null): ContactColumn[] {
  const asked = new Set((value ?? "").split(",").filter((key) => KEYS.has(key)));
  if (asked.size === 0) return DEFAULT_COLUMNS;
  return CONTACT_COLUMNS.map((column) => column.key).filter((key) => asked.has(key));
}

const VIEW_PARAMS = ["q", "status", "listId", "verification", "consent", "companyId", "cols"];

/** De una dirección, sólo lo que define una vista: fuera la página y lo desconocido. */
export function cleanViewQuery(query: string): string {
  const given = new URLSearchParams(query);
  const kept = new URLSearchParams();
  for (const name of VIEW_PARAMS) {
    const value = given.get(name);
    if (value) kept.set(name, value);
  }
  return kept.toString();
}
