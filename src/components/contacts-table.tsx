"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMemo, useState, useTransition, useCallback } from "react";
import { Badge, Button, Card, Checkbox, EmptyState, Input, Select, Table, Td, Th } from "./ui";
import { IconSearch, IconTrash, IconUsers } from "./icons";
import {
  CONTACT_STATUS_LABELS,
  VERIFICATION_LABELS,
  type ContactStatus,
  type Verification,
} from "@/lib/constants";
import { cn, formatDate } from "@/lib/utils";
import {
  CONTACT_SORTS,
  DEFAULT_COLUMNS,
  cleanViewQuery,
  encodeCondition,
  parseColumns,
  type ContactColumn,
  type ContactCondition,
  type ContactSort,
  type ContactSortKey,
} from "@/lib/contact-view";
import { ColumnPicker, ContactViews, FilterBuilder, type SavedViewOption } from "./contact-views";
import { ContactDrawer } from "./contact-drawer";
import { Modal } from "./modal";
import { CONTACT_KINDS, isContactKind } from "@/lib/contact-kind";

export type ContactRow = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  kind: string | null;
  company: string | null;
  companyId: string | null;
  jobTitle: string | null;
  team: string | null;
  league: string | null;
  phone: string | null;
  country: string | null;
  consentSource: string | null;
  lastSentAt: string | null;
  status: string;
  hasConsent: boolean;
  verification: string;
  verificationReason: string | null;
  /** La etiqueta de su buzón («Comprobado por Emailable»). Null si no se ha comprobado. */
  mailbox: { label: string; tone: "success" | "warning" | "danger" } | null;
  createdAt: string;
  lists: Array<{ id: string; name: string; color: string }>;
};

export type ListOption = { id: string; name: string };

export function ContactsTable({
  contacts,
  lists,
  filters,
  columns,
  sort,
  conditions,
  views,
  company,
  total,
  page,
  pageSize,
}: {
  contacts: ContactRow[];
  lists: ListOption[];
  filters: { q: string; status: string; listId: string; verification: string; consent: string; companyId: string; kind: string };
  /** Las columnas que se enseñan, además del contacto. */
  columns: ContactColumn[];
  sort: ContactSort | null;
  /** Condiciones a medida, además de los filtros de siempre. */
  conditions: ContactCondition[];
  views: SavedViewOption[];
  /** La empresa por la que se filtra, si se filtra por una. */
  company: { id: string; name: string } | null;
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState(filters.q);
  // Con la tabla filtrada por una lista, lo normal es querer actuar sobre esa.
  const [bulkList, setBulkList] = useState(filters.listId);
  const [bulkKind, setBulkKind] = useState("");
  // Crear una lista con los seleccionados, sin salir de la tabla.
  const [newList, setNewList] = useState<{ name: string; busy: boolean; error: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const allSelected = contacts.length > 0 && contacts.every((contact) => selected.has(contact.id));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const [openId, setOpenId] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setOpenId(null), []);

  const show = (key: ContactColumn) => columns.includes(key);

  /** La dirección de la tabla con estos filtros y columnas. */
  function paramsFor(
    merged: typeof filters,
    cols: ContactColumn[],
    toPage = 1,
    extra: { conditions?: ContactCondition[]; sort?: ContactSort | null } = {},
  ): URLSearchParams {
    const order = extra.sort === undefined ? sort : extra.sort;
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.status) params.set("status", merged.status);
    if (merged.listId) params.set("listId", merged.listId);
    if (merged.verification) params.set("verification", merged.verification);
    if (merged.consent) params.set("consent", merged.consent);
    if (merged.companyId) params.set("companyId", merged.companyId);
    if (merged.kind) params.set("kind", merged.kind);
    if (cols.join() !== DEFAULT_COLUMNS.join()) params.set("cols", parseColumns(cols.join()).join(","));
    if (order) {
      params.set("sort", order.key);
      params.set("dir", order.dir);
    }
    for (const condition of extra.conditions ?? conditions) params.append("f", encodeCondition(condition));
    if (toPage > 1) params.set("page", String(toPage));
    return params;
  }

  const queryString = useMemo(
    () => cleanViewQuery(paramsFor(filters, columns).toString()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters, columns, sort, conditions],
  );

  function go(params: URLSearchParams) {
    startTransition(() => router.push(`/contactos${params.toString() ? `?${params}` : ""}`));
  }

  function applyFilters(next: Partial<typeof filters> & { page?: number }) {
    const { page: toPage, ...rest } = next;
    go(paramsFor({ ...filters, ...rest }, columns, toPage));
  }

  /** Pulsar una cabecera ordena: primero de la A a la Z, luego al revés, luego como estaba. */
  function sortBy(key: ContactSortKey) {
    const next: ContactSort | null =
      sort?.key !== key ? { key, dir: "asc" } : sort.dir === "asc" ? { key, dir: "desc" } : null;
    go(paramsFor(filters, columns, 1, { sort: next }));
  }

  function SortTh({ column, children }: { column: string; children: React.ReactNode }) {
    if (!(column in CONTACT_SORTS)) return <Th>{children}</Th>;
    const key = column as ContactSortKey;
    const active = sort?.key === key ? sort.dir : null;
    return (
      <Th aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"}>
        <button
          type="button"
          onClick={() => sortBy(key)}
          className={cn("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")}
        >
          {children}
          <span aria-hidden className={cn("text-xs", active ? "text-brand" : "text-ink-faint/0")}>
            {active === "desc" ? "↓" : "↑"}
          </span>
        </button>
      </Th>
    );
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(contacts.map((contact) => contact.id)));
  }

  function toggleOne(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function verifySelected() {
    if (selected.size === 0) return;

    setVerifying(true);
    setError(null);
    setNotice(null);

    const response = await fetch("/api/contacts/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [...selected] }),
    });

    const payload = await response.json().catch(() => ({}));
    setVerifying(false);

    if (!response.ok) {
      setError(payload.error ?? "No se han podido comprobar las direcciones.");
      return;
    }

    setNotice(payload.message);
    setSelected(new Set());
    startTransition(() => router.refresh());
  }

  async function runBulk(action: string, listId?: string, kind?: string | null) {
    if (selected.size === 0) return;

    if (action === "delete" && !confirm(`¿Borrar ${selected.size} contacto(s)? Esta acción no se puede deshacer.`)) {
      return;
    }

    setError(null);
    const response = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [...selected], action, listId, kind }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido completar la acción.");
      return;
    }

    setSelected(new Set());
    startTransition(() => router.refresh());
  }

  async function createListWithSelected() {
    if (!newList || newList.busy) return;
    const name = newList.name.trim();
    if (!name) return setNewList({ ...newList, error: "Ponle un nombre a la lista." });
    setNewList({ ...newList, busy: true, error: null });
    const fail = (message: string) => setNewList({ name: newList.name, busy: false, error: message });
    const count = selected.size;

    const created = await fetch("/api/lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await created.json().catch(() => ({}));
    if (!created.ok) return fail(data.error ?? "No se ha podido crear la lista.");

    const added = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [...selected], action: "addToList", listId: data.list.id }),
    });
    if (!added.ok) {
      const detail = await added.json().catch(() => ({}));
      return fail(`La lista «${name}» se ha creado, pero no se han podido añadir los contactos. ${detail.error ?? ""}`.trim());
    }

    setNewList(null);
    setSelected(new Set());
    setError(null);
    setNotice(`Lista «${name}» creada con ${count} ${count === 1 ? "contacto" : "contactos"}.`);
    startTransition(() => router.refresh());
  }

  return (
    <div className="space-y-4">
      {newList ? (
        <Modal
          title="Crear lista con los seleccionados"
          onClose={() => (newList.busy ? undefined : setNewList(null))}
          footer={
            <>
              <Button variant="ghost" disabled={newList.busy} onClick={() => setNewList(null)}>
                Cancelar
              </Button>
              <Button disabled={newList.busy || !newList.name.trim()} onClick={createListWithSelected}>
                {newList.busy ? "Creando…" : `Crear y añadir ${selected.size}`}
              </Button>
            </>
          }
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void createListWithSelected();
            }}
          >
            <label className="label" htmlFor="new-list-name">
              Nombre de la lista
            </label>
            <Input
              id="new-list-name"
              autoFocus
              maxLength={120}
              value={newList.name}
              onChange={(event) => setNewList({ ...newList, name: event.target.value, error: null })}
            />
            <p className="text-sm text-ink-muted">
              Se crea la lista y se {selected.size === 1 ? "añade el contacto seleccionado" : `añaden los ${selected.size} contactos seleccionados`}. Siguen también en sus otras listas.
            </p>
            {newList.error ? (
              <p role="alert" className="text-sm text-danger">
                {newList.error}
              </p>
            ) : null}
          </form>
        </Modal>
      ) : null}

      {openId ? <ContactDrawer id={openId} onClose={closeDrawer} /> : null}

      <ContactViews views={views} currentQuery={queryString} />

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="relative min-w-[220px] flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              applyFilters({ q: query, page: 1 });
            }}
          >
            <IconSearch
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por email, nombre o empresa…"
              className="pl-9"
              aria-label="Buscar contactos"
            />
          </form>

          <Select
            value={filters.kind}
            onChange={(event) => applyFilters({ kind: event.target.value, page: 1 })}
            aria-label="Filtrar por tipo"
            className="w-auto min-w-[130px]"
          >
            <option value="">Todos los tipos</option>
            {CONTACT_KINDS.map((kind) => (
              <option key={kind.key} value={kind.key}>
                {kind.label}
              </option>
            ))}
            <option value="NONE">Sin tipo</option>
          </Select>

          <Select
            value={filters.status}
            onChange={(event) => applyFilters({ status: event.target.value, page: 1 })}
            aria-label="Filtrar por estado"
            className="w-auto min-w-[140px]"
          >
            <option value="">Todos los estados</option>
            {Object.entries(CONTACT_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>

          <Select
            value={filters.listId}
            onChange={(event) => applyFilters({ listId: event.target.value, page: 1 })}
            aria-label="Filtrar por lista"
            className="w-auto min-w-[150px]"
          >
            <option value="">Todas las listas</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </Select>

          <Select
            value={filters.verification}
            onChange={(event) => applyFilters({ verification: event.target.value, page: 1 })}
            aria-label="Filtrar por comprobación"
            className="w-auto min-w-[150px]"
          >
            <option value="">Comprobación</option>
            {Object.entries(VERIFICATION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            <option value="KICKBOX">Buzón comprobado (Emailable o Kickbox)</option>
          </Select>

          <Select
            value={filters.consent}
            onChange={(event) => applyFilters({ consent: event.target.value, page: 1 })}
            aria-label="Filtrar por permiso"
            className="w-auto min-w-[130px]"
          >
            <option value="">Permiso</option>
            <option value="si">Con permiso</option>
            <option value="no">Sin permiso</option>
          </Select>

          <a
            href={`/api/contacts/export${queryString ? `?${queryString}` : ""}`}
            className="inline-flex h-9.5 items-center rounded-lg border border-line bg-surface-3 px-3 text-xs font-medium text-ink hover:bg-line"
          >
            Exportar CSV
          </a>

          <ColumnPicker columns={columns} onChange={(next) => go(paramsFor(filters, next))} />
        </div>

        <div className="mt-2 px-1">
          <FilterBuilder
            conditions={conditions}
            onChange={(next) => go(paramsFor(filters, columns, 1, { conditions: next }))}
          />
        </div>

        {company ? (
          <p className="mt-2 flex items-center gap-2 px-1 text-xs text-ink-muted">
            Sólo contactos de
            <Link href={`/empresas/${company.id}`} className="font-medium text-ink hover:text-brand">
              {company.name}
            </Link>
            <button type="button" onClick={() => applyFilters({ companyId: "" })} className="text-brand hover:underline">
              Quitar
            </button>
          </p>
        ) : null}
      </Card>

      {selected.size > 0 ? (
        <Card className="flex flex-wrap items-center gap-2 border-brand-soft bg-brand-tint p-3">
          <span className="mr-1 text-sm font-medium">{selected.size} seleccionados</span>

          <Select
            value={bulkList}
            onChange={(event) => {
              if (event.target.value === "__new") setNewList({ name: "", busy: false, error: null });
              else setBulkList(event.target.value);
            }}
            aria-label="Lista de destino"
            className="w-auto min-w-[150px]"
          >
            <option value="">Elegir lista…</option>
            <option value="__new">+ Crear lista nueva…</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </Select>

          <Button size="sm" variant="secondary" disabled={!bulkList} onClick={() => runBulk("addToList", bulkList)}>
            Añadir a la lista
          </Button>
          <Button size="sm" variant="ghost" disabled={!bulkList} onClick={() => runBulk("removeFromList", bulkList)}>
            Quitar de la lista
          </Button>
          <Select value={bulkKind} onChange={(event) => setBulkKind(event.target.value)} aria-label="Tipo de contacto" className="w-auto min-w-[120px]">
            <option value="">Elegir tipo…</option>
            {CONTACT_KINDS.map((kind) => (
              <option key={kind.key} value={kind.key}>
                {kind.label}
              </option>
            ))}
            <option value="NONE">Sin tipo</option>
          </Select>
          <Button size="sm" variant="secondary" disabled={!bulkKind} onClick={() => runBulk("setKind", undefined, bulkKind === "NONE" ? null : bulkKind)}>
            Marcar tipo
          </Button>
          <Button size="sm" variant="secondary" disabled={verifying} onClick={verifySelected}>
            {verifying ? "Comprobando…" : "Comprobar direcciones"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => runBulk("unsubscribe")}>
            Dar de baja
          </Button>
          <Button size="sm" variant="ghost" onClick={() => runBulk("resubscribe")}>
            Reactivar
          </Button>
          <Button size="sm" variant="danger" onClick={() => runBulk("delete")}>
            <IconTrash size={14} />
            Borrar
          </Button>

          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            Deseleccionar
          </Button>
        </Card>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger">{error}</div>
      ) : null}

      {notice ? (
        <div className="rounded-lg border border-success-line bg-success-soft px-4 py-3 text-sm text-success">{notice}</div>
      ) : null}

      <Card className={cn(pending && "opacity-60 transition-opacity")}>
        {contacts.length === 0 ? (
          <EmptyState
            icon={<IconUsers size={28} />}
            title="No hay contactos que coincidan"
            description={
              filters.q || filters.status || filters.listId || conditions.length
                ? "Prueba a quitar algún filtro o a buscar otra cosa."
                : "Importa tu base de contactos desde un CSV o un Excel para empezar."
            }
            action={
              !filters.q && !filters.status && !filters.listId ? (
                <Link href="/importar" className="text-sm text-brand hover:underline">
                  Importar contactos →
                </Link>
              ) : null
            }
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th className="w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Seleccionar todos"
                      className="size-4 cursor-pointer rounded border-line bg-surface-2 accent-brand"
                    />
                  </Th>
                  {SortTh({ column: "contacto", children: "Contacto" })}
                  {show("tipo") ? SortTh({ column: "tipo", children: "Tipo" }) : null}
                  {show("empresa") ? SortTh({ column: "empresa", children: "Universidad" }) : null}
                  {show("cargo") ? SortTh({ column: "cargo", children: "Rol" }) : null}
                  {show("equipo") ? SortTh({ column: "equipo", children: "Equipo" }) : null}
                  {show("liga") ? SortTh({ column: "liga", children: "Liga" }) : null}
                  {show("telefono") ? <Th>Teléfono</Th> : null}
                  {show("pais") ? SortTh({ column: "pais", children: "País" }) : null}
                  {show("listas") ? <Th>Listas</Th> : null}
                  {show("estado") ? SortTh({ column: "estado", children: "Estado" }) : null}
                  {show("buzon") ? <Th>Buzón</Th> : null}
                  {show("direccion") ? <Th>Dirección</Th> : null}
                  {show("permiso") ? <Th>Origen del permiso</Th> : null}
                  {show("ultimo") ? SortTh({ column: "ultimo", children: "Último envío" }) : null}
                  {show("alta") ? SortTh({ column: "alta", children: "Alta" }) : null}
                </tr>
              </thead>
              <tbody>
                {contacts.map((contact) => {
                  const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
                  return (
                    <tr key={contact.id} className="transition-colors hover:bg-surface-2">
                      <Td>
                        <input
                          type="checkbox"
                          checked={selected.has(contact.id)}
                          onChange={() => toggleOne(contact.id)}
                          aria-label={`Seleccionar ${contact.email}`}
                          className="size-4 cursor-pointer rounded border-line bg-surface-2 accent-brand"
                        />
                      </Td>
                      <Td>
                        <Link
                          href={`/contactos/${contact.id}`}
                          onClick={(event) => {
                            // Con Ctrl o Cmd se abre la ficha en otra pestaña, como cualquier enlace.
                            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                            event.preventDefault();
                            setOpenId(contact.id);
                          }}
                          className="group block min-w-0"
                        >
                          <span className="block truncate text-sm font-medium text-ink group-hover:text-brand">
                            {name || contact.email}
                          </span>
                          {name ? (
                            <span className="block truncate text-xs text-ink-faint">{contact.email}</span>
                          ) : null}
                        </Link>
                        {contact.mailbox && !show("buzon") ? (
                          <span title={contact.mailbox.tone === "success" ? undefined : (contact.verificationReason ?? undefined)} className="mt-1 inline-block">
                            <Badge tone={contact.mailbox.tone}>{contact.mailbox.label}</Badge>
                          </span>
                        ) : null}
                      </Td>
                      {show("tipo") ? (
                        <Td>
                          {CONTACT_KINDS.filter((kind) => kind.key === contact.kind).map((kind) => (
                            <Badge key={kind.key} tone={kind.tone}>
                              {kind.label}
                            </Badge>
                          ))}
                          {isContactKind(contact.kind) ? null : <span className="text-sm text-ink-faint">—</span>}
                        </Td>
                      ) : null}
                      {show("empresa") ? (
                        <Td className="text-sm text-ink-muted">
                          {contact.companyId ? (
                            <Link href={`/empresas/${contact.companyId}`} className="hover:text-brand">
                              {contact.company}
                            </Link>
                          ) : (
                            (contact.company ?? "—")
                          )}
                        </Td>
                      ) : null}
                      {show("cargo") ? <Td className="text-sm text-ink-muted">{contact.jobTitle ?? "—"}</Td> : null}
                      {show("equipo") ? <Td className="text-sm text-ink-muted">{contact.team ?? "—"}</Td> : null}
                      {show("liga") ? <Td className="text-sm text-ink-muted">{contact.league ?? "—"}</Td> : null}
                      {show("telefono") ? <Td className="text-sm text-ink-muted">{contact.phone ?? "—"}</Td> : null}
                      {show("pais") ? <Td className="text-sm text-ink-muted">{contact.country ?? "—"}</Td> : null}
                      {show("listas") ? (
                        <Td>
                          <div className="flex flex-wrap gap-1">
                            {contact.lists.length === 0 ? (
                              <span className="text-xs text-ink-faint">—</span>
                            ) : (
                              contact.lists.slice(0, 3).map((list) => (
                                <span
                                  key={list.id}
                                  className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-ink-muted"
                                >
                                  <span className="size-1.5 rounded-full" style={{ backgroundColor: list.color }} />
                                  {list.name}
                                </span>
                              ))
                            )}
                            {contact.lists.length > 3 ? (
                              <span className="text-xs text-ink-faint">+{contact.lists.length - 3}</span>
                            ) : null}
                          </div>
                        </Td>
                      ) : null}
                      {show("estado") ? (
                        <Td>
                          <Badge
                            tone={
                              contact.status === "SUBSCRIBED"
                                ? "success"
                                : contact.status === "BOUNCED"
                                  ? "warning"
                                  : contact.status === "COMPLAINED"
                                    ? "danger"
                                    : "neutral"
                            }
                          >
                            {CONTACT_STATUS_LABELS[contact.status as ContactStatus] ?? contact.status}
                          </Badge>
                          {contact.hasConsent ? null : (
                            <span className="ml-1" title="Falta el origen o la fecha del permiso: no recibe campañas.">
                              <Badge tone="warning">Sin permiso</Badge>
                            </span>
                          )}
                        </Td>
                      ) : null}
                      {show("buzon") ? (
                        <Td className="whitespace-nowrap">
                          {contact.mailbox ? (
                            <span title={contact.mailbox.tone === "success" ? undefined : (contact.verificationReason ?? undefined)}>
                              <Badge tone={contact.mailbox.tone}>{contact.mailbox.label}</Badge>
                            </span>
                          ) : (
                            <span className="text-xs text-ink-faint">Sin comprobar</span>
                          )}
                        </Td>
                      ) : null}
                      {show("direccion") ? (
                        <Td>
                          {contact.verification === "UNKNOWN" ? (
                            <span className="text-xs text-ink-faint">—</span>
                          ) : (
                            <span title={contact.verificationReason ?? undefined}>
                              <Badge
                                tone={
                                  contact.verification === "VALID"
                                    ? "success"
                                    : contact.verification === "RISKY"
                                      ? "warning"
                                      : "danger"
                                }
                              >
                                {VERIFICATION_LABELS[contact.verification as Verification] ?? contact.verification}
                              </Badge>
                            </span>
                          )}
                        </Td>
                      ) : null}
                      {show("permiso") ? (
                        <Td className="text-xs text-ink-muted">{contact.consentSource ?? "—"}</Td>
                      ) : null}
                      {show("ultimo") ? (
                        <Td className="text-xs text-ink-faint">
                          {contact.lastSentAt ? formatDate(contact.lastSentAt) : "—"}
                        </Td>
                      ) : null}
                      {show("alta") ? <Td className="text-xs text-ink-faint">{formatDate(contact.createdAt)}</Td> : null}
                    </tr>
                  );
                })}
              </tbody>
            </Table>

            {totalPages > 1 ? (
              <div className="flex items-center justify-between px-4 py-3 text-xs text-ink-muted">
                <span>
                  Página {page} de {totalPages} · {total} contactos
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => applyFilters({ page: page - 1 })}
                  >
                    Anterior
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page >= totalPages}
                    onClick={() => applyFilters({ page: page + 1 })}
                  >
                    Siguiente
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}

/** Formulario de alta rápida de un contacto. */
export function NewContactForm({ lists }: { lists: ListOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const listIds = form.getAll("listIds").map(String).filter(Boolean);

    const response = await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: String(form.get("email") ?? ""),
        firstName: String(form.get("firstName") ?? "") || undefined,
        lastName: String(form.get("lastName") ?? "") || undefined,
        kind: String(form.get("kind") ?? "") || undefined,
        company: String(form.get("company") ?? "") || undefined,
        jobTitle: String(form.get("jobTitle") ?? "") || undefined,
        team: String(form.get("team") ?? "") || undefined,
        league: String(form.get("league") ?? "") || undefined,
        phone: String(form.get("phone") ?? "") || undefined,
        consentSource: String(form.get("consentSource") ?? "") || undefined,
        consentAt: String(form.get("consentAt") ?? "") || undefined,
        listIds,
      }),
    });

    setSaving(false);

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "No se ha podido crear el contacto.");
      return;
    }

    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} size="md">
        Añadir contacto
      </Button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 sm:items-center">
      <Card className="w-full max-w-md animate-in">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-sm font-medium">Nuevo contacto</h2>
        </div>

        <form onSubmit={submit} className="space-y-3 p-5">
          <div>
            <label className="label" htmlFor="new-email">
              Email
            </label>
            <Input id="new-email" name="email" type="email" required autoFocus placeholder="nombre@dominio.com" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="new-firstname">
                Nombre
              </label>
              <Input id="new-firstname" name="firstName" />
            </div>
            <div>
              <label className="label" htmlFor="new-lastname">
                Apellidos
              </label>
              <Input id="new-lastname" name="lastName" />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="new-kind">
              Tipo
            </label>
            <Select id="new-kind" name="kind" defaultValue="">
              <option value="">Sin tipo</option>
              {CONTACT_KINDS.map((kind) => (
              <option key={kind.key} value={kind.key}>
                {kind.label}
              </option>
            ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="new-company">
                Universidad
              </label>
              <Input id="new-company" name="company" />
            </div>
            <div>
              <label className="label" htmlFor="new-role">
                Rol
              </label>
              <Input id="new-role" name="jobTitle" placeholder="Head coach, assistant coach…" />
            </div>
            <div>
              <label className="label" htmlFor="new-team">
                Equipo
              </label>
              <Input id="new-team" name="team" />
            </div>
            <div>
              <label className="label" htmlFor="new-league">
                Liga
              </label>
              <Input id="new-league" name="league" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="new-phone">
              Teléfono
            </label>
            <Input id="new-phone" name="phone" type="tel" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="new-consent-source">
                Origen del permiso
              </label>
              <Input id="new-consent-source" name="consentSource" placeholder="Formulario web" />
            </div>
            <div>
              <label className="label" htmlFor="new-consent-at">
                Fecha del permiso
              </label>
              <Input id="new-consent-at" name="consentAt" type="date" />
            </div>
          </div>

          {lists.length > 0 ? (
            <fieldset>
              <legend className="label">Añadir a listas</legend>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-line p-2.5">
                {lists.map((list) => (
                  <Checkbox key={list.id} name="listIds" value={list.id} label={list.name} />
                ))}
              </div>
            </fieldset>
          ) : null}

          {error ? <p className="text-sm text-danger">{error}</p> : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Crear contacto"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
