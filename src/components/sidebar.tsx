"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useEffect, useState } from "react";
import { Wordmark } from "./logo";
import {
  IconActivity,
  IconBolt,
  IconBuilding,
  IconChart,
  IconChevronDown,
  IconFlame,
  IconGauge,
  IconInbox,
  IconShield,
  IconTool,
  IconDashboard,
  IconList,
  IconLogout,
  IconMail,
  IconSearch,
  IconSend,
  IconSettings,
  IconTemplate,
  IconUpload,
  IconUsers,
} from "./icons";
import { cn, initials } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: (props: { className?: string }) => React.ReactNode;
  /** Título del grupo que empieza con esta entrada. */
  group?: string;
  /** Va dentro del desplegable «Más». */
  more?: boolean;
  /** Se llega desde otra pantalla: sale en el buscador, no en el menú. */
  hidden?: boolean;
};

export const NAV: readonly NavItem[] = [
  { href: "/panel", label: "Resumen", icon: IconDashboard },
  { href: "/campanas", label: "Campañas", icon: IconMail },
  { href: "/plantillas", label: "Plantillas", icon: IconTemplate },
  { href: "/contactos", label: "Contactos", icon: IconUsers },
  { href: "/empresas", label: "Empresas", icon: IconBuilding },
  { href: "/analiticas", label: "Analíticas", icon: IconChart, group: "Productos" },
  { href: "/calentamiento", label: "Calentamiento", icon: IconFlame },
  { href: "/verificacion", label: "Verificación", icon: IconShield },
  { href: "/entregabilidad", label: "Entregabilidad", icon: IconGauge, more: true },
  { href: "/actividad", label: "Actividad", icon: IconActivity, more: true },
  { href: "/remitentes", label: "Remitentes", icon: IconSend, more: true },
  { href: "/correos", label: "Correos enviados", icon: IconInbox, more: true },
  { href: "/eventos", label: "Eventos", icon: IconBolt, more: true },
  { href: "/herramientas", label: "Herramientas", icon: IconTool, more: true },
  { href: "/ajustes", label: "Cuenta", icon: IconSettings, group: "Cuenta" },
  { href: "/listas", label: "Listas", icon: IconList, hidden: true },
  { href: "/bajas", label: "Bajas", icon: IconUsers, hidden: true },
  { href: "/rebotes", label: "Rebotes", icon: IconUsers, hidden: true },
  { href: "/bloqueados", label: "Bloqueados", icon: IconShield, hidden: true },
  { href: "/importar", label: "Importar", icon: IconUpload, hidden: true },
];

/** Pantallas que cuelgan de Contactos: lo mantienen marcado en el menú. */
const UNDER_CONTACTS = ["/listas", "/bajas", "/rebotes", "/bloqueados", "/importar"];

/** El menú de comandos escucha este evento en `window` para abrirse. */
export const COMMAND_MENU_EVENT = "eture:command-menu";

export type SidebarUser = {
  name: string | null;
  email: string;
  imageUrl: string | null;
  roleLabel: string;
};

export function Sidebar({ user, quota }: { user: SidebarUser; quota: { sent: number; limit: number } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const remaining = Math.max(0, quota.limit - quota.sent);
  const percent = quota.limit > 0 ? Math.min(100, (quota.sent / quota.limit) * 100) : 0;

  // En Mac el atajo es Cmd+K; en el resto, Ctrl+K. Se decide en el navegador:
  // el servidor no sabe en qué teclado se va a pulsar.
  const [shortcut, setShortcut] = useState("Ctrl K");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘K");
  }, []);

  const search = (
    <div className="px-3 pb-3">
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          window.dispatchEvent(new Event(COMMAND_MENU_EVENT));
        }}
        aria-keyshortcuts="Meta+K Control+K"
        className="flex w-full items-center gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink"
      >
        <IconSearch size={16} className="shrink-0 text-ink-faint" />
        <span className="flex-1 text-left">Buscar</span>
        <kbd className="font-sans text-xs text-ink-faint">{shortcut}</kbd>
      </button>
    </div>
  );

  const isActive = (href: string) =>
    // `/campanas/abc` debe marcar "Campañas", pero `/panel` no debe activarse
    // desde `/paneles`: de ahí la comprobación del separador.
    pathname === href ||
    pathname.startsWith(`${href}/`) ||
    (href === "/contactos" && UNDER_CONTACTS.some((path) => pathname === path || pathname.startsWith(`${path}/`)));

  const link = (item: NavItem) => {
    const active = isActive(item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "tap flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
          active ? "bg-surface-3 font-medium text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink",
        )}
      >
        <Icon className={active ? "text-brand" : ""} />
        {item.label}
      </Link>
    );
  };

  const visible = NAV.filter((item) => !item.hidden);
  const extra = visible.filter((item) => item.more);
  // Abierto si el usuario lo abrió, o si la pantalla actual está dentro.
  const showMore = moreOpen || extra.some((item) => isActive(item.href));

  const nav = (
    <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-3">
      {visible.map((item) => {
        if (item.more) return null;
        return (
          <React.Fragment key={item.href}>
            {item.group === "Cuenta" ? (
              <>
                <button
                  type="button"
                  aria-expanded={showMore}
                  onClick={() => setMoreOpen(!showMore)}
                  className="tap flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
                >
                  <IconChevronDown className={cn("transition-transform", showMore ? "rotate-180" : "")} />
                  Más
                </button>
                {showMore ? extra.map(link) : null}
              </>
            ) : null}
            {item.group ? <p className="px-3 pb-1 pt-4 text-xs font-medium text-ink-faint">{item.group}</p> : null}
            {link(item)}
          </React.Fragment>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="border-t border-line p-3">
      <div className="mb-3 rounded-lg bg-surface-2 p-3">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-medium text-ink-muted">Capacidad (24 h)</span>
          <span className="tabular-nums text-ink">
            {quota.sent}/{quota.limit}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div
            className={cn("h-full rounded-full", percent > 85 ? "bg-warning" : "bg-brand")}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-1.5 text-xs text-ink-faint">Quedan {remaining} envíos entre todos los remitentes</p>
      </div>

      <div className="flex items-center gap-2.5 rounded-lg px-1 py-1.5">
        {user.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.imageUrl} alt="" className="size-8 shrink-0 rounded-full" />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-xs font-medium">
            {initials(user.name ?? user.email)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-ink">{user.name ?? user.email}</p>
          <p className="truncate text-xs text-ink-faint">{user.roleLabel}</p>
        </div>
        {/* Formulario y no enlace: un GET a /logout lo dispararía el prefetch
            del navegador y cerraría la sesión sin que nadie pulse nada. */}
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            title="Cerrar sesión"
            className="rounded-md p-1.5 text-ink-faint transition-colors hover:bg-surface-2 hover:text-danger"
          >
            <IconLogout size={16} />
            <span className="sr-only">Cerrar sesión</span>
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      {/* Barra superior en móvil */}
      <div className="safe-top glass-bar sticky top-0 z-30 flex items-center justify-between border-b border-line px-4 py-3 lg:hidden">
        <Wordmark />
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label="Abrir menú"
          className="tap flex min-w-11 items-center justify-center rounded-md p-2 text-ink-muted hover:bg-surface-2"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="drawer-backdrop absolute inset-0 bg-ink/40"
            onClick={() => setOpen(false)}
          />
          <aside className="menu-panel safe-top absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col overflow-y-auto overscroll-contain border-r border-line bg-surface pb-[env(safe-area-inset-bottom)] [&>nav]:flex-none [&>nav]:overflow-visible">
            <div className="px-4 pb-4">
              <Wordmark />
            </div>
            {search}
            {nav}
            {footer}
          </aside>
        </div>
      ) : null}

      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <div className="px-4 py-5">
          <Wordmark />
        </div>
        {search}
        {nav}
        {footer}
      </aside>
    </>
  );
}
