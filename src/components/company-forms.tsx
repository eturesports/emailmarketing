"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardHeader, Field, Input, Textarea } from "./ui";

/** Alta rápida de una empresa desde la lista. */
export function NewCompanyForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const response = await fetch("/api/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(data.error ?? "No se ha podido crear la empresa.");
      return;
    }
    router.push(`/empresas/${data.company.id}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>Añadir empresa</Button>;

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center justify-end gap-2">
      <Input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Nombre de la empresa"
        aria-label="Nombre de la empresa"
        maxLength={160}
        className="w-60"
      />
      <Button type="submit" disabled={!name.trim()}>
        Crear
      </Button>
      <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
        Cancelar
      </Button>
      {error ? <p className="w-full text-right text-xs text-danger">{error}</p> : null}
    </form>
  );
}

export type CompanyForm = { id: string; name: string; website: string | null; country: string | null; about: string | null };

/** Los datos de una empresa, en su ficha. */
export function CompanyEditor({ company, contactCount }: { company: CompanyForm; contactCount: number }) {
  const router = useRouter();
  const [form, setForm] = useState(company);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const set = (key: keyof CompanyForm, value: string) => setForm((current) => ({ ...current, [key]: value }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    const response = await fetch(`/api/companies/${company.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name, website: form.website, country: form.country, about: form.about }),
    });
    setSaving(false);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setMessage({ tone: "error", text: data.error ?? "No se han podido guardar los cambios." });
      return;
    }
    setMessage({ tone: "ok", text: "Cambios guardados." });
    router.refresh();
  }

  async function remove() {
    const warning =
      contactCount > 0
        ? `¿Borrar «${company.name}»? Sus ${contactCount} contacto(s) no se borran: se quedan sin empresa.`
        : `¿Borrar «${company.name}»?`;
    if (!confirm(warning)) return;
    const response = await fetch(`/api/companies/${company.id}`, { method: "DELETE" });
    if (response.ok) router.push("/empresas");
    else setMessage({ tone: "error", text: "No se ha podido borrar la empresa." });
  }

  return (
    <Card>
      <CardHeader title="Datos de la empresa" description="El nombre se cambia también en todos sus contactos." />
      <form onSubmit={save} className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2">
          <Input value={form.name} onChange={(event) => set("name", event.target.value)} maxLength={160} required />
        </Field>
        <Field label="Web">
          <Input
            value={form.website ?? ""}
            onChange={(event) => set("website", event.target.value)}
            placeholder="example.edu"
            maxLength={200}
          />
        </Field>
        <Field label="País">
          <Input value={form.country ?? ""} onChange={(event) => set("country", event.target.value)} maxLength={80} />
        </Field>
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea
            rows={3}
            value={form.about ?? ""}
            onChange={(event) => set("about", event.target.value)}
            maxLength={2000}
            className="resize-y"
          />
        </Field>
        <div className="flex items-center justify-between gap-3 sm:col-span-2">
          <Button type="button" variant="danger" size="sm" onClick={remove}>
            Borrar empresa
          </Button>
          <div className="flex items-center gap-3">
            {message ? (
              <span className={message.tone === "ok" ? "text-xs text-success" : "text-xs text-danger"}>
                {message.text}
              </span>
            ) : null}
            <Button type="submit" disabled={saving || !form.name.trim()}>
              {saving ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
