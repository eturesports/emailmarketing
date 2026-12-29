"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

/** Dónde se mira el correo: en un ordenador o en un teléfono. */
export type PreviewDevice = "desktop" | "mobile";

const BASE_STYLE =
  "body{margin:0;padding:20px;background:#fff;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1d1d1f}img{max-width:100%;height:auto}";

/** El documento que se pinta: el HTML tal cual si ya es una página entera, o envuelto en una mínima. */
export function previewDocument(html: string): string {
  if (/<html[\s>]/i.test(html)) return html;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${BASE_STYLE}</style></head><body>${html}</body></html>`;
}

/** Botones para elegir entre las vistas (código, ordenador, teléfono…). */
export function ViewTabs<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-surface-3 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`tap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
            value === option.value ? "bg-canvas text-ink shadow-sm" : "text-ink-muted hover:text-ink"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export const DEVICE_OPTIONS: { value: PreviewDevice; label: string }[] = [
  { value: "desktop", label: "Ordenador" },
  { value: "mobile", label: "Teléfono" },
];

/** El HTML del correo tal como queda tras escribir sobre él en la vista con diseño. */
function serialize(doc: Document, original: string): string {
  // Un correo que no era una página entera se guarda sin la envoltura de la vista previa.
  if (!/<html[\s>]/i.test(original)) return doc.body.innerHTML;
  const doctype = original.match(/^\s*<!doctype[^>]*>/i)?.[0].trim();
  return `${doctype ? `${doctype}\n` : ""}${doc.documentElement.outerHTML}`;
}

/**
 * El correo pintado con su diseño, al ancho de un ordenador o de un teléfono.
 *
 * Va en un iframe con sandbox: no ejecuta scripts ni hereda los estilos del
 * panel, y su ancho es el de la pantalla que imita, así que las reglas del
 * correo para pantallas pequeñas se aplican de verdad.
 *
 * Con `onChange` se puede escribir sobre el correo: los textos se cambian ahí
 * mismo y el HTML se actualiza conservando el diseño.
 */
/** Lo que el editor puede pedirle a la vista con diseño. */
export type EmailPreviewHandle = {
  /** Pone un trozo de HTML donde está el cursor dentro del correo. */
  insert: (html: string) => void;
};

export function EmailPreview({
  html,
  device,
  heightClass = "h-[60dvh]",
  onChange,
  ref,
}: {
  ref?: Ref<EmailPreviewHandle>;
  html: string;
  device: PreviewDevice;
  heightClass?: string;
  onChange?: (html: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // Lo último que salió de esta vista: si el HTML que llega es ese mismo, el
  // iframe no se repinta y el cursor se queda donde estaba.
  const emitted = useRef<string | null>(null);
  const latest = useRef({ html, onChange });
  const [shown, setShown] = useState(() => previewDocument(html));

  useEffect(() => {
    latest.current = { html, onChange };
    if (html !== emitted.current) setShown(previewDocument(html));
  }, [html, onChange]);

  // Dónde estaba el cursor dentro del correo: pulsar un botón del editor se lo lleva.
  const caret = useRef<Range | null>(null);

  function emit(doc: Document) {
    const next = serialize(doc, latest.current.html);
    emitted.current = next;
    latest.current.onChange?.(next);
  }

  function makeEditable() {
    const doc = frame.current?.contentDocument;
    caret.current = null;
    if (!doc || !latest.current.onChange) return;
    doc.designMode = "on";
    doc.addEventListener("input", () => emit(doc));
    doc.addEventListener("selectionchange", () => {
      const selection = doc.getSelection();
      if (selection && selection.rangeCount > 0) caret.current = selection.getRangeAt(0).cloneRange();
    });
  }

  useImperativeHandle(ref, () => ({
    insert(fragment: string) {
      const doc = frame.current?.contentDocument;
      const selection = doc?.getSelection();
      if (!doc || !selection || !latest.current.onChange) return;
      frame.current?.contentWindow?.focus();
      selection.removeAllRanges();
      if (caret.current && doc.contains(caret.current.startContainer)) {
        selection.addRange(caret.current);
      } else {
        // Sin cursor conocido, al final del correo.
        selection.selectAllChildren(doc.body);
        selection.collapseToEnd();
      }
      doc.execCommand("insertHTML", false, fragment);
      if (selection.rangeCount > 0) caret.current = selection.getRangeAt(0).cloneRange();
      emit(doc);
    },
  }));

  const mobile = device === "mobile";
  // La misma estructura en las dos vistas: al cambiar de una a otra el iframe
  // solo cambia de ancho, no se vuelve a cargar.
  return (
    <div className={`${heightClass} ${mobile ? "flex justify-center overflow-hidden bg-surface-2 py-4" : "overflow-x-auto overflow-y-hidden bg-white"}`}>
      <div className={mobile ? "h-full w-[390px] max-w-[calc(100%-1.5rem)] overflow-hidden rounded-[2rem] border-[6px] border-ink bg-white" : "h-full min-w-[680px]"}>
        <iframe
          ref={frame}
          title={mobile ? "Vista previa en teléfono" : "Vista previa en ordenador"}
          // Sin permiso para scripts: el correo no ejecuta nada. El mismo origen
          // solo se concede cuando se edita, para poder leer lo que se escribe.
          sandbox={onChange ? "allow-same-origin" : ""}
          srcDoc={shown}
          onLoad={makeEditable}
          className="block size-full border-0 bg-white"
        />
      </div>
    </div>
  );
}
