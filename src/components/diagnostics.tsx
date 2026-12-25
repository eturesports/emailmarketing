import type { Check } from "@/lib/deliverability";
import { Badge, Card } from "./ui";
import { IconAlert, IconCheck } from "./icons";

const MARK = {
  ok: { className: "bg-success-soft text-success", icon: <IconCheck size={13} /> },
  warn: { className: "bg-warning-soft text-warning", icon: <IconAlert size={13} /> },
  fail: { className: "bg-danger-soft text-danger", icon: <IconAlert size={13} /> },
  unknown: { className: "bg-surface-3 text-ink-faint", icon: <span className="text-xs">?</span> },
} as const;

/** Lista de comprobaciones, lo grave primero; cada una se despliega con su explicación. */
export function Diagnostics({ checks, issues, action }: { checks: Check[]; issues: number; action?: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 mt-8 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-medium">
          Diagnóstico {issues > 0 ? <Badge tone="danger">{issues}</Badge> : null}
        </h2>
        {action}
      </div>
      <Card className="divide-y divide-line-soft">
        {checks.map((check) => {
          const mark = MARK[check.state];
          return (
            <details key={check.id} className="group px-5 py-3" open={check.state === "fail"}>
              <summary className="flex cursor-pointer list-none items-center gap-3 text-sm">
                <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${mark.className}`}>{mark.icon}</span>
                <span className="flex-1">{check.label}</span>
                <span className="text-xs text-ink-faint group-open:hidden">Ver</span>
              </summary>
              <p className="ml-8 mt-2 break-words text-sm text-ink-muted">{check.detail}</p>
            </details>
          );
        })}
      </Card>
    </section>
  );
}
