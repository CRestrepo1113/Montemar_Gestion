"use client";

import { useMemo, useState } from "react";
import {
  ClipboardCheck,
  History,
  MinusCircle,
  Package,
  Plus,
  Search,
  X,
} from "lucide-react";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import {
  countBranchStockByCategory,
  filterBranchStock,
  type PdvCategoryFilter,
} from "@/lib/pdv/pdv-helpers";
import { INVENTORY_CATEGORY_LABELS } from "@/types/inventory";
import type { BranchAdjustmentMode, BranchStockItem } from "@/types/invoice";

interface PdvInventoryViewProps {
  stockItems: BranchStockItem[];
  movementsCount: number;
  onOpenMovement: (item: BranchStockItem, mode: BranchAdjustmentMode) => void;
  onOpenInitialCount: () => void;
  onOpenHistory: () => void;
}

const CATEGORY_SEGMENTS: ReadonlyArray<{
  key: PdvCategoryFilter;
  label: string;
}> = [
  { key: "ALL", label: "Todos" },
  { key: "ESENCIA", label: "Esencias" },
  { key: "ENVASE", label: "Envases" },
  { key: "ORIGINAL", label: "Originales" },
  { key: "REPLICA", label: "Réplicas" },
];

export function PdvInventoryView({
  stockItems,
  movementsCount,
  onOpenMovement,
  onOpenInitialCount,
  onOpenHistory,
}: PdvInventoryViewProps) {
  const [categoryFilter, setCategoryFilter] =
    useState<PdvCategoryFilter>("ALL");
  const [search, setSearch] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);

  const counts = useMemo(
    () => countBranchStockByCategory(stockItems),
    [stockItems],
  );

  const filteredItems = useMemo(
    () =>
      filterBranchStock(stockItems, {
        category: categoryFilter,
        search,
        onlyInStock,
      }),
    [categoryFilter, onlyInStock, search, stockItems],
  );

  const hasFilters =
    categoryFilter !== "ALL" || search.trim().length > 0 || onlyInStock;

  function clearFilters() {
    setCategoryFilter("ALL");
    setSearch("");
    setOnlyInStock(false);
  }

  return (
    <div className="space-y-4">
      {/* Barra de acciones secundarias limpias */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="overflow-x-auto pb-1">
          <div
            role="tablist"
            aria-label="Filtrar existencias por línea"
            className="inline-flex rounded-lg bg-surface-muted p-1"
          >
            {CATEGORY_SEGMENTS.map((seg) => {
              const active = categoryFilter === seg.key;
              return (
                <button
                  key={seg.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategoryFilter(seg.key)}
                  className={`min-h-11 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors sm:text-sm ${
                    active
                      ? "bg-surface text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {seg.label} ({counts[seg.key]})
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
          >
            <History
              className="h-4 w-4 text-brand-accent-text"
              aria-hidden="true"
            />
            <span>
              Historial{movementsCount > 0 ? ` (${movementsCount})` : ""}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenInitialCount}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Conteo inicial</span>
          </button>
        </div>
      </div>

      {/* Buscador */}
      {stockItems.length > 0 && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por REF o producto..."
              aria-label="Buscar en inventario de sucursal"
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

          <button
            type="button"
            onClick={() => setOnlyInStock((prev) => !prev)}
            aria-pressed={onlyInStock}
            className={`min-h-11 rounded-lg border px-3.5 text-sm font-medium transition-colors ${
              onlyInStock
                ? "border-brand-primary bg-brand-primary text-white"
                : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
            }`}
          >
            Solo con stock
          </button>
        </div>
      )}

      {/* Estado Vacío */}
      {filteredItems.length === 0 ? (
        <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
          <Package
            className="mx-auto h-7 w-7 text-text-secondary/60"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-text-primary">
            {stockItems.length === 0
              ? "Sin existencias registradas"
              : "Ningún producto coincide con el filtro"}
          </p>
          <div className="mt-4">
            {stockItems.length === 0 ? (
              <button
                type="button"
                onClick={onOpenInitialCount}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Registrar conteo</span>
              </button>
            ) : hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
              >
                Limpiar filtros
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
          {/* Tabla escritorio (CERO campos monetarios — RN-01) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                  <th className="px-5 py-3">REF</th>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Línea</th>
                  <th className="px-4 py-3 text-right">Existencia</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filteredItems.map((item) => (
                  <tr
                    key={item.itemId}
                    className="transition-colors hover:bg-surface-muted/40"
                  >
                    <td className="px-5 py-3.5 text-xs font-medium tabular-nums text-text-secondary">
                      {item.ref}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-text-primary">
                      {item.name}
                    </td>
                    <td className="px-4 py-3.5 text-text-secondary">
                      {INVENTORY_CATEGORY_LABELS[item.category]}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-semibold tabular-nums ${
                        item.quantity <= 0
                          ? "text-rose-700"
                          : "text-text-primary"
                      }`}
                    >
                      {formatStorageQuantity(item.quantity, item.unitType)}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenMovement(item, "OUTFLOW")}
                          disabled={item.quantity <= 0}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <MinusCircle
                            className="h-3.5 w-3.5 text-rose-700"
                            aria-hidden="true"
                          />
                          <span>Salida</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMovement(item, "COUNT_ADJUST")}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted"
                        >
                          <ClipboardCheck
                            className="h-3.5 w-3.5 text-brand-accent-text"
                            aria-hidden="true"
                          />
                          <span>Conteo</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tarjetas mobile-first */}
          <div className="divide-y divide-border-subtle md:hidden">
            {filteredItems.map((item) => (
              <div key={item.itemId} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-text-primary">
                      {item.name}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                      {item.ref} · {INVENTORY_CATEGORY_LABELS[item.category]}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-base font-semibold tabular-nums ${
                      item.quantity <= 0 ? "text-rose-700" : "text-text-primary"
                    }`}
                  >
                    {formatStorageQuantity(item.quantity, item.unitType)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenMovement(item, "OUTFLOW")}
                    disabled={item.quantity <= 0}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <MinusCircle
                      className="h-4 w-4 text-rose-700"
                      aria-hidden="true"
                    />
                    <span>Salida</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenMovement(item, "COUNT_ADJUST")}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                  >
                    <ClipboardCheck
                      className="h-4 w-4 text-brand-accent-text"
                      aria-hidden="true"
                    />
                    <span>Conteo</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
