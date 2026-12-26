import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { Logo } from "@/components/logo";
import { IconGoogle } from "@/components/icons";
import { Alert } from "@/components/ui";

export const metadata: Metadata = { title: "Iniciar sesión" };

const ERRORS: Record<string, string> = {
  denied: "Has cancelado el acceso desde Google. Vuelve a intentarlo para continuar.",
  domain: "Esa cuenta no tiene acceso a la plataforma. Si crees que es un error, habla con el propietario.",
  state: "La sesión de acceso ha caducado o el enlace no es válido. Inténtalo de nuevo.",
  scope:
    "No se concedió el permiso para enviar correo desde Gmail. Es imprescindible: acepta todas las casillas en la pantalla de Google.",
  config:
    "Faltan credenciales de Google en la configuración del servidor. Revisa GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el fichero .env.",
  unknown: "No se ha podido completar el inicio de sesión. Inténtalo de nuevo en unos segundos.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/panel");

  const { error } = await searchParams;
  const pending = error === "pending";
  const message = error && !pending ? (ERRORS[error] ?? ERRORS.unknown) : null;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      {/* Halo decorativo de fondo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 size-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand opacity-[0.07] blur-3xl"
      />

      <div className="relative w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={44} />
          <h1 className="mt-4 text-2xl">Eture Mailer</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Campañas de email marketing personalizadas, enviadas desde el Gmail de Eture.
          </p>
        </div>

        <div className="card p-6">
          {pending ? (
            <div className="mb-5">
              <Alert tone="info" title="Solicitud enviada">
                Tu acceso está pendiente de aprobación. Cuando el propietario lo apruebe, entra otra vez con esta misma cuenta.
              </Alert>
            </div>
          ) : null}
          {message ? (
            <div className="mb-5">
              <Alert tone="danger">{message}</Alert>
            </div>
          ) : null}

          <a
            href="/api/auth/login"
            className="flex h-11 w-full items-center justify-center gap-3 rounded-lg border border-line bg-canvas px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-3"
          >
            <IconGoogle size={18} />
            Continuar con Google
          </a>

          <p className="mt-5 text-xs leading-relaxed text-ink-faint">
            Se solicitará permiso para <strong className="text-ink-muted">enviar correo en tu nombre</strong>.
            La plataforma nunca lee tu bandeja de entrada: el único permiso de lectura que pide es el de tus alias de
            «enviar como», para poder mandar desde una dirección corporativa.
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-ink-faint">
          Las cuentas de Eture entran directamente. Con otra cuenta de Google se pide acceso, y el propietario tiene que aprobarlo.
        </p>
      </div>
    </main>
  );
}
