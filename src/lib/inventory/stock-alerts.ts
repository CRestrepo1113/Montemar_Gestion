import {
  gramsToKg,
  kgToGrams,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import type { InputUnit, InventoryItem, UnitType } from "@/types/inventory";
import type { BranchStockItem } from "@/types/invoice";

export const STOCK_ALERT_STATUSES = [
  "SIN_STOCK",
  "STOCK_BAJO",
  "NORMAL",
] as const;
export type StockAlertStatus = (typeof STOCK_ALERT_STATUSES)[number];

/**
 * Etiquetas oficiales según `docs/03_DESIGN_SYSTEM.md` (badges compactos).
 */
export const STOCK_ALERT_LABELS: Record<StockAlertStatus, string> = {
  SIN_STOCK: "Sin stock",
  STOCK_BAJO: "Stock bajo",
  NORMAL: "Disponible",
};

export interface StockAlertSummary {
  totalEvaluated: number;
  sinStockCount: number;
  stockBajoCount: number;
  alertsCount: number;
  normalCount: number;
}

export interface MinStockInputEvaluation {
  isValid: boolean;
  error: string | null;
  storageQty: number | null;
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
 * Clasifica el estado de existencias de un ítem (Bodega o PDV) con semántica determinista:
 * - `stock <= 0` (o no finito) → `SIN_STOCK` (siempre prioritario, incluso con `minStock === 0`).
 * - `stock > 0` y `minStock <= 0` (o no finito) → `NORMAL` (alerta de stock bajo desactivada).
 * - `stock > 0` y `minStock > 0` y `stock <= minStock` → `STOCK_BAJO` (incluye borde exacto).
 * - `stock > minStock` → `NORMAL`.
 */
export function classifyStockAlert(
  stock: number,
  minStock: number,
): StockAlertStatus {
  if (!Number.isFinite(stock) || stock <= 0) {
    return "SIN_STOCK";
  }

  if (!Number.isFinite(minStock) || minStock <= 0) {
    return "NORMAL";
  }

  return stock <= minStock ? "STOCK_BAJO" : "NORMAL";
}

export function isStockAlertActive(status: StockAlertStatus): boolean {
  return status === "SIN_STOCK" || status === "STOCK_BAJO";
}

/**
 * Resume conteos de alertas para una lista genérica de pares `{ stock, minStock }`.
 */
export function summarizeStockAlerts(
  entries: ReadonlyArray<{ stock: number; minStock: number }>,
): StockAlertSummary {
  let sinStockCount = 0;
  let stockBajoCount = 0;
  let normalCount = 0;

  for (const entry of entries) {
    const status = classifyStockAlert(entry.stock, entry.minStock);
    if (status === "SIN_STOCK") {
      sinStockCount++;
    } else if (status === "STOCK_BAJO") {
      stockBajoCount++;
    } else {
      normalCount++;
    }
  }

  return {
    totalEvaluated: entries.length,
    sinStockCount,
    stockBajoCount,
    alertsCount: sinStockCount + stockBajoCount,
    normalCount,
  };
}

/**
 * Resume alertas de stock en Bodega (`inventory_items`).
 * Por defecto excluye productos inactivos (`active === false`) para evitar falsas alarmas.
 */
export function summarizeBodegaStockAlerts(
  items: ReadonlyArray<
    Pick<InventoryItem, "stockBodega" | "minStockBodega" | "active">
  >,
  options?: { includeInactive?: boolean },
): StockAlertSummary {
  const includeInactive = options?.includeInactive === true;
  const relevant = includeInactive
    ? items
    : items.filter((item) => item.active);

  return summarizeStockAlerts(
    relevant.map((item) => ({
      stock: item.stockBodega,
      minStock: item.minStockBodega,
    })),
  );
}

/**
 * Resume alertas de stock en un Punto de Venta (`branches/{branchId}/stock`).
 * Regla RN-01: CERO acceso o referencia a campos financieros.
 */
export function summarizeBranchStockAlerts(
  items: ReadonlyArray<Pick<BranchStockItem, "quantity" | "minStock">>,
): StockAlertSummary {
  return summarizeStockAlerts(
    items.map((item) => ({
      stock: item.quantity,
      minStock: item.minStock,
    })),
  );
}

/**
 * Evalúa y convierte una entrada de umbral mínimo (`g`, `kg` o `Und`) a su unidad
 * entera de almacenamiento (`g` para `GRAM`, `Und` para `UNIT`), garantizando finitud y `>= 0`.
 */
export function evaluateMinStockInput(params: {
  rawValue: string;
  inputUnit: InputUnit;
  unitType: UnitType;
  allowEmptyAsZero?: boolean;
}): MinStockInputEvaluation {
  const { rawValue, inputUnit, unitType, allowEmptyAsZero = true } = params;
  const trimmed = rawValue.trim();

  if (trimmed.length === 0) {
    if (allowEmptyAsZero) {
      return { isValid: true, error: null, storageQty: 0 };
    }
    return {
      isValid: false,
      error: "Ingresa un umbral mínimo mayor o igual a 0.",
      storageQty: null,
    };
  }

  const parsed = parseStrictNonNegativeNumber(trimmed);
  if (parsed === null) {
    return {
      isValid: false,
      error: "El stock mínimo debe ser un número finito mayor o igual a 0.",
      storageQty: null,
    };
  }

  try {
    const storageQty = toStorageQuantity(parsed, inputUnit, unitType);
    return {
      isValid: true,
      error: null,
      storageQty,
    };
  } catch (error) {
    return {
      isValid: false,
      error:
        error instanceof Error
          ? error.message
          : "Umbral mínimo inválido para la unidad seleccionada.",
      storageQty: null,
    };
  }
}

/**
 * Convierte el valor visible de un input de umbral al alternar entre `g` y `kg`.
 */
export function convertMinStockInputUnit(
  rawValue: string,
  fromUnit: InputUnit,
  toUnit: "g" | "kg",
): string {
  if (fromUnit === toUnit) return rawValue;
  if (rawValue.trim().length === 0) return "";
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
 * Elige la unidad de edición más cómoda al abrir un modal con un umbral existente:
 * - `UNIT` → siempre `Und`
 * - `GRAM` >= 1000 g → `kg` (ej. `1500 g` → `"1.5"` `kg`); `< 1000 g` → `g`
 */
export function getPreferredMinStockDisplay(
  storageQty: number,
  unitType: UnitType,
): { inputValue: string; inputUnit: InputUnit } {
  const safeQty =
    Number.isFinite(storageQty) && storageQty > 0 ? Math.trunc(storageQty) : 0;

  if (unitType === "UNIT") {
    return { inputValue: String(safeQty), inputUnit: "Und" };
  }

  if (safeQty >= 1000) {
    return { inputValue: String(gramsToKg(safeQty)), inputUnit: "kg" };
  }

  return { inputValue: String(safeQty), inputUnit: "g" };
}
