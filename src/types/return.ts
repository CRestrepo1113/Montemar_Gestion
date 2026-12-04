import type { BranchShipmentItem, StockShortageDetail } from "@/types/invoice";

export const BRANCH_RETURN_STATUSES = [
  "ENVIADA",
  "RECIBIDA",
  "ANULADA",
] as const;
export type BranchReturnStatus = (typeof BRANCH_RETURN_STATUSES)[number];

export const BRANCH_RETURN_STATUS_LABELS: Record<BranchReturnStatus, string> = {
  ENVIADA: "Enviada",
  RECIBIDA: "Recibida",
  ANULADA: "Anulada",
};

/**
 * Línea operativa de una devolución `PDV → Bodega`.
 * Regla RN-01: CERO campos monetarios (`precio1Usd`, `unitPriceUsd`, `totalUsd`, etc.).
 */
export type BranchReturnItem = BranchShipmentItem;

/**
 * Documento operativo de `branch_returns/{returnId}` (CERO dinero — RN-01).
 * Ciclo auditable: `ENVIADA → RECIBIDA` (solo Admin) o `ENVIADA → ANULADA` (PDV o Admin).
 */
export interface BranchReturn {
  id: string;
  branchId: string;
  branchName: string;
  status: BranchReturnStatus;
  items: BranchReturnItem[];
  reason: string;
  createdByUid: string;
  createdAt: string | null;
  receivedAt: string | null;
  receivedByUid: string | null;
  receivedNotes: string | null;
  cancelledAt: string | null;
  cancelledByUid: string | null;
  cancelReason: string | null;
}

export type ReturnErrorCode =
  | "VALIDATION_ERROR"
  | "BRANCH_NOT_FOUND"
  | "BRANCH_INACTIVE"
  | "RETURN_NOT_FOUND"
  | "INVALID_STATUS_TRANSITION"
  | "EMPTY_RETURN_ITEMS"
  | "ITEM_NOT_FOUND"
  | "UNIT_TYPE_MISMATCH"
  | "INSUFFICIENT_BRANCH_STOCK"
  | "RETURN_ALREADY_RECEIVED"
  | "RETURN_CANCELLED";

export type ReturnShortageDetail = StockShortageDetail;
