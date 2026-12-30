import { LinkTabs } from "./charts";

const TABS = [
  { key: "todos", label: "Todos", href: "/contactos" },
  { key: "bajas", label: "Bajas", href: "/bajas" },
  { key: "rebotes", label: "Rebotes", href: "/rebotes" },
  { key: "bloqueados", label: "Bloqueados", href: "/bloqueados" },
];

/** Las caras de la agenda: todos, quienes se dieron de baja, los rebotados y los bloqueados. */
export function ContactTabs({ current }: { current: "todos" | "bajas" | "rebotes" | "bloqueados" }) {
  return <LinkTabs tabs={TABS} current={current} />;
}
