import { LinkTabs } from "./charts";

const TABS = [
  { key: "todos", label: "Todos", href: "/contactos" },
  { key: "bajas", label: "Bajas", href: "/bajas" },
  { key: "rebotes", label: "Rebotes", href: "/rebotes" },
  { key: "bloqueados", label: "Bloqueados", href: "/bloqueados" },
  { key: "listas", label: "Listas", href: "/listas" },
];

/** Las caras de la agenda: todos, quienes se dieron de baja, los rebotados, los bloqueados y las listas. */
export function ContactTabs({ current }: { current: "todos" | "bajas" | "rebotes" | "bloqueados" | "listas" }) {
  return <LinkTabs tabs={TABS} current={current} />;
}
