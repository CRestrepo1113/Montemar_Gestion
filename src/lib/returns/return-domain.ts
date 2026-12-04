import {
  formatStorageQuantity,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import type { InputUnit, UnitType } from "@/types/inventory";
import type {
  BranchReturn,
  BranchReturnStatus,
  ReturnErrorCode,
  ReturnShortageDetail,
} from "@/types/return";

export type BranchReturnStatusFilter = "ALL" | BranchReturnStatus;

export interface ReturnFilterOptions {
  status: BranchReturnStatusFilter;
  branchId?: string;
  search?: string;
}

export interface ReturnLineQtyEvaluation {
  isValid: boolean;
  error: string | null;
  storageQty: number | null;
  remainingQty: number | null;
  exceedsStock: boolean;
}

/**
 * Error tipado de dominio para operaciones de devolución `PDV → Bodega`.
 */
export class ReturnDomainError extends Error {
  readonly code: ReturnErrorCode;
  readonly shortages?: ReturnShortageDetail[];

  constructor(
    code: ReturnErrorCode,
    message: string,
    shortages?: ReturnShortageDetail[],
  ) {
    super(message);
    this.name = "ReturnDomainError";
    this.code = code;
    this.shortages = shortages;
  }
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
 * Máquina de estados estricta para devoluciones `PDV → Bodega`:
 * - Solo `ENVIADA → RECIBIDA` (confirmación en Bodega por Admin)
 * - Solo `ENVIADA → ANULADA` (cancelación con reversión al PDV)
 * - `RECIBIDA` y `ANULADA` son inmutables.
 */
export function canTransitionReturnStatus(
  from: BranchReturnStatus,
  to: BranchReturnStatus,
): boolean {
  return from === "ENVIADA" && (to === "RECIBIDA" || to === "ANULADA");
}

/**
 * Identificador compacto legible derivado del docId (`DEV-A1B2C3`).
 */
export function formatReturnCode(returnId: string): string {
  const clean = returnId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const suffix = clean.slice(0, 6) || "000000";
  return `DEV-${suffix}`;
}

/**
 * Conteo de devoluciones por estado para Segmented Controls en PDV y Admin.
 */
export function countReturnsByStatus(
  returns: ReadonlyArray<BranchReturn>,
): Record<BranchReturnStatusFilter, number> {
  const counts: Record<BranchReturnStatusFilter, number> = {
    ALL: returns.length,
    ENVIADA: 0,
    RECIBIDA: 0,
    ANULADA: 0,
  };

  for (const ret of returns) {
    counts[ret.status]++;
  }

  return counts;
}

/**
 * Filtra y ordena devoluciones por estado, sucursal y texto libre (más recientes primero).
 */
export function filterBranchReturns(
  returns: ReadonlyArray<BranchReturn>,
  filters: ReturnFilterOptions,
): BranchReturn[] {
  const normalizedQuery = normalizeSearchText(filters.search ?? "");
  const branchIdFilter = filters.branchId ?? "ALL";

  return returns
    .filter((ret) => {
      if (filters.status !== "ALL" && ret.status !== filters.status) {
        return false;
      }

      if (branchIdFilter !== "ALL" && ret.branchId !== branchIdFilter) {
        return false;
      }

      if (normalizedQuery.length > 0) {
        const itemsText = ret.items
          .map((item) => `${item.ref} ${item.name}`)
          .join(" ");
        const haystack = normalizeSearchText(
          `${formatReturnCode(ret.id)} ${ret.branchName} ${ret.reason} ${ret.receivedNotes ?? ""} ${ret.cancelReason ?? ""} ${itemsText}`,
        );
        if (!haystack.includes(normalizedQuery)) {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => {
      const dateA = a.createdAt ?? a.receivedAt ?? a.cancelledAt ?? "";
      const dateB = b.createdAt ?? b.receivedAt ?? b.cancelledAt ?? "";
      return dateB.localeCompare(dateA);
    });
}

/**
 * Evalúa en vivo una línea de devolución garantizando `qty > 0` y `qty <= availableQty` (`RN-03`),
 * convirtiendo `g / kg` a gramos enteros para esencias y enteros `Und` para resto (`RN-02`).
 */
export function evaluateReturnLineQty(params: {
  availableQty: number;
  inputQtyStr: string;
  inputUnit: InputUnit;
  unitType: UnitType;
}): ReturnLineQtyEvaluation {
  const { availableQty, inputQtyStr, inputUnit, unitType } = params;
  const parsed = parseStrictNonNegativeNumber(inputQtyStr);

  if (parsed === null) {
    return {
      isValid: false,
      error: "Ingresa una cantidad válida.",
      storageQty: null,
      remainingQty: null,
      exceedsStock: false,
    };
  }

  if (parsed <= 0) {
    return {
      isValid: false,
      error: "La cantidad a devolver debe ser mayor a 0.",
      storageQty: null,
      remainingQty: null,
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
      remainingQty: null,
      exceedsStock: false,
    };
  }

  if (storageQty <= 0) {
    return {
      isValid: false,
      error: "La cantidad convertida debe ser mayor a 0.",
      storageQty: null,
      remainingQty: null,
      exceedsStock: false,
    };
  }

  const safeAvailable =
    Number.isFinite(availableQty) && availableQty > 0
      ? Math.trunc(availableQty)
      : 0;

  if (storageQty > safeAvailable) {
    return {
      isValid: false,
      error: `Supera el stock disponible en PDV (${formatStorageQuantity(
        safeAvailable,
        unitType,
      )}).`,
      storageQty,
      remainingQty: null,
      exceedsStock: true,
    };
  }

  return {
    isValid: true,
    error: null,
    storageQty,
    remainingQty: safeAvailable - storageQty,
    exceedsStock: false,
  };
}
