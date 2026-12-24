"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardHeader, Textarea } from "./ui";
import { formatDateTime } from "@/lib/utils";

export type NoteItem = { id: string; body: string; author: string | null; createdAt: string; mine: boolean };

/** Las notas del equipo sobre un contacto o una empresa, la más reciente arriba. */
export function NotesPanel({
  notes,
  target,
  canDeleteAny,
  onChange,
}: {
  notes: NoteItem[];
  target: { contactId: string } | { companyId: string };
  canDeleteAny: boolean;
  /** Quien enseña las notas sin recargar la página (el panel lateral) las vuelve a pedir aquí. */
  onChange?: () => void;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const response = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, ...target }),
    });
    setSaving(false);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido guardar la nota.");
      return;
    }
    setBody("");
    onChange?.();
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("¿Borrar esta nota?")) return;
    const response = await fetch(`/api/notes/${id}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido borrar la nota.");
      return;
    }
    onChange?.();
    router.refresh();
  }

  return (
    <Card>
      <CardHeader title="Notas" description="Lo que el equipo quiere recordar: una llamada, un acuerdo, un aviso." />
      <form onSubmit={add} className="space-y-2 px-5 py-4">
        <Textarea
          rows={2}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Escribe una nota…"
          aria-label="Nueva nota"
          maxLength={4000}
          className="resize-y"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-danger">{error}</span>
          <Button type="submit" size="sm" disabled={saving || !body.trim()}>
            {saving ? "Guardando…" : "Añadir nota"}
          </Button>
        </div>
      </form>
      {notes.length === 0 ? null : (
        <ul className="divide-y divide-line-soft border-t border-line">
          {notes.map((note) => (
            <li key={note.id} className="px-5 py-3">
              <p className="whitespace-pre-wrap text-sm text-ink">{note.body}</p>
              <p className="mt-1 flex items-center gap-2 text-xs text-ink-faint">
                <span>
                  {note.author ?? "Alguien del equipo"} · {formatDateTime(note.createdAt)}
                </span>
                {note.mine || canDeleteAny ? (
                  <button type="button" onClick={() => remove(note.id)} className="hover:text-danger">
                    Borrar
                  </button>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
