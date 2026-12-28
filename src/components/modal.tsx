"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./icons";

/**
 * Ventana emergente. Se cierra con Escape, con la X o pulsando fuera, y en el
 * móvil ocupa el ancho de la pantalla y desplaza su contenido por dentro.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg";
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // La función de cerrar cambia en cada pintado de quien abre la ventana; se
  // guarda aparte para que el efecto de abajo corra una sola vez. Si corriese
  // en cada pintado, le quitaría el foco al campo en el que se escribe.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!mounted) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    // La página de debajo no se desplaza mientras la ventana está abierta.
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Un campo con el foco puesto al abrir lo conserva.
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [mounted]);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0 cursor-default bg-ink/30" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-canvas shadow-[0_16px_50px_rgba(0,0,0,0.16)] outline-none sm:rounded-3xl ${
          size === "lg" ? "sm:max-w-3xl" : "sm:max-w-xl"
        }`}
      >
        <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-5 sm:px-6">
          <h2 className="text-lg font-medium">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="tap -mr-2 flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-surface-3 hover:text-ink"
          >
            <IconClose size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 sm:px-6">{children}</div>
        {footer ? (
          <footer className="flex flex-wrap justify-end gap-2 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">{footer}</footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** Interruptor de sí o no, como los de los ajustes del teléfono. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
        checked ? "bg-brand" : "bg-line"
      }`}
      // El área que se toca es mayor que el dibujo, sin mover lo de alrededor.
      style={{ minHeight: 24 }}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
  );
}
