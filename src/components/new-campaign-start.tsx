"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, LinkButton, Spinner } from "./ui";

/**
 * «Nueva campaña» abre el editor directamente: se crea un borrador vacío y se
 * entra en él. Se hace aquí, en el navegador, y no al cargar la página en el
 * servidor, porque los enlaces se precargan y cada precarga crearía un borrador.
 */
export function NewCampaignStart({ listId, templateId }: { listId?: string; templateId?: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Nueva campaña",
        blank: true,
        ...(templateId ? { templateId } : {}),
        ...(listId ? { listIds: [listId] } : {}),
      }),
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "No se ha podido crear la campaña.");
        router.replace(`/campanas/${data.campaign.id}`);
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "No se ha podido crear la campaña."));
  }, [router, listId, templateId]);

  if (error) {
    return (
      <div className="space-y-3">
        <Alert tone="danger">{error}</Alert>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/remitentes">Ir a Remitentes</LinkButton>
          <LinkButton href="/campanas" variant="secondary">
            Volver a campañas
          </LinkButton>
        </div>
      </div>
    );
  }

  return (
    <p role="status" className="flex items-center gap-2 py-10 text-sm text-ink-muted">
      <Spinner /> Abriendo el editor…
    </p>
  );
}
