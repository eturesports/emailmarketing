"use client";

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

/**
 * El correo pintado con su diseño, al ancho de un ordenador o de un teléfono.
 *
 * Va en un iframe con sandbox: no ejecuta scripts ni hereda los estilos del
 * panel, y su ancho es el de la pantalla que imita, así que las reglas del
 * correo para pantallas pequeñas se aplican de verdad.
 */
export function EmailPreview({ html, device, heightClass = "h-[60dvh]" }: { html: string; device: PreviewDevice; heightClass?: string }) {
  const frame = (
    <iframe title={device === "mobile" ? "Vista previa en teléfono" : "Vista previa en ordenador"} sandbox="" srcDoc={previewDocument(html)} className="block size-full border-0 bg-white" />
  );

  if (device === "mobile") {
    return (
      <div className={`flex justify-center overflow-hidden bg-surface-2 py-4 ${heightClass}`}>
        <div className="h-full w-[390px] max-w-[calc(100%-1.5rem)] overflow-hidden rounded-[2rem] border-[6px] border-ink bg-white">{frame}</div>
      </div>
    );
  }
  // En una pantalla estrecha el correo conserva el ancho de un ordenador y se
  // desplaza de lado: si se encogiese, se vería como en un teléfono.
  return (
    <div className={`overflow-x-auto overflow-y-hidden bg-white ${heightClass}`}>
      <div className="h-full min-w-[680px]">{frame}</div>
    </div>
  );
}
