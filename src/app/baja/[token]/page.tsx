import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { resubscribeByToken, unsubscribeByToken } from "@/lib/unsubscribe";
import { CONTACT_STATUS } from "@/lib/constants";
import { getMailIdentity } from "@/lib/settings";
import { isSpanish } from "@/lib/tracking";
import { Logo } from "@/components/logo";
import { IconCheck } from "@/components/icons";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Página pública de baja. No requiere sesión: se identifica al contacto por un
 * token opaco e imposible de adivinar que viaja en el pie de cada correo.
 */
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ c?: string }>;
}) {
  const { token } = await params;
  const { c: campaignId } = await searchParams;

  const contact = await prisma.contact.findUnique({
    where: { unsubscribeToken: token },
    select: { email: true, status: true, language: true },
  });

  async function unsubscribe() {
    "use server";
    await unsubscribeByToken(token, campaignId ?? null);
    revalidatePath(`/baja/${token}`);
  }

  async function resubscribe() {
    "use server";
    await resubscribeByToken(token);
    revalidatePath(`/baja/${token}`);
  }

  const isUnsubscribed =
    contact?.status === CONTACT_STATUS.UNSUBSCRIBED || contact?.status === CONTACT_STATUS.COMPLAINED;
  const { company } = await getMailIdentity();
  const spanish = isSpanish(contact?.language);
  const t = spanish ? ES : EN;

  return (
    <main lang={spanish ? "es" : "en"} className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Logo size={40} />
        </div>

        <div className="card p-8 text-center">
          {!contact ? (
            <>
              <h1 className="text-lg font-semibold">{t.invalidTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">{t.invalidText}</p>
            </>
          ) : isUnsubscribed ? (
            <>
              <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-[#0f3529]">
                <IconCheck size={24} className="text-success" />
              </div>
              <h1 className="text-lg font-semibold">{t.doneTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                <strong className="text-ink">{contact.email}</strong> {t.doneText(company)}
              </p>

              {contact.status === CONTACT_STATUS.UNSUBSCRIBED ? (
                <form action={resubscribe} className="mt-6">
                  <button type="submit" className="text-sm text-ink-faint underline hover:text-brand">
                    {t.undo}
                  </button>
                </form>
              ) : null}
            </>
          ) : (
            <>
              <h1 className="text-lg font-semibold">{t.askTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                {t.askText(company)} <strong className="text-ink">{contact.email}</strong>.
              </p>

              <form action={unsubscribe} className="mt-6">
                <button
                  type="submit"
                  className="h-11 w-full rounded-lg bg-brand text-sm font-medium text-[#04202a] transition-colors hover:bg-brand-strong"
                >
                  {t.confirm}
                </button>
              </form>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-ink-faint">{company}</p>
      </div>
    </main>
  );
}

const EN = {
  invalidTitle: "This link is not valid",
  invalidText: "It has expired or does not match any contact. If you keep getting emails you don't want, reply to the last one and we will sort it out.",
  doneTitle: "You are unsubscribed",
  doneText: (company: string) => `will not receive any more marketing emails from ${company}.`,
  undo: "I unsubscribed by mistake, subscribe me again",
  askTitle: "Unsubscribe?",
  askText: (company: string) => `You will stop receiving emails from ${company} at`,
  confirm: "Unsubscribe",
};

const ES: typeof EN = {
  invalidTitle: "Enlace no válido",
  invalidText: "Ha caducado o no corresponde a ningún contacto. Si sigues recibiendo correos que no deseas, responde al último y lo resolveremos.",
  doneTitle: "Suscripción cancelada",
  doneText: (company: string) => `ya no recibirá más comunicaciones comerciales de ${company}.`,
  undo: "Me he dado de baja por error, volver a suscribirme",
  askTitle: "¿Cancelar la suscripción?",
  askText: (company: string) => `Dejarás de recibir los correos de ${company} en`,
  confirm: "Confirmar baja",
};
