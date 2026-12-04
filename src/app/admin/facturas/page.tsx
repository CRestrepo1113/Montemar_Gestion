"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Eye,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { AdminDirectReturnModal } from "@/components/invoices/AdminDirectReturnModal";
import { AdminReturnsPanel } from "@/components/invoices/AdminReturnsPanel";
import { CancelInvoiceModal } from "@/components/invoices/CancelInvoiceModal";
import { InvoiceBuilder } from "@/components/invoices/InvoiceBuilder";
import { InvoiceDetailModal } from "@/components/invoices/InvoiceDetailModal";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { AdminShell } from "@/components/layout/AdminShell";
import { useAuth } from "@/contexts/AuthContext";
import type { AdminInventoryRecord } from "@/lib/inventory/inventory-helpers";
import { formatUsd } from "@/lib/inventory/units-and-money";
import {
  countInvoicesByEffectiveStatus,
  filterAdminInvoices,
  formatInvoiceDate,
  type InvoiceStatusFilter,
} from "@/lib/invoices/invoice-ui-helpers";
import { formatReturnCode } from "@/lib/returns/return-domain";
import { listBranches } from "@/services/branches.service";
import { listAdminInventory } from "@/services/inventory.service";
import {
  deleteDraftInvoice,
  listAdminInvoices,
  type CancelInvoiceResult,
  type EmitInvoiceResult,
} from "@/services/invoices.service";
import {
  listAdminBranchReturns,
  type CancelBranchReturnResult,
  type ConfirmBranchReturnReceiptResult,
} from "@/services/returns.service";
import type { Branch } from "@/types/branch";
import type { AdminInvoiceRecord, Invoice } from "@/types/invoice";
import type { BranchReturn } from "@/types/return";

type InvoicesSectionTab = "despachos" | "devoluciones";

const STATUS_SEGMENTS: ReadonlyArray<{
  key: InvoiceStatusFilter;
  label: string;
}> = [
  { key: "ALL", label: "Todas" },
  { key: "BORRADOR", label: "Borrador" },
  { key: "ENVIADA", label: "Enviada" },
  { key: "RECIBIDA", label: "Recibida" },
  { key: "ANULADA", label: "Anulada" },
];

export default function AdminFacturasPage() {
  const { profile } = useAuth();
  const actorUid = profile?.uid ?? "";

  const [sectionTab, setSectionTab] =
    useState<InvoicesSectionTab>("despachos");
  const [records, setRecords] = useState<AdminInvoiceRecord[]>([]);
  const [returns, setReturns] = useState<BranchReturn[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [inventoryRecords, setInventoryRecords] = useState<
    AdminInventoryRecord[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filtros historial
  const [statusFilter, setStatusFilter] = useState<InvoiceStatusFilter>("ALL");
  const [branchFilter, setBranchFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Modo de vista: historial vs. generador
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<Invoice | null>(null);
  const [directReturnModalOpen, setDirectReturnModalOpen] = useState(false);

  // Modales operativos
  const [detailRecord, setDetailRecord] = useState<AdminInvoiceRecord | null>(
    null,
  );
  const [cancelRecord, setCancelRecord] = useState<AdminInvoiceRecord | null>(
    null,
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedInvoices, loadedReturns, loadedBranches, loadedInventory] =
        await Promise.all([
          listAdminInvoices(),
          listAdminBranchReturns(),
          listBranches(),
          listAdminInventory(),
        ]);
      setRecords(loadedInvoices);
      setReturns(loadedReturns);
      setBranches(loadedBranches);
      setInventoryRecords(loadedInventory);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar las facturas internas.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      listAdminInvoices(),
      listAdminBranchReturns(),
      listBranches(),
      listAdminInventory(),
    ])
      .then(
        ([loadedInvoices, loadedReturns, loadedBranches, loadedInventory]) => {
          if (cancelled) return;
          setRecords(loadedInvoices);
          setReturns(loadedReturns);
          setBranches(loadedBranches);
          setInventoryRecords(loadedInventory);
          setError(null);
        },
      )
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar las facturas internas.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const statusCounts = useMemo(
    () => countInvoicesByEffectiveStatus(records),
    [records],
  );

  const filteredRecords = useMemo(
    () =>
      filterAdminInvoices(records, {
        status: statusFilter,
        branchId: branchFilter,
        search,
      }),
    [branchFilter, records, search, statusFilter],
  );

  const hasActiveFilters =
    statusFilter !== "ALL" ||
    branchFilter !== "ALL" ||
    search.trim().length > 0;

  function clearFilters() {
    setStatusFilter("ALL");
    setBranchFilter("ALL");
    setSearch("");
  }

  function openNewInvoice() {
    setEditingDraft(null);
    setBanner(null);
    setBuilderOpen(true);
  }

  function openEditDraft(invoice: Invoice) {
    setEditingDraft(invoice);
    setBanner(null);
    setBuilderOpen(true);
  }

  async function handleDraftSaved() {
    await loadAll();
  }

  async function handleDraftDeletedFromBuilder() {
    setBuilderOpen(false);
    setEditingDraft(null);
    setBanner("Borrador eliminado.");
    await loadAll();
  }

  async function handleInvoiceEmitted(result: EmitInvoiceResult) {
    setBuilderOpen(false);
    setEditingDraft(null);
    setBanner(
      `Factura ${result.consecutivo} emitida para ${result.invoice.branchName}.`,
    );
    await loadAll();
  }

  async function handleInvoiceCancelled(result: CancelInvoiceResult) {
    setCancelRecord(null);
    setDetailRecord(null);
    setBanner(
      result.revertedFromBranch
        ? `Factura ${result.consecutivo} anulada con reversión desde PDV a Bodega.`
        : `Factura ${result.consecutivo} anulada y stock devuelto a Bodega.`,
    );
    await loadAll();
  }

  async function handleDirectReturnRecorded(recorded: BranchReturn) {
    setDirectReturnModalOpen(false);
    setBanner(
      `Devolución ${formatReturnCode(recorded.id)} desde ${recorded.branchName} ingresada a Bodega.`,
    );
    await loadAll();
  }

  async function handleReturnConfirmed(
    result: ConfirmBranchReturnReceiptResult,
  ) {
    setBanner(
      `Devolución ${formatReturnCode(result.branchReturn.id)} ingresada a Bodega.`,
    );
    await loadAll();
  }

  async function handleReturnCancelled(result: CancelBranchReturnResult) {
    setBanner(
      `Devolución ${formatReturnCode(result.branchReturn.id)} anulada y reintegrada a ${result.branchReturn.branchName}.`,
    );
    await loadAll();
  }

  const pendingReturnsCount = useMemo(
    () => returns.filter((ret) => ret.status === "ENVIADA").length,
    [returns],
  );

  async function handleDeleteDraftFromList(invoiceId: string) {
    setDeletingId(invoiceId);
    setError(null);
    try {
      await deleteDraftInvoice(invoiceId);
      setConfirmDeleteId(null);
      setBanner("Borrador eliminado.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el borrador.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        {builderOpen ? (
          <InvoiceBuilder
            key={editingDraft?.id ?? "new-invoice"}
            initialDraft={editingDraft}
            branches={branches}
            inventoryRecords={inventoryRecords}
            actorUid={actorUid}
            onCancel={() => {
              setBuilderOpen(false);
              setEditingDraft(null);
            }}
            onDraftSaved={handleDraftSaved}
            onDraftDeleted={handleDraftDeletedFromBuilder}
            onEmitted={handleInvoiceEmitted}
          />
        ) : (
          <div>
            {/* Encabezado limpio (cero subtítulos redundantes — RN-10) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
                Facturas
              </h1>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={loadAll}
                  disabled={loading}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 text-brand-accent-text ${
                      loading ? "animate-spin" : ""
                    }`}
                    aria-hidden="true"
                  />
                  <span>Actualizar</span>
                </button>

                {sectionTab === "despachos" ? (
                  <button
                    type="button"
                    onClick={openNewInvoice}
                    disabled={loading}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Nueva factura</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setDirectReturnModalOpen(true);
                    }}
                    disabled={loading}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Nueva devolución</span>
                  </button>
                )}
              </div>
            </div>

            {/* Selector principal: Despachos vs Devoluciones PDV → Bodega */}
            <div className="mt-6">
              <div
                role="tablist"
                aria-label="Secciones de despachos y devoluciones"
                className="inline-flex rounded-lg bg-surface-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sectionTab === "despachos"}
                  onClick={() => setSectionTab("despachos")}
                  className={`min-h-11 whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors ${
                    sectionTab === "despachos"
                      ? "bg-surface text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  Despachos ({records.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sectionTab === "devoluciones"}
                  onClick={() => setSectionTab("devoluciones")}
                  className={`min-h-11 whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors ${
                    sectionTab === "devoluciones"
                      ? "bg-surface text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {pendingReturnsCount > 0
                    ? `Devoluciones (${pendingReturnsCount} pend.)`
                    : `Devoluciones (${returns.length})`}
                </button>
              </div>
            </div>

            {/* Banner discreto de confirmación */}
            {banner && (
              <div
                role="status"
                className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <span>{banner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  aria-label="Cerrar aviso"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {sectionTab === "devoluciones" ? (
              <div className="mt-6">
                {error && !loading && (
                  <div
                    role="alert"
                    className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-surface px-5 py-4 text-sm text-rose-700"
                  >
                    <div className="flex items-center gap-2.5">
                      <AlertCircle
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{error}</span>
                    </div>
                    <button
                      type="button"
                      onClick={loadAll}
                      className="min-h-10 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                    >
                      Reintentar
                    </button>
                  </div>
                )}

                {loading ? (
                  <div className="space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-14 animate-pulse rounded-md bg-surface-muted"
                      />
                    ))}
                  </div>
                ) : !error ? (
                  <AdminReturnsPanel
                    returns={returns}
                    branches={branches}
                    actorUid={actorUid}
                    onOpenNewReturn={() => {
                      setBanner(null);
                      setDirectReturnModalOpen(true);
                    }}
                    onReturnConfirmed={handleReturnConfirmed}
                    onReturnCancelled={handleReturnCancelled}
                  />
                ) : null}
              </div>
            ) : (
              <>
            {/* Segmented Control con contadores integrados */}
            <div className="mt-6 overflow-x-auto pb-1">
              <div
                role="tablist"
                aria-label="Filtrar por estado de factura"
                className="inline-flex rounded-lg bg-surface-muted p-1"
              >
                {STATUS_SEGMENTS.map((seg) => {
                  const active = statusFilter === seg.key;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(seg.key)}
                      className={`min-h-11 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ${
                        active
                          ? "bg-surface text-text-primary shadow-xs"
                          : "text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {seg.label} ({statusCounts[seg.key]})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Barra de filtros */}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar por FAC-XXXX, sucursal, REF o producto..."
                  aria-label="Buscar facturas"
                  className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-9 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
                />
                {search.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <select
                aria-label="Filtrar por Punto de Venta"
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
                className="h-11 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary sm:w-56"
              >
                <option value="ALL">Todos los PDV</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary"
                >
                  Limpiar
                </button>
              )}
            </div>

            {/* Estado de error recuperable */}
            {error && !loading && (
              <div
                role="alert"
                className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-surface px-5 py-4 text-sm text-rose-700"
              >
                <div className="flex items-center gap-2.5">
                  <AlertCircle
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={loadAll}
                  className="min-h-10 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                >
                  Reintentar
                </button>
              </div>
            )}

            {/* Estado Skeleton */}
            {loading && (
              <div className="mt-6 space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-12 animate-pulse rounded-md bg-surface-muted"
                  />
                ))}
              </div>
            )}

            {/* Estado Vacío */}
            {!loading && !error && filteredRecords.length === 0 && (
              <section className="mt-6 rounded-lg border border-border-subtle bg-surface px-6 py-14 text-center">
                <FileText
                  className="mx-auto h-7 w-7 text-text-secondary/60"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-text-primary">
                  {records.length === 0
                    ? "Aún no hay facturas internas registradas"
                    : "Ninguna factura coincide con los filtros aplicados"}
                </p>
                <div className="mt-4">
                  {records.length === 0 ? (
                    <button
                      type="button"
                      onClick={openNewInvoice}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Nueva factura</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Listado unificado */}
            {!loading && !error && filteredRecords.length > 0 && (
              <section className="mt-6 overflow-hidden rounded-lg border border-border-subtle bg-surface">
                {/* Tabla escritorio */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border-subtle text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                        <th className="px-5 py-3">Consecutivo</th>
                        <th className="px-4 py-3">Destino</th>
                        <th className="px-4 py-3">Fecha</th>
                        <th className="px-4 py-3 text-right">Ítems</th>
                        <th className="px-4 py-3 text-right">Total USD</th>
                        <th className="px-4 py-3">Estado</th>
                        <th className="px-5 py-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {filteredRecords.map((record) => {
                        const { invoice, shipment, effectiveStatus } = record;
                        const isDraft = effectiveStatus === "BORRADOR";
                        const canCancel =
                          effectiveStatus === "ENVIADA" ||
                          effectiveStatus === "RECIBIDA";
                        const displayDate = isDraft
                          ? invoice.createdAt
                          : (invoice.sentAt ?? invoice.createdAt);

                        return (
                          <tr
                            key={invoice.id}
                            className="transition-colors hover:bg-surface-muted/40"
                          >
                            <td className="px-5 py-3.5 font-medium tabular-nums text-text-primary">
                              {invoice.consecutivo ?? "Sin asignar"}
                            </td>
                            <td className="px-4 py-3.5 text-text-primary">
                              <div>{invoice.branchName || "—"}</div>
                              {shipment?.receivedNotes && (
                                <div className="mt-0.5 max-w-xs truncate text-xs text-text-secondary">
                                  PDV: {shipment.receivedNotes}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-text-secondary">
                              {formatInvoiceDate(displayDate)}
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-text-secondary">
                              {invoice.items.length}
                            </td>
                            <td className="px-4 py-3.5 text-right font-medium tabular-nums text-text-primary">
                              {formatUsd(invoice.totalUsd)}
                            </td>
                            <td className="px-4 py-3.5">
                              <InvoiceStatusBadge status={effectiveStatus} />
                            </td>
                            <td className="px-5 py-2.5 text-right">
                              {isDraft ? (
                                confirmDeleteId === invoice.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDeleteDraftFromList(invoice.id)
                                      }
                                      disabled={deletingId === invoice.id}
                                      className="min-h-9 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                                    >
                                      {deletingId === invoice.id
                                        ? "Eliminando..."
                                        : "Confirmar"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="min-h-9 rounded-md border border-border-subtle px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openEditDraft(invoice)}
                                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                    >
                                      <Pencil
                                        className="h-3.5 w-3.5 text-brand-accent-text"
                                        aria-hidden="true"
                                      />
                                      <span>Editar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDeleteId(invoice.id)
                                      }
                                      aria-label="Eliminar borrador"
                                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface text-rose-700 hover:bg-surface-muted"
                                    >
                                      <Trash2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </div>
                                )
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailRecord(record)}
                                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                  >
                                    <Eye
                                      className="h-3.5 w-3.5 text-brand-accent-text"
                                      aria-hidden="true"
                                    />
                                    <span>Detalle</span>
                                  </button>
                                  {canCancel && (
                                    <button
                                      type="button"
                                      onClick={() => setCancelRecord(record)}
                                      aria-label={`Anular ${invoice.consecutivo ?? "factura"}`}
                                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                    >
                                      <Ban
                                        className="h-3.5 w-3.5 text-rose-700"
                                        aria-hidden="true"
                                      />
                                      <span>Anular</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas móviles */}
                <div className="divide-y divide-border-subtle md:hidden">
                  {filteredRecords.map((record) => {
                    const { invoice, shipment, effectiveStatus } = record;
                    const isDraft = effectiveStatus === "BORRADOR";
                    const canCancel =
                      effectiveStatus === "ENVIADA" ||
                      effectiveStatus === "RECIBIDA";
                    const displayDate = isDraft
                      ? invoice.createdAt
                      : (invoice.sentAt ?? invoice.createdAt);

                    return (
                      <div key={invoice.id} className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold tabular-nums text-text-primary">
                              {invoice.consecutivo ?? "Sin asignar"}
                            </p>
                            <p className="mt-0.5 text-sm text-text-secondary">
                              {invoice.branchName || "—"}
                            </p>
                          </div>
                          <InvoiceStatusBadge status={effectiveStatus} />
                        </div>

                        <div className="flex items-center justify-between text-xs text-text-secondary tabular-nums">
                          <span>
                            {formatInvoiceDate(displayDate)} ·{" "}
                            {invoice.items.length}{" "}
                            {invoice.items.length === 1 ? "ítem" : "ítems"}
                          </span>
                          <span className="text-sm font-semibold text-text-primary">
                            {formatUsd(invoice.totalUsd)}
                          </span>
                        </div>

                        {shipment?.receivedNotes && (
                          <p className="truncate text-xs text-text-secondary">
                            PDV: {shipment.receivedNotes}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {isDraft ? (
                            confirmDeleteId === invoice.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteDraftFromList(invoice.id)
                                  }
                                  disabled={deletingId === invoice.id}
                                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-rose-700 px-3 text-sm font-medium text-white disabled:opacity-50"
                                >
                                  {deletingId === invoice.id
                                    ? "Eliminando..."
                                    : "Confirmar borrado"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditDraft(invoice)}
                                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                                >
                                  <Pencil
                                    className="h-4 w-4 text-brand-accent-text"
                                    aria-hidden="true"
                                  />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(invoice.id)}
                                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-rose-700"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  <span>Eliminar</span>
                                </button>
                              </>
                            )
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setDetailRecord(record)}
                                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                              >
                                <Eye
                                  className="h-4 w-4 text-brand-accent-text"
                                  aria-hidden="true"
                                />
                                <span>Ver detalle</span>
                              </button>
                              {canCancel && (
                                <button
                                  type="button"
                                  onClick={() => setCancelRecord(record)}
                                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                                >
                                  <Ban
                                    className="h-4 w-4 text-rose-700"
                                    aria-hidden="true"
                                  />
                                  <span>Anular</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
              </>
            )}
          </div>
        )}

        {/* Modal de devolución directa PDV → Bodega */}
        {directReturnModalOpen && (
          <AdminDirectReturnModal
            branches={branches}
            actorUid={actorUid}
            onClose={() => setDirectReturnModalOpen(false)}
            onRecorded={handleDirectReturnRecorded}
          />
        )}

        {/* Modal de detalle unificado */}
        {detailRecord && (
          <InvoiceDetailModal
            record={detailRecord}
            onClose={() => setDetailRecord(null)}
            onRequestCancel={(rec) => {
              setDetailRecord(null);
              setCancelRecord(rec);
            }}
          />
        )}

        {/* Modal de anulación con motivo obligatorio */}
        {cancelRecord && (
          <CancelInvoiceModal
            record={cancelRecord}
            actorUid={actorUid}
            onClose={() => setCancelRecord(null)}
            onCancelled={handleInvoiceCancelled}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
