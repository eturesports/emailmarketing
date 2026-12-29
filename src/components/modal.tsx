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

  // Se va por donde vino: la salida se pinta antes de avisar a quien la abrió.
  const [closing, setClosing] = useState(false);
  const leaving = useRef(false);
  function dismiss(after = EXIT_MS) {
    if (leaving.current) return;
    leaving.current = true;
    setClosing(true);
    window.setTimeout(() => close.current(), reducedMotion() ? 0 : after);
  }
  const dismissRef = useRef(dismiss);
  useEffect(() => {
    dismissRef.current = dismiss;
  });

  // En el teléfono la hoja se arrastra hacia abajo por su cabecera para cerrarla.
  const scrim = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ startY: number; active: boolean; samples: { y: number; t: number }[] } | null>(null);

  function onDragStart(event: React.PointerEvent<HTMLElement>) {
    if (!isSheet() || (event.target as HTMLElement).closest("button")) return;
    drag.current = { startY: event.clientY, active: false, samples: [{ y: event.clientY, t: event.timeStamp }] };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onDragMove(event: React.PointerEvent<HTMLElement>) {
    const state = drag.current;
    const node = panel.current;
    if (!state || !node) return;
    const raw = event.clientY - state.startY;
    // Un margen antes de moverla, para que un toque no la desplace.
    if (!state.active && Math.abs(raw) < 8) return;
    state.active = true;
    state.samples.push({ y: event.clientY, t: event.timeStamp });
    if (state.samples.length > 5) state.samples.shift();
    // Hacia arriba no hay nada más: cede un poco y se resiste.
    const offset = raw < 0 ? -rubberband(-raw, node.offsetHeight) : raw;
    node.style.transition = "none";
    node.style.transform = `translateY(${offset}px)`;
    if (scrim.current) {
      scrim.current.style.transition = "none";
      scrim.current.style.opacity = String(Math.max(0, 1 - Math.max(0, offset) / node.offsetHeight));
    }
  }

  function onDragEnd(event: React.PointerEvent<HTMLElement>) {
    const state = drag.current;
    const node = panel.current;
    drag.current = null;
    if (!state?.active || !node) return;
    const first = state.samples[0];
    const last = state.samples[state.samples.length - 1];
    const elapsed = last.t - first.t;
    const velocity = elapsed > 0 ? ((last.y - first.y) / elapsed) * 1000 : 0;
    const offset = event.clientY - state.startY;
    // Decide adónde iba el gesto, no dónde se soltó.
    const goingAway = offset + project(velocity) > node.offsetHeight * 0.5;
    node.style.transition = `transform ${SETTLE_MS}ms var(--ease-standard)`;
    if (scrim.current) scrim.current.style.transition = `opacity ${SETTLE_MS}ms var(--ease-standard)`;
    if (goingAway) {
      node.style.transform = "translateY(100%)";
      if (scrim.current) scrim.current.style.opacity = "0";
      leaving.current = true;
      window.setTimeout(() => close.current(), reducedMotion() ? 0 : SETTLE_MS);
    } else {
      node.style.transform = "translateY(0)";
      if (scrim.current) scrim.current.style.opacity = "1";
    }
  }

  useEffect(() => {
    if (!mounted) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissRef.current();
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
      <button
        ref={scrim}
        type="button"
        aria-label="Cerrar"
        onClick={() => dismiss()}
        className={`modal-scrim absolute inset-0 cursor-default bg-ink/30 ${closing ? "is-closing" : ""}`}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`modal-panel ${closing ? "is-closing" : ""} relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-canvas shadow-[0_16px_50px_rgba(0,0,0,0.16)] outline-none sm:rounded-3xl ${
          size === "lg" ? "sm:max-w-3xl" : "sm:max-w-xl"
        }`}
      >
        <header
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          className="relative flex touch-none items-center justify-between gap-3 px-5 pb-2 pt-5 sm:touch-auto sm:px-6"
        >
          {/* El tirador de la hoja, solo en el teléfono. */}
          <span aria-hidden className="absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full bg-line sm:hidden" />
          <h2 className="text-lg font-medium">{title}</h2>
          <button
            type="button"
            onClick={() => dismiss()}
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

const EXIT_MS = 180;
const SETTLE_MS = 300;

function isSheet(): boolean {
  return window.matchMedia("(max-width: 639px)").matches;
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Hasta dónde llegaría un gesto soltado a esa velocidad (px/s), como la inercia del scroll. */
function project(velocity: number, rate = 0.998): number {
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** Cuanto más se pasa del límite, menos sigue al dedo. */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * overshoot);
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
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-60 ${
        checked ? "bg-brand" : "bg-line"
      }`}
      // El área que se toca es mayor que el dibujo, sin mover lo de alrededor.
      style={{ minHeight: 24 }}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform duration-200 ease-(--ease-standard) ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
  );
}
