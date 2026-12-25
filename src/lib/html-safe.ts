/**
 * Utilidades del editor de correos que sólo tienen sentido en el navegador.
 */

/**
 * ¿Es un correo maquetado (tablas, estilos, documento completo)? Esos se editan
 * en HTML: el editor visual reescribe el marcado y rompería el diseño.
 */
export function isDesignedHtml(html: string): boolean {
  return /<\s*(?:!doctype|html|head|body|style|table)\b/i.test(html);
}

const DROPPED = "script,iframe,object,embed,link,meta,base,style,form,frame,frameset";
const URL_ATTRIBUTES = new Set(["href", "src", "xlink:href", "action", "formaction", "background"]);

/**
 * Limpia un HTML antes de pintarlo dentro del panel para editarlo: fuera
 * scripts, manejadores de eventos y direcciones `javascript:`. El analizador
 * del navegador trabaja sobre un documento inerte, que no ejecuta ni carga nada.
 */
export function safeHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll(DROPPED).forEach((node) => node.remove());
  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const scripted = URL_ATTRIBUTES.has(name) && /^[\s\u0000-\u001f]*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:?/i.test(attribute.value);
      if (name.startsWith("on") || name === "srcdoc" || scripted) element.removeAttribute(attribute.name);
    }
  });
  return parsed.body.innerHTML;
}

/** Texto plano a HTML, para las direcciones y enlaces que escribe el usuario. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Sólo se aceptan enlaces web y de correo: nada de `javascript:`. */
export function safeLink(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  return `https://${value}`;
}
