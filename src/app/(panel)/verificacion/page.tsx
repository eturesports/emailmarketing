import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { VERIFICATION, VERIFICATION_LABELS, type Verification } from "@/lib/constants";
import { formatDateTime, formatNumber, truncate } from "@/lib/utils";
import { Badge, Card, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui";
import { Donut } from "@/components/charts";
import { VerifyButton } from "@/components/verify-button";

export const metadata: Metadata = { title: "Verificación" };
export const dynamic = "force-dynamic";

const TONES: Record<Verification, "success" | "warning" | "danger" | "neutral"> = { VALID: "success", RISKY: "warning", INVALID: "danger", UNKNOWN: "neutral" };

/** «El dominio x.com no acepta correo» y «El dominio y.com no acepta correo» son el mismo motivo. */
function reasonKey(reason: string): string {
  if (reason.startsWith("El dominio")) return "El dominio no acepta correo";
  if (reason.startsWith("Parece una errata")) return "Parece una errata en el dominio";
  return reason;
}

export default async function VerificationPage() {
  await requireUser();

  const [groups, reasons, recent] = await Promise.all([
    prisma.contact.groupBy({ by: ["verification"], _count: { _all: true } }),
    prisma.contact.findMany({
      where: { verification: { in: [VERIFICATION.INVALID, VERIFICATION.RISKY] }, verificationReason: { not: null } },
      select: { verificationReason: true },
      take: 20_000,
    }),
    prisma.contact.findMany({
      where: { verifiedAt: { not: null } },
      orderBy: { verifiedAt: "desc" },
      take: 12,
      select: { id: true, email: true, verification: true, verificationReason: true, verifiedAt: true },
    }),
  ]);

  const count = (status: Verification) => groups.find((group) => group.verification === status)?._count._all ?? 0;
  const pending = count(VERIFICATION.UNKNOWN);
  const verified = count(VERIFICATION.VALID) + count(VERIFICATION.RISKY) + count(VERIFICATION.INVALID);

  const byReason = new Map<string, number>();
  for (const row of reasons) {
    const key = reasonKey(row.verificationReason ?? "");
    byReason.set(key, (byReason.get(key) ?? 0) + 1);
  }
  const topReasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <>
      <PageHeader
        title="Verificación"
        description="Comprueba las direcciones antes de enviar: cada rebote que se evita protege la entrega de todo lo demás."
        action={<VerifyButton pending={pending} />}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-ink-muted">Direcciones comprobadas</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(verified)}</p>
          <p className="mt-3 text-sm text-ink-muted">
            {pending > 0 ? `Quedan ${formatNumber(pending)} sin comprobar.` : "No queda ninguna por comprobar."}
          </p>
          <Link href="/contactos?verification=INVALID" className="mt-3 inline-block text-sm text-brand hover:underline">
            Ver las no válidas
          </Link>
        </Card>
        <Card className="p-5 lg:col-span-2">
          <p className="mb-4 text-xs font-medium text-ink-muted">Resultado</p>
          <Donut
            title="Contactos según el resultado de la comprobación"
            slices={[
              { label: VERIFICATION_LABELS.VALID, value: count(VERIFICATION.VALID), className: "stroke-success", dot: "bg-success" },
              { label: VERIFICATION_LABELS.RISKY, value: count(VERIFICATION.RISKY), className: "stroke-warning", dot: "bg-warning" },
              { label: VERIFICATION_LABELS.INVALID, value: count(VERIFICATION.INVALID), className: "stroke-danger", dot: "bg-danger" },
              { label: VERIFICATION_LABELS.UNKNOWN, value: pending, className: "stroke-line", dot: "bg-line" },
            ]}
          />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Motivos más frecuentes" description="Por qué una dirección se marca como no válida o dudosa." />
          {topReasons.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-faint">Todavía no se ha encontrado ningún problema.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {topReasons.map(([reason, total]) => (
                <li key={reason} className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-sm">
                  <span className="text-ink-muted">{reason}</span>
                  <span className="font-medium tabular-nums">{formatNumber(total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5 text-sm text-ink-muted">
          <h2 className="font-medium text-ink">Qué se comprueba</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Que la dirección esté bien escrita y no tenga una errata típica (gmial.com).</li>
            <li>Que el dominio exista y acepte correo.</li>
            <li>Que no sea un buzón temporal de usar y tirar.</li>
            <li>Que no sea un buzón genérico (info@, ventas@), más propenso a marcar como spam.</li>
          </ul>
          <p className="mt-3">
            Las no válidas quedan fuera de los envíos automáticamente. No se pregunta al servidor si el buzón concreto existe: desde
            esta plataforma no es posible hacerlo de forma fiable, y esos casos los recoge el aviso de rebote de Resend, que retira
            al contacto solo.
          </p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Últimas comprobadas" />
        {recent.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Todavía no se ha comprobado ninguna dirección.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dirección</Th>
                <Th>Resultado</Th>
                <Th>Motivo</Th>
                <Th>Comprobada</Th>
              </tr>
            </thead>
            <tbody>
              {recent.map((contact) => (
                <tr key={contact.id} className="hover:bg-surface-2">
                  <Td>
                    <Link href={`/contactos/${contact.id}`} className="font-medium text-ink hover:text-brand">
                      {truncate(contact.email, 40)}
                    </Link>
                  </Td>
                  <Td>
                    <Badge tone={TONES[contact.verification as Verification] ?? "neutral"}>
                      {VERIFICATION_LABELS[contact.verification as Verification] ?? contact.verification}
                    </Badge>
                  </Td>
                  <Td className="text-ink-muted">{contact.verificationReason ?? "–"}</Td>
                  <Td className="whitespace-nowrap text-ink-muted">{formatDateTime(contact.verifiedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
