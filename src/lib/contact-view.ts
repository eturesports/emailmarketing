/**
 * Columnas y vistas de la tabla de contactos.
 *
 * Sin dependencias del servidor: lo usan la página y el componente de cliente.
 */

export const CONTACT_COLUMNS = [
  { key: "tipo", label: "Tipo" },
  { key: "empresa", label: "Universidad" },
  { key: "cargo", label: "Rol" },
  { key: "equipo", label: "Equipo" },
  { key: "liga", label: "Liga" },
  { key: "telefono", label: "Teléfono" },
  { key: "pais", label: "País" },
  { key: "listas", label: "Listas" },
  { key: "estado", label: "Estado" },
  { key: "buzon", label: "Buzón comprobado" },
  { key: "direccion", label: "Dirección" },
  { key: "permiso", label: "Origen del permiso" },
  { key: "ultimo", label: "Último envío" },
  { key: "alta", label: "Alta" },
] as const;

export type ContactColumn = (typeof CONTACT_COLUMNS)[number]["key"];

export const DEFAULT_COLUMNS: ContactColumn[] = ["tipo", "empresa", "equipo", "liga", "cargo", "telefono", "estado", "buzon"];

const KEYS = new Set<string>(CONTACT_COLUMNS.map((column) => column.key));

/** Las columnas pedidas en la dirección, en el orden de la tabla. Sin ninguna válida, las de siempre. */
export function parseColumns(value: string | undefined | null): ContactColumn[] {
  const asked = new Set((value ?? "").split(",").filter((key) => KEYS.has(key)));
  if (asked.size === 0) return DEFAULT_COLUMNS;
  return CONTACT_COLUMNS.map((column) => column.key).filter((key) => asked.has(key));
}

const VIEW_PARAMS = ["q", "status", "listId", "verification", "consent", "companyId", "kind", "cols", "sort", "dir"];

// --- Orden --------------------------------------------------------------------

/** Por qué columnas se puede ordenar, y qué dato de la base ordena cada una. */
export const CONTACT_SORTS = {
  contacto: "email",
  tipo: "kind",
  empresa: "company",
  cargo: "jobTitle",
  equipo: "team",
  liga: "league",
  pais: "country",
  estado: "status",
  ultimo: "lastSentAt",
  alta: "createdAt",
} as const;

export type ContactSortKey = keyof typeof CONTACT_SORTS;
export type ContactSort = { key: ContactSortKey; dir: "asc" | "desc" };

export function parseSort(key: string | undefined | null, dir: string | undefined | null): ContactSort | null {
  if (!key || !(key in CONTACT_SORTS)) return null;
  return { key: key as ContactSortKey, dir: dir === "desc" ? "desc" : "asc" };
}

// --- Filtros a medida ---------------------------------------------------------

/** Los datos por los que se puede filtrar con una condición propia. */
export const FILTER_FIELDS = [
  { key: "nombre", label: "Nombre", column: "firstName", kind: "text" },
  { key: "apellidos", label: "Apellidos", column: "lastName", kind: "text" },
  { key: "email", label: "Email", column: "email", kind: "text" },
  { key: "empresa", label: "Universidad", column: "company", kind: "text" },
  { key: "cargo", label: "Rol", column: "jobTitle", kind: "text" },
  { key: "equipo", label: "Equipo", column: "team", kind: "text" },
  { key: "liga", label: "Liga", column: "league", kind: "text" },
  { key: "telefono", label: "Teléfono", column: "phone", kind: "text" },
  { key: "pais", label: "País", column: "country", kind: "text" },
  { key: "permiso", label: "Origen del permiso", column: "consentSource", kind: "text" },
  { key: "alta", label: "Alta", column: "createdAt", kind: "date" },
  { key: "ultimo", label: "Último envío", column: "lastSentAt", kind: "date" },
] as const;

export const FILTER_OPS = {
  text: [
    { key: "contiene", label: "contiene", value: true },
    { key: "no_contiene", label: "no contiene", value: true },
    { key: "es", label: "es", value: true },
    { key: "vacio", label: "está vacío", value: false },
    { key: "no_vacio", label: "no está vacío", value: false },
  ],
  date: [
    { key: "antes", label: "antes del", value: true },
    { key: "despues", label: "desde el", value: true },
    { key: "vacio", label: "está vacío", value: false },
    { key: "no_vacio", label: "no está vacío", value: false },
  ],
} as const;

export type ContactCondition = { field: string; op: string; value: string };

/** Una condición viaja en la dirección como `campo:operador:valor`. */
export function encodeCondition({ field, op, value }: ContactCondition): string {
  return `${field}:${op}:${value}`;
}

/** Las condiciones válidas de la dirección; lo que no se entiende se ignora. */
export function parseConditions(raw: string | string[] | undefined | null): ContactCondition[] {
  const list = raw === undefined || raw === null ? [] : Array.isArray(raw) ? raw : [raw];
  const conditions: ContactCondition[] = [];
  for (const item of list.slice(0, 12)) {
    const [field, op, ...rest] = item.split(":");
    const value = rest.join(":").trim().slice(0, 120);
    const definition = FILTER_FIELDS.find((candidate) => candidate.key === field);
    const operator = definition ? FILTER_OPS[definition.kind].find((candidate) => candidate.key === op) : null;
    if (!definition || !operator) continue;
    if (operator.value && !value) continue;
    if (definition.kind === "date" && operator.value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) continue;
    conditions.push({ field, op, value: operator.value ? value : "" });
  }
  return conditions;
}

/** Cómo se lee una condición, para su etiqueta. */
export function describeCondition({ field, op, value }: ContactCondition): string {
  const definition = FILTER_FIELDS.find((candidate) => candidate.key === field);
  if (!definition) return "";
  const operator = FILTER_OPS[definition.kind].find((candidate) => candidate.key === op);
  return `${definition.label} ${operator?.label ?? ""}${value ? ` ${value}` : ""}`;
}

/** De una dirección, sólo lo que define una vista: fuera la página y lo desconocido. */
export function cleanViewQuery(query: string): string {
  const given = new URLSearchParams(query);
  const kept = new URLSearchParams();
  for (const name of VIEW_PARAMS) {
    const value = given.get(name);
    if (value) kept.set(name, value);
  }
  for (const condition of parseConditions(given.getAll("f"))) kept.append("f", encodeCondition(condition));
  return kept.toString();
}
