import {
  calculateInvoiceTotalUsd,
  roundDecimalHalfUp,
} from "@/lib/inventory/units-and-money";
import type { Branch } from "@/types/branch";
import {
  INVENTORY_CATEGORIES,
  type InventoryCategory,
  type UnitType,
} from "@/types/inventory";
import type { AdminInvoiceRecord } from "@/types/invoice";

export type DateRangePreset =
  | "ALL"
  | "THIS_MONTH"
  | "LAST_30_DAYS"
  | "PREVIOUS_MONTH"
  | "CUSTOM";

export type DispatchStatusScope = "ALL_DISPATCHED" | "RECIBIDA" | "ENVIADA";

export interface FinancialSummaryFilterOptions {
  fromDate: string; // YYYY-MM-DD o ""
  toDate: string; // YYYY-MM-DD o ""
  branchId: string; // "ALL" o branchId específico
  statusScope: DispatchStatusScope;
}

export interface BranchFinancialSummary {
  branchId: string;
  branchName: string;
  branchCode: string;
  invoicesCount: number;
  receivedCount: number;
  inTransitCount: number;
  totalEssenceGrams: number;
  totalUnits: number;
  totalUsd: number;
  receivedUsd: number;
  inTransitUsd: number;
  sharePercent: number;
  lastSentAt: string | null;
}

export interface CategoryFinancialSummary {
  category: InventoryCategory;
  unitType: UnitType;
  totalQty: number;
  totalUsd: number;
  lineCount: number;
}

export interface ProductDispatchSummary {
  itemId: string;
  ref: string;
  name: string;
  category: InventoryCategory;
  unitType: UnitType;
  totalQty: number;
  totalUsd: number;
  dispatchCount: number;
}

export interface FinancialSummaryTotals {
  invoicesCount: number;
  receivedCount: number;
  inTransitCount: number;
  totalEssenceGrams: number;
  totalUnits: number;
  totalUsd: number;
  receivedUsd: number;
  inTransitUsd: number;
  branchesWithDispatches: number;
}

export interface FinancialDispatchReport {
  isInvalidDateRange: boolean;
  totals: FinancialSummaryTotals;
  byBranch: BranchFinancialSummary[];
  byCategory: CategoryFinancialSummary[];
  topProducts: ProductDispatchSummary[];
  filteredInvoices: AdminInvoiceRecord[];
}

function toLocalDateInputString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInputBounds(
  dateStr: string,
  endOfDay: boolean,
): number | null {
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return null;
  }
  const parts = trimmed.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return null;
  }

  const parsed = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);

  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed.getTime();
}

/**
 * Calcula un rango de fechas (`YYYY-MM-DD`) determinista para atajos del panel Admin.
 */
export function getPresetDateRange(
  preset: Exclude<DateRangePreset, "CUSTOM">,
  referenceDate: Date = new Date(),
): { fromDate: string; toDate: string } {
  if (preset === "ALL") {
    return { fromDate: "", toDate: "" };
  }

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();

  if (preset === "THIS_MONTH") {
    const start = new Date(refYear, refMonth, 1);
    const end = new Date(refYear, refMonth, refDay);
    return {
      fromDate: toLocalDateInputString(start),
      toDate: toLocalDateInputString(end),
    };
  }

  if (preset === "PREVIOUS_MONTH") {
    const start = new Date(refYear, refMonth - 1, 1);
    const end = new Date(refYear, refMonth, 0);
    return {
      fromDate: toLocalDateInputString(start),
      toDate: toLocalDateInputString(end),
    };
  }

  // LAST_30_DAYS (inclusivo: hoy y los 29 días previos)
  const end = new Date(refYear, refMonth, refDay);
  const start = new Date(refYear, refMonth, refDay - 29);
  return {
    fromDate: toLocalDateInputString(start),
    toDate: toLocalDateInputString(end),
  };
}

/**
 * Comprueba si una fecha ISO cae dentro del rango inclusivo `[fromDate, toDate]` en hora local.
 */
export function isIsoDateWithinRange(
  iso: string | null,
  fromDate: string,
  toDate: string,
): boolean {
  const fromMs = fromDate ? parseDateInputBounds(fromDate, false) : null;
  const toMs = toDate ? parseDateInputBounds(toDate, true) : null;

  if (fromMs === null && toMs === null) {
    return true;
  }

  if (!iso) {
    return false;
  }

  const timestamp = new Date(iso).getTime();
  if (Number.isNaN(timestamp)) {
    return false;
  }

  if (fromMs !== null && timestamp < fromMs) {
    return false;
  }
  if (toMs !== null && timestamp > toMs) {
    return false;
  }

  return true;
}

/**
 * Calcula el reporte financiero y de cantidades enviadas por Punto de Venta,
 * línea comercial y producto para un rango de fechas (SOLO ADMIN — RN-01, RN-02).
 *
 * Excluye estrictamente facturas `BORRADOR` y `ANULADA` para reflejar únicamente
 * mercancía efectivamente despachada (`ENVIADA` y/o `RECIBIDA`).
 */
export function computeFinancialDispatchSummary(
  records: ReadonlyArray<AdminInvoiceRecord>,
  branches: ReadonlyArray<Branch>,
  options: FinancialSummaryFilterOptions,
): FinancialDispatchReport {
  const fromMs = options.fromDate
    ? parseDateInputBounds(options.fromDate, false)
    : null;
  const toMs = options.toDate
    ? parseDateInputBounds(options.toDate, true)
    : null;
  const isInvalidDateRange =
    fromMs !== null && toMs !== null && fromMs > toMs;

  const emptyCategoryList: CategoryFinancialSummary[] =
    INVENTORY_CATEGORIES.map((category) => ({
      category,
      unitType: category === "ESENCIA" ? "GRAM" : "UNIT",
      totalQty: 0,
      totalUsd: 0,
      lineCount: 0,
    }));

  if (isInvalidDateRange) {
    return {
      isInvalidDateRange: true,
      totals: {
        invoicesCount: 0,
        receivedCount: 0,
        inTransitCount: 0,
        totalEssenceGrams: 0,
        totalUnits: 0,
        totalUsd: 0,
        receivedUsd: 0,
        inTransitUsd: 0,
        branchesWithDispatches: 0,
      },
      byBranch: [],
      byCategory: emptyCategoryList,
      topProducts: [],
      filteredInvoices: [],
    };
  }

  const branchById = new Map<string, Branch>();
  for (const branch of branches) {
    branchById.set(branch.id, branch);
  }

  const filteredInvoices = records
    .filter((record) => {
      // Solo despachos efectivos (nunca BORRADOR ni ANULADA)
      if (
        record.effectiveStatus !== "ENVIADA" &&
        record.effectiveStatus !== "RECIBIDA"
      ) {
        return false;
      }

      if (
        options.statusScope !== "ALL_DISPATCHED" &&
        record.effectiveStatus !== options.statusScope
      ) {
        return false;
      }

      if (
        options.branchId !== "ALL" &&
        options.branchId.length > 0 &&
        record.invoice.branchId !== options.branchId
      ) {
        return false;
      }

      const dispatchDate = record.invoice.sentAt ?? record.invoice.createdAt;
      return isIsoDateWithinRange(
        dispatchDate,
        options.fromDate,
        options.toDate,
      );
    })
    .sort((a, b) => {
      const dateA = a.invoice.sentAt ?? a.invoice.createdAt ?? "";
      const dateB = b.invoice.sentAt ?? b.invoice.createdAt ?? "";
      return dateB.localeCompare(dateA);
    });

  // Acumuladores en centavos y unidades exactas
  const allInvoiceTotals: number[] = [];
  const receivedInvoiceTotals: number[] = [];
  const inTransitInvoiceTotals: number[] = [];
  let totalEssenceGrams = 0;
  let totalUnits = 0;
  let receivedCount = 0;
  let inTransitCount = 0;

  interface BranchAcc {
    branchId: string;
    branchName: string;
    branchCode: string;
    invoicesCount: number;
    receivedCount: number;
    inTransitCount: number;
    totalEssenceGrams: number;
    totalUnits: number;
    allTotals: number[];
    receivedTotals: number[];
    inTransitTotals: number[];
    lastSentAt: string | null;
  }

  const branchAccMap = new Map<string, BranchAcc>();

  interface CategoryAcc {
    category: InventoryCategory;
    unitType: UnitType;
    totalQty: number;
    subtotals: number[];
    lineCount: number;
  }

  const categoryAccMap = new Map<InventoryCategory, CategoryAcc>();
  for (const category of INVENTORY_CATEGORIES) {
    categoryAccMap.set(category, {
      category,
      unitType: category === "ESENCIA" ? "GRAM" : "UNIT",
      totalQty: 0,
      subtotals: [],
      lineCount: 0,
    });
  }

  interface ProductAcc {
    itemId: string;
    ref: string;
    name: string;
    category: InventoryCategory;
    unitType: UnitType;
    totalQty: number;
    subtotals: number[];
    dispatchCount: number;
  }

  const productAccMap = new Map<string, ProductAcc>();

  for (const record of filteredInvoices) {
    const { invoice, effectiveStatus } = record;
    const isReceived = effectiveStatus === "RECIBIDA";
    const dispatchDate = invoice.sentAt ?? invoice.createdAt;

    allInvoiceTotals.push(invoice.totalUsd);
    if (isReceived) {
      receivedCount++;
      receivedInvoiceTotals.push(invoice.totalUsd);
    } else {
      inTransitCount++;
      inTransitInvoiceTotals.push(invoice.totalUsd);
    }

    const knownBranch = branchById.get(invoice.branchId);
    let branchAcc = branchAccMap.get(invoice.branchId);
    if (!branchAcc) {
      branchAcc = {
        branchId: invoice.branchId,
        branchName: knownBranch?.name || invoice.branchName || "Sucursal",
        branchCode: knownBranch?.code || "",
        invoicesCount: 0,
        receivedCount: 0,
        inTransitCount: 0,
        totalEssenceGrams: 0,
        totalUnits: 0,
        allTotals: [],
        receivedTotals: [],
        inTransitTotals: [],
        lastSentAt: dispatchDate,
      };
      branchAccMap.set(invoice.branchId, branchAcc);
    }

    branchAcc.invoicesCount++;
    branchAcc.allTotals.push(invoice.totalUsd);
    if (isReceived) {
      branchAcc.receivedCount++;
      branchAcc.receivedTotals.push(invoice.totalUsd);
    } else {
      branchAcc.inTransitCount++;
      branchAcc.inTransitTotals.push(invoice.totalUsd);
    }
    if (
      dispatchDate &&
      (!branchAcc.lastSentAt || dispatchDate > branchAcc.lastSentAt)
    ) {
      branchAcc.lastSentAt = dispatchDate;
    }

    for (const line of invoice.items) {
      if (line.unitType === "GRAM") {
        totalEssenceGrams += line.qty;
        branchAcc.totalEssenceGrams += line.qty;
      } else {
        totalUnits += line.qty;
        branchAcc.totalUnits += line.qty;
      }

      const catAcc = categoryAccMap.get(line.category);
      if (catAcc) {
        catAcc.totalQty += line.qty;
        catAcc.subtotals.push(line.lineTotalUsd);
        catAcc.lineCount++;
      }

      let prodAcc = productAccMap.get(line.itemId);
      if (!prodAcc) {
        prodAcc = {
          itemId: line.itemId,
          ref: line.ref,
          name: line.name,
          category: line.category,
          unitType: line.unitType,
          totalQty: 0,
          subtotals: [],
          dispatchCount: 0,
        };
        productAccMap.set(line.itemId, prodAcc);
      }
      prodAcc.totalQty += line.qty;
      prodAcc.subtotals.push(line.lineTotalUsd);
      prodAcc.dispatchCount++;
    }
  }

  const grandTotalUsd = calculateInvoiceTotalUsd(allInvoiceTotals);
  const grandReceivedUsd = calculateInvoiceTotalUsd(receivedInvoiceTotals);
  const grandInTransitUsd = calculateInvoiceTotalUsd(inTransitInvoiceTotals);

  const byBranch: BranchFinancialSummary[] = Array.from(branchAccMap.values())
    .map((acc) => {
      const totalUsd = calculateInvoiceTotalUsd(acc.allTotals);
      const receivedUsd = calculateInvoiceTotalUsd(acc.receivedTotals);
      const inTransitUsd = calculateInvoiceTotalUsd(acc.inTransitTotals);
      const sharePercent =
        grandTotalUsd > 0
          ? roundDecimalHalfUp((totalUsd / grandTotalUsd) * 100, 1)
          : 0;

      return {
        branchId: acc.branchId,
        branchName: acc.branchName,
        branchCode: acc.branchCode,
        invoicesCount: acc.invoicesCount,
        receivedCount: acc.receivedCount,
        inTransitCount: acc.inTransitCount,
        totalEssenceGrams: acc.totalEssenceGrams,
        totalUnits: acc.totalUnits,
        totalUsd,
        receivedUsd,
        inTransitUsd,
        sharePercent,
        lastSentAt: acc.lastSentAt,
      };
    })
    .sort((a, b) => {
      if (b.totalUsd !== a.totalUsd) return b.totalUsd - a.totalUsd;
      return a.branchName.localeCompare(b.branchName, "es");
    });

  const byCategory: CategoryFinancialSummary[] = INVENTORY_CATEGORIES.map(
    (category) => {
      const acc = categoryAccMap.get(category)!;
      return {
        category: acc.category,
        unitType: acc.unitType,
        totalQty: acc.totalQty,
        totalUsd: calculateInvoiceTotalUsd(acc.subtotals),
        lineCount: acc.lineCount,
      };
    },
  );

  const topProducts: ProductDispatchSummary[] = Array.from(
    productAccMap.values(),
  )
    .map((acc) => ({
      itemId: acc.itemId,
      ref: acc.ref,
      name: acc.name,
      category: acc.category,
      unitType: acc.unitType,
      totalQty: acc.totalQty,
      totalUsd: calculateInvoiceTotalUsd(acc.subtotals),
      dispatchCount: acc.dispatchCount,
    }))
    .sort((a, b) => {
      if (b.totalUsd !== a.totalUsd) return b.totalUsd - a.totalUsd;
      return b.totalQty - a.totalQty;
    });

  return {
    isInvalidDateRange: false,
    totals: {
      invoicesCount: filteredInvoices.length,
      receivedCount,
      inTransitCount,
      totalEssenceGrams,
      totalUnits,
      totalUsd: grandTotalUsd,
      receivedUsd: grandReceivedUsd,
      inTransitUsd: grandInTransitUsd,
      branchesWithDispatches: byBranch.length,
    },
    byBranch,
    byCategory,
    topProducts,
    filteredInvoices,
  };
}
