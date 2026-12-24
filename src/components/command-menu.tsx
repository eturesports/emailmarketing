"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  IconBuilding,
  IconList,
  IconMail,
  IconPlus,
  IconSearch,
  IconTemplate,
  IconUpload,
  IconUsers,
} from "./icons";
import { COMMAND_MENU_EVENT, NAV } from "./sidebar";
import { cn } from "@/lib/utils";

/**
 * Menú de comandos: Cmd+K o Ctrl+K abre un buscador centrado desde el que se
 * llega a cualquier pantalla o registro sin tocar el ratón.
 *
 * Se monta una sola vez en el layout del panel, fuera de la plantilla de página
 * (`page-in` anima con `transform`, y dentro de ella `position: fixed` dejaría
 * de referirse a la ventana).
 */

type IconComponent = (props: { className?: string; size?: number }) => React.ReactNode;

type Item = {
  key: string;
  group: string;
  title: string;
  subtitle?: string | null;
  href: string;
  icon: IconComponent;
};

type RemoteResult = {
  type: "contact" | "company" | "campaign" | "list" | "template";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
};

const ACTIONS: Item[] = [
  { key: "a:contacto", group: "Acciones", title: "Añadir contacto", href: "/contactos", icon: IconPlus },
  { key: "a:importar", group: "Acciones", title: "Importar contactos", href: "/importar", icon: IconUpload },
  { key: "a:campana", group: "Acciones", title: "Nueva campaña", href: "/campanas/nueva", icon: IconPlus },
];

const PAGES: Item[] = NAV.map((entry) => ({
  key: `n:${entry.href}`,
  group: "Ir a",
  title: entry.label,
  href: entry.href,
  icon: entry.icon,
}));

const REMOTE: Record<RemoteResult["type"], { group: string; icon: IconComponent }> = {
  contact: { group: "Contactos", icon: IconUsers },
  company: { group: "Empresas", icon: IconBuilding },
  campaign: { group: "Campañas", icon: IconMail },
  list: { group: "Listas", icon: IconList },
  template: { group: "Plantillas", icon: IconTemplate },
};

/** Sin mayúsculas ni tildes: «campanas» encuentra «Campañas». */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function CommandMenu() {
  const router = useRouter();
  const baseId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Lo que tenía el foco al abrir, para devolvérselo al cerrar.
  const triggerRef = useRef<HTMLElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<RemoteResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  const show = useCallback(() => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // De golpe y no en el siguiente repintado: lo que se teclee justo después de
    // abrir (o de cerrar) tiene que caer ya donde toca.
    flushSync(() => {
      setQuery("");
      setRemote([]);
      setLoading(false);
      setActive(0);
      setOpen(true);
    });
  }, []);

  const close = useCallback(() => flushSync(() => setOpen(false)), []);

  // Atajo global y botón «Buscar» de la barra lateral.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) close();
        else show();
        return;
      }
      // Aquí y no en el buscador: Esc cierra aunque el foco se haya ido a otra parte.
      if (open && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(COMMAND_MENU_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(COMMAND_MENU_EVENT, show);
    };
  }, [open, show, close]);

  // Abierto: foco en el buscador y la página de detrás no se desplaza.
  // Se hace todo en el mismo efecto, sin esperas: cerrar y volver a abrir
  // seguido no puede dejar el foco fuera del buscador.
  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      // Al cerrar, el foco vuelve a donde estaba (salvo que se haya navegado).
      const trigger = triggerRef.current;
      triggerRef.current = null;
      if (trigger && document.contains(trigger)) trigger.focus();
    };
  }, [open]);

  const term = query.trim();
  const searching = term.length >= 2;

  // Búsqueda en el servidor, con una pausa corta para no pedir en cada tecla.
  // Cada petición nueva cancela la anterior: nunca gana una respuesta vieja.
  useEffect(() => {
    if (!open || !searching) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as { results?: RemoteResult[] };
        setRemote(data.results ?? []);
        setLoading(false);
      } catch {
        if (controller.signal.aborted) return;
        setRemote([]);
        setLoading(false);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, searching, term]);

  const items = useMemo<Item[]>(() => {
    const needle = fold(query);
    if (!needle) return [...ACTIONS, ...PAGES];

    const commands = [...ACTIONS, ...PAGES].filter((item) => fold(item.title).includes(needle));
    const records = searching
      ? remote.map((result) => ({
          key: `${result.type}:${result.id}`,
          group: REMOTE[result.type].group,
          title: result.title,
          subtitle: result.subtitle,
          href: result.href,
          icon: REMOTE[result.type].icon,
        }))
      : [];
    return [...commands, ...records];
  }, [query, remote, searching]);

  const groups = useMemo(() => {
    const out: { name: string; items: { item: Item; index: number }[] }[] = [];
    items.forEach((item, index) => {
      let group = out.find((entry) => entry.name === item.group);
      if (!group) {
        group = { name: item.group, items: [] };
        out.push(group);
      }
      group.items.push({ item, index });
    });
    return out;
  }, [items]);

  // Los grupos reordenan la lista (los de un mismo tipo van juntos), así que el
  // teclado recorre el orden en que se ven, no el de `items`.
  const ordered = useMemo(() => groups.flatMap((group) => group.items.map((entry) => entry.item)), [groups]);
  const current = Math.min(active, Math.max(0, ordered.length - 1));
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, current, ordered]);

  const go = (item: Item | undefined) => {
    if (!item) return;
    setOpen(false);
    triggerRef.current = null;
    router.push(item.href);
  };

  const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (ordered.length) setActive((current + 1) % ordered.length);
        break;
      case "ArrowUp":
        event.preventDefault();
        if (ordered.length) setActive((current - 1 + ordered.length) % ordered.length);
        break;
      case "Home":
        if (ordered.length) {
          event.preventDefault();
          setActive(0);
        }
        break;
      case "End":
        if (ordered.length) {
          event.preventDefault();
          setActive(ordered.length - 1);
        }
        break;
      case "Enter":
        event.preventDefault();
        go(ordered[current]);
        break;
      case "Tab":
        // El buscador es lo único enfocable del diálogo: el foco no sale de él.
        event.preventDefault();
        break;
    }
  };

  if (!open) return null;

  const listId = `${baseId}-list`;
  let position = -1;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div className="cmdk-backdrop absolute inset-0 bg-ink/40" onClick={close} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menú de comandos"
        // Pulsar en una fila o en el pie no le quita el foco al buscador.
        onMouseDown={(event) => {
          if (event.target !== inputRef.current) event.preventDefault();
        }}
        className="cmdk-panel relative flex max-h-[min(34rem,72vh)] w-full max-w-xl flex-col overflow-hidden rounded-[18px] border border-line bg-surface shadow-[0_16px_50px_rgba(0,0,0,0.12)]"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <IconSearch size={18} className="shrink-0 text-ink-faint" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Buscar en Eture Mailer"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={ordered.length ? optionId(current) : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Busca un contacto, una empresa, una campaña..."
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              setQuery(value);
              setActive(0);
              if (value.trim().length >= 2) setLoading(true);
              else {
                setLoading(false);
                setRemote([]);
              }
            }}
            onKeyDown={onInputKey}
            className="h-13 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-faint"
          />
          {loading ? (
            <span
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-ink-muted"
            />
          ) : null}
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label="Resultados" className="min-h-0 flex-1 overflow-y-auto p-2">
          {groups.map((group, groupIndex) => {
            const headingId = `${baseId}-g-${groupIndex}`;
            return (
              <div key={group.name} role="group" aria-labelledby={headingId} className="pb-1">
                <p id={headingId} className="px-3 pb-1 pt-2 text-xs font-medium text-ink-faint">
                  {group.name}
                </p>
                {group.items.map(({ item }) => {
                  position += 1;
                  const index = position;
                  const selected = index === current;
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.key}
                      id={optionId(index)}
                      role="option"
                      aria-selected={selected}
                      onMouseMove={() => {
                        if (!selected) setActive(index);
                      }}
                      onClick={() => go(item)}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                        selected ? "bg-surface-3 text-ink" : "text-ink-muted",
                      )}
                    >
                      <Icon size={16} className={cn("shrink-0", selected ? "text-brand" : "text-ink-faint")} />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="text-ink">{item.title}</span>
                        {item.subtitle ? <span className="ml-2 text-xs text-ink-faint">{item.subtitle}</span> : null}
                      </span>
                      {selected ? (
                        <kbd aria-hidden="true" className="shrink-0 font-sans text-xs text-ink-faint">
                          Enter
                        </kbd>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}

          {ordered.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-ink-muted">{loading ? "Buscando..." : "Sin resultados"}</p>
          ) : null}
        </div>

        {/* Para lectores de pantalla: cuántos resultados hay tras cada búsqueda. */}
        <p className="sr-only" role="status" aria-live="polite">
          {loading ? "Buscando" : ordered.length === 0 ? "Sin resultados" : `${ordered.length} resultados`}
        </p>

        <div className="flex items-center gap-4 border-t border-line bg-surface-2 px-4 py-2 text-xs text-ink-faint" aria-hidden="true">
          <span>↑ ↓ para moverte</span>
          <span>Enter para abrir</span>
          <span className="ml-auto">Esc para cerrar</span>
        </div>
      </div>
    </div>
  );
}
