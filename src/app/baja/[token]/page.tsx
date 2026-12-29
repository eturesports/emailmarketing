import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { listChoiceFor, resubscribeByToken, resubscribeToLists, unsubscribeByToken, unsubscribeFromLists } from "@/lib/unsubscribe";
import { CONTACT_STATUS } from "@/lib/constants";
import { getMailIdentity } from "@/lib/settings";
import { isSpanish } from "@/lib/tracking";
import { BRANDS, brandIdentity, brandKey } from "@/lib/brand";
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
    select: { id: true, email: true, status: true, language: true },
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

  async function leaveLists() {
    "use server";
    if (campaignId) await unsubscribeFromLists(token, campaignId);
    revalidatePath(`/baja/${token}`);
  }

  async function rejoinLists() {
    "use server";
    if (campaignId) await resubscribeToLists(token, campaignId);
    revalidatePath(`/baja/${token}`);
  }

  // Las listas por las que le llegó este correo: puede dejar solo esas.
  const choice = contact ? await listChoiceFor(contact.id, campaignId) : { active: [], optedOut: 0 };
  const names = choice.active.map((list) => list.publicName).filter((name): name is string => Boolean(name));

  const isUnsubscribed =
    contact?.status === CONTACT_STATUS.UNSUBSCRIBED || contact?.status === CONTACT_STATUS.COMPLAINED;
  // La marca es la del remitente por el que le llegó el correo.
  const sent =
    contact && campaignId
      ? await prisma.recipient.findUnique({
          where: { campaignId_contactId_stepKey: { campaignId, contactId: contact.id, stepKey: "initial" } },
          select: { sender: { select: { brand: true } } },
        })
      : null;
  const campaign =
    campaignId && !sent?.sender
      ? await prisma.campaign.findUnique({ where: { id: campaignId }, select: { sender: { select: { brand: true } } } })
      : null;
  const brand = BRANDS[brandKey(sent?.sender?.brand ?? campaign?.sender.brand)];
  const { company } = brandIdentity(await getMailIdentity(), sent?.sender?.brand ?? campaign?.sender.brand);
  const solid = { backgroundColor: brand.color };
  const spanish = isSpanish(contact?.language);
  const t = spanish ? ES : EN;

  return (
    <main lang={spanish ? "es" : "en"} className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logo} alt={brand.label} height={44} width={brand.logoWide ? 62 : 44} className={brand.logoWide ? "" : "rounded-xl"} />
        </div>

        <div className="card p-8 text-center">
          {!contact ? (
            <>
              <h1 className="text-lg" style={{ color: brand.color }}>{t.invalidTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">{t.invalidText}</p>
            </>
          ) : isUnsubscribed ? (
            <>
              <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-success-soft">
                <IconCheck size={24} className="text-success" />
              </div>
              <h1 className="text-lg" style={{ color: brand.color }}>{t.doneTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                <strong className="text-ink">{contact.email}</strong> {t.doneText(company)}
              </p>

              {contact.status === CONTACT_STATUS.UNSUBSCRIBED ? (
                <form action={resubscribe} className="mt-6">
                  <button type="submit" className="text-sm text-ink-faint underline hover:text-ink">
                    {t.undo}
                  </button>
                </form>
              ) : null}
            </>
          ) : choice.active.length > 0 ? (
            <>
              <h1 className="text-lg" style={{ color: brand.color }}>{t.askTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                {t.chooseText} <strong className="text-ink">{contact.email}</strong>
              </p>

              <form action={leaveLists} className="mt-6">
                <button
                  type="submit"
                  style={solid}
                  className="min-h-11 w-full rounded-lg px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
                >
                  {names.length > 0 && names.length === choice.active.length ? t.leaveNamed(names.join(", ")) : t.leaveThese}
                </button>
              </form>
              <form action={unsubscribe} className="mt-3">
                <button
                  type="submit"
                  className="min-h-11 w-full rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-2"
                >
                  {t.leaveAll(company)}
                </button>
              </form>
            </>
          ) : choice.optedOut > 0 ? (
            <>
              <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-success-soft">
                <IconCheck size={24} className="text-success" />
              </div>
              <h1 className="text-lg" style={{ color: brand.color }}>{t.listDoneTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                <strong className="text-ink">{contact.email}</strong> {t.listDoneText(company)}
              </p>

              <form action={unsubscribe} className="mt-6">
                <button
                  type="submit"
                  className="min-h-11 w-full rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-2"
                >
                  {t.leaveAll(company)}
                </button>
              </form>
              <form action={rejoinLists} className="mt-4">
                <button type="submit" className="text-sm text-ink-faint underline hover:text-ink">
                  {t.listUndo}
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-lg" style={{ color: brand.color }}>{t.askTitle}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                {t.askText(company)} <strong className="text-ink">{contact.email}</strong>.
              </p>

              <form action={unsubscribe} className="mt-6">
                <button
                  type="submit"
                  style={solid}
                  className="h-11 w-full rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90"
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
  chooseText: "Choose what to stop receiving at",
  leaveThese: "Stop these emails only",
  leaveNamed: (names: string) => `Unsubscribe from ${names}`,
  leaveAll: (company: string) => `Unsubscribe from all ${company} emails`,
  listDoneTitle: "Done",
  listDoneText: (company: string) => `will not receive these emails any more. Other emails from ${company} may still arrive.`,
  listUndo: "That was a mistake, keep sending them",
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
  chooseText: "Elige qué dejar de recibir en",
  leaveThese: "Dejar de recibir solo estos correos",
  leaveNamed: (names: string) => `Darme de baja de ${names}`,
  leaveAll: (company: string) => `Darme de baja de todos los correos de ${company}`,
  listDoneTitle: "Hecho",
  listDoneText: (company: string) => `ya no recibirá estos correos. Otros correos de ${company} pueden seguir llegando.`,
  listUndo: "Ha sido un error, seguir recibiéndolos",
};
