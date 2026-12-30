"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "./ui";
import type { EmailKind } from "@/lib/email-kind";

export function SplitListButton({ listId, kind, name }: { listId: string; kind: EmailKind; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/lists/${listId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, name }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { id?: string; error?: string } | null;
    if (!response?.ok || !data?.id) {
      setBusy(false);
      setError(data?.error ?? "No se ha podido crear la lista.");
      return;
    }
    router.push(`/listas/${data.id}`);
  }

  return (
    <div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={create}>
        {busy ? "Creando…" : "Crear lista"}
      </Button>
      {error ? <p role="alert" className="mt-1 text-xs text-danger">{error}</p> : null}
    </div>
  );
}
