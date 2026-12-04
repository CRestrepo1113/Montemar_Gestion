import {
  classifyStockAlert,
  isStockAlertActive,
} from "@/lib/inventory/stock-alerts";
import { roundUnitCostUsd } from "@/lib/inventory/units-and-money";
import type {
  InventoryCategory,
  InventoryCost,
  InventoryItem,
  ResolvedExcelImportEntry,
  UnitType,
} from "@/types/inventory";

export interface AdminInventoryRecord {
  item: InventoryItem;
  cost: InventoryCost | null;
}

export type InventoryCategoryFilter = "ALL" | InventoryCategory;
export type InventoryStatusFilter = "ALL" | "ACTIVE" | "INACTIVE";
export type InventoryStockFilter =
  | "ALL"
  | "ALERTS"
  | "LOW_STOCK"
  | "OUT_OF_STOCK"
  | "IN_STOCK";

export function parseInventoryStockFilterParam(
  raw: string | null,
): InventoryStockFilter {
  switch (raw) {
    case "ALERTS":
    case "LOW_STOCK":
    case "OUT_OF_STOCK":
    case "IN_STOCK":
      return raw;
    default:
      return "ALL";
  }
}

export function parseInventoryStatusFilterParam(
  raw: string | null,
): InventoryStatusFilter {
  switch (raw) {
    case "ACTIVE":
    case "INACTIVE":
      return raw;
    default:
      return "ALL";
  }
}

export interface InventoryFilterOptions {
  search: string;
  category: InventoryCategoryFilter;
  subCategory: string;
  status: InventoryStatusFilter;
  stock: InventoryStockFilter;
}

export const FIRESTORE_SAFE_BATCH_MAX_OPS = 450;

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Nombre editorial limpio para mostrar en tablas y encabezados.
 */
export function getInventoryDisplayName(
  item: Pick<InventoryItem, "ref" | "nombreIber" | "nombreReal" | "subCategory">,
): string {
  if (item.nombreReal.trim().length > 0) {
    return item.nombreReal.trim();
  }
  if (item.subCategory && item.subCategory.trim().length > 0) {
    return `${item.subCategory.trim()} ${item.ref}`.trim();
  }
  if (item.nombreIber.trim().length > 0) {
    return item.nombreIber.trim();
  }
  return item.ref;
}

/**
 * Formatea el costo unitario interno (`PRECIO 1`) preservando 4 decimales únicamente
 * cuando el valor tiene precisión sub-centavo o > 2 decimales (ej. `TIRA` → `$0.0027 / Und`).
 */
export function formatUnitCostUsd(
  precio1Usd: number | null | undefined,
  unitType: UnitType,
): string {
  if (precio1Usd === null || precio1Usd === undefined || !Number.isFinite(precio1Usd)) {
    return "—";
  }

  const normalized = roundUnitCostUsd(precio1Usd);
  const suffix = unitType === "GRAM" ? "/ kg" : "/ Und";

  // Si es exacto a 2 decimales, muestra 2 decimales estándar ($34.50); si tiene
  // 3 o 4 decimales significativos (ej. $0.0027, $0.6109), muestra hasta 4 sin ceros extra.
  const rounded2 = Math.round(normalized * 100) / 100;
  const formatted =
    Math.abs(normalized - rounded2) < 1e-9
      ? normalized.toFixed(2)
      : normalized.toFixed(4).replace(/0+$/, "");

  return `$${formatted} ${suffix}`;
}

export function countInventoryByCategory(
  records: ReadonlyArray<AdminInventoryRecord>,
): Record<InventoryCategoryFilter, number> {
  const counts: Record<InventoryCategoryFilter, number> = {
    ALL: records.length,
    ESENCIA: 0,
    ENVASE: 0,
    ORIGINAL: 0,
    REPLICA: 0,
  };

  for (const record of records) {
    counts[record.item.category]++;
  }

  return counts;
}

export function listEnvaseSubCategories(
  records: ReadonlyArray<AdminInventoryRecord>,
): string[] {
  const unique = new Set<string>();
  for (const record of records) {
    if (record.item.category === "ENVASE" && record.item.subCategory) {
      unique.add(record.item.subCategory);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b, "es"));
}

export function filterAdminInventory(
  records: ReadonlyArray<AdminInventoryRecord>,
  filters: InventoryFilterOptions,
): AdminInventoryRecord[] {
  const normalizedQuery = normalizeSearchText(filters.search);

  return records.filter(({ item }) => {
    if (filters.category !== "ALL" && item.category !== filters.category) {
      return false;
    }

    if (
      filters.subCategory !== "ALL" &&
      filters.subCategory.length > 0 &&
      (item.subCategory ?? "") !== filters.subCategory
    ) {
      return false;
    }

    if (filters.status === "ACTIVE" && !item.active) {
      return false;
    }
    if (filters.status === "INACTIVE" && item.active) {
      return false;
    }

    if (filters.stock !== "ALL") {
      const alertStatus = classifyStockAlert(
        item.stockBodega,
        item.minStockBodega,
      );
      if (filters.stock === "ALERTS" && !isStockAlertActive(alertStatus)) {
        return false;
      }
      if (filters.stock === "LOW_STOCK" && alertStatus !== "STOCK_BAJO") {
        return false;
      }
      if (filters.stock === "OUT_OF_STOCK" && alertStatus !== "SIN_STOCK") {
        return false;
      }
      if (filters.stock === "IN_STOCK" && item.stockBodega <= 0) {
        return false;
      }
    }

    if (normalizedQuery.length > 0) {
      const haystack = normalizeSearchText(
        `${item.ref} ${item.nombreReal} ${item.nombreIber} ${item.brand} ${item.subCategory ?? ""}`,
      );
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Calcula cuántas operaciones Firestore escribirá una entrada importada:
 * - 1 en `inventory_items`
 * - 1 en `inventory_costs`
 * - +1 en `catalog_public` si trae publicación o precio público
 * - +1 en `bodega_movements` si crea con stock inicial > 0
 */
export function estimateFirestoreOpsForImportEntry(
  entry: ResolvedExcelImportEntry,
): number {
  let ops = 2;
  if (
    entry.catalogFields.isPublished ||
    entry.catalogFields.publicPriceUsd !== null
  ) {
    ops += 1;
  }
  if (
    entry.action === "CREATE" &&
    entry.hasExplicitStock &&
    entry.itemPayload.stockBodega > 0
  ) {
    ops += 1;
  }
  return ops;
}

/**
 * Particiona un lote resuelto en sub-lotes garantizando que ningún `writeBatch`
 * supere `maxOpsPerBatch` (por defecto 450, dejando margen bajo el límite 500 de Firestore).
 */
export function chunkImportEntriesByMaxOps(
  entries: ReadonlyArray<ResolvedExcelImportEntry>,
  maxOpsPerBatch: number = FIRESTORE_SAFE_BATCH_MAX_OPS,
): ResolvedExcelImportEntry[][] {
  if (maxOpsPerBatch < 4) {
    throw new Error("El límite de operaciones por lote debe ser al menos 4.");
  }

  const chunks: ResolvedExcelImportEntry[][] = [];
  let currentChunk: ResolvedExcelImportEntry[] = [];
  let currentOps = 0;

  for (const entry of entries) {
    const neededOps = estimateFirestoreOpsForImportEntry(entry);
    if (currentChunk.length > 0 && currentOps + neededOps > maxOpsPerBatch) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentOps = 0;
    }
    currentChunk.push(entry);
    currentOps += neededOps;
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks;
}
