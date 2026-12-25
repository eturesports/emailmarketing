import { TRANSPORT } from "./constants";

type Tone = "neutral" | "brand" | "success" | "warning";

/**
 * En qué punto del calentamiento está una cuenta. La subida gradual sólo se
 * aplica a lo que sale por Resend; las cuentas de Gmail tienen su propio tope
 * diario fijo.
 */
export function warmupStatus(
  sender: { transport: string; isActive: boolean },
  rampEnabled: boolean,
  rampFinished: boolean,
): { label: string; tone: Tone; text: string } {
  if (!sender.isActive) return { label: "Desactivada", tone: "neutral", text: "La cuenta está desactivada y no envía." };
  if (sender.transport !== TRANSPORT.RESEND) {
    return { label: "Sin calentamiento", tone: "neutral", text: "Envía por Gmail, que tiene su propio tope diario fijo. La subida gradual sólo se aplica a Resend." };
  }
  if (!rampEnabled) return { label: "Hace falta activarlo", tone: "warning", text: "El calentamiento está desactivado: el volumen no sube poco a poco. Se activa en Cuenta." };
  if (rampFinished) return { label: "Terminado", tone: "success", text: "El dominio ya ha pasado por todos los escalones." };
  return { label: "En marcha", tone: "brand", text: "El tope de envío sube cada día que se usa." };
}
