import { cn } from "@/lib/utils";

/**
 * Gráficos en SVG, dibujados en el servidor: una línea, un medidor y un anillo.
 * No hace falta una librería para esto y así no viaja nada al navegador.
 */

export function LineChart({
  values,
  labels,
  height = 96,
  className,
  title,
}: {
  values: number[];
  /** Etiqueta del primer y del último punto. */
  labels?: [string, string];
  height?: number;
  className?: string;
  title: string;
}) {
  const width = 600;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const y = (value: number) => height - 6 - (value / max) * (height - 12);
  const points = values.map((value, index) => `${(index * step).toFixed(1)},${y(value).toFixed(1)}`);
  const line = values.length > 1 ? `M${points.join(" L")}` : `M0,${y(values[0] ?? 0)} L${width},${y(values[0] ?? 0)}`;

  return (
    <figure className={cn("w-full", className)}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={title}>
        <path d={`${line} L${width},${height} L0,${height} Z`} className="fill-brand-tint" />
        <path d={line} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" className="stroke-brand" strokeLinejoin="round" />
      </svg>
      {labels ? (
        <figcaption className="mt-1.5 flex justify-between text-xs text-ink-faint">
          <span>{labels[0]}</span>
          <span>{labels[1]}</span>
        </figcaption>
      ) : null}
    </figure>
  );
}

const TONES = { success: "stroke-success", warning: "stroke-warning", danger: "stroke-danger" } as const;

/** Medidor de media circunferencia, de 0 a 100. */
export function Gauge({ value, tone, size = 220 }: { value: number; tone: keyof typeof TONES; size?: number }) {
  const radius = 80;
  const length = Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, value)) / 100) * length;

  return (
    <div className="relative" style={{ width: size }}>
      <svg viewBox="0 0 200 112" className="block w-full" role="img" aria-label={`Puntuación ${value} de 100`}>
        <path d="M20,100 A80,80 0 0 1 180,100" fill="none" strokeWidth={14} strokeLinecap="round" className="stroke-surface-3" />
        <path
          d="M20,100 A80,80 0 0 1 180,100"
          fill="none"
          strokeWidth={14}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${length}`}
          className={TONES[tone]}
        />
      </svg>
      <p className="absolute inset-x-0 bottom-0 text-center text-4xl font-medium tabular-nums tracking-tight text-ink">{value}</p>
    </div>
  );
}

export type Slice = { label: string; value: number; className: string; dot: string };

/** Anillo con su leyenda al lado. */
export function Donut({ slices, title }: { slices: Slice[]; title: string }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = 42;
  const length = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 120 120" className="size-36 -rotate-90" role="img" aria-label={title}>
        <circle cx="60" cy="60" r={radius} fill="none" strokeWidth={16} className="stroke-surface-3" />
        {total > 0
          ? slices.map((slice) => {
              const dash = (slice.value / total) * length;
              const circle = (
                <circle
                  key={slice.label}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  strokeWidth={16}
                  strokeDasharray={`${dash} ${length - dash}`}
                  strokeDashoffset={-offset}
                  className={slice.className}
                />
              );
              offset += dash;
              return circle;
            })
          : null}
      </svg>
      <ul className="space-y-1.5 text-sm">
        {slices.map((slice) => (
          <li key={slice.label} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-full", slice.dot)} />
            <span className="text-ink-muted">{slice.label}</span>
            <span className="font-medium tabular-nums text-ink">{slice.value.toLocaleString("es-ES")}</span>
            <span className="text-xs tabular-nums text-ink-faint">
              {total > 0 ? `${Math.round((slice.value / total) * 100)} %` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Pestañas que son enlaces: el filtro viaja en la dirección. */
export function LinkTabs({ tabs, current }: { tabs: Array<{ href: string; label: string; key: string }>; current: string }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <a
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "tap -mb-px inline-flex items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
            tab.key === current ? "border-brand font-medium text-brand" : "border-transparent text-ink-muted hover:text-ink",
          )}
        >
          {tab.label}
        </a>
      ))}
    </div>
  );
}

/** Anterior / Siguiente, con el recuento. */
export function Pager({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (page: number) => string }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const link = "tap inline-flex items-center rounded-full border border-line px-3 py-1.5 text-sm text-ink transition-colors hover:bg-surface-2";
  const off = "tap inline-flex items-center rounded-full border border-line-soft px-3 py-1.5 text-sm text-ink-faint";

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-muted">
      <span className="tabular-nums">
        {from.toLocaleString("es-ES")} a {to.toLocaleString("es-ES")} de {total.toLocaleString("es-ES")}
      </span>
      <div className="flex gap-2">
        {page > 1 ? <a className={link} href={hrefFor(page - 1)}>Anterior</a> : <span className={off}>Anterior</span>}
        {to < total ? <a className={link} href={hrefFor(page + 1)}>Siguiente</a> : <span className={off}>Siguiente</span>}
      </div>
    </div>
  );
}
