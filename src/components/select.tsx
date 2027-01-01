"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { IconCheck, IconChevronDown } from "./icons";

/**
 * Desplegable con lista propia.
 *
 * Se usa igual que un `<select>`: hijos `<option>`, `value`, `onChange`, `name`.
 * Por debajo sigue habiendo un `<select>` de verdad, que es el que guarda el
 * valor, viaja en los formularios y avisa de los cambios. Con ratón se tapa y
 * se pinta una lista con el estilo de la casa; en el móvil se deja el selector
 * del teléfono, que ahí es mejor que cualquier lista dibujada.
 */

type Option = { value: string; label: string; disabled: boolean };

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function optionsOf(children: React.ReactNode): Option[] {
  const found: Option[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ children?: React.ReactNode; value?: string | number; disabled?: boolean }>(child)) return;
    if (child.type === React.Fragment || child.type === "optgroup") {
      found.push(...optionsOf(child.props.children));
    } else if (child.type === "option") {
      const label = textOf(child.props.children);
      found.push({ value: String(child.props.value ?? label), label, disabled: Boolean(child.props.disabled) });
    }
  });
  return found;
}

type Props = React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Sin el aspecto de campo de formulario: quien lo usa trae sus propias clases. */
  bare?: boolean;
};

export const Select = React.forwardRef<HTMLSelectElement, Props>(function Select(
  { className, children, bare = false, onChange, value, defaultValue, disabled, ...props },
  forwarded,
) {
  const native = React.useRef<HTMLSelectElement | null>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();

  const options = optionsOf(children);
  // Sin `value`, el valor lo lleva el <select>: se copia aquí para pintarlo.
  const [own, setOwn] = React.useState(() => String(defaultValue ?? options.find((option) => !option.disabled)?.value ?? options[0]?.value ?? ""));
  const current = value !== undefined ? String(value) : own;
  const chosen = options.find((option) => option.value === current);

  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const [place, setPlace] = React.useState<{ left: number; top?: number; bottom?: number; minWidth: number; maxHeight: number } | null>(null);
  const typed = React.useRef({ text: "", at: 0 });

  function setRefs(node: HTMLSelectElement | null) {
    native.current = node;
    if (typeof forwarded === "function") forwarded(node);
    else if (forwarded) forwarded.current = node;
  }

  function show() {
    const box = button.current?.getBoundingClientRect();
    if (!box || disabled) return;
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up = below < 200 && above > below;
    setPlace({
      left: Math.max(8, Math.min(box.left, window.innerWidth - 8 - Math.max(box.width, 180))),
      ...(up ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }),
      minWidth: Math.max(box.width, 180),
      maxHeight: Math.max(140, Math.min(320, up ? above : below)),
    });
    setActive(Math.max(0, options.findIndex((option) => option.value === current)));
    setOpen(true);
  }

  function hide(focus = true) {
    setOpen(false);
    if (focus) button.current?.focus();
  }

  /** El cambio se hace en el <select> de verdad, para que `onChange` y los formularios lo vean. */
  function choose(option: Option) {
    hide();
    const node = native.current;
    if (!node || option.disabled) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(node, option.value);
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function move(step: number) {
    if (options.length === 0) return;
    let next = active;
    for (let tries = 0; tries < options.length; tries += 1) {
      next = (next + step + options.length) % options.length;
      if (!options[next].disabled) break;
    }
    setActive(next);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    // Abierta, las teclas son suyas: Escape no debe cerrar también la ventana de detrás.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      hide();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (event.key === "Tab") {
      hide(false);
    } else if (event.key.length === 1) {
      // Escribir lleva a la primera opción que empieza así.
      const now = Date.now();
      typed.current = { text: now - typed.current.at < 700 ? typed.current.text + event.key : event.key, at: now };
      const wanted = typed.current.text.toLowerCase();
      const index = options.findIndex((option) => !option.disabled && option.label.toLowerCase().startsWith(wanted));
      if (index >= 0) setActive(index);
    }
  }

  // Abierta: se cierra al pulsar fuera, y al moverse la página, porque dejaría de estar bajo su botón.
  React.useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const moved = (event: Event) => {
      if (!list.current?.contains(event.target as Node)) setOpen(false);
    };
    const resized = () => setOpen(false);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", resized);
    };
  }, [open]);

  React.useEffect(() => {
    if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  return (
    <>
      <select
        ref={setRefs}
        className={cn(!bare && "field appearance-none pr-8", className, "[@media(hover:hover)_and_(pointer:fine)]:hidden")}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        onChange={(event) => {
          setOwn(event.target.value);
          onChange?.(event);
        }}
        {...props}
      >
        {children}
      </select>

      <button
        ref={button}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={props["aria-label"]}
        title={props.title}
        disabled={disabled}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKeyDown}
        className={cn(
          !bare && "field",
          "hidden cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed",
          className,
          "[@media(hover:hover)_and_(pointer:fine)]:inline-flex",
          open && !bare && "border-brand shadow-[0_0_0_3px_var(--color-brand-tint)]",
        )}
      >
        <span className={cn("min-w-0 truncate", chosen?.disabled && "text-ink-faint")}>{chosen?.label ?? ""}</span>
        <IconChevronDown size={14} className={cn("shrink-0 text-ink-faint transition-transform duration-200", open && "rotate-180")} />
      </button>

      {open && place
        ? createPortal(
            <div
              ref={list}
              id={listId}
              role="listbox"
              aria-label={props["aria-label"]}
              className="select-list fixed z-[200] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-canvas p-1.5 text-sm shadow-[0_16px_50px_rgba(0,0,0,0.12)]"
              style={{ ...place, maxWidth: "min(26rem, calc(100vw - 16px))", transformOrigin: place.top === undefined ? "bottom left" : "top left" }}
            >
              {options.map((option, index) => {
                const selected = option.value === current;
                return (
                  <div
                    key={`${option.value}-${index}`}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={option.disabled || undefined}
                    data-active={index === active}
                    // Sin quitarle el foco al botón: el teclado sigue funcionando.
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => !option.disabled && index !== active && setActive(index)}
                    onClick={() => !option.disabled && choose(option)}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2",
                      index === active && !option.disabled && "bg-surface-3",
                      selected ? "font-medium text-brand" : "text-ink",
                      option.disabled && "cursor-default text-ink-faint",
                    )}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    {selected && !option.disabled ? <IconCheck size={14} className="shrink-0" /> : null}
                  </div>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
});
