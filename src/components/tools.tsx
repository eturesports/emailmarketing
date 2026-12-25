"use client";

import { useMemo, useState } from "react";
import { checkSpam, dedupeEmails, emailSize, htmlToText, mailtoLink, testSubject } from "@/lib/email-tools";
import { Badge, Button, Card, Input, Textarea } from "./ui";

type Tool = { key: string; name: string; description: string; render: () => React.ReactNode };

const TOOLS: Tool[] = [
  { key: "spam", name: "Detector de spam", description: "Encuentra las palabras y los hábitos que mandan un correo a spam.", render: () => <SpamTool /> },
  { key: "asunto", name: "Probador de asuntos", description: "Valora un asunto antes de enviarlo: longitud, mayúsculas, palabras de riesgo.", render: () => <SubjectTool /> },
  { key: "dominio", name: "Comprobar un dominio", description: "SPF, DKIM, DMARC y listas negras de cualquier dominio o dirección.", render: () => <DomainTool /> },
  { key: "direccion", name: "Comprobar una dirección", description: "¿Está bien escrita y su dominio acepta correo?", render: () => <EmailTool /> },
  { key: "duplicados", name: "Quitar duplicados", description: "Pega una lista de direcciones y quédate con las únicas y válidas.", render: () => <DedupeTool /> },
  { key: "tamano", name: "Tamaño del correo", description: "Gmail corta los correos de más de 102 KB. Comprueba el tuyo.", render: () => <SizeTool /> },
  { key: "texto", name: "HTML a texto", description: "La versión en texto plano de un correo en HTML.", render: () => <TextTool /> },
  { key: "mailto", name: "Enlace de correo", description: "Crea un enlace que abre un correo ya redactado.", render: () => <MailtoTool /> },
];

export function Tools() {
  const [active, setActive] = useState(TOOLS[0].key);
  const tool = TOOLS.find((entry) => entry.key === active) ?? TOOLS[0];

  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_1fr]">
      <nav className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Herramientas">
        {TOOLS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => setActive(entry.key)}
            aria-current={entry.key === active ? "true" : undefined}
            className={`shrink-0 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
              entry.key === active ? "border-brand-soft bg-brand-tint font-medium text-brand" : "border-line bg-surface text-ink hover:bg-surface-2"
            }`}
          >
            {entry.name}
          </button>
        ))}
      </nav>
      <Card className="p-5">
        <h2 className="text-base font-medium">{tool.name}</h2>
        <p className="mb-4 mt-1 text-sm text-ink-muted">{tool.description}</p>
        {tool.render()}
      </Card>
    </div>
  );
}

function Score({ value, good }: { value: number; good: "high" | "low" }) {
  const healthy = good === "high" ? value >= 75 : value <= 20;
  const poor = good === "high" ? value < 50 : value > 50;
  return <Badge tone={healthy ? "success" : poor ? "danger" : "warning"}>{value} de 100</Badge>;
}

function SpamTool() {
  const [text, setText] = useState("");
  const report = useMemo(() => checkSpam(text), [text]);
  return (
    <div className="space-y-3">
      <Textarea rows={8} value={text} onChange={(event) => setText(event.target.value)} placeholder="Pega aquí el asunto y el texto del correo" aria-label="Texto del correo" />
      {text.trim() ? (
        <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2">
            Riesgo de spam <Score value={report.score} good="low" />
          </p>
          {report.words.length === 0 && report.notes.length === 0 ? <p className="text-success">No se ha encontrado nada sospechoso.</p> : null}
          {report.words.length > 0 ? (
            <p className="flex flex-wrap gap-1.5">
              {report.words.map((entry) => (
                <Badge key={entry.word} tone="warning">
                  {entry.word}
                  {entry.count > 1 ? ` ×${entry.count}` : ""}
                </Badge>
              ))}
            </p>
          ) : null}
          <ul className="list-disc space-y-1 pl-5 text-ink-muted">
            {report.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function SubjectTool() {
  const [subject, setSubject] = useState("");
  const report = useMemo(() => testSubject(subject), [subject]);
  return (
    <div className="space-y-3">
      <Input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Escribe el asunto" aria-label="Asunto" />
      {subject.trim() ? (
        <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2">
            Valoración <Score value={report.score} good="high" />
            <span className="text-ink-faint">{report.length} caracteres</span>
          </p>
          <ul className="space-y-1">
            {report.issues.map((issue) => (
              <li key={issue} className="text-warning">{issue}</li>
            ))}
            {report.good.map((point) => (
              <li key={point} className="text-success">{point}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

type DomainResult = { domain: string; score: number; checks: Array<{ id: string; label: string; state: string; detail: string }> };

function useLookup<T>(path: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<T | null>(null);

  async function run(q: string) {
    setBusy(true);
    setError(null);
    setResult(null);
    const response = await fetch(`${path}?q=${encodeURIComponent(q)}`).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok || !data) setError(data?.error ?? "No se ha podido comprobar. Inténtalo de nuevo.");
    else setResult(data as T);
  }

  return { busy, error, result, run };
}

function LookupForm({ placeholder, busy, onSubmit }: { placeholder: string; busy: boolean; onSubmit: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onSubmit(value.trim());
      }}
    >
      <Input value={value} onChange={(event) => setValue(event.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <Button type="submit" disabled={busy || !value.trim()}>
        {busy ? "Comprobando…" : "Comprobar"}
      </Button>
    </form>
  );
}

const STATE_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { ok: "success", warn: "warning", fail: "danger", unknown: "neutral" };
const STATE_LABEL: Record<string, string> = { ok: "Bien", warn: "Aviso", fail: "Problema", unknown: "Sin comprobar" };

function DomainTool() {
  const { busy, error, result, run } = useLookup<DomainResult>("/api/tools/domain");
  return (
    <div className="space-y-3">
      <LookupForm placeholder="ejemplo.com o nombre@ejemplo.com" busy={busy} onSubmit={run} />
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      {result ? (
        <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2">
            {result.domain} <Score value={result.score} good="high" />
          </p>
          <ul className="divide-y divide-line-soft">
            {result.checks.map((check) => (
              <li key={check.id} className="py-2">
                <p className="flex items-center gap-2">
                  <Badge tone={STATE_TONE[check.state] ?? "neutral"}>{STATE_LABEL[check.state] ?? check.state}</Badge>
                  {check.label}
                </p>
                <p className="mt-1 break-words text-xs text-ink-muted">{check.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

type EmailResult = { email: string; verification: string; label: string; reason: string | null; suggestion: string | null };

function EmailTool() {
  const { busy, error, result, run } = useLookup<EmailResult>("/api/tools/email");
  const tone = result ? ({ VALID: "success", RISKY: "warning", INVALID: "danger" } as const)[result.verification as "VALID"] ?? "neutral" : "neutral";
  return (
    <div className="space-y-3">
      <LookupForm placeholder="nombre@ejemplo.com" busy={busy} onSubmit={run} />
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      {result ? (
        <div className="text-sm">
          <p className="flex items-center gap-2">
            {result.email} <Badge tone={tone}>{result.label}</Badge>
          </p>
          <p className="mt-1 text-ink-muted">{result.reason ?? "Está bien escrita y su dominio acepta correo."}</p>
          <p className="mt-2 text-xs text-ink-faint">No se guarda ni se le envía nada. No se puede saber desde fuera si el buzón concreto existe.</p>
        </div>
      ) : null}
    </div>
  );
}

function DedupeTool() {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const report = useMemo(() => dedupeEmails(text), [text]);
  return (
    <div className="space-y-3">
      <Textarea rows={7} value={text} onChange={(event) => { setText(event.target.value); setCopied(false); }} placeholder="Pega aquí las direcciones" aria-label="Lista de direcciones" />
      {text.trim() ? (
        <div className="space-y-2 text-sm">
          <p>
            <strong className="font-medium">{report.unique.length}</strong> únicas, {report.duplicates} repetidas, {report.invalid.length} no válidas.
          </p>
          <Textarea rows={6} readOnly value={report.unique.join("\n")} aria-label="Direcciones únicas" />
          <Button
            variant="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(report.unique.join("\n"));
              setCopied(true);
            }}
          >
            {copied ? "Copiadas" : "Copiar las únicas"}
          </Button>
          <p className="text-xs text-ink-faint">Todo se calcula en tu navegador: la lista no sale de tu ordenador.</p>
        </div>
      ) : null}
    </div>
  );
}

function SizeTool() {
  const [html, setHtml] = useState("");
  const size = useMemo(() => emailSize(html), [html]);
  return (
    <div className="space-y-3">
      <Textarea rows={8} value={html} onChange={(event) => setHtml(event.target.value)} placeholder="Pega aquí el HTML del correo" aria-label="HTML del correo" className="font-mono" />
      {html ? (
        <div className="text-sm">
          <p className="flex items-center gap-2">
            {(size.bytes / 1024).toLocaleString("es-ES", { maximumFractionDigits: 1 })} KB
            <Badge tone={size.clipped ? "danger" : size.percent > 80 ? "warning" : "success"}>{size.clipped ? "Gmail lo cortará" : "Cabe entero"}</Badge>
          </p>
          <p className="mt-1 text-ink-muted">
            {size.clipped
              ? "Supera los 102 KB: Gmail esconderá el final, incluido el enlace de baja. Quita estilos repetidos o secciones."
              : `Ocupa el ${Math.round(size.percent)} % del límite de 102 KB de Gmail. Las imágenes no cuentan: sólo el código.`}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function TextTool() {
  const [html, setHtml] = useState("");
  const text = useMemo(() => htmlToText(html), [html]);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Textarea rows={12} value={html} onChange={(event) => setHtml(event.target.value)} placeholder="Pega aquí el HTML" aria-label="HTML" className="font-mono" />
      <Textarea rows={12} readOnly value={text} placeholder="Aquí aparecerá el texto" aria-label="Texto plano" />
    </div>
  );
}

function MailtoTool() {
  const [fields, setFields] = useState({ to: "", cc: "", subject: "", body: "" });
  const [copied, setCopied] = useState(false);
  const link = fields.to.trim() ? mailtoLink(fields) : "";
  const set = (key: keyof typeof fields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFields((current) => ({ ...current, [key]: event.target.value }));
    setCopied(false);
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input value={fields.to} onChange={set("to")} placeholder="Para" aria-label="Para" />
        <Input value={fields.cc} onChange={set("cc")} placeholder="Con copia (opcional)" aria-label="Con copia" />
      </div>
      <Input value={fields.subject} onChange={set("subject")} placeholder="Asunto" aria-label="Asunto" />
      <Textarea rows={4} value={fields.body} onChange={set("body")} placeholder="Texto del correo" aria-label="Texto del correo" />
      {link ? (
        <div className="space-y-2">
          <Textarea rows={3} readOnly value={link} aria-label="Enlace" className="font-mono" />
          <Button
            variant="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            }}
          >
            {copied ? "Copiado" : "Copiar el enlace"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
