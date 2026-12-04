import type { InputUnit, InventoryCategory, UnitType } from "@/types/inventory";

export const INVOICE_STATUSES = ["BORRADOR", "EMITIDA", "ANULADA"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const SHIPMENT_STATUSES = ["ENVIADA", "RECIBIDA", "ANULADA"] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const EFFECTIVE_INVOICE_STATUSES = [
  "BORRADOR",
  "ENVIADA",
  "RECIBIDA",
  "ANULADA",
] as const;
export type EffectiveInvoiceStatus =
  (typeof EFFECTIVE_INVOICE_STATUSES)[number];

export const BRANCH_MOVEMENT_TYPES = [
  "RECEIPT",
  "OUTFLOW",
  "COUNT_ADJUST",
  "RETURN_OUT",
  "RETURN_CANCEL_IN",
  "ANULACION_OUT",
] as const;
export type BranchMovementType = (typeof BRANCH_MOVEMENT_TYPES)[number];

export const BRANCH_ADJUSTMENT_MODES = ["OUTFLOW", "COUNT_ADJUST"] as const;
export type BranchAdjustmentMode = (typeof BRANCH_ADJUSTMENT_MODES)[number];

export const EFFECTIVE_INVOICE_STATUS_LABELS: Record<
  EffectiveInvoiceStatus,
  string
> = {
  BORRADOR: "Borrador",
  ENVIADA: "Enviada",
  RECIBIDA: "Recibida",
  ANULADA: "Anulada",
};

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  ENVIADA: "Enviada",
  RECIBIDA: "Recibida",
  ANULADA: "Anulada",
};

export const BRANCH_MOVEMENT_TYPE_LABELS: Record<BranchMovementType, string> = {
  RECEIPT: "Recepción",
  OUTFLOW: "Salida",
  COUNT_ADJUST: "Conteo físico",
  RETURN_OUT: "Devolución",
  RETURN_CANCEL_IN: "Devolución cancelada",
  ANULACION_OUT: "Anulación",
};

/**
 * Línea operativa de envío en `branch_shipments/{invoiceId}`.
 * Regla RN-01: CERO campos monetarios (`unitPriceUsd`, `lineTotalUsd`, etc.).
 */
export interface BranchShipmentItem {
  itemId: string;
  ref: string;
  name: string;
  category: InventoryCategory;
  /** Cantidad en unidad de almacenamiento entera: gramos (`GRAM`) o unidades (`UNIT`). */
  qty: number;
  /** Unidad en la que fue capturada la línea (`g`, `kg`, `Und`). */
  inputUnit: InputUnit;
  unitType: UnitType;
}

/**
 * Línea financiera de factura interna en `invoices/{invoiceId}` (SOLO ADMIN).
 */
export interface InvoiceItem extends BranchShipmentItem {
  /** Costo unitario USD congelado (`$/kg` si `GRAM`, `$/Und` si `UNIT`). */
  unitPriceUsd: number;
  /** Subtotal determinista a 2 decimales USD (`RN-02`). */
  lineTotalUsd: number;
}

/**
 * Documento financiero de `invoices/{invoiceId}` (SOLO ADMIN — RN-01).
 */
export interface Invoice {
  id: string;
  consecutivo: string | null;
  branchId: string;
  branchName: string;
  status: InvoiceStatus;
  items: InvoiceItem[];
  totalUsd: number;
  notes: string;
  cancelReason: string | null;
  createdByUid: string;
  createdAt: string | null;
  updatedAt: string | null;
  sentAt: string | null;
  cancelledAt: string | null;
}

/**
 * Documento operativo proyectado en `branch_shipments/{invoiceId}` (PDV + ADMIN).
 * Regla RN-01: NUNCA contiene precios ni totales monetarios.
 */
export interface BranchShipment {
  id: string;
  consecutivo: string;
  branchId: string;
  branchName: string;
  status: ShipmentStatus;
  items: BranchShipmentItem[];
  sentAt: string | null;
  receivedAt: string | null;
  receivedByUid: string | null;
  receivedNotes: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

/**
 * Vista combinada exclusiva del panel Admin (`invoices/{id}` + `branch_shipments/{id}`)
 * para mostrar estado efectivo unificado (`Borrador`, `Enviada`, `Recibida`, `Anulada`).
 */
export interface AdminInvoiceRecord {
  invoice: Invoice;
  shipment: BranchShipment | null;
  effectiveStatus: EffectiveInvoiceStatus;
}

/**
 * Existencia por producto en `branches/{branchId}/stock/{itemId}` (CERO dinero).
 */
export interface BranchStockItem {
  itemId: string;
  ref: string;
  name: string;
  category: InventoryCategory;
  unitType: UnitType;
  /** Gramos enteros (`GRAM`) o unidades enteras (`UNIT`), siempre >= 0. */
  quantity: number;
  minStock: number;
  updatedAt: string | null;
}

/**
 * Bitácora append-only en `branches/{branchId}/movements/{movId}` (CERO dinero).
 */
export interface BranchMovement {
  id: string;
  itemId: string;
  ref: string;
  type: BranchMovementType;
  deltaQty: number;
  unitType: UnitType;
  invoiceId: string | null;
  reason: string;
  createdByUid: string;
  createdAt: string | null;
}

export interface StockShortageDetail {
  itemId: string;
  ref: string;
  name: string;
  unitType: UnitType;
  availableQty: number;
  requestedQty: number;
}

export type InvoiceErrorCode =
  | "VALIDATION_ERROR"
  | "INVOICE_NOT_FOUND"
  | "INVALID_STATUS_TRANSITION"
  | "EMPTY_INVOICE_ITEMS"
  | "BRANCH_NOT_FOUND"
  | "BRANCH_INACTIVE"
  | "ITEM_NOT_FOUND"
  | "ITEM_INACTIVE"
  | "UNIT_TYPE_MISMATCH"
  | "INSUFFICIENT_BODEGA_STOCK"
  | "INSUFFICIENT_BRANCH_STOCK"
  | "INSUFFICIENT_BRANCH_STOCK_FOR_CANCEL"
  | "SHIPMENT_NOT_FOUND"
  | "SHIPMENT_ALREADY_RECEIVED"
  | "SHIPMENT_CANCELLED"
  | "SHIPMENT_ALREADY_EXISTS";
