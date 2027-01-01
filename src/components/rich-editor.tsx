"use client";

import { DEVICE_OPTIONS, EmailPreview, ViewTabs, type EmailPreviewHandle, type PreviewDevice } from "./email-preview";
import { useCallback, useEffect, useRef, useState } from "react";
import { escapeHtml, isDesignedHtml, safeHtml, safeLink } from "@/lib/html-safe";
import { Modal } from "./modal";
import { Button, Spinner } from "./ui";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconBullets,
  IconCode,
  IconEraser,
  IconImage,
  IconLink,
  IconNumbers,
} from "./icons";
import { Select } from "./select";

export type MergeOption = { key: string; label: string };
type TemplateOption = { id: string; name: string; subject: string; html: string };
type Mode = "visual" | "html";

const FONTS = [
  { value: "Arial, Helvetica, sans-serif", label: "Sans serif" },
  { value: "Georgia, 'Times New Roman', serif", label: "Serif" },
  { value: "'Courier New', Courier, monospace", label: "Monoespaciada" },
];

/** Tamaños de `execCommand("fontSize")`: del 1 al 7. */
const SIZES = [
  { value: "2", label: "Pequeño" },
  { value: "3", label: "Normal" },
  { value: "5", label: "Grande" },
  { value: "6", label: "Muy grande" },
];

const TOOL =
  "tap inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 text-sm text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink aria-pressed:bg-surface-3 aria-pressed:text-ink";
const PICKER =
  "tap h-8 shrink-0 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-sm text-ink-muted hover:bg-surface-3 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand";
const DIVIDER = "mx-1 h-5 w-px shrink-0 bg-line";

/**
 * Editor del cuerpo del correo: se escribe como en un procesador de textos y,
 * con el botón de código, se ve y se edita el HTML. Los correos maquetados
 * (plantillas con tablas y estilos) se abren siempre en HTML.
 */
export function RichEditor({
  value,
  onChange,
  fields,
  signature,
  onSubject,
  templates = true,
  placeholder = "Escribe tu correo",
}: {
  value: string;
  onChange: (html: string) => void;
  fields: MergeOption[];
  /** Firma del usuario, ya guardada en su cuenta. */
  signature?: string | null;
  /** Al elegir una plantilla, su asunto. */
  onSubject?: (subject: string) => void;
  /** Ofrecer las plantillas guardadas. */
  templates?: boolean;
  placeholder?: string;
}) {
  const [mode, setMode] = useState<Mode>(() => (isDesignedHtml(value) ? "html" : "visual"));
  const [htmlView, setHtmlView] = useState<"code" | PreviewDevice>("code");
  const [picking, setPicking] = useState(false);
  /** El dato elegido en «{ }», a la espera de su texto de refuerzo. */
  const [pending, setPending] = useState<{ key: string; label: string } | null>(null);
  const [fallback, setFallback] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<EmailPreviewHandle>(null);
  /** Último HTML que salió de la caja: si `value` coincide, no se repinta. */
  const emitted = useRef<string | null>(null);
  /** Dónde estaba el cursor: los desplegables se lo llevan al abrirse. */
  const range = useRef<Range | null>(null);

  const designed = isDesignedHtml(value);

  // Lo que llega de fuera (cargar la campaña, una plantilla) se pinta en la
  // caja; lo que el usuario escribe en ella no, o perdería el cursor.
  useEffect(() => {
    if (mode !== "visual" || !box.current || value === emitted.current) return;
    box.current.innerHTML = safeHtml(value);
    emitted.current = value;
  }, [mode, value]);

  const emit = useCallback(() => {
    if (!box.current) return;
    const raw = box.current.innerHTML;
    // Una caja vaciada a mano conserva un salto de línea: eso es «sin contenido».
    const html = raw === "<br>" || raw === "<div><br></div>" || raw === "<p><br></p>" ? "" : raw;
    emitted.current = html;
    onChange(html);
  }, [onChange]);

  function remember() {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && box.current?.contains(selection.anchorNode)) {
      range.current = selection.getRangeAt(0).cloneRange();
    }
  }

  function restore() {
    const target = box.current;
    if (!target) return;
    target.focus();
    const selection = window.getSelection();
    if (!selection) return;
    if (range.current && target.contains(range.current.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(range.current);
    } else {
      // Sin cursor conocido, se escribe al final (el foco solo lo deja al principio).
      selection.selectAllChildren(target);
      selection.collapseToEnd();
    }
  }

  /** `execCommand` está marcado como obsoleto, pero es lo que entienden todos los navegadores. */
  function run(command: string, argument?: string) {
    restore();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(command, false, argument);
    remember();
    emit();
  }

  function insert(html: string, text: string) {
    if (mode === "visual") {
      run("insertHTML", html);
      return;
    }
    // Viendo el correo con su diseño, va donde está el cursor dentro del correo.
    if (htmlView !== "code") {
      preview.current?.insert(html);
      return;
    }
    const textarea = area.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    onChange(value.slice(0, start) + text + value.slice(end));
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + text.length, start + text.length);
    });
  }

  /** Pone el dato elegido, con su texto de refuerzo si se ha escrito uno. */
  function insertField() {
    if (!pending) return;
    // Ni llaves ni barras: son las que delimitan la etiqueta.
    const text = fallback.replace(/[{}|]/g, "").trim();
    const tag = text ? `{{${pending.key} | ${text}}}` : `{{${pending.key}}}`;
    setPending(null);
    setFallback("");
    insert(escapeHtml(tag), tag);
  }

  function addLink() {
    const url = safeLink(window.prompt("Dirección del enlace", "https://") ?? "");
    if (!url) return;
    restore();
    const selected = window.getSelection()?.toString() ?? "";
    if (mode === "visual" && selected) run("createLink", url);
    else insert(`<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`, `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`);
  }

  function addImage() {
    const url = safeLink(window.prompt("Dirección de la imagen (debe estar publicada en internet)", "https://") ?? "");
    if (!url || !/^https?:/i.test(url)) return;
    const tag = `<img src="${escapeHtml(url)}" alt="" style="max-width:100%;height:auto" />`;
    insert(tag, tag);
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    if (next === "visual" && designed) return;
    // Al volver al editor visual, la caja se pinta de nuevo con el HTML actual.
    emitted.current = null;
    range.current = null;
    setMode(next);
  }

  function applyTemplate(template: TemplateOption) {
    if (value.trim() && !window.confirm("La plantilla sustituirá lo que hay escrito. ¿Continuar?")) return;
    emitted.current = null;
    range.current = null;
    setMode(isDesignedHtml(template.html) ? "html" : "visual");
    onChange(template.html);
    if (template.subject) onSubject?.(template.subject);
    setPicking(false);
  }

  const visual = mode === "visual";
  // En HTML: el código, o el correo pintado como en un ordenador o un teléfono.
  const showing = visual ? "code" : htmlView;
  // Pulsar un botón no debe quitar el cursor de la caja.
  const keep = (event: React.MouseEvent) => event.preventDefault();

  return (
    <div>
      <div
        role="toolbar"
        aria-label="Formato del correo"
        className="flex flex-wrap items-center gap-0.5 border-y border-line px-3 py-1.5 sm:px-4"
      >
        {visual ? (
          <>
            <button type="button" className={`${TOOL} font-bold`} title="Negrita" aria-label="Negrita" onMouseDown={keep} onClick={() => run("bold")}>
              B
            </button>
            <button type="button" className={`${TOOL} font-serif italic`} title="Cursiva" aria-label="Cursiva" onMouseDown={keep} onClick={() => run("italic")}>
              I
            </button>
            <button type="button" className={`${TOOL} underline`} title="Subrayado" aria-label="Subrayado" onMouseDown={keep} onClick={() => run("underline")}>
              U
            </button>
            <label className={`${TOOL} relative cursor-pointer`} title="Color del texto">
              <span className="border-b-2 border-brand px-0.5 leading-none">A</span>
              <input
                type="color"
                aria-label="Color del texto"
                defaultValue="#1d1d1f"
                onChange={(event) => run("foreColor", event.target.value)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
            </label>
            <span className={DIVIDER} />
          </>
        ) : null}

        <button type="button" className={TOOL} title="Enlace" aria-label="Insertar un enlace" onMouseDown={keep} onClick={addLink}>
          <IconLink size={17} />
        </button>
        <button type="button" className={TOOL} title="Imagen" aria-label="Insertar una imagen" onMouseDown={keep} onClick={addImage}>
          <IconImage size={17} />
        </button>
{fields.length > 0 ? (
                <Select bare
          aria-label="Insertar un dato del contacto"
          title="Dato del contacto"
          className={`${PICKER} w-[4.5rem] font-mono`}
          value=""
          onChange={(event) => {
            const key = event.target.value;
            const field = fields.find((entry) => entry.key === key);
            if (!field) return;
            if (mode === "visual") remember();
            setFallback("");
            setPending({ key: field.key, label: field.label });
          }}
        >
          <option value="">{"{ }"}</option>
          {fields.map((field) => (
            <option key={field.key} value={field.key}>
              {field.label}
            </option>
          ))}
        </Select>
        ) : null}

        {visual ? (
          <>
            <span className={DIVIDER} />
            <Select bare aria-label="Tipo de letra" title="Tipo de letra" className={`${PICKER} w-[5.5rem]`} defaultValue="" onChange={(event) => event.target.value && run("fontName", event.target.value)}>
              <option value="" disabled>
                Letra
              </option>
              {FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </Select>
            <Select bare aria-label="Tamaño de letra" title="Tamaño de letra" className={`${PICKER} w-24`} defaultValue="" onChange={(event) => event.target.value && run("fontSize", event.target.value)}>
              <option value="" disabled>
                Tamaño
              </option>
              {SIZES.map((size) => (
                <option key={size.value} value={size.value}>
                  {size.label}
                </option>
              ))}
            </Select>
            <span className={DIVIDER} />
            <button type="button" className={TOOL} title="Lista numerada" aria-label="Lista numerada" onMouseDown={keep} onClick={() => run("insertOrderedList")}>
              <IconNumbers size={17} />
            </button>
            <button type="button" className={TOOL} title="Lista con puntos" aria-label="Lista con puntos" onMouseDown={keep} onClick={() => run("insertUnorderedList")}>
              <IconBullets size={17} />
            </button>
            <button type="button" className={TOOL} title="Alinear a la izquierda" aria-label="Alinear a la izquierda" onMouseDown={keep} onClick={() => run("justifyLeft")}>
              <IconAlignLeft size={17} />
            </button>
            <button type="button" className={TOOL} title="Centrar" aria-label="Centrar" onMouseDown={keep} onClick={() => run("justifyCenter")}>
              <IconAlignCenter size={17} />
            </button>
          </>
        ) : null}

        <span className={DIVIDER} />
        <button
          type="button"
          className={TOOL}
          title={visual ? "Ver y editar el HTML" : designed ? "Este correo está maquetado: se edita en HTML" : "Volver al editor visual"}
          aria-label="Editar el HTML"
          aria-pressed={!visual}
          disabled={!visual && designed}
          onClick={() => switchMode(visual ? "html" : "visual")}
        >
          <IconCode size={17} />
        </button>
        {visual ? (
          <button type="button" className={TOOL} title="Quitar el formato" aria-label="Quitar el formato" onMouseDown={keep} onClick={() => run("removeFormat")}>
            <IconEraser size={17} />
          </button>
        ) : null}

        <span className="flex-1" aria-hidden="true" />
        {signature ? (
          <button type="button" className={`${TOOL} px-2`} onMouseDown={keep} onClick={() => insert(`<br>${safeHtml(signature)}`, `\n${signature}`)}>
            Firma
          </button>
        ) : null}
        {templates ? (
          <button type="button" className={`${TOOL} px-2`} onClick={() => setPicking(true)}>
            Plantillas
          </button>
        ) : null}
      </div>

      {pending ? (
        <form
          className="flex flex-wrap items-end gap-2 border-b border-line bg-surface-2 px-5 py-3 sm:px-6"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            insertField();
          }}
        >
          <div className="min-w-[12rem] flex-1">
            <label htmlFor="field-fallback" className="mb-1 block text-xs text-ink-muted">
              {pending.label}: qué poner si el contacto no tiene este dato
            </label>
            <input
              id="field-fallback"
              autoFocus
              value={fallback}
              maxLength={80}
              onChange={(event) => setFallback(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setPending(null);
                }
              }}
              placeholder="Opcional. Por ejemplo: Coach"
              className="field h-10 w-full"
            />
          </div>
          <button type="submit" className="tap h-10 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-strong">
            Insertar
          </button>
          <button type="button" className="tap h-10 rounded-lg px-3 text-sm text-ink-muted hover:bg-surface-3" onClick={() => setPending(null)}>
            Cancelar
          </button>
        </form>
      ) : null}

      {visual ? (
        <div className="relative">
          <div
            ref={box}
            role="textbox"
            aria-multiline="true"
            aria-label="Contenido del correo"
            contentEditable
            suppressContentEditableWarning
            data-placeholder={placeholder}
            onInput={emit}
            onKeyUp={remember}
            onMouseUp={remember}
            onBlur={remember}
            className="mail-body"
          />
          {value.trim() || !templates ? null : (
            <button type="button" onClick={() => setPicking(true)} className="tap absolute left-5 top-12 text-sm text-brand hover:underline sm:left-6">
              o elige una plantilla
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-2 sm:px-6">
            <ViewTabs
              label="Cómo ver el correo"
              value={htmlView}
              onChange={setHtmlView}
              options={[{ value: "code", label: "Código" }, ...DEVICE_OPTIONS]}
            />
            {showing === "code" ? null : <span className="text-xs text-ink-faint">Pulsa sobre un texto del correo para cambiarlo. El diseño se toca en «Código».</span>}
          </div>
          {showing === "code" ? null : <EmailPreview ref={preview} html={value} device={showing} heightClass="h-[560px]" onChange={onChange} />}
          <textarea
            ref={area}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            placeholder="<p>Hola {{firstName}}:</p>"
            aria-label="Contenido HTML del correo"
            className={`${showing === "code" ? "block" : "hidden"} h-[420px] w-full resize-y border-0 bg-surface-2 px-5 py-4 font-mono text-xs leading-relaxed text-ink outline-none sm:px-6`}
          />
          {designed ? (
            <p className="border-t border-line px-5 py-2 text-xs text-ink-faint sm:px-6">
              Este correo está maquetado (tablas o estilos propios), así que se edita en HTML para no estropear el diseño. Usa «Ver vista
              previa» para comprobar cómo queda.
            </p>
          ) : null}
        </>
      )}

      {picking ? <TemplatePicker onClose={() => setPicking(false)} onPick={applyTemplate} /> : null}
    </div>
  );
}

function TemplatePicker({ onClose, onPick }: { onClose: () => void; onPick: (template: TemplateOption) => void }) {
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/templates")
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data) => alive && setTemplates(data.templates ?? []))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Modal title="Elegir una plantilla" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Cerrar</Button>}>
      {failed ? (
        <p className="py-6 text-sm text-danger">No se han podido cargar las plantillas. Inténtalo de nuevo.</p>
      ) : templates === null ? (
        <p className="flex items-center gap-2 py-6 text-sm text-ink-muted">
          <Spinner /> Cargando plantillas…
        </p>
      ) : templates.length === 0 ? (
        <p className="py-6 text-sm text-ink-muted">
          Todavía no hay plantillas. Se crean en el apartado{" "}
          <a href="/plantillas" className="text-brand hover:underline">
            Plantillas
          </a>
          .
        </p>
      ) : (
        <ul className="space-y-1.5 pb-2">
          {templates.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                onClick={() => onPick(template)}
                className="tap flex w-full flex-col items-start rounded-xl border border-line px-4 py-3 text-left transition-colors hover:border-brand-soft hover:bg-brand-tint"
              >
                <span className="text-sm font-medium">{template.name}</span>
                <span className="text-xs text-ink-faint">{template.subject || "Sin asunto"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
