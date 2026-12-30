import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { splitList } from "@/lib/list-split";
import { EMAIL_KIND_LABELS } from "@/lib/email-kind";
import { formatNumber } from "@/lib/utils";
import { Card, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui";
import { IconChevronLeft } from "@/components/icons";
import { SplitListButton } from "@/components/split-list-button";

export const metadata: Metadata = { title: "Separar lista" };
export const dynamic = "force-dynamic";

const MAX_TYPOS = 500;

/** Reparte una lista por tipo de dirección y permite sacar cada grupo a una lista propia. */
export default async function SplitListPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const list = await prisma.contactList.findUnique({ where: { id }, select: { name: true } });
  if (!list) notFound();

  const split = await splitList(id);
  const typos = split.groups.find((group) => group.kind === "TYPO")!.available;

  return (
    <>
      <Link href={`/listas/${id}`} className="mb-4 inline-flex items-center gap-1 text-xs text-ink-muted hover:text-brand">
        <IconChevronLeft size={14} />
        Volver a la lista
      </Link>
      <PageHeader
        title="Separar por tipo de correo"
        description={`${list.name}: ${formatNumber(split.total)} contactos. La lista original no cambia.`}
      />

      <Card>
        <CardHeader
          title="Grupos"
          description={`Las listas nuevas dejan fuera ${formatNumber(split.retired)} bajas, rebotes o direcciones no válidas y ${formatNumber(split.alreadySent)} que ya recibieron una campaña de esta lista.`}
        />
        <Table>
          <thead>
            <tr>
              <Th>Tipo</Th>
              <Th>En la lista</Th>
              <Th>Para la lista nueva</Th>
              <Th>Origen del permiso</Th>
              <Th>
                <span className="sr-only">Acciones</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {split.groups.map((group) => (
              <tr key={group.kind}>
                <Td className="font-medium">{EMAIL_KIND_LABELS[group.kind]}</Td>
                <Td className="tabular-nums">{formatNumber(group.total)}</Td>
                <Td className="tabular-nums">{formatNumber(group.available.length)}</Td>
                <Td className="text-xs text-ink-muted">
                  {group.sources.slice(0, 4).map((entry) => `${entry.source}: ${formatNumber(entry.count)}`).join(" · ") || "–"}
                </Td>
                <Td className="text-right">
                  {group.available.length > 0 ? (
                    <SplitListButton listId={id} kind={group.kind} name={`${list.name.slice(0, 95)} · ${EMAIL_KIND_LABELS[group.kind]}`} />
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {typos.length > 0 ? (
        <Card className="mt-4">
          <CardHeader
            title="Mal escritos"
            description={`No se corrigen solos: la dirección corregida puede ser de otra persona. Abre el contacto para cambiarla.${typos.length > MAX_TYPOS ? ` Se muestran ${MAX_TYPOS}.` : ""}`}
          />
          <Table>
            <thead>
              <tr>
                <Th>Dirección</Th>
                <Th>Posible corrección</Th>
              </tr>
            </thead>
            <tbody>
              {typos.slice(0, MAX_TYPOS).map((row) => (
                <tr key={row.id} className="hover:bg-surface-2">
                  <Td>
                    <Link href={`/contactos/${row.id}`} className="font-medium text-ink hover:text-brand">
                      {row.email}
                    </Link>
                  </Td>
                  <Td className="text-ink-muted">{row.suggestion ?? row.reason}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </>
  );
}
