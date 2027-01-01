import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { MAILBOX, MAILBOX_SERVICE_LABELS, VERIFICATION, VERIFICATION_LABELS, type Verification } from "@/lib/constants";
import { formatDateTime, formatNumber, truncate } from "@/lib/utils";
import { Badge, Card, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui";
import { Donut, LinkTabs, Pager } from "@/components/charts";
import { VerifyButton } from "@/components/verify-button";
import { AddressRemover, RetireButtons } from "@/components/address-remover";
import { MailboxCompare } from "@/components/mailbox-compare";
import { getConnectedMailboxServices } from "@/lib/settings";

export const metadata: Metadata = { title: "Verificación" };
export const dynamic = "force-dynamic";

const TONES: Record<Verification, "success" | "warning" | "danger" | "neutral"> = { VALID: "success", RISKY: "warning", INVALID: "danger", UNKNOWN: "neutral" };

/** «El dominio x.com no acepta correo» y «El dominio y.com no acepta correo» son el mismo motivo. */
function reasonKey(reason: string): string {
  if (reason.startsWith("El dominio")) return "El dominio no acepta correo";
  if (reason.startsWith("Parece una errata")) return "Parece una errata en el dominio";
  return reason;
}

const VIEWS = [
  { key: "resumen", label: "Resumen", href: "/verificacion" },
  { key: "verificaciones", label: "Verificaciones", href: "/verificacion?vista=verificaciones" },
  { key: "listas", label: "Listas", href: "/verificacion?vista=listas" },
];
const PAGE_SIZE = 30;
const RESULTS: Verification[] = [VERIFICATION.VALID, VERIFICATION.RISKY, VERIFICATION.INVALID];

type Search = { vista?: string; resultado?: string; pagina?: string };

export default async function VerificationPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const params = await searchParams;
  const view = VIEWS.some((entry) => entry.key === params.vista) ? (params.vista as string) : "resumen";
  const pendingTotal = await prisma.contact.count({ where: { verification: VERIFICATION.UNKNOWN } });
  const header = (
    <>
      <PageHeader
        title="Verificación"
        description="Comprueba las direcciones antes de enviar: cada rebote que se evita protege la entrega de todo lo demás."
        action={<VerifyButton pending={pendingTotal} />}
      />
      <LinkTabs tabs={VIEWS} current={view} />
    </>
  );

  if (view === "verificaciones") {
    const result = RESULTS.find((entry) => entry === params.resultado);
    const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
    const where = { verifiedAt: { not: null }, ...(result ? { verification: result } : {}) };
    const [total, rows] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({
        where,
        orderBy: { verifiedAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: { id: true, email: true, verification: true, verificationReason: true, verifiedAt: true },
      }),
    ]);
    const href = (key?: string, target = 1) =>
      `/verificacion?${new URLSearchParams({ vista: "verificaciones", ...(key ? { resultado: key } : {}), ...(target > 1 ? { pagina: String(target) } : {}) })}`;
    return (
      <>
        {header}
        <div className="mb-3 flex flex-wrap gap-2">
          {[undefined, ...RESULTS].map((key) => (
            <Link
              key={key ?? "todas"}
              href={href(key)}
              aria-current={key === result ? "true" : undefined}
              className={`tap inline-flex items-center rounded-full border px-3 py-1.5 text-sm ${key === result ? "border-brand-soft bg-brand-tint font-medium text-brand" : "border-line text-ink-muted hover:bg-surface-2"}`}
            >
              {key ? VERIFICATION_LABELS[key] : "Todas"}
            </Link>
          ))}
        </div>
        <Card>
          {rows.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-faint">No hay direcciones comprobadas con este resultado.</p>
          ) : (
            <>
              <ResultsTable rows={rows} />
              <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(target) => href(result, target)} />
            </>
          )}
        </Card>
      </>
    );
  }

  if (view === "listas") {
    const [lists, counts] = await Promise.all([
      prisma.contactList.findMany({ where: { sheetCampaignId: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.$queryRaw<Array<{ listId: string; verification: string; total: bigint }>>`
        SELECT m."listId", c.verification, count(*) AS total
        FROM "ListMembership" m JOIN "Contact" c ON c.id = m."contactId"
        GROUP BY m."listId", c.verification`,
    ]);
    const of = (listId: string, status?: Verification) =>
      counts.filter((row) => row.listId === listId && (!status || row.verification === status)).reduce((sum, row) => sum + Number(row.total), 0);
    return (
      <>
        {header}
        <Card>
          {lists.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-faint">Todavía no hay listas.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Lista</Th>
                  <Th>Contactos</Th>
                  <Th>Válidas</Th>
                  <Th>Dudosas</Th>
                  <Th>No válidas</Th>
                  <Th>Sin comprobar</Th>
                  <Th> </Th>
                </tr>
              </thead>
              <tbody>
                {lists.map((list) => {
                  const pending = of(list.id, VERIFICATION.UNKNOWN);
                  return (
                    <tr key={list.id} className="hover:bg-surface-2">
                      <Td>
                        <Link href={`/contactos?listId=${list.id}`} className="font-medium text-ink hover:text-brand">
                          {list.name}
                        </Link>
                      </Td>
                      <Td className="tabular-nums">{formatNumber(of(list.id))}</Td>
                      <Td className="tabular-nums text-success">{formatNumber(of(list.id, VERIFICATION.VALID))}</Td>
                      <Td className="tabular-nums text-warning">{formatNumber(of(list.id, VERIFICATION.RISKY))}</Td>
                      <Td className="tabular-nums text-danger">{formatNumber(of(list.id, VERIFICATION.INVALID))}</Td>
                      <Td className="tabular-nums">{formatNumber(pending)}</Td>
                      <Td className="text-right">
                        <VerifyButton pending={pending} listId={list.id} compact />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      </>
    );
  }


  const mailboxGroups = await prisma.contact.groupBy({ by: ["mailboxResult"], where: { mailboxResult: { not: null } }, _count: { _all: true } });
  const mailboxCount = (result: string) => mailboxGroups.find((group) => group.mailboxResult === result)?._count._all ?? 0;
  const [months, groups, reasons, recent] = await Promise.all([
    prisma.$queryRaw<Array<{ month: string; total: bigint }>>`
      SELECT to_char("verifiedAt", 'YYYY-MM') AS month, count(*) AS total
      FROM "Contact" WHERE "verifiedAt" >= now() - interval '6 months'
      GROUP BY 1 ORDER BY 1`,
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

  const canDelete = isAdmin(user);
  const [compareServices, compareLists] = await Promise.all([
    getConnectedMailboxServices(),
    prisma.contactList.findMany({ where: { sheetCampaignId: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const invalidTotal = groups.find((group) => group.verification === VERIFICATION.INVALID)?._count._all ?? 0;
  const invalidInLists = await prisma.contact.count({ where: { verification: VERIFICATION.INVALID, memberships: { some: {} } } });

  const count = (status: Verification) => groups.find((group) => group.verification === status)?._count._all ?? 0;
  const pending = count(VERIFICATION.UNKNOWN);
  const verified = count(VERIFICATION.VALID) + count(VERIFICATION.RISKY) + count(VERIFICATION.INVALID);

  const byReason = new Map<string, number>();
  for (const row of reasons) {
    const key = reasonKey(row.verificationReason ?? "");
    byReason.set(key, (byReason.get(key) ?? 0) + 1);
  }
  const peak = Math.max(1, ...months.map((row) => Number(row.total)));
  const topReasons = [...byReason.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <>
      {header}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-medium text-ink">Cargar lo que ha dicho Kickbox</h2>
          <p className="mb-4 mt-1 text-sm text-ink-muted">
            Tras comprobar una lista en Kickbox, descarga sus resultados y cárgalos aquí. Cada contacto comprobado queda etiquetado en
            Contactos, y los que no existen dejan de recibir envíos.
          </p>
          <AddressRemover canDelete={canDelete} />
        </Card>
        <Card className="p-5">
          <h2 className="font-medium text-ink">Direcciones que no existen</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {invalidTotal === 0
              ? "Ahora mismo no hay ninguna marcada como no válida."
              : `${formatNumber(invalidTotal)} ${invalidTotal === 1 ? "contacto tiene" : "contactos tienen"} la dirección marcada como no válida, por un servicio de comprobación o por la comprobación propia. Ya no ${invalidTotal === 1 ? "recibe" : "reciben"} envíos; ${formatNumber(invalidInLists)} ${invalidInLists === 1 ? "sigue apuntado" : "siguen apuntados"} en alguna lista.`}
          </p>
          {invalidTotal > 0 ? (
            <div className="mt-4 space-y-3">
              <RetireButtons source={{ source: "invalid" }} contacts={invalidTotal} inLists={invalidInLists} canDelete={canDelete} />
              <p className="text-xs text-ink-faint">
                Quitar de las listas conserva el contacto. Eliminar lo borra de la agenda y deja su dirección en Bloqueados.
              </p>
            </div>
          ) : null}
        </Card>
      </div>

      {compareServices.length >= 2 && canDelete ? (
        <Card className="mb-4 p-5">
          <h2 className="font-medium text-ink">Comparar plataformas</h2>
          <p className="mb-4 mt-1 text-sm text-ink-muted">
            Pregunta por las mismas direcciones a {new Intl.ListFormat("es", { type: "conjunction" }).format(compareServices.map((entry) => MAILBOX_SERVICE_LABELS[entry.service]))} y enseña
            en qué coinciden. Gasta un crédito por dirección en cada uno.
          </p>
          <MailboxCompare lists={compareLists} services={compareServices.map((entry) => MAILBOX_SERVICE_LABELS[entry.service])} />
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-ink-muted">Direcciones comprobadas</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{formatNumber(verified)}</p>
          {months.length > 0 ? (
            <div className="mt-4 flex h-20 items-end gap-2" role="img" aria-label="Direcciones comprobadas por mes">
              {months.map((row) => (
                <div key={row.month} className="flex h-full flex-1 flex-col justify-end" title={`${row.month}: ${formatNumber(Number(row.total))}`}>
                  <div className="rounded-t bg-brand" style={{ height: `${Math.max(6, (Number(row.total) / peak) * 100)}%` }} />
                  <span className="mt-1 text-center text-xs text-ink-faint">{row.month.slice(5)}</span>
                </div>
              ))}
            </div>
          ) : null}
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

      {mailboxGroups.length > 0 ? (
        <Card className="mt-4 p-5">
          <p className="text-xs font-medium text-ink-muted">Buzones comprobados con un servicio externo</p>
          <p className="mt-1 text-sm">
            {formatNumber(mailboxCount(MAILBOX.EXISTS))} existen, {formatNumber(mailboxCount(MAILBOX.MISSING))} no existen y{" "}
            {formatNumber(mailboxCount(MAILBOX.DOUBTFUL))} son dudosos.
          </p>
        </Card>
      ) : null}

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
            Las no válidas quedan fuera de los envíos automáticamente. Para saber si un buzón concreto existe, abre
            una <Link href="/listas" className="text-brand hover:underline">lista</Link> y pulsa «Comprobar buzones». Lo hace
            el servicio conectado en Ajustes (Kickbox, DeBounce o Emailable), de pago.
          </p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Últimas comprobadas"
          action={
            <Link href="/verificacion?vista=verificaciones" className="text-sm text-brand hover:underline">
              Ver todas
            </Link>
          }
        />
        {recent.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">Todavía no se ha comprobado ninguna dirección.</p>
        ) : (
          <ResultsTable rows={recent} />
        )}
      </Card>
    </>
  );
}

type Row = { id: string; email: string; verification: string; verificationReason: string | null; verifiedAt: Date | null };

function ResultsTable({ rows }: { rows: Row[] }) {
  return (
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
        {rows.map((contact) => (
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
  );
}
