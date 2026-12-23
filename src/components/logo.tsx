import { cn } from "@/lib/utils";

/** El isotipo de Eture (la cabeza de toro), tal cual: no se recolorea. */
export function Logo({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/isotipo.svg" alt="" height={size} width={Math.round(size * 1.4)} className={cn("shrink-0", className)} />
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <Logo />
      <div className="leading-tight">
        <p className="text-sm font-medium tracking-tight text-ink">Eture Mailer</p>
        <p className="text-xs text-ink-faint">Eture Sports</p>
      </div>
    </div>
  );
}
