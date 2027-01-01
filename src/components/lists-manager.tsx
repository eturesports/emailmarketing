"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card, Input, LinkButton, Textarea } from "./ui";
import { IconList, IconPlus } from "./icons";
import { ColorPicker, LIST_COLORS, ListActions, type ListSummary } from "./list-actions";

export type { ListSummary };
import { formatNumber } from "@/lib/utils";

export function ListsManager({ lists, canDeleteContacts }: { lists: ListSummary[]; canDeleteContacts: boolean }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [color, setColor] = useState(LIST_COLORS[0]);
  const [notice, setNotice] = useState<string | null>(null);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: String(form.get("name") ?? ""),
        description: String(form.get("description") ?? "") || undefined,
        color,
      }),
    });

    setSaving(false);

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido crear la lista.");
      return;
    }

    setCreating(false);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <LinkButton href="/importar?nueva" variant="secondary">
          Importar lista
        </LinkButton>
        <Button onClick={() => setCreating((value) => !value)}>
          <IconPlus size={16} />
          Nueva lista
        </Button>
      </div>

      {creating ? (
        <Card className="animate-in p-5">
          <form onSubmit={create} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="list-name">
                  Nombre
                </label>
                <Input id="list-name" name="name" required autoFocus placeholder="Newsletter mensual" />
              </div>
              <div>
                <span className="label">Color</span>
                <ColorPicker value={color} onChange={setColor} />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="list-description">
                Descripción
              </label>
              <Textarea id="list-description" name="description" rows={2} placeholder="Para qué sirve esta lista…" />
            </div>

            {error ? <Alert tone="danger">{error}</Alert> : null}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Creando…" : "Crear lista"}
              </Button>
            </div>
          </form>
        </Card>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {lists.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <IconList size={28} className="text-ink-faint" />
            <h3 className="text-sm font-medium">Todavía no hay listas</h3>
            <p className="max-w-sm text-sm text-ink-muted">
              Las listas agrupan contactos para poder enviarles campañas: prensa, patrocinadores, jugadores…
            </p>
          </div>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lists.map((list) => (
            <Card key={list.id} className="group relative p-5 transition-colors hover:border-brand-soft">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
                  <Link href={`/listas/${list.id}`} className="min-w-0">
                    <h3 className="truncate text-sm font-medium text-ink group-hover:text-brand">
                      {list.name}
                    </h3>
                  </Link>
                </div>
              </div>

              {list.description ? (
                <p className="mt-2 line-clamp-2 text-xs text-ink-muted">{list.description}</p>
              ) : null}

              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-xl font-medium tabular-nums">{formatNumber(list.contactCount)}</span>
                <span className="text-xs text-ink-faint">contactos</span>
              </div>

              {list.campaignCount > 0 ? (
                <p className="mt-1 text-xs text-ink-faint">
                  Usada en {list.campaignCount} campaña(s)
                </p>
              ) : null}

              <div className="-mx-2 -mb-2 mt-3 flex justify-end border-t border-line-soft pt-2">
                <ListActions list={list} canDeleteContacts={canDeleteContacts} onDeleted={setNotice} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
