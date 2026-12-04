import { getInventoryDisplayName } from "@/lib/inventory/inventory-helpers";
import {
  classifyStockAlert,
  isStockAlertActive,
} from "@/lib/inventory/stock-alerts";
import {
  formatStorageQuantity,
  gramsToKg,
  kgToGrams,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import type {
  InputUnit,
  InventoryCategory,
  InventoryItem,
  UnitType,
} from "@/types/inventory";
import type {
  BranchAdjustmentMode,
  BranchShipment,
  BranchStockItem,
  ShipmentStatus,
} from "@/types/invoice";

export type PdvCategoryFilter = "ALL" | InventoryCategory;
export type PdvStockAlertFilter =
  | "ALL"
  | "ALERTS"
  | "LOW_STOCK"
  | "OUT_OF_STOCK"
  | "IN_STOCK";

export interface PdvStockFilterOptions {
  category: PdvCategoryFilter;
  search: string;
  onlyInStock?: boolean;
  stockFilter?: PdvStockAlertFilter;
}

export interface BranchAdjustmentPreview {
  isValid: boolean;
  error: string | null;
  storageQty: number | null;
  resultingQty: number | null;
  deltaQty: number | null;
  exceedsStock: boolean;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function parseStrictNonNegativeNumber(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (normalized.length === 0) return null;
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

/**
 * Cuenta envíos de la sucursal por estado para el Segmented Control del PDV.
 */
export function countShipmentsByStatus(
  shipments: ReadonlyArray<BranchShipment>,
): Record<ShipmentStatus, number> {
  const counts: Record<ShipmentStatus, number> = {
    ENVIADA: 0,
    RECIBIDA: 0,
    ANULADA: 0,
  };

  for (const shipment of shipments) {
    counts[shipment.status]++;
  }

  return counts;
}

/**
 * Filtra y ordena los envíos del PDV por estado (más recientes primero).
 */
export function filterPdvShipments(
  shipments: ReadonlyArray<BranchShipment>,
  status: ShipmentStatus,
): BranchShipment[] {
  const filtered = shipments.filter((shipment) => shipment.status === status);

  return filtered.sort((a, b) => {
    const dateA =
      status === "RECIBIDA"
        ? (a.receivedAt ?? a.sentAt ?? "")
        : status === "ANULADA"
          ? (a.cancelledAt ?? a.sentAt ?? "")
          : (a.sentAt ?? "");
    const dateB =
      status === "RECIBIDA"
        ? (b.receivedAt ?? b.sentAt ?? "")
        : status === "ANULADA"
          ? (b.cancelledAt ?? b.sentAt ?? "")
          : (b.sentAt ?? "");
    return dateB.localeCompare(dateA);
  });
}

/**
 * Cuenta existencias del PDV por línea comercial.
 */
export function countBranchStockByCategory(
  items: ReadonlyArray<BranchStockItem>,
): Record<PdvCategoryFilter, number> {
  const counts: Record<PdvCategoryFilter, number> = {
    ALL: items.length,
    ESENCIA: 0,
    ENVASE: 0,
    ORIGINAL: 0,
    REPLICA: 0,
  };

  for (const item of items) {
    counts[item.category]++;
  }

  return counts;
}

/**
 * Filtra existencias del PDV por categoría, texto libre (sin tildes) y nivel de stock.
 */
export function filterBranchStock(
  items: ReadonlyArray<BranchStockItem>,
  filters: PdvStockFilterOptions,
): BranchStockItem[] {
  const normalizedQuery = normalizeSearchText(filters.search);
  const effectiveStockFilter: PdvStockAlertFilter =
    filters.stockFilter ?? (filters.onlyInStock ? "IN_STOCK" : "ALL");

  return items.filter((item) => {
    if (filters.category !== "ALL" && item.category !== filters.category) {
      return false;
    }

    if (effectiveStockFilter !== "ALL") {
      const alertStatus = classifyStockAlert(item.quantity, item.minStock);
      if (
        effectiveStockFilter === "ALERTS" &&
        !isStockAlertActive(alertStatus)
      ) {
        return false;
      }
      if (
        effectiveStockFilter === "LOW_STOCK" &&
        alertStatus !== "STOCK_BAJO"
      ) {
        return false;
      }
      if (
        effectiveStockFilter === "OUT_OF_STOCK" &&
        alertStatus !== "SIN_STOCK"
      ) {
        return false;
      }
      if (effectiveStockFilter === "IN_STOCK" && item.quantity <= 0) {
        return false;
      }
    }

    if (normalizedQuery.length > 0) {
      const haystack = normalizeSearchText(`${item.ref} ${item.name}`);
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Convierte la cantidad visible al alternar entre `g` y `kg` dentro del modal PDV.
 */
export function convertPdvInputUnitValue(
  rawValue: string,
  fromUnit: InputUnit,
  toUnit: "g" | "kg",
): string {
  if (fromUnit === toUnit) return rawValue;
  const parsed = parseStrictNonNegativeNumber(rawValue);
  if (parsed === null) return rawValue;
  if (parsed === 0) return "0";

  try {
    if (fromUnit === "g" && toUnit === "kg" && Number.isInteger(parsed)) {
      return String(gramsToKg(parsed));
    }
    if (fromUnit === "kg" && toUnit === "g") {
      return String(kgToGrams(parsed));
    }
  } catch {
    return rawValue;
  }

  return rawValue;
}

/**
 * Evalúa en vivo una salida rápida (`OUTFLOW`) o conteo físico (`COUNT_ADJUST`)
 * garantizando no negatividad (`RN-03`) antes de enviar la transacción ACID.
 */
export function evaluateBranchAdjustmentPreview(params: {
  mode: BranchAdjustmentMode;
  currentQty: number;
  inputQtyStr: string;
  inputUnit: InputUnit;
  unitType: UnitType;
}): BranchAdjustmentPreview {
  const { mode, currentQty, inputQtyStr, inputUnit, unitType } = params;
  const parsed = parseStrictNonNegativeNumber(inputQtyStr);

  if (parsed === null) {
    return {
      isValid: false,
      error: "Ingresa una cantidad válida.",
      storageQty: null,
      resultingQty: null,
      deltaQty: null,
      exceedsStock: false,
    };
  }

  if (mode === "OUTFLOW" && parsed <= 0) {
    return {
      isValid: false,
      error: "La cantidad de salida debe ser mayor a 0.",
      storageQty: null,
      resultingQty: null,
      deltaQty: null,
      exceedsStock: false,
    };
  }

  let storageQty: number;
  try {
    storageQty = toStorageQuantity(parsed, inputUnit, unitType);
  } catch (err) {
    return {
      isValid: false,
      error: err instanceof Error ? err.message : "Cantidad inválida.",
      storageQty: null,
      resultingQty: null,
      deltaQty: null,
      exceedsStock: false,
    };
  }

  if (mode === "OUTFLOW") {
    if (storageQty <= 0) {
      return {
        isValid: false,
        error: "La cantidad de salida debe ser mayor a 0.",
        storageQty: null,
        resultingQty: null,
        deltaQty: null,
        exceedsStock: false,
      };
    }

    const safeCurrent = Math.max(0, Math.trunc(currentQty));
    if (storageQty > safeCurrent) {
      return {
        isValid: false,
        error: `Supera el stock disponible (${formatStorageQuantity(
          safeCurrent,
          unitType,
        )}).`,
        storageQty,
        resultingQty: null,
        deltaQty: -storageQty,
        exceedsStock: true,
      };
    }

    return {
      isValid: true,
      error: null,
      storageQty,
      resultingQty: safeCurrent - storageQty,
      deltaQty: -storageQty,
      exceedsStock: false,
    };
  }

  const safeCurrent = Math.max(0, Math.trunc(currentQty));
  return {
    isValid: true,
    error: null,
    storageQty,
    resultingQty: storageQty,
    deltaQty: storageQty - safeCurrent,
    exceedsStock: false,
  };
}

/**
 * Formatea una variación (`deltaQty`) de movimiento PDV con signo explícito
 * y cero símbolos monetarios (`+250 g`, `-100 g`, `-3 Und`, `0 g`).
 */
export function formatBranchMovementDelta(
  deltaQty: number,
  unitType: UnitType,
): string {
  if (!Number.isFinite(deltaQty) || deltaQty === 0) {
    return unitType === "GRAM" ? "0 g" : "0 Und";
  }

  const sign = deltaQty > 0 ? "+" : "-";
  return `${sign}${formatStorageQuantity(Math.abs(deltaQty), unitType)}`;
}

/**
 * Busca productos activos del maestro operativo (`inventory_items`, sin precios)
 * que aún no tienen registro en el stock del PDV, para conteo físico inicial.
 */
export function searchOperationalItemsForInitialCount(
  masterItems: ReadonlyArray<InventoryItem>,
  existingStockIds: ReadonlySet<string>,
  rawQuery: string,
  maxResults: number = 8,
): InventoryItem[] {
  const normalizedQuery = normalizeSearchText(rawQuery);
  const scored: Array<{ item: InventoryItem; score: number }> = [];

  for (const item of masterItems) {
    if (!item.active || existingStockIds.has(item.id)) {
      continue;
    }

    if (normalizedQuery.length === 0) {
      scored.push({ item, score: 1 });
      continue;
    }

    const refNorm = normalizeSearchText(item.ref);
    const displayNameNorm = normalizeSearchText(getInventoryDisplayName(item));
    const haystack = normalizeSearchText(
      `${item.ref} ${item.nombreReal} ${item.nombreIber} ${item.brand} ${item.subCategory ?? ""}`,
    );

    if (!haystack.includes(normalizedQuery)) {
      continue;
    }

    let score = 20;
    if (refNorm === normalizedQuery) {
      score = 100;
    } else if (refNorm.startsWith(normalizedQuery)) {
      score = 80;
    } else if (displayNameNorm.startsWith(normalizedQuery)) {
      score = 60;
    } else if (refNorm.includes(normalizedQuery)) {
      score = 40;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return getInventoryDisplayName(a.item).localeCompare(
      getInventoryDisplayName(b.item),
      "es",
    );
  });

  return scored.slice(0, maxResults).map((entry) => entry.item);
}
