"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { BodegaEntryModal } from "@/components/inventory/BodegaEntryModal";
import { ExcelImportModal } from "@/components/inventory/ExcelImportModal";
import { InventoryFormModal } from "@/components/inventory/InventoryFormModal";
import { StockAlertBadge } from "@/components/inventory/StockAlertBadge";
import { AdminShell } from "@/components/layout/AdminShell";
import { useAuth } from "@/contexts/AuthContext";
import {
  countInventoryByCategory,
  filterAdminInventory,
  formatUnitCostUsd,
  getInventoryDisplayName,
  listEnvaseSubCategories,
  parseInventoryStatusFilterParam,
  parseInventoryStockFilterParam,
  type AdminInventoryRecord,
  type InventoryCategoryFilter,
  type InventoryStatusFilter,
  type InventoryStockFilter,
} from "@/lib/inventory/inventory-helpers";
import {
  classifyStockAlert,
  summarizeBodegaStockAlerts,
} from "@/lib/inventory/stock-alerts";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import {
  listAdminInventory,
  toggleInventoryItemActive,
} from "@/services/inventory.service";
import {
  INVENTORY_CATEGORY_LABELS,
  PRODUCT_GENDER_LABELS,
  type InventoryItem,
} from "@/types/inventory";

const PAGE_SIZE = 50;

const CATEGORY_SEGMENTS: ReadonlyArray<{
  key: InventoryCategoryFilter;
  label: string;
}> = [
  { key: "ALL", label: "Todos" },
  { key: "ESENCIA", label: "Esencias" },
  { key: "ENVASE", label: "Envases" },
  { key: "ORIGINAL", label: "Originales" },
  { key: "REPLICA", label: "Réplicas" },
];

function ItemStatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
      Activo
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
      Inactivo
    </span>
  );
}

function getItemSecondaryMeta(item: InventoryItem): string {
  const parts: string[] = [];
  if (item.category === "ENVASE") {
    if (item.subCategory) parts.push(item.subCategory);
    if (item.capacityMl) parts.push(`${item.capacityMl} ml`);
  } else {
    if (item.brand) parts.push(item.brand);
    else if (item.nombreIber && item.nombreIber !== item.nombreReal) {
      parts.push(item.nombreIber);
    }
    if (item.gender) parts.push(PRODUCT_GENDER_LABELS[item.gender]);
    if (item.capacityMl) parts.push(`${item.capacityMl} ml`);
  }
  return parts.join(" · ");
}

function AdminInventarioContent() {
  const { profile } = useAuth();
  const actorUid = profile?.uid ?? "";
  const searchParams = useSearchParams();

  const [records, setRecords] = useState<AdminInventoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] =
    useState<InventoryCategoryFilter>("ALL");
  const [subCategoryFilter, setSubCategoryFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>(() =>
    parseInventoryStatusFilterParam(searchParams.get("status")),
  );
  const [stockFilter, setStockFilter] = useState<InventoryStockFilter>(() =>
    parseInventoryStockFilterParam(searchParams.get("stock")),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] =
    useState<AdminInventoryRecord | null>(null);
  const [entryItem, setEntryItem] = useState<InventoryItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await listAdminInventory();
      setRecords(loaded);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar el inventario de Bodega.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listAdminInventory()
      .then((loaded) => {
        if (cancelled) return;
        setRecords(loaded);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar el inventario de Bodega.",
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

  const categoryCounts = useMemo(
    () => countInventoryByCategory(records),
    [records],
  );

  const envaseSubCategories = useMemo(
    () => listEnvaseSubCategories(records),
    [records],
  );

  const bodegaAlerts = useMemo(
    () => summarizeBodegaStockAlerts(records.map((r) => r.item)),
    [records],
  );

  const isAlertsQuickActive =
    stockFilter === "ALERTS" && statusFilter === "ACTIVE";

  function handleToggleAlertsQuickFilter() {
    if (isAlertsQuickActive) {
      setStockFilter("ALL");
      setStatusFilter("ALL");
    } else {
      setStockFilter("ALERTS");
      setStatusFilter("ACTIVE");
    }
    setPage(1);
  }

  const filteredRecords = useMemo(
    () =>
      filterAdminInventory(records, {
        search,
        category: categoryFilter,
        subCategory: categoryFilter === "ENVASE" ? subCategoryFilter : "ALL",
        status: statusFilter,
        stock: stockFilter,
      }),
    [
      categoryFilter,
      records,
      search,
      statusFilter,
      stockFilter,
      subCategoryFilter,
    ],
  );

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedRecords = useMemo(
    () => filteredRecords.slice(pageStartIndex, pageStartIndex + PAGE_SIZE),
    [filteredRecords, pageStartIndex],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    categoryFilter !== "ALL" ||
    subCategoryFilter !== "ALL" ||
    statusFilter !== "ALL" ||
    stockFilter !== "ALL";

  function clearFilters() {
    setSearch("");
    setCategoryFilter("ALL");
    setSubCategoryFilter("ALL");
    setStatusFilter("ALL");
    setStockFilter("ALL");
    setPage(1);
  }

  async function handleToggleActive(item: InventoryItem) {
    setBusyId(item.id);
    setError(null);
    try {
      await toggleInventoryItemActive(item.id, !item.active);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar el estado del producto.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {/* Encabezado limpio (cero subtítulos redundantes — RN-10) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Inventario
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
            >
              <FileSpreadsheet
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>Importar Excel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setProductModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nuevo producto</span>
            </button>
          </div>
        </div>

        {/* Segmented Control — 4 líneas comerciales */}
        <div className="mt-6 overflow-x-auto pb-1">
          <div
            role="tablist"
            aria-label="Líneas de inventario"
            className="inline-flex rounded-lg bg-surface-muted p-1"
          >
            {CATEGORY_SEGMENTS.map((seg) => (
              <button
                key={seg.key}
                type="button"
                role="tab"
                aria-selected={categoryFilter === seg.key}
                onClick={() => {
                  setCategoryFilter(seg.key);
                  if (seg.key !== "ENVASE") {
                    setSubCategoryFilter("ALL");
                  }
                  setPage(1);
                }}
                className={`min-h-11 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ${
                  categoryFilter === seg.key
                    ? "bg-surface text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {seg.label} ({categoryCounts[seg.key]})
              </button>
            ))}
          </div>
        </div>

        {/* Buscador y filtros compactos */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:min-w-[260px]">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por REF, nombre o marca"
              aria-label="Buscar en inventario"
              className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pr-10 pl-10 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                aria-label="Limpiar búsqueda"
                className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categoryFilter === "ENVASE" && envaseSubCategories.length > 0 && (
              <select
                aria-label="Filtrar por subcategoría"
                value={subCategoryFilter}
                onChange={(e) => {
                  setSubCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              >
                <option value="ALL">Todas las subcategorías</option>
                {envaseSubCategories.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleToggleAlertsQuickFilter}
              aria-pressed={isAlertsQuickActive}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors ${
                isAlertsQuickActive
                  ? "border-brand-primary bg-brand-primary text-white"
                  : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
              }`}
            >
              <AlertTriangle
                className={`h-4 w-4 ${
                  isAlertsQuickActive
                    ? "text-brand-accent"
                    : bodegaAlerts.alertsCount > 0
                      ? "text-amber-700"
                      : "text-text-secondary"
                }`}
                aria-hidden="true"
              />
              <span className="tabular-nums">
                Alertas ({bodegaAlerts.alertsCount})
              </span>
            </button>

            <select
              aria-label="Filtrar por stock"
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value as InventoryStockFilter);
                setPage(1);
              }}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              <option value="ALL">Todo stock</option>
              <option value="ALERTS">Stock bajo y sin stock</option>
              <option value="LOW_STOCK">Solo stock bajo</option>
              <option value="OUT_OF_STOCK">Sin stock (0)</option>
              <option value="IN_STOCK">Con existencias</option>
            </select>

            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as InventoryStatusFilter);
                setPage(1);
              }}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              <option value="ALL">Todos los estados</option>
              <option value="ACTIVE">Activos</option>
              <option value="INACTIVE">Inactivos</option>
            </select>
          </div>
        </div>

        {/* Error recuperable */}
        {error && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {/* Contenido principal */}
        {loading ? (
          <div className="mt-5 space-y-3" aria-busy="true">
            <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
          </div>
        ) : records.length === 0 ? (
          <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <Package
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Aún no hay referencias en Bodega
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
              >
                <FileSpreadsheet
                  className="h-4 w-4 text-brand-accent-text"
                  aria-hidden="true"
                />
                Importar Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(null);
                  setProductModalOpen(true);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo producto
              </button>
            </div>
          </section>
        ) : filteredRecords.length === 0 ? (
          <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <Package
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No hay productos que coincidan con los filtros
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
              >
                Limpiar filtros
              </button>
            )}
          </section>
        ) : (
          <div className="mt-5">
            {/* Tabla escritorio */}
            <div className="hidden overflow-hidden rounded-lg border border-border-subtle bg-surface md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-surface-muted/60 text-xs uppercase tracking-[0.08em] text-text-secondary">
                    <th className="px-4 py-3 font-medium">REF</th>
                    <th className="px-4 py-3 font-medium">Producto</th>
                    <th className="px-4 py-3 font-medium">Línea</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Stock Bodega
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      PRECIO 1
                    </th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {paginatedRecords.map((record) => {
                    const { item, cost } = record;
                    const secondaryMeta = getItemSecondaryMeta(item);
                    const alertStatus = classifyStockAlert(
                      item.stockBodega,
                      item.minStockBodega,
                    );
                    return (
                      <tr key={item.id} className="hover:bg-surface-muted/35">
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-xs font-medium text-text-secondary">
                          {item.ref}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-text-primary">
                            {getInventoryDisplayName(item)}
                          </div>
                          {secondaryMeta && (
                            <div className="text-xs text-text-secondary">
                              {secondaryMeta}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-text-secondary">
                          {INVENTORY_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right">
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="inline-flex items-center gap-2">
                              {item.active && (
                                <StockAlertBadge status={alertStatus} />
                              )}
                              <span
                                className={`font-medium ${
                                  item.active && alertStatus === "SIN_STOCK"
                                    ? "text-rose-700"
                                    : "text-text-primary"
                                }`}
                              >
                                {formatStorageQuantity(
                                  item.stockBodega,
                                  item.unitType,
                                )}
                              </span>
                            </div>
                            {item.minStockBodega > 0 && (
                              <span className="text-xs text-text-secondary">
                                Mín.{" "}
                                {formatStorageQuantity(
                                  item.minStockBodega,
                                  item.unitType,
                                )}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-medium text-text-primary">
                          {formatUnitCostUsd(cost?.precio1Usd, item.unitType)}
                        </td>
                        <td className="px-4 py-3.5">
                          <ItemStatusBadge active={item.active} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEntryItem(item)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                            >
                              <PackagePlus
                                className="h-3.5 w-3.5 text-brand-accent-text"
                                aria-hidden="true"
                              />
                              Entrada
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRecord(record);
                                setProductModalOpen(true);
                              }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleToggleActive(item)}
                              className="inline-flex min-h-9 items-center rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                            >
                              {item.active ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tarjetas móvil */}
            <div className="space-y-3 md:hidden">
              {paginatedRecords.map((record) => {
                const { item, cost } = record;
                const secondaryMeta = getItemSecondaryMeta(item);
                const alertStatus = classifyStockAlert(
                  item.stockBodega,
                  item.minStockBodega,
                );
                return (
                  <article
                    key={item.id}
                    className="rounded-lg border border-border-subtle bg-surface p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="tabular-nums text-[11px] uppercase tracking-[0.12em] text-text-secondary">
                          {item.ref} · {INVENTORY_CATEGORY_LABELS[item.category]}
                        </div>
                        <h2 className="mt-0.5 font-medium text-text-primary">
                          {getInventoryDisplayName(item)}
                        </h2>
                        {secondaryMeta && (
                          <p className="mt-0.5 text-xs text-text-secondary">
                            {secondaryMeta}
                          </p>
                        )}
                      </div>
                      <ItemStatusBadge active={item.active} />
                    </div>

                    <div className="tabular-nums mt-3 flex items-start justify-between gap-2 border-t border-border-subtle pt-3 text-sm">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-text-secondary">
                            Stock:
                          </span>
                          <span
                            className={`font-semibold ${
                              item.active && alertStatus === "SIN_STOCK"
                                ? "text-rose-700"
                                : "text-text-primary"
                            }`}
                          >
                            {formatStorageQuantity(
                              item.stockBodega,
                              item.unitType,
                            )}
                          </span>
                          {item.active && (
                            <StockAlertBadge status={alertStatus} />
                          )}
                        </div>
                        {item.minStockBodega > 0 && (
                          <p className="text-xs text-text-secondary">
                            Mín.{" "}
                            {formatStorageQuantity(
                              item.minStockBodega,
                              item.unitType,
                            )}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 font-semibold text-text-primary">
                        {formatUnitCostUsd(cost?.precio1Usd, item.unitType)}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEntryItem(item)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                      >
                        <PackagePlus
                          className="h-4 w-4 text-brand-accent-text"
                          aria-hidden="true"
                        />
                        Entrada
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRecord(record);
                          setProductModalOpen(true);
                        }}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Paginación */}
            {filteredRecords.length > PAGE_SIZE && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="tabular-nums text-xs text-text-secondary">
                  Mostrando {pageStartIndex + 1}–
                  {Math.min(pageStartIndex + PAGE_SIZE, filteredRecords.length)}{" "}
                  de {filteredRecords.length}
                </p>

                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Anterior
                  </button>
                  <span className="tabular-nums px-2 text-xs font-medium text-text-secondary">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-40"
                  >
                    Siguiente
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modales */}
        {productModalOpen && actorUid && (
          <InventoryFormModal
            key={editingRecord?.item.id ?? "new-inventory-item"}
            record={editingRecord}
            actorUid={actorUid}
            onClose={() => setProductModalOpen(false)}
            onSaved={loadData}
          />
        )}

        {entryItem && actorUid && (
          <BodegaEntryModal
            key={entryItem.id}
            item={entryItem}
            actorUid={actorUid}
            onClose={() => setEntryItem(null)}
            onSaved={loadData}
          />
        )}

        {importModalOpen && actorUid && (
          <ExcelImportModal
            existingRecords={records}
            actorUid={actorUid}
            onClose={() => setImportModalOpen(false)}
            onCommitted={loadData}
          />
        )}
    </>
  );
}

export default function AdminInventarioPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        <Suspense
          fallback={
            <div className="space-y-3" aria-busy="true">
              <div className="h-10 w-48 animate-pulse rounded-lg bg-surface-muted" />
              <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
              <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
            </div>
          }
        >
          <AdminInventarioContent />
        </Suspense>
      </AdminShell>
    </RoleGuard>
  );
}
