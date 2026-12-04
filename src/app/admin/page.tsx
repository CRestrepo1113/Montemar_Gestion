"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Eye,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Store,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { StockAlertBadge } from "@/components/inventory/StockAlertBadge";
import { CancelInvoiceModal } from "@/components/invoices/CancelInvoiceModal";
import { InvoiceDetailModal } from "@/components/invoices/InvoiceDetailModal";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { AdminShell } from "@/components/layout/AdminShell";
import { useAuth } from "@/contexts/AuthContext";
import { downloadFinancialSummaryExcel } from "@/lib/exports/financial-summary-excel";
import { summarizeBodegaStockAlerts } from "@/lib/inventory/stock-alerts";
import {
  formatStorageQuantity,
  formatUsd,
} from "@/lib/inventory/units-and-money";
import {
  computeFinancialDispatchSummary,
  getPresetDateRange,
  type DateRangePreset,
  type DispatchStatusScope,
} from "@/lib/invoices/financial-summary";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import { listBranches } from "@/services/branches.service";
import { listOperationalInventoryItems } from "@/services/inventory.service";
import { listAdminInvoices } from "@/services/invoices.service";
import type { Branch } from "@/types/branch";
import {
  INVENTORY_CATEGORY_LABELS,
  type InventoryItem,
} from "@/types/inventory";
import type { AdminInvoiceRecord } from "@/types/invoice";

const DATE_PRESETS: ReadonlyArray<{
  key: Exclude<DateRangePreset, "CUSTOM">;
  label: string;
}> = [
  { key: "ALL", label: "Todo" },
  { key: "THIS_MONTH", label: "Este mes" },
  { key: "LAST_30_DAYS", label: "30 días" },
  { key: "PREVIOUS_MONTH", label: "Mes anterior" },
];

const STATUS_SCOPE_OPTIONS: ReadonlyArray<{
  key: DispatchStatusScope;
  label: string;
}> = [
  { key: "ALL_DISPATCHED", label: "Todos los envíos" },
  { key: "RECIBIDA", label: "Recibidos" },
  { key: "ENVIADA", label: "En tránsito" },
];

export default function AdminDashboardPage() {
  const { profile } = useAuth();
  const actorUid = profile?.uid ?? "";

  const [records, setRecords] = useState<AdminInvoiceRecord[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Filtros de período y PDV
  const [preset, setPreset] = useState<DateRangePreset>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [statusScope, setStatusScope] =
    useState<DispatchStatusScope>("ALL_DISPATCHED");

  // Modales de inspección / anulación
  const [detailRecord, setDetailRecord] = useState<AdminInvoiceRecord | null>(
    null,
  );
  const [cancelRecord, setCancelRecord] = useState<AdminInvoiceRecord | null>(
    null,
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedInvoices, loadedBranches, loadedInventory] =
        await Promise.all([
          listAdminInvoices(),
          listBranches(),
          listOperationalInventoryItems(),
        ]);
      setRecords(loadedInvoices);
      setBranches(loadedBranches);
      setInventoryItems(loadedInventory);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar el resumen financiero.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      listAdminInvoices(),
      listBranches(),
      listOperationalInventoryItems(),
    ])
      .then(([loadedInvoices, loadedBranches, loadedInventory]) => {
        if (cancelled) return;
        setRecords(loadedInvoices);
        setBranches(loadedBranches);
        setInventoryItems(loadedInventory);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar el resumen financiero.",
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

  function applyPreset(nextPreset: Exclude<DateRangePreset, "CUSTOM">) {
    const range = getPresetDateRange(nextPreset);
    setPreset(nextPreset);
    setFromDate(range.fromDate);
    setToDate(range.toDate);
  }

  function resetAllFilters() {
    setPreset("ALL");
    setFromDate("");
    setToDate("");
    setBranchFilter("ALL");
    setStatusScope("ALL_DISPATCHED");
  }

  const report = useMemo(
    () =>
      computeFinancialDispatchSummary(records, branches, {
        fromDate,
        toDate,
        branchId: branchFilter,
        statusScope,
      }),
    [branchFilter, branches, fromDate, records, statusScope, toDate],
  );

  const hasCustomFilters =
    preset !== "ALL" ||
    fromDate.length > 0 ||
    toDate.length > 0 ||
    branchFilter !== "ALL" ||
    statusScope !== "ALL_DISPATCHED";

  const recentInvoices = useMemo(
    () => report.filteredInvoices.slice(0, 10),
    [report.filteredInvoices],
  );

  const topProducts = useMemo(
    () => report.topProducts.slice(0, 8),
    [report.topProducts],
  );

  const bodegaAlerts = useMemo(
    () => summarizeBodegaStockAlerts(inventoryItems),
    [inventoryItems],
  );

  const selectedBranchLabel = useMemo(() => {
    if (branchFilter === "ALL") return "Todos los PDV";
    const found = branches.find((b) => b.id === branchFilter);
    return found ? found.name : "PDV seleccionado";
  }, [branchFilter, branches]);

  const canExportExcel =
    !loading &&
    !error &&
    !exportingExcel &&
    !report.isInvalidDateRange &&
    report.totals.invoicesCount > 0;

  async function handleExportExcel() {
    if (!canExportExcel) return;
    setExportingExcel(true);
    setExportError(null);
    try {
      await downloadFinancialSummaryExcel({
        report,
        fromDate,
        toDate,
        branchLabel: selectedBranchLabel,
        statusScope,
      });
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "No fue posible exportar el resumen a Excel.",
      );
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        {/* Encabezado de 1 sola línea (RN-10) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Resumen
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!canExportExcel}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileSpreadsheet
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>
                {exportingExcel ? "Exportando..." : "Exportar Excel"}
              </span>
            </button>

            <button
              type="button"
              onClick={loadData}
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

            <Link
              href="/admin/facturas"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nueva factura</span>
            </Link>
          </div>
        </div>

        {/* Barra de controles de período, PDV y estado */}
        <section
          aria-label="Filtros de resumen financiero"
          className="mt-6 space-y-3 rounded-lg border border-border-subtle bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="overflow-x-auto pb-0.5">
              <div
                role="tablist"
                aria-label="Atajos de rango de fechas"
                className="inline-flex rounded-lg bg-surface-muted p-1"
              >
                {DATE_PRESETS.map((item) => {
                  const active = preset === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => applyPreset(item.key)}
                      className={`min-h-10 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors sm:text-sm ${
                        active
                          ? "bg-surface text-text-primary shadow-xs"
                          : "text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasCustomFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-10 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary"
              >
                Restablecer
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="summary-from-date"
                className="block text-[11px] font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Desde
              </label>
              <input
                id="summary-from-date"
                type="date"
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.target.value);
                  setPreset("CUSTOM");
                }}
                className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
              />
            </div>

            <div>
              <label
                htmlFor="summary-to-date"
                className="block text-[11px] font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Hasta
              </label>
              <input
                id="summary-to-date"
                type="date"
                value={toDate}
                onChange={(event) => {
                  setToDate(event.target.value);
                  setPreset("CUSTOM");
                }}
                className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
              />
            </div>

            <div>
              <label
                htmlFor="summary-branch-select"
                className="block text-[11px] font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Punto de Venta
              </label>
              <select
                id="summary-branch-select"
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
                className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary"
              >
                <option value="ALL">Todos los PDV</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="summary-status-select"
                className="block text-[11px] font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Estado de envío
              </label>
              <select
                id="summary-status-select"
                value={statusScope}
                onChange={(event) =>
                  setStatusScope(event.target.value as DispatchStatusScope)
                }
                className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary"
              >
                {STATUS_SCOPE_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {exportError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{exportError}</span>
            </div>
          )}

          {report.isInvalidDateRange && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>La fecha inicial no puede ser posterior a la fecha final.</span>
            </div>
          )}
        </section>

        {/* Estado Error recuperable */}
        {error && !loading && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-surface px-5 py-4 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={loadData}
              className="min-h-10 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Estado Skeleton */}
        {loading && (
          <div className="mt-6 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 animate-pulse rounded-lg border border-border-subtle bg-surface-muted"
                />
              ))}
            </div>
            <div className="h-56 animate-pulse rounded-lg border border-border-subtle bg-surface-muted" />
          </div>
        )}

        {/* Contenido principal */}
        {!loading && !error && !report.isInvalidDateRange && (
          <div className="mt-6 space-y-6">
            {/* 4 tarjetas KPI editoriales */}
            <section
              aria-label="Indicadores del período"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-lg border border-border-subtle bg-surface p-5">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                  Valor enviado
                </p>
                <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-text-primary">
                  {formatUsd(report.totals.totalUsd)}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-text-secondary">
                  Recibido {formatUsd(report.totals.receivedUsd)} · Tránsito{" "}
                  {formatUsd(report.totals.inTransitUsd)}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-5">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                  Facturas enviadas
                </p>
                <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-text-primary">
                  {report.totals.invoicesCount}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-text-secondary">
                  {report.totals.receivedCount} recibidas ·{" "}
                  {report.totals.inTransitCount} en tránsito
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-5">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                  Esencias enviadas
                </p>
                <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-text-primary">
                  {formatStorageQuantity(
                    report.totals.totalEssenceGrams,
                    "GRAM",
                  )}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-text-secondary">
                  {report.totals.totalEssenceGrams.toLocaleString("es-ES")} g
                  totales
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-5">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                  Productos por unidad
                </p>
                <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-text-primary">
                  {formatStorageQuantity(report.totals.totalUnits, "UNIT")}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-text-secondary">
                  {report.totals.branchesWithDispatches}{" "}
                  {report.totals.branchesWithDispatches === 1
                    ? "PDV activo"
                    : "PDV con envíos"}
                </p>
              </div>
            </section>

            {/* Indicador sobrio de alertas de stock en Bodega (superficie neutra — RN-10) */}
            {inventoryItems.length > 0 && (
              <section
                aria-label="Estado de stock en Bodega"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface px-5 py-3.5"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                    Stock Bodega
                  </span>
                  {bodegaAlerts.alertsCount === 0 ? (
                    <StockAlertBadge status="NORMAL" showNormal />
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      {bodegaAlerts.stockBajoCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums text-text-primary">
                          <StockAlertBadge status="STOCK_BAJO" />
                          <span>{bodegaAlerts.stockBajoCount}</span>
                        </span>
                      )}
                      {bodegaAlerts.sinStockCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums text-text-primary">
                          <StockAlertBadge status="SIN_STOCK" />
                          <span>{bodegaAlerts.sinStockCount}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <Link
                  href={
                    bodegaAlerts.alertsCount > 0
                      ? "/admin/inventario?stock=ALERTS&status=ACTIVE"
                      : "/admin/inventario"
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-brand-primary hover:underline"
                >
                  <span>
                    {bodegaAlerts.alertsCount > 0
                      ? "Revisar inventario"
                      : "Ver inventario"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </section>
            )}

            {/* Estado Vacío del período */}
            {report.totals.invoicesCount === 0 ? (
              <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
                <BarChart3
                  className="mx-auto h-7 w-7 text-text-secondary/60"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-text-primary">
                  {hasCustomFilters
                    ? "Sin despachos en el rango seleccionado"
                    : "Aún no hay despachos emitidos"}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  {hasCustomFilters ? (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
                    >
                      Ver todo el historial
                    </button>
                  ) : (
                    <Link
                      href="/admin/facturas"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Nueva factura</span>
                    </Link>
                  )}
                </div>
              </section>
            ) : (
              <>
                {/* Tabla principal: Acumulado por Punto de Venta */}
                <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
                    <h2 className="font-display text-lg font-semibold text-text-primary">
                      Despachos por Punto de Venta
                    </h2>
                    {branchFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => setBranchFilter("ALL")}
                        className="min-h-9 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                      >
                        Ver todos los PDV
                      </button>
                    )}
                  </div>

                  {/* Escritorio */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border-subtle text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                          <th className="px-5 py-3">Punto de Venta</th>
                          <th className="px-4 py-3 text-right">Envíos</th>
                          <th className="px-4 py-3 text-right">Esencias</th>
                          <th className="px-4 py-3 text-right">Unidades</th>
                          <th className="px-4 py-3 text-right">Valor USD</th>
                          <th className="px-5 py-3 text-right">Participación</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {report.byBranch.map((row) => (
                          <tr
                            key={row.branchId}
                            className="transition-colors hover:bg-surface-muted/40"
                          >
                            <td className="px-5 py-3.5">
                              <button
                                type="button"
                                onClick={() => setBranchFilter(row.branchId)}
                                className="flex items-center gap-2 text-left font-medium text-text-primary hover:text-brand-primary"
                              >
                                <Store
                                  className="h-4 w-4 shrink-0 text-brand-accent-text"
                                  aria-hidden="true"
                                />
                                <span>{row.branchName}</span>
                                {row.branchCode && (
                                  <span className="text-xs tabular-nums text-text-secondary">
                                    ({row.branchCode})
                                  </span>
                                )}
                              </button>
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-text-secondary">
                              <span className="font-medium text-text-primary">
                                {row.invoicesCount}
                              </span>
                              <span className="ml-1.5 text-xs">
                                ({row.receivedCount} rec.)
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-text-primary">
                              {formatStorageQuantity(
                                row.totalEssenceGrams,
                                "GRAM",
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-text-primary">
                              {formatStorageQuantity(row.totalUnits, "UNIT")}
                            </td>
                            <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-text-primary">
                              {formatUsd(row.totalUsd)}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="inline-flex items-center gap-2.5">
                                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-muted">
                                  <div
                                    className="h-full rounded-full bg-brand-primary"
                                    style={{
                                      width: `${Math.min(100, row.sharePercent)}%`,
                                    }}
                                  />
                                </div>
                                <span className="w-11 text-right text-xs font-medium tabular-nums text-text-secondary">
                                  {row.sharePercent.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Móvil */}
                  <div className="divide-y divide-border-subtle md:hidden">
                    {report.byBranch.map((row) => (
                      <button
                        key={row.branchId}
                        type="button"
                        onClick={() => setBranchFilter(row.branchId)}
                        className="block w-full space-y-2.5 p-4 text-left transition-colors hover:bg-surface-muted/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-text-primary">
                              {row.branchName}
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                              {row.invoicesCount} envíos ({row.receivedCount}{" "}
                              rec.)
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold tabular-nums text-text-primary">
                              {formatUsd(row.totalUsd)}
                            </p>
                            <p className="text-xs tabular-nums text-text-secondary">
                              {row.sharePercent.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-xs tabular-nums text-text-secondary">
                          <span>
                            Esencias:{" "}
                            {formatStorageQuantity(
                              row.totalEssenceGrams,
                              "GRAM",
                            )}
                          </span>
                          <span>
                            Unidades:{" "}
                            {formatStorageQuantity(row.totalUnits, "UNIT")}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Desglose secundario: Por línea comercial y Top productos */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* Por línea comercial */}
                  <section className="rounded-lg border border-border-subtle bg-surface">
                    <div className="border-b border-border-subtle px-5 py-4">
                      <h2 className="font-display text-lg font-semibold text-text-primary">
                        Por línea comercial
                      </h2>
                    </div>

                    <ul className="divide-y divide-border-subtle px-5">
                      {report.byCategory.map((cat) => (
                        <li
                          key={cat.category}
                          className="flex items-center justify-between gap-3 py-3.5 text-sm"
                        >
                          <div>
                            <p className="font-medium text-text-primary">
                              {INVENTORY_CATEGORY_LABELS[cat.category]}
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                              {formatStorageQuantity(cat.totalQty, cat.unitType)}
                            </p>
                          </div>
                          <span className="font-semibold tabular-nums text-text-primary">
                            {formatUsd(cat.totalUsd)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  {/* Principales productos despachados */}
                  <section className="rounded-lg border border-border-subtle bg-surface">
                    <div className="border-b border-border-subtle px-5 py-4">
                      <h2 className="font-display text-lg font-semibold text-text-primary">
                        Productos más enviados
                      </h2>
                    </div>

                    <ul className="divide-y divide-border-subtle px-5">
                      {topProducts.map((product) => (
                        <li
                          key={product.itemId}
                          className="flex items-center justify-between gap-3 py-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-text-primary">
                              {product.name}
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                              {product.ref} ·{" "}
                              {formatStorageQuantity(
                                product.totalQty,
                                product.unitType,
                              )}
                            </p>
                          </div>
                          <span className="shrink-0 font-semibold tabular-nums text-text-primary">
                            {formatUsd(product.totalUsd)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>

                {/* Despachos recientes del período */}
                <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
                  <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
                    <h2 className="font-display text-lg font-semibold text-text-primary">
                      Facturas del período
                    </h2>
                    <Link
                      href="/admin/facturas"
                      className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-brand-primary hover:underline"
                    >
                      <span>Ver todas</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="divide-y divide-border-subtle">
                    {recentInvoices.map((record) => (
                      <div
                        key={record.invoice.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-semibold tabular-nums text-text-primary">
                              {record.invoice.consecutivo}
                            </span>
                            <InvoiceStatusBadge
                              status={record.effectiveStatus}
                            />
                          </div>
                          <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                            {record.invoice.branchName} ·{" "}
                            {formatInvoiceDate(
                              record.invoice.sentAt ?? record.invoice.createdAt,
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-semibold tabular-nums text-text-primary">
                            {formatUsd(record.invoice.totalUsd)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDetailRecord(record)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted"
                          >
                            <Eye
                              className="h-3.5 w-3.5 text-brand-accent-text"
                              aria-hidden="true"
                            />
                            <span>Detalle</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* Modal de detalle (con descarga PDF y Excel directa) */}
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

        {/* Modal de anulación si se dispara desde el detalle */}
        {cancelRecord && (
          <CancelInvoiceModal
            record={cancelRecord}
            actorUid={actorUid}
            onClose={() => setCancelRecord(null)}
            onCancelled={async () => {
              setCancelRecord(null);
              await loadData();
            }}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
