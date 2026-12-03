import {
  calculateInvoiceTotalUsd,
  calculateLineSubtotalUsd,
  formatStorageQuantity,
  gramsToKg,
  roundUnitCostUsd,
} from "@/lib/inventory/units-and-money";
import {
  FORBIDDEN_FINANCIAL_FIELDS,
  type InventoryCategory,
  type UnitType,
} from "@/types/inventory";
import type {
  BranchShipmentItem,
  EffectiveInvoiceStatus,
  InvoiceErrorCode,
  InvoiceItem,
  InvoiceStatus,
  ShipmentStatus,
  StockShortageDetail,
} from "@/types/invoice";

export const INVOICE_CONSECUTIVO_PREFIX = "FAC";
export const INVOICE_CONSECUTIVO_MIN_DIGITS = 4;
export const INVOICE_CONSECUTIVO_REGEX = /^FAC-[0-9]{4,}$/;

const FORBIDDEN_FIELD_SET: ReadonlySet<string> = new Set(
  FORBIDDEN_FINANCIAL_FIELDS,
);

/**
 * Error tipado de dominio para transacciones de facturas, envíos y stock PDV.
 * Permite distinguir fallos de negocio (stock insuficiente, doble confirmación,
 * transiciones inválidas) tanto en UI como en pruebas automatizadas.
 */
export class InvoiceDomainError extends Error {
  readonly code: InvoiceErrorCode;
  readonly shortages: ReadonlyArray<StockShortageDetail>;

  constructor(
    code: InvoiceErrorCode,
    message: string,
    shortages: ReadonlyArray<StockShortageDetail> = [],
  ) {
    super(message);
    this.name = "InvoiceDomainError";
    this.code = code;
    this.shortages = shortages;
  }
}

/**
 * Formatea un entero monotónico (>= 1) como consecutivo inmutable `FAC-XXXX` (RN-04).
 */
export function formatInvoiceConsecutivo(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      "La secuencia del consecutivo debe ser un número entero mayor o igual a 1.",
    );
  }

  return `${INVOICE_CONSECUTIVO_PREFIX}-${String(sequence).padStart(
    INVOICE_CONSECUTIVO_MIN_DIGITS,
    "0",
  )}`;
}

/**
 * Construye una línea operativa para `branch_shipments` por lista blanca explícita,
 * impidiendo cualquier filtración de campos monetarios (RN-01).
 */
export function buildBranchShipmentItem(
  item: BranchShipmentItem,
): BranchShipmentItem {
  return {
    itemId: item.itemId,
    ref: item.ref,
    name: item.name,
    category: item.category,
    qty: item.qty,
    inputUnit: item.inputUnit,
    unitType: item.unitType,
  };
}

export interface BranchShipmentProjectionPayload {
  consecutivo: string;
  branchId: string;
  branchName: string;
  status: "ENVIADA";
  items: BranchShipmentItem[];
  receivedAt: null;
  receivedByUid: null;
  receivedNotes: null;
  cancelledAt: null;
  cancelReason: null;
}

/**
 * Genera el payload operativo inicial de `branch_shipments/{invoiceId}` sin ningún
 * campo monetario (RN-01).
 */
export function buildBranchShipmentProjection(params: {
  consecutivo: string;
  branchId: string;
  branchName: string;
  items: ReadonlyArray<BranchShipmentItem>;
}): BranchShipmentProjectionPayload {
  if (!INVOICE_CONSECUTIVO_REGEX.test(params.consecutivo)) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      `Consecutivo inválido para el envío: '${params.consecutivo}'.`,
    );
  }

  const projection: BranchShipmentProjectionPayload = {
    consecutivo: params.consecutivo,
    branchId: params.branchId,
    branchName: params.branchName,
    status: "ENVIADA",
    items: params.items.map(buildBranchShipmentItem),
    receivedAt: null,
    receivedByUid: null,
    receivedNotes: null,
    cancelledAt: null,
    cancelReason: null,
  };

  const leaked = findForbiddenFinancialFieldsDeep(projection);
  if (leaked.length > 0) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      `Se detectaron campos financieros prohibidos en la proyección del envío: ${leaked.join(", ")}.`,
    );
  }

  return projection;
}

/**
 * Inspecciona recursivamente cualquier objeto o arreglo en busca de campos
 * financieros prohibidos fuera de `inventory_costs` e `invoices` (RN-01).
 */
export function findForbiddenFinancialFieldsDeep(
  value: unknown,
  pathPrefix: string = "",
): string[] {
  const found: string[] = [];

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      found.push(
        ...findForbiddenFinancialFieldsDeep(value[i], `${pathPrefix}[${i}]`),
      );
    }
    return found;
  }

  if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>,
    )) {
      const currentPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (FORBIDDEN_FIELD_SET.has(key)) {
        found.push(currentPath);
      }
      found.push(...findForbiddenFinancialFieldsDeep(nested, currentPath));
    }
  }

  return found;
}

/**
 * Recalcula determinísticamente subtotales por línea y total USD en centavos
 * enteros para garantizar integridad financiera `RN-02` al emitir o guardar.
 */
export function recalculateInvoiceFinancials(
  items: ReadonlyArray<InvoiceItem>,
): { items: InvoiceItem[]; totalUsd: number } {
  const recalculatedItems: InvoiceItem[] = items.map((line) => {
    const unitPriceUsd = roundUnitCostUsd(line.unitPriceUsd);
    const lineTotalUsd = calculateLineSubtotalUsd({
      quantityInStorageUnit: line.qty,
      unitType: line.unitType,
      unitPriceUsd,
    });

    return {
      itemId: line.itemId,
      ref: line.ref,
      name: line.name,
      category: line.category,
      qty: line.qty,
      inputUnit: line.inputUnit,
      unitType: line.unitType,
      unitPriceUsd,
      lineTotalUsd,
    };
  });

  const totalUsd = calculateInvoiceTotalUsd(
    recalculatedItems.map((line) => line.lineTotalUsd),
  );

  return {
    items: recalculatedItems,
    totalUsd,
  };
}

export interface AggregatedItemDemand {
  itemId: string;
  ref: string;
  name: string;
  category: InventoryCategory;
  unitType: UnitType;
  totalQty: number;
}

/**
 * Consolida cantidades por `itemId` para garantizar una única lectura `tx.get`
 * y una única escritura `tx.update` por documento de stock dentro de una
 * transacción Firestore.
 */
export function aggregateQuantitiesByItemId<
  T extends Pick<
    BranchShipmentItem,
    "itemId" | "ref" | "name" | "category" | "qty" | "unitType"
  >,
>(items: ReadonlyArray<T>): AggregatedItemDemand[] {
  const grouped = new Map<string, AggregatedItemDemand>();

  for (const item of items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw new InvoiceDomainError(
        "VALIDATION_ERROR",
        `La cantidad de la línea '${item.ref || item.itemId}' debe ser un entero positivo.`,
      );
    }

    const existing = grouped.get(item.itemId);
    if (!existing) {
      grouped.set(item.itemId, {
        itemId: item.itemId,
        ref: item.ref,
        name: item.name,
        category: item.category,
        unitType: item.unitType,
        totalQty: item.qty,
      });
    } else {
      if (existing.unitType !== item.unitType) {
        throw new InvoiceDomainError(
          "UNIT_TYPE_MISMATCH",
          `Inconsistencia de unidad para el producto '${item.ref}' dentro de la misma factura.`,
        );
      }
      existing.totalQty += item.qty;
    }
  }

  return Array.from(grouped.values());
}

/**
 * Combina el estado de `invoices/{id}` con `branch_shipments/{id}` para obtener
 * el estado efectivo unificado mostrado en el panel Admin (`docs/02_ARCHITECTURE.md §3`).
 */
export function resolveEffectiveInvoiceStatus(
  invoiceStatus: InvoiceStatus,
  shipmentStatus?: ShipmentStatus | null,
): EffectiveInvoiceStatus {
  if (invoiceStatus === "BORRADOR") {
    return "BORRADOR";
  }
  if (invoiceStatus === "ANULADA") {
    return "ANULADA";
  }
  if (shipmentStatus === "RECIBIDA") {
    return "RECIBIDA";
  }
  if (shipmentStatus === "ANULADA") {
    return "ANULADA";
  }
  return "ENVIADA";
}

/**
 * Máquina de estados permitidos para `invoices` (`RN-05`).
 */
export function canTransitionInvoiceStatus(
  from: InvoiceStatus,
  to: InvoiceStatus,
): boolean {
  if (from === "BORRADOR") {
    return to === "BORRADOR" || to === "EMITIDA";
  }
  if (from === "EMITIDA") {
    return to === "ANULADA";
  }
  return false;
}

/**
 * Máquina de estados permitidos para `branch_shipments` (`RN-05`).
 */
export function canTransitionShipmentStatus(
  from: ShipmentStatus,
  to: ShipmentStatus,
): boolean {
  if (from === "ENVIADA") {
    return to === "RECIBIDA" || to === "ANULADA";
  }
  if (from === "RECIBIDA") {
    return to === "ANULADA";
  }
  return false;
}

/**
 * Formatea la cantidad de una línea de factura/envío respetando la unidad en que
 * fue capturada (`0.25 kg`, `250 g`, `10 Und`).
 */
export function formatInvoiceItemQuantity(
  item: Pick<BranchShipmentItem, "qty" | "inputUnit" | "unitType">,
): string {
  if (!Number.isFinite(item.qty) || item.qty < 0) {
    return item.unitType === "GRAM" ? "0 g" : "0 Und";
  }

  if (item.unitType === "GRAM" && item.inputUnit === "kg") {
    return `${gramsToKg(Math.trunc(item.qty))} kg`;
  }
  if (item.unitType === "GRAM") {
    return `${Math.trunc(item.qty)} g`;
  }
  return `${Math.trunc(item.qty)} Und`;
}

/**
 * Construye un mensaje claro y accionable enumerando los ítems con stock insuficiente.
 */
export function formatStockShortagesMessage(
  locationLabel: string,
  shortages: ReadonlyArray<StockShortageDetail>,
): string {
  const details = shortages
    .map(
      (shortage) =>
        `${shortage.ref} (${shortage.name}): disponible ${formatStorageQuantity(
          shortage.availableQty,
          shortage.unitType,
        )}, requerido ${formatStorageQuantity(
          shortage.requestedQty,
          shortage.unitType,
        )}`,
    )
    .join("; ");

  return `Stock insuficiente en ${locationLabel}: ${details}.`;
}
