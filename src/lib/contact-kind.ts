/**
 * Qué es cada contacto para Eture: coach (con su universidad y su rol),
 * player o parent. Sin dependencias del servidor: lo usan páginas y cliente.
 */
export const CONTACT_KINDS = [
  { key: "COACH", label: "Coach", tone: "brand" },
  { key: "PLAYER", label: "Player", tone: "info" },
  { key: "PARENT", label: "Parent", tone: "warning" },
] as const;

export type ContactKind = (typeof CONTACT_KINDS)[number]["key"];

const WORDS: Record<ContactKind, string[]> = {
  COACH: ["coach", "coaches", "entrenador", "entrenadora", "entrenadores", "universidad", "university", "college", "staff"],
  PLAYER: ["player", "players", "jugador", "jugadora", "jugadores", "athlete", "atleta", "student", "estudiante"],
  PARENT: ["parent", "parents", "padre", "madre", "padres", "father", "mother", "guardian", "tutor", "tutora", "familia", "family"],
};

export function isContactKind(value: unknown): value is ContactKind {
  return CONTACT_KINDS.some((kind) => kind.key === value);
}

/** El tipo que dice un texto libre («Head coach», «Jugadora», «parent»); null si no dice ninguno. */
export function parseContactKind(text: string | null | undefined): ContactKind | null {
  const words = (text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const kind of CONTACT_KINDS) if (words.some((word) => WORDS[kind.key].includes(word))) return kind.key;
  return null;
}

export function contactKindLabel(kind: string | null | undefined): string | null {
  return CONTACT_KINDS.find((entry) => entry.key === kind)?.label ?? null;
}
