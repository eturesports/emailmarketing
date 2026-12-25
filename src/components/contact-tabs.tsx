import { LinkTabs } from "./charts";

const TABS = [
  { key: "todos", label: "Todos", href: "/contactos" },
  { key: "bajas", label: "Bajas", href: "/contactos?status=UNSUBSCRIBED" },
  { key: "bloqueados", label: "Bloqueados", href: "/bloqueados" },
  { key: "listas", label: "Listas", href: "/listas" },
];

/** Las cuatro caras de la agenda: todos, quienes se dieron de baja, los bloqueados y las listas. */
export function ContactTabs({ current }: { current: "todos" | "bajas" | "bloqueados" | "listas" }) {
  return <LinkTabs tabs={TABS} current={current} />;
}
