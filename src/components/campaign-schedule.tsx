"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { type Autopilot, allDayAutopilot, defaultAutopilot } from "@/lib/autopilot";
import { Alert, Button } from "./ui";
import { Modal } from "./modal";
import { AutopilotEditor, autopilotProblem } from "./autopilot-editor";

/**
 * Cambiar el horario y el ritmo de una campaña que ya está en marcha. Lo que
 * queda por enviar sigue el horario nuevo desde la siguiente pasada.
 */
export function CampaignSchedule({
  id,
  autopilot,
  businessHoursOnly,
  ratePerHour,
  remaining,
}: {
  id: string;
  autopilot: Autopilot | null;
  businessHoursOnly: boolean;
  ratePerHour: number;
  remaining: number;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<{ autopilot: Autopilot; sendRatePerHour: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/campaigns/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => ({}));
      setError(data?.error ?? "No se ha podido cambiar el horario.");
      return;
    }
    setDraft(null);
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          setError(null);
          // Sin horario propio, se parte del que la campaña ya tenía.
          setDraft({ autopilot: autopilot ?? (businessHoursOnly ? defaultAutopilot() : allDayAutopilot()), sendRatePerHour: ratePerHour });
        }}
      >
        Cambiar horario
      </Button>

      {draft ? (
        <Modal
          title="Horario de envío"
          size="lg"
          onClose={() => setDraft(null)}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                Cancelar
              </Button>
              <Button type="button" disabled={busy || autopilotProblem(draft.autopilot) !== null} onClick={save}>
                {busy ? "Guardando…" : "Guardar horario"}
              </Button>
            </>
          }
        >
          <div className="space-y-4 pb-2">
            <p className="text-sm text-ink-muted">
              Se aplica a lo que queda por enviar, desde el siguiente lote. Lo ya enviado no cambia. Si la campaña está pausada, sigue pausada hasta que la reanudes.
            </p>
            <AutopilotEditor
              autopilot={draft.autopilot}
              ratePerHour={draft.sendRatePerHour}
              recipients={remaining}
              onChange={(next) => setDraft((current) => (current ? { ...current, autopilot: next } : current))}
              onRate={(sendRatePerHour) => setDraft((current) => (current ? { ...current, sendRatePerHour } : current))}
            />
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
