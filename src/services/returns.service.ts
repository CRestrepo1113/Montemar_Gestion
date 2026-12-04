import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Firestore,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import {
  aggregateQuantitiesByItemId,
  formatStockShortagesMessage,
} from "@/lib/invoices/invoice-domain";
import {
  canTransitionReturnStatus,
  formatReturnCode,
  ReturnDomainError,
} from "@/lib/returns/return-domain";
import {
  cancelBranchReturnInputSchema,
  confirmBranchReturnReceiptInputSchema,
  createBranchReturnInputSchema,
  recordDirectBranchReturnInputSchema,
  type CancelBranchReturnInput,
  type ConfirmBranchReturnReceiptInput,
  type CreateBranchReturnInput,
  type RecordDirectBranchReturnInput,
} from "@/lib/validators/return";
import {
  INPUT_UNITS,
  INVENTORY_CATEGORIES,
  UNIT_TYPES,
  type InputUnit,
  type InventoryCategory,
  type UnitType,
} from "@/types/inventory";
import {
  BRANCH_RETURN_STATUSES,
  type BranchReturn,
  type BranchReturnItem,
  type BranchReturnStatus,
  type ReturnShortageDetail,
} from "@/types/return";

function toIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value !== null &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

function asEnumOrFallback<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function safeNonNegativeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function requireActorUid(actorUid: string): string {
  const trimmed = actorUid.trim();
  if (trimmed.length === 0) {
    throw new ReturnDomainError(
      "VALIDATION_ERROR",
      "Se requiere un usuario autenticado válido para ejecutar la operación.",
    );
  }
  return trimmed;
}

function mapBranchReturnItem(raw: unknown): BranchReturnItem {
  const data =
    raw !== null && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};
  const category = asEnumOrFallback<InventoryCategory>(
    data.category,
    INVENTORY_CATEGORIES,
    "ENVASE",
  );
  const unitType = asEnumOrFallback<UnitType>(
    data.unitType,
    UNIT_TYPES,
    category === "ESENCIA" ? "GRAM" : "UNIT",
  );
  const defaultInputUnit: InputUnit = unitType === "GRAM" ? "g" : "Und";
  const inputUnit = asEnumOrFallback<InputUnit>(
    data.inputUnit,
    INPUT_UNITS,
    defaultInputUnit,
  );

  return {
    itemId: typeof data.itemId === "string" ? data.itemId : "",
    ref: typeof data.ref === "string" ? data.ref : "",
    name: typeof data.name === "string" ? data.name : "",
    category,
    qty: safeNonNegativeNumber(data.qty),
    inputUnit,
    unitType,
  };
}

function mapBranchReturnDoc(
  id: string,
  data: Record<string, unknown>,
): BranchReturn {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  return {
    id,
    branchId: typeof data.branchId === "string" ? data.branchId : "",
    branchName: typeof data.branchName === "string" ? data.branchName : "",
    status: asEnumOrFallback<BranchReturnStatus>(
      data.status,
      BRANCH_RETURN_STATUSES,
      "ENVIADA",
    ),
    items: rawItems.map(mapBranchReturnItem),
    reason: typeof data.reason === "string" ? data.reason : "",
    createdByUid:
      typeof data.createdByUid === "string" ? data.createdByUid : "",
    createdAt: toIsoDate(data.createdAt),
    receivedAt: toIsoDate(data.receivedAt),
    receivedByUid:
      typeof data.receivedByUid === "string" &&
      data.receivedByUid.trim().length > 0
        ? data.receivedByUid
        : null,
    receivedNotes:
      typeof data.receivedNotes === "string" &&
      data.receivedNotes.trim().length > 0
        ? data.receivedNotes
        : null,
    cancelledAt: toIsoDate(data.cancelledAt),
    cancelledByUid:
      typeof data.cancelledByUid === "string" &&
      data.cancelledByUid.trim().length > 0
        ? data.cancelledByUid
        : null,
    cancelReason:
      typeof data.cancelReason === "string" &&
      data.cancelReason.trim().length > 0
        ? data.cancelReason
        : null,
  };
}

// =============================================================================
// 1. Operaciones Transaccionales ACID (T5.2 — S2)
// =============================================================================

/**
 * Inicia atómicamente una devolución de mercancía desde un Punto de Venta hacia
 * Bodega (`status: 'ENVIADA'`).
 *
 * Garantías ACID:
 * - Verifica sucursal activa y stock disponible en `branches/{branchId}/stock` (`RN-03`).
 * - Descuenta las cantidades del PDV, escribe bitácora append-only `RETURN_OUT`
 *   y crea el registro trazable `branch_returns/{id}` sin campos financieros (`RN-01`).
 * - El stock de Bodega NO se incrementa hasta confirmación explícita del Admin.
 */
export async function createBranchReturn(
  rawInput: CreateBranchReturnInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<BranchReturn> {
  const uid = requireActorUid(actorUid);
  const parsed = createBranchReturnInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ReturnDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos de devolución inválidos.",
    );
  }

  const { branchId, items, reason } = parsed.data;
  const aggregated = aggregateQuantitiesByItemId(items);
  const branchRef = doc(db, "branches", branchId);
  const returnRef = doc(collection(db, "branch_returns"));

  const created = await runTransaction(db, async (tx) => {
    // FASE 1: LECTURAS (READS FIRST)
    const [branchSnap, ...stockSnaps] = await Promise.all([
      tx.get(branchRef),
      ...aggregated.map((demand) =>
        tx.get(doc(db, "branches", branchId, "stock", demand.itemId)),
      ),
    ]);

    // FASE 2: VALIDACIONES COMPLETAS
    if (!branchSnap.exists()) {
      throw new ReturnDomainError(
        "BRANCH_NOT_FOUND",
        "El Punto de Venta indicado no existe.",
      );
    }

    const branchData = branchSnap.data() as Record<string, unknown>;
    if (branchData.active !== true) {
      throw new ReturnDomainError(
        "BRANCH_INACTIVE",
        "El Punto de Venta está inactivo y no puede registrar devoluciones.",
      );
    }
    const branchName =
      typeof branchData.name === "string" && branchData.name.trim().length > 0
        ? branchData.name.trim()
        : branchId;

    const shortages: ReturnShortageDetail[] = [];
    const verifiedBranchStock = new Map<string, number>();

    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const stockSnap = stockSnaps[i];
      if (!demand || !stockSnap) continue;

      if (!stockSnap.exists()) {
        shortages.push({
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          unitType: demand.unitType,
          availableQty: 0,
          requestedQty: demand.totalQty,
        });
        continue;
      }

      const stockData = stockSnap.data() as Record<string, unknown>;
      const dbUnitType = asEnumOrFallback<UnitType>(
        stockData.unitType,
        UNIT_TYPES,
        demand.unitType,
      );
      if (dbUnitType !== demand.unitType) {
        throw new ReturnDomainError(
          "UNIT_TYPE_MISMATCH",
          `La unidad del producto '${demand.ref}' no coincide con su existencia en sucursal.`,
        );
      }

      const currentQty = safeNonNegativeNumber(stockData.quantity);
      if (currentQty < demand.totalQty) {
        shortages.push({
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          unitType: demand.unitType,
          availableQty: currentQty,
          requestedQty: demand.totalQty,
        });
      } else {
        verifiedBranchStock.set(demand.itemId, currentQty);
      }
    }

    if (shortages.length > 0) {
      throw new ReturnDomainError(
        "INSUFFICIENT_BRANCH_STOCK",
        formatStockShortagesMessage(branchName, shortages),
        shortages,
      );
    }

    // FASE 3: ESCRITURAS ATÓMICAS (CERO CAMPOS FINANCIEROS — RN-01)
    const code = formatReturnCode(returnRef.id);
    const movementReason = `Devolución ${code} a Bodega: ${reason}`;

    for (const demand of aggregated) {
      const currentQty = verifiedBranchStock.get(demand.itemId) ?? 0;
      tx.update(doc(db, "branches", branchId, "stock", demand.itemId), {
        quantity: currentQty - demand.totalQty,
        updatedAt: serverTimestamp(),
      });
    }

    for (const line of items) {
      const movRef = doc(collection(db, "branches", branchId, "movements"));
      tx.set(movRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RETURN_OUT",
        deltaQty: -line.qty,
        unitType: line.unitType,
        invoiceId: null,
        reason: movementReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    tx.set(returnRef, {
      branchId,
      branchName,
      status: "ENVIADA",
      items,
      reason,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      receivedAt: null,
      receivedByUid: null,
      receivedNotes: null,
      cancelledAt: null,
      cancelledByUid: null,
      cancelReason: null,
    });

    return {
      id: returnRef.id,
      branchName,
    };
  });

  const nowIso = new Date().toISOString();
  return {
    id: created.id,
    branchId,
    branchName: created.branchName,
    status: "ENVIADA",
    items,
    reason,
    createdByUid: uid,
    createdAt: nowIso,
    receivedAt: null,
    receivedByUid: null,
    receivedNotes: null,
    cancelledAt: null,
    cancelledByUid: null,
    cancelReason: null,
  };
}

export interface ConfirmBranchReturnReceiptResult {
  branchReturn: BranchReturn;
  updatedItemsCount: number;
}

/**
 * Confirma de forma idempotente la recepción física en Bodega de una devolución
 * (`ENVIADA → RECIBIDA`, SOLO ADMIN):
 * - Suma atómicamente cada ítem a `inventory_items/{itemId}.stockBodega`.
 * - Registra bitácora append-only `RETURN_IN` en `bodega_movements`.
 * - Actualiza `branch_returns/{returnId}` respetando las claves acotadas en `firestore.rules`.
 */
export async function confirmBranchReturnReceipt(
  rawInput: ConfirmBranchReturnReceiptInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<ConfirmBranchReturnReceiptResult> {
  const uid = requireActorUid(actorUid);
  const parsed = confirmBranchReturnReceiptInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ReturnDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ??
        "Datos de confirmación de devolución inválidos.",
    );
  }

  const { returnId, receivedNotes } = parsed.data;
  const returnRef = doc(db, "branch_returns", returnId);

  const confirmed = await runTransaction(db, async (tx) => {
    // FASE 1: LECTURAS
    const returnSnap = await tx.get(returnRef);
    if (!returnSnap.exists()) {
      throw new ReturnDomainError(
        "RETURN_NOT_FOUND",
        "La devolución indicada no existe.",
      );
    }

    const branchReturn = mapBranchReturnDoc(
      returnSnap.id,
      returnSnap.data() as Record<string, unknown>,
    );

    if (branchReturn.status === "RECIBIDA") {
      throw new ReturnDomainError(
        "RETURN_ALREADY_RECEIVED",
        `La devolución ${formatReturnCode(branchReturn.id)} ya fue recibida en Bodega.`,
      );
    }

    if (branchReturn.status === "ANULADA") {
      throw new ReturnDomainError(
        "RETURN_CANCELLED",
        `La devolución ${formatReturnCode(branchReturn.id)} fue anulada y no puede recibirse.`,
      );
    }

    if (!canTransitionReturnStatus(branchReturn.status, "RECIBIDA")) {
      throw new ReturnDomainError(
        "INVALID_STATUS_TRANSITION",
        "El estado actual de la devolución no permite confirmar su ingreso.",
      );
    }

    const aggregated = aggregateQuantitiesByItemId(branchReturn.items);
    const bodegaSnaps = await Promise.all(
      aggregated.map((demand) =>
        tx.get(doc(db, "inventory_items", demand.itemId)),
      ),
    );

    // FASE 2: VALIDACIONES
    const currentBodegaByItemId = new Map<string, number>();
    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const bodegaSnap = bodegaSnaps[i];
      if (!demand || !bodegaSnap) continue;

      if (!bodegaSnap.exists()) {
        throw new ReturnDomainError(
          "ITEM_NOT_FOUND",
          `El producto '${demand.ref}' no existe en Bodega y no puede ingresarse.`,
        );
      }

      const bodegaData = bodegaSnap.data() as Record<string, unknown>;
      const dbUnitType = asEnumOrFallback<UnitType>(
        bodegaData.unitType,
        UNIT_TYPES,
        demand.unitType,
      );
      if (dbUnitType !== demand.unitType) {
        throw new ReturnDomainError(
          "UNIT_TYPE_MISMATCH",
          `La unidad del producto '${demand.ref}' no coincide con su configuración en Bodega.`,
        );
      }

      currentBodegaByItemId.set(
        demand.itemId,
        safeNonNegativeNumber(bodegaData.stockBodega),
      );
    }

    // FASE 3: ESCRITURAS ATÓMICAS
    const code = formatReturnCode(branchReturn.id);
    const baseReason = `Devolución ${code} desde ${branchReturn.branchName}: ${branchReturn.reason}`;
    const movementReason = receivedNotes
      ? `${baseReason} (${receivedNotes})`
      : baseReason;

    for (const demand of aggregated) {
      const currentBodega = currentBodegaByItemId.get(demand.itemId) ?? 0;
      tx.update(doc(db, "inventory_items", demand.itemId), {
        stockBodega: currentBodega + demand.totalQty,
        updatedAt: serverTimestamp(),
      });
    }

    for (const line of branchReturn.items) {
      const movRef = doc(collection(db, "bodega_movements"));
      tx.set(movRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RETURN_IN",
        deltaQty: line.qty,
        unitType: line.unitType,
        invoiceId: null,
        reason: movementReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    // Claves estrictamente acotadas a isValidBranchReturnReceive en firestore.rules
    tx.update(returnRef, {
      status: "RECIBIDA",
      receivedAt: serverTimestamp(),
      receivedByUid: uid,
      receivedNotes,
    });

    return {
      branchReturn,
      updatedItemsCount: aggregated.length,
    };
  });

  return {
    branchReturn: {
      ...confirmed.branchReturn,
      status: "RECIBIDA",
      receivedAt: new Date().toISOString(),
      receivedByUid: uid,
      receivedNotes,
    },
    updatedItemsCount: confirmed.updatedItemsCount,
  };
}

export interface CancelBranchReturnResult {
  branchReturn: BranchReturn;
  revertedItemsCount: number;
}

/**
 * Cancela atómicamente una devolución en tránsito (`ENVIADA → ANULADA`) devolviendo
 * las cantidades al stock del Punto de Venta origen y escribiendo `RETURN_CANCEL_IN`.
 * Ejecutable por el `branch_manager` de esa sucursal o por `admin`.
 */
export async function cancelBranchReturn(
  rawInput: CancelBranchReturnInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<CancelBranchReturnResult> {
  const uid = requireActorUid(actorUid);
  const parsed = cancelBranchReturnInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ReturnDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ??
        "Datos de cancelación de devolución inválidos.",
    );
  }

  const { returnId, cancelReason } = parsed.data;
  const returnRef = doc(db, "branch_returns", returnId);

  const cancelled = await runTransaction(db, async (tx) => {
    // FASE 1: LECTURAS
    const returnSnap = await tx.get(returnRef);
    if (!returnSnap.exists()) {
      throw new ReturnDomainError(
        "RETURN_NOT_FOUND",
        "La devolución indicada no existe.",
      );
    }

    const branchReturn = mapBranchReturnDoc(
      returnSnap.id,
      returnSnap.data() as Record<string, unknown>,
    );

    if (branchReturn.status === "RECIBIDA") {
      throw new ReturnDomainError(
        "RETURN_ALREADY_RECEIVED",
        "No se puede anular una devolución ya recibida en Bodega.",
      );
    }

    if (branchReturn.status === "ANULADA") {
      throw new ReturnDomainError(
        "RETURN_CANCELLED",
        "La devolución ya fue anulada anteriormente.",
      );
    }

    if (!canTransitionReturnStatus(branchReturn.status, "ANULADA")) {
      throw new ReturnDomainError(
        "INVALID_STATUS_TRANSITION",
        "El estado actual de la devolución no permite cancelarla.",
      );
    }

    const aggregated = aggregateQuantitiesByItemId(branchReturn.items);
    const stockSnaps = await Promise.all(
      aggregated.map((demand) =>
        tx.get(
          doc(db, "branches", branchReturn.branchId, "stock", demand.itemId),
        ),
      ),
    );

    // FASE 2: ESCRITURAS ATÓMICAS
    const code = formatReturnCode(branchReturn.id);
    const movementReason = `Anulación devolución ${code}: ${cancelReason}`;

    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const stockSnap = stockSnaps[i];
      if (!demand || !stockSnap) continue;

      const stockRef = doc(
        db,
        "branches",
        branchReturn.branchId,
        "stock",
        demand.itemId,
      );

      if (stockSnap.exists()) {
        const currentQty = safeNonNegativeNumber(
          (stockSnap.data() as Record<string, unknown>).quantity,
        );
        tx.update(stockRef, {
          quantity: currentQty + demand.totalQty,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(stockRef, {
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          category: demand.category,
          unitType: demand.unitType,
          quantity: demand.totalQty,
          minStock: 0,
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const line of branchReturn.items) {
      const movRef = doc(
        collection(db, "branches", branchReturn.branchId, "movements"),
      );
      tx.set(movRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RETURN_CANCEL_IN",
        deltaQty: line.qty,
        unitType: line.unitType,
        invoiceId: null,
        reason: movementReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    // Claves estrictamente acotadas a isValidBranchReturnCancel en firestore.rules
    tx.update(returnRef, {
      status: "ANULADA",
      cancelledAt: serverTimestamp(),
      cancelledByUid: uid,
      cancelReason,
    });

    return {
      branchReturn,
      revertedItemsCount: aggregated.length,
    };
  });

  return {
    branchReturn: {
      ...cancelled.branchReturn,
      status: "ANULADA",
      cancelledAt: new Date().toISOString(),
      cancelledByUid: uid,
      cancelReason,
    },
    revertedItemsCount: cancelled.revertedItemsCount,
  };
}

/**
 * Registra e ingresa atómicamente en un solo paso una devolución `PDV → Bodega`
 * (`status: 'RECIBIDA'`, SOLO ADMIN):
 * - Descuenta de `branches/{branchId}/stock` + bitácora `RETURN_OUT`.
 * - Suma a `inventory_items.stockBodega` + bitácora `RETURN_IN`.
 * - Crea el registro trazable `branch_returns/{id}` en estado `RECIBIDA`.
 */
export async function recordDirectBranchReturn(
  rawInput: RecordDirectBranchReturnInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<BranchReturn> {
  const uid = requireActorUid(actorUid);
  const parsed = recordDirectBranchReturnInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ReturnDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos de devolución directa inválidos.",
    );
  }

  const { branchId, items, reason, receivedNotes } = parsed.data;
  const aggregated = aggregateQuantitiesByItemId(items);
  const branchRef = doc(db, "branches", branchId);
  const returnRef = doc(collection(db, "branch_returns"));

  const persisted = await runTransaction(db, async (tx) => {
    // FASE 1: LECTURAS
    const [branchSnap, branchStockSnaps, bodegaSnaps] = await Promise.all([
      tx.get(branchRef),
      Promise.all(
        aggregated.map((demand) =>
          tx.get(doc(db, "branches", branchId, "stock", demand.itemId)),
        ),
      ),
      Promise.all(
        aggregated.map((demand) =>
          tx.get(doc(db, "inventory_items", demand.itemId)),
        ),
      ),
    ]);

    // FASE 2: VALIDACIONES COMPLETAS
    if (!branchSnap.exists()) {
      throw new ReturnDomainError(
        "BRANCH_NOT_FOUND",
        "El Punto de Venta seleccionado no existe.",
      );
    }

    const branchData = branchSnap.data() as Record<string, unknown>;
    if (branchData.active !== true) {
      throw new ReturnDomainError(
        "BRANCH_INACTIVE",
        "El Punto de Venta seleccionado está inactivo.",
      );
    }
    const branchName =
      typeof branchData.name === "string" && branchData.name.trim().length > 0
        ? branchData.name.trim()
        : branchId;

    const shortages: ReturnShortageDetail[] = [];
    const verifiedBranchStock = new Map<string, number>();
    const verifiedBodegaStock = new Map<string, number>();

    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const stockSnap = branchStockSnaps[i];
      const bodegaSnap = bodegaSnaps[i];
      if (!demand || !stockSnap || !bodegaSnap) continue;

      if (!bodegaSnap.exists()) {
        throw new ReturnDomainError(
          "ITEM_NOT_FOUND",
          `El producto '${demand.ref}' no existe en Bodega.`,
        );
      }

      const bodegaData = bodegaSnap.data() as Record<string, unknown>;
      const bodegaUnitType = asEnumOrFallback<UnitType>(
        bodegaData.unitType,
        UNIT_TYPES,
        demand.unitType,
      );
      if (bodegaUnitType !== demand.unitType) {
        throw new ReturnDomainError(
          "UNIT_TYPE_MISMATCH",
          `La unidad del producto '${demand.ref}' no coincide con su configuración en Bodega.`,
        );
      }
      verifiedBodegaStock.set(
        demand.itemId,
        safeNonNegativeNumber(bodegaData.stockBodega),
      );

      if (!stockSnap.exists()) {
        shortages.push({
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          unitType: demand.unitType,
          availableQty: 0,
          requestedQty: demand.totalQty,
        });
        continue;
      }

      const stockData = stockSnap.data() as Record<string, unknown>;
      const branchUnitType = asEnumOrFallback<UnitType>(
        stockData.unitType,
        UNIT_TYPES,
        demand.unitType,
      );
      if (branchUnitType !== demand.unitType) {
        throw new ReturnDomainError(
          "UNIT_TYPE_MISMATCH",
          `La unidad del producto '${demand.ref}' no coincide con su existencia en sucursal.`,
        );
      }

      const currentQty = safeNonNegativeNumber(stockData.quantity);
      if (currentQty < demand.totalQty) {
        shortages.push({
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          unitType: demand.unitType,
          availableQty: currentQty,
          requestedQty: demand.totalQty,
        });
      } else {
        verifiedBranchStock.set(demand.itemId, currentQty);
      }
    }

    if (shortages.length > 0) {
      throw new ReturnDomainError(
        "INSUFFICIENT_BRANCH_STOCK",
        formatStockShortagesMessage(branchName, shortages),
        shortages,
      );
    }

    // FASE 3: ESCRITURAS ATÓMICAS
    const code = formatReturnCode(returnRef.id);
    const branchMovReason = `Devolución ${code} a Bodega: ${reason}`;
    const bodegaMovReason = receivedNotes
      ? `Devolución ${code} desde ${branchName}: ${reason} (${receivedNotes})`
      : `Devolución ${code} desde ${branchName}: ${reason}`;

    for (const demand of aggregated) {
      const currentBranchQty = verifiedBranchStock.get(demand.itemId) ?? 0;
      const currentBodegaQty = verifiedBodegaStock.get(demand.itemId) ?? 0;

      tx.update(doc(db, "branches", branchId, "stock", demand.itemId), {
        quantity: currentBranchQty - demand.totalQty,
        updatedAt: serverTimestamp(),
      });

      tx.update(doc(db, "inventory_items", demand.itemId), {
        stockBodega: currentBodegaQty + demand.totalQty,
        updatedAt: serverTimestamp(),
      });
    }

    for (const line of items) {
      const branchMovRef = doc(
        collection(db, "branches", branchId, "movements"),
      );
      tx.set(branchMovRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RETURN_OUT",
        deltaQty: -line.qty,
        unitType: line.unitType,
        invoiceId: null,
        reason: branchMovReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });

      const bodegaMovRef = doc(collection(db, "bodega_movements"));
      tx.set(bodegaMovRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RETURN_IN",
        deltaQty: line.qty,
        unitType: line.unitType,
        invoiceId: null,
        reason: bodegaMovReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    tx.set(returnRef, {
      branchId,
      branchName,
      status: "RECIBIDA",
      items,
      reason,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      receivedAt: serverTimestamp(),
      receivedByUid: uid,
      receivedNotes,
      cancelledAt: null,
      cancelledByUid: null,
      cancelReason: null,
    });

    return {
      id: returnRef.id,
      branchName,
    };
  });

  const nowIso = new Date().toISOString();
  return {
    id: persisted.id,
    branchId,
    branchName: persisted.branchName,
    status: "RECIBIDA",
    items,
    reason,
    createdByUid: uid,
    createdAt: nowIso,
    receivedAt: nowIso,
    receivedByUid: uid,
    receivedNotes,
    cancelledAt: null,
    cancelledByUid: null,
    cancelReason: null,
  };
}

// =============================================================================
// 2. Lecturas Segregadas (Admin vs. PDV)
// =============================================================================

/**
 * Lista todas las devoluciones `PDV → Bodega` para administración (SOLO ADMIN).
 */
export async function listAdminBranchReturns(
  db: Firestore = getFirestoreDb(),
): Promise<BranchReturn[]> {
  const snap = await getDocs(
    query(collection(db, "branch_returns"), orderBy("createdAt", "desc")),
  );
  return snap.docs.map((docSnap) =>
    mapBranchReturnDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
  );
}

/**
 * Lista únicamente las devoluciones de una sucursal específica (CERO dinero).
 * Accesible por el `branch_manager` de esa sucursal o por `admin`.
 */
export async function listBranchReturns(
  branchId: string,
  db: Firestore = getFirestoreDb(),
): Promise<BranchReturn[]> {
  const snap = await getDocs(
    query(collection(db, "branch_returns"), where("branchId", "==", branchId)),
  );
  return snap.docs
    .map((docSnap) =>
      mapBranchReturnDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
    )
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}
