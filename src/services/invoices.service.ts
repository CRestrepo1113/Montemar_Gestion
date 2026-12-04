import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Firestore,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import { getInventoryDisplayName } from "@/lib/inventory/inventory-helpers";
import {
  aggregateQuantitiesByItemId,
  buildBranchShipmentProjection,
  canTransitionInvoiceStatus,
  canTransitionShipmentStatus,
  formatInvoiceConsecutivo,
  formatStockShortagesMessage,
  InvoiceDomainError,
  recalculateInvoiceFinancials,
  resolveEffectiveInvoiceStatus,
} from "@/lib/invoices/invoice-domain";
import {
  branchOutflowOrCountInputSchema,
  cancelInvoiceInputSchema,
  confirmShipmentReceiptInputSchema,
  emitInvoiceInputSchema,
  saveDraftInvoiceInputSchema,
  updateBranchMinStockInputSchema,
  type BranchOutflowOrCountInput,
  type CancelInvoiceInput,
  type ConfirmShipmentReceiptInput,
  type EmitInvoiceInput,
  type SaveDraftInvoiceInput,
  type UpdateBranchMinStockInput,
} from "@/lib/validators/invoice";
import {
  INPUT_UNITS,
  INVENTORY_CATEGORIES,
  UNIT_TYPES,
  type InputUnit,
  type InventoryCategory,
  type UnitType,
} from "@/types/inventory";
import {
  BRANCH_MOVEMENT_TYPES,
  INVOICE_STATUSES,
  SHIPMENT_STATUSES,
  type AdminInvoiceRecord,
  type BranchMovement,
  type BranchMovementType,
  type BranchShipment,
  type BranchShipmentItem,
  type BranchStockItem,
  type Invoice,
  type InvoiceItem,
  type InvoiceStatus,
  type ShipmentStatus,
  type StockShortageDetail,
} from "@/types/invoice";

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

function safeFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function requireActorUid(actorUid: string): string {
  const trimmed = actorUid.trim();
  if (trimmed.length === 0) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      "Se requiere un usuario autenticado válido para ejecutar la operación.",
    );
  }
  return trimmed;
}

function mapBranchShipmentItem(raw: unknown): BranchShipmentItem {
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

function mapInvoiceItem(raw: unknown): InvoiceItem {
  const base = mapBranchShipmentItem(raw);
  const data =
    raw !== null && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};

  return {
    ...base,
    unitPriceUsd: safeNonNegativeNumber(data.unitPriceUsd),
    lineTotalUsd: safeNonNegativeNumber(data.lineTotalUsd),
  };
}

function mapInvoiceDoc(id: string, data: Record<string, unknown>): Invoice {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  return {
    id,
    consecutivo:
      typeof data.consecutivo === "string" && data.consecutivo.trim().length > 0
        ? data.consecutivo
        : null,
    branchId: typeof data.branchId === "string" ? data.branchId : "",
    branchName: typeof data.branchName === "string" ? data.branchName : "",
    status: asEnumOrFallback<InvoiceStatus>(
      data.status,
      INVOICE_STATUSES,
      "BORRADOR",
    ),
    items: rawItems.map(mapInvoiceItem),
    totalUsd: safeNonNegativeNumber(data.totalUsd),
    notes: typeof data.notes === "string" ? data.notes : "",
    cancelReason:
      typeof data.cancelReason === "string" &&
      data.cancelReason.trim().length > 0
        ? data.cancelReason
        : null,
    createdByUid:
      typeof data.createdByUid === "string" ? data.createdByUid : "",
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
    sentAt: toIsoDate(data.sentAt),
    cancelledAt: toIsoDate(data.cancelledAt),
  };
}

function mapBranchShipmentDoc(
  id: string,
  data: Record<string, unknown>,
): BranchShipment {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  return {
    id,
    consecutivo: typeof data.consecutivo === "string" ? data.consecutivo : "",
    branchId: typeof data.branchId === "string" ? data.branchId : "",
    branchName: typeof data.branchName === "string" ? data.branchName : "",
    status: asEnumOrFallback<ShipmentStatus>(
      data.status,
      SHIPMENT_STATUSES,
      "ENVIADA",
    ),
    items: rawItems.map(mapBranchShipmentItem),
    sentAt: toIsoDate(data.sentAt),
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
    cancelReason:
      typeof data.cancelReason === "string" &&
      data.cancelReason.trim().length > 0
        ? data.cancelReason
        : null,
  };
}

function mapBranchStockDoc(
  itemId: string,
  data: Record<string, unknown>,
): BranchStockItem {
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

  return {
    itemId,
    ref: typeof data.ref === "string" ? data.ref : "",
    name: typeof data.name === "string" ? data.name : "",
    category,
    unitType,
    quantity: safeNonNegativeNumber(data.quantity),
    minStock: safeNonNegativeNumber(data.minStock),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

function mapBranchMovementDoc(
  id: string,
  data: Record<string, unknown>,
): BranchMovement {
  return {
    id,
    itemId: typeof data.itemId === "string" ? data.itemId : "",
    ref: typeof data.ref === "string" ? data.ref : "",
    type: asEnumOrFallback<BranchMovementType>(
      data.type,
      BRANCH_MOVEMENT_TYPES,
      "OUTFLOW",
    ),
    deltaQty: safeFiniteNumber(data.deltaQty),
    unitType: asEnumOrFallback<UnitType>(data.unitType, UNIT_TYPES, "UNIT"),
    invoiceId:
      typeof data.invoiceId === "string" && data.invoiceId.trim().length > 0
        ? data.invoiceId
        : null,
    reason: typeof data.reason === "string" ? data.reason : "",
    createdByUid:
      typeof data.createdByUid === "string" ? data.createdByUid : "",
    createdAt: toIsoDate(data.createdAt),
  };
}

// =============================================================================
// 1. Operaciones Transaccionales ACID (T3.1)
// =============================================================================

/**
 * Crea o actualiza una Factura Interna en estado `BORRADOR` (SOLO ADMIN).
 * No altera stock de Bodega, contador de consecutivos ni `branch_shipments`.
 */
export async function saveDraftInvoice(
  rawInput: SaveDraftInvoiceInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<Invoice> {
  const uid = requireActorUid(actorUid);
  const parsed = saveDraftInvoiceInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos de borrador de factura inválidos.",
    );
  }

  const { invoiceId, branchId, items, notes, totalUsd } = parsed.data;
  const branchRef = doc(db, "branches", branchId);
  const targetInvoiceRef = invoiceId
    ? doc(db, "invoices", invoiceId)
    : doc(collection(db, "invoices"));

  const persisted = await runTransaction(db, async (tx) => {
    // Lecturas primero
    const branchSnap = await tx.get(branchRef);
    const existingSnap = invoiceId ? await tx.get(targetInvoiceRef) : null;

    // Validaciones
    if (!branchSnap.exists()) {
      throw new InvoiceDomainError(
        "BRANCH_NOT_FOUND",
        "El Punto de Venta seleccionado no existe.",
      );
    }

    const branchData = branchSnap.data() as Record<string, unknown>;
    if (branchData.active !== true) {
      throw new InvoiceDomainError(
        "BRANCH_INACTIVE",
        "El Punto de Venta seleccionado está inactivo.",
      );
    }
    const branchName =
      typeof branchData.name === "string" ? branchData.name : "";

    if (invoiceId) {
      if (!existingSnap || !existingSnap.exists()) {
        throw new InvoiceDomainError(
          "INVOICE_NOT_FOUND",
          "La factura borrador solicitada no existe.",
        );
      }

      const existingData = existingSnap.data() as Record<string, unknown>;
      const existingStatus = asEnumOrFallback<InvoiceStatus>(
        existingData.status,
        INVOICE_STATUSES,
        "BORRADOR",
      );
      if (!canTransitionInvoiceStatus(existingStatus, "BORRADOR")) {
        throw new InvoiceDomainError(
          "INVALID_STATUS_TRANSITION",
          "Solo se pueden editar facturas en estado Borrador.",
        );
      }

      // Preserva createdByUid y createdAt originales
      tx.update(targetInvoiceRef, {
        branchId,
        branchName,
        items,
        totalUsd,
        notes,
        updatedAt: serverTimestamp(),
      });

      return {
        id: targetInvoiceRef.id,
        branchName,
        createdByUid:
          typeof existingData.createdByUid === "string"
            ? existingData.createdByUid
            : uid,
        createdAt: toIsoDate(existingData.createdAt),
      };
    }

    tx.set(targetInvoiceRef, {
      consecutivo: null,
      branchId,
      branchName,
      status: "BORRADOR",
      items,
      totalUsd,
      notes,
      cancelReason: null,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      sentAt: null,
      cancelledAt: null,
    });

    return {
      id: targetInvoiceRef.id,
      branchName,
      createdByUid: uid,
      createdAt: new Date().toISOString(),
    };
  });

  const nowIso = new Date().toISOString();
  return {
    id: persisted.id,
    consecutivo: null,
    branchId,
    branchName: persisted.branchName,
    status: "BORRADOR",
    items,
    totalUsd,
    notes,
    cancelReason: null,
    createdByUid: persisted.createdByUid,
    createdAt: persisted.createdAt,
    updatedAt: nowIso,
    sentAt: null,
    cancelledAt: null,
  };
}

/**
 * Elimina un borrador aún no emitido (RN-04 / RN-05: jamás borra facturas emitidas o anuladas).
 */
export async function deleteDraftInvoice(
  invoiceId: string,
  db: Firestore = getFirestoreDb(),
): Promise<void> {
  const parsed = emitInvoiceInputSchema.safeParse({ invoiceId });
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Identificador de factura inválido.",
    );
  }

  const invoiceRef = doc(db, "invoices", parsed.data.invoiceId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists()) {
      throw new InvoiceDomainError(
        "INVOICE_NOT_FOUND",
        "La factura borrador no existe.",
      );
    }

    const data = snap.data() as Record<string, unknown>;
    if (data.status !== "BORRADOR") {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "Solo se pueden eliminar facturas en estado Borrador.",
      );
    }

    tx.delete(invoiceRef);
  });
}

export interface EmitInvoiceResult {
  consecutivo: string;
  invoice: Invoice;
  shipment: BranchShipment;
}

/**
 * Emite atómicamente una Factura Interna (`BORRADOR → EMITIDA`) y crea su
 * proyección operativa sin precios en `branch_shipments/{id}` (`ENVIADA`).
 *
 * Garantías ACID (`RN-01`–`RN-05`, `QA-04`):
 * - Todas las lecturas (`tx.get`) se ejecutan antes de cualquier escritura.
 * - Si algún ítem tiene stock insuficiente en Bodega, se aborta sin modificar
 *   ningún stock ni incrementar `counters/invoices`.
 * - Asigna consecutivo único monotónico `FAC-XXXX`.
 */
export async function emitInvoice(
  rawInput: EmitInvoiceInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<EmitInvoiceResult> {
  const uid = requireActorUid(actorUid);
  const parsed = emitInvoiceInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Identificador de factura inválido.",
    );
  }

  const { invoiceId } = parsed.data;
  const invoiceRef = doc(db, "invoices", invoiceId);
  const shipmentRef = doc(db, "branch_shipments", invoiceId);
  const counterRef = doc(db, "counters", "invoices");

  const result = await runTransaction(db, async (tx) => {
    // =========================================================================
    // FASE 1: LECTURAS (READS FIRST)
    // =========================================================================
    const [invoiceSnap, shipmentSnap, counterSnap] = await Promise.all([
      tx.get(invoiceRef),
      tx.get(shipmentRef),
      tx.get(counterRef),
    ]);

    if (!invoiceSnap.exists()) {
      throw new InvoiceDomainError(
        "INVOICE_NOT_FOUND",
        "La factura indicada no existe.",
      );
    }

    const invoice = mapInvoiceDoc(
      invoiceSnap.id,
      invoiceSnap.data() as Record<string, unknown>,
    );

    if (invoice.status !== "BORRADOR") {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        invoice.status === "EMITIDA"
          ? "La factura ya fue emitida anteriormente."
          : "No se puede emitir una factura anulada.",
      );
    }

    if (shipmentSnap.exists()) {
      throw new InvoiceDomainError(
        "SHIPMENT_ALREADY_EXISTS",
        "Ya existe un envío operativo asociado a esta factura.",
      );
    }

    if (invoice.items.length === 0) {
      throw new InvoiceDomainError(
        "EMPTY_INVOICE_ITEMS",
        "Agrega al menos un producto antes de emitir la factura interna.",
      );
    }

    const aggregated = aggregateQuantitiesByItemId(invoice.items);
    const branchRef = doc(db, "branches", invoice.branchId);
    const [branchSnap, ...itemSnaps] = await Promise.all([
      tx.get(branchRef),
      ...aggregated.map((demand) =>
        tx.get(doc(db, "inventory_items", demand.itemId)),
      ),
    ]);

    // =========================================================================
    // FASE 2: VALIDACIONES COMPLETAS (CERO ESCRITURAS HASTA VALIDAR TODO)
    // =========================================================================
    if (!branchSnap.exists()) {
      throw new InvoiceDomainError(
        "BRANCH_NOT_FOUND",
        "El Punto de Venta destino no existe.",
      );
    }

    const branchData = branchSnap.data() as Record<string, unknown>;
    if (branchData.active !== true) {
      throw new InvoiceDomainError(
        "BRANCH_INACTIVE",
        "El Punto de Venta destino está inactivo y no puede recibir despachos.",
      );
    }
    const branchName =
      typeof branchData.name === "string" && branchData.name.trim().length > 0
        ? branchData.name.trim()
        : invoice.branchName;

    const recalculated = recalculateInvoiceFinancials(invoice.items);
    const shortages: StockShortageDetail[] = [];
    const verifiedStockByItemId = new Map<string, number>();

    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const itemSnap = itemSnaps[i];
      if (!demand || !itemSnap) continue;

      if (!itemSnap.exists()) {
        throw new InvoiceDomainError(
          "ITEM_NOT_FOUND",
          `El producto '${demand.ref}' ya no existe en el inventario de Bodega.`,
        );
      }

      const itemData = itemSnap.data() as Record<string, unknown>;
      if (itemData.active === false) {
        throw new InvoiceDomainError(
          "ITEM_INACTIVE",
          `El producto '${demand.ref}' está inactivo en Bodega y no puede despacharse.`,
        );
      }

      const dbUnitType = asEnumOrFallback<UnitType>(
        itemData.unitType,
        UNIT_TYPES,
        demand.unitType,
      );
      if (dbUnitType !== demand.unitType) {
        throw new InvoiceDomainError(
          "UNIT_TYPE_MISMATCH",
          `La unidad del producto '${demand.ref}' no coincide con su configuración en Bodega.`,
        );
      }

      const currentStock = safeNonNegativeNumber(itemData.stockBodega);
      if (currentStock < demand.totalQty) {
        shortages.push({
          itemId: demand.itemId,
          ref: demand.ref,
          name: demand.name,
          unitType: demand.unitType,
          availableQty: currentStock,
          requestedQty: demand.totalQty,
        });
      } else {
        verifiedStockByItemId.set(demand.itemId, currentStock);
      }
    }

    if (shortages.length > 0) {
      throw new InvoiceDomainError(
        "INSUFFICIENT_BODEGA_STOCK",
        formatStockShortagesMessage("Bodega", shortages),
        shortages,
      );
    }

    let nextSequence = 1;
    const counterExists = counterSnap.exists();
    if (counterExists) {
      const rawSeq = (counterSnap.data() as Record<string, unknown>)
        .lastSequence;
      if (typeof rawSeq !== "number" || !Number.isInteger(rawSeq) || rawSeq < 0) {
        throw new InvoiceDomainError(
          "VALIDATION_ERROR",
          "El contador de consecutivos de facturas tiene un formato inválido.",
        );
      }
      nextSequence = rawSeq + 1;
    }

    const consecutivo = formatInvoiceConsecutivo(nextSequence);
    const shipmentProjection = buildBranchShipmentProjection({
      consecutivo,
      branchId: invoice.branchId,
      branchName,
      items: recalculated.items,
    });

    // =========================================================================
    // FASE 3: ESCRITURAS ATÓMICAS
    // =========================================================================
    if (counterExists) {
      tx.update(counterRef, {
        lastSequence: nextSequence,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(counterRef, {
        lastSequence: nextSequence,
        updatedAt: serverTimestamp(),
      });
    }

    for (const demand of aggregated) {
      const currentStock = verifiedStockByItemId.get(demand.itemId) ?? 0;
      const newStockBodega = currentStock - demand.totalQty;
      tx.update(doc(db, "inventory_items", demand.itemId), {
        stockBodega: newStockBodega,
        updatedAt: serverTimestamp(),
      });
    }

    for (const line of recalculated.items) {
      const movRef = doc(collection(db, "bodega_movements"));
      tx.set(movRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "DISPATCH",
        deltaQty: -line.qty,
        unitType: line.unitType,
        invoiceId,
        reason: `Despacho factura ${consecutivo} hacia ${branchName}`,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    tx.update(invoiceRef, {
      consecutivo,
      branchName,
      status: "EMITIDA",
      items: recalculated.items,
      totalUsd: recalculated.totalUsd,
      sentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(shipmentRef, {
      ...shipmentProjection,
      sentAt: serverTimestamp(),
    });

    return {
      consecutivo,
      invoice: {
        ...invoice,
        consecutivo,
        branchName,
        status: "EMITIDA" as const,
        items: recalculated.items,
        totalUsd: recalculated.totalUsd,
      },
      shipmentProjection,
    };
  });

  const nowIso = new Date().toISOString();
  return {
    consecutivo: result.consecutivo,
    invoice: {
      ...result.invoice,
      sentAt: nowIso,
      updatedAt: nowIso,
    },
    shipment: {
      id: invoiceId,
      ...result.shipmentProjection,
      sentAt: nowIso,
    },
  };
}

export interface ConfirmShipmentReceiptResult {
  shipment: BranchShipment;
  updatedItemsCount: number;
}

/**
 * Confirma de forma idempotente la recepción de un envío en el Punto de Venta
 * (`ENVIADA → RECIBIDA`), sumando atómicamente las cantidades a `branches/{branchId}/stock`
 * y registrando la bitácora append-only `RECEIPT` en `branches/{branchId}/movements`.
 *
 * Regla RN-01: Nunca accede a `invoices` ni escribe campos financieros.
 * Regla firestore.rules: En `branch_shipments/{id}` modifica estrictamente
 * `['status', 'receivedAt', 'receivedByUid', 'receivedNotes']`.
 */
export async function confirmShipmentReceipt(
  rawInput: ConfirmShipmentReceiptInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<ConfirmShipmentReceiptResult> {
  const uid = requireActorUid(actorUid);
  const parsed = confirmShipmentReceiptInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos de recepción inválidos.",
    );
  }

  const { invoiceId, receivedNotes } = parsed.data;
  const shipmentRef = doc(db, "branch_shipments", invoiceId);

  const confirmed = await runTransaction(db, async (tx) => {
    // =========================================================================
    // FASE 1: LECTURAS
    // =========================================================================
    const shipmentSnap = await tx.get(shipmentRef);
    if (!shipmentSnap.exists()) {
      throw new InvoiceDomainError(
        "SHIPMENT_NOT_FOUND",
        "El envío indicado no existe.",
      );
    }

    const shipment = mapBranchShipmentDoc(
      shipmentSnap.id,
      shipmentSnap.data() as Record<string, unknown>,
    );

    if (shipment.status === "RECIBIDA") {
      throw new InvoiceDomainError(
        "SHIPMENT_ALREADY_RECEIVED",
        `El envío ${shipment.consecutivo} ya fue confirmado anteriormente.`,
      );
    }

    if (shipment.status === "ANULADA") {
      throw new InvoiceDomainError(
        "SHIPMENT_CANCELLED",
        `El envío ${shipment.consecutivo} está anulado y no puede recibirse.`,
      );
    }

    if (!canTransitionShipmentStatus(shipment.status, "RECIBIDA")) {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "El estado actual del envío no permite confirmar recepción.",
      );
    }

    const aggregated = aggregateQuantitiesByItemId(shipment.items);
    const stockSnaps = await Promise.all(
      aggregated.map((demand) =>
        tx.get(
          doc(db, "branches", shipment.branchId, "stock", demand.itemId),
        ),
      ),
    );

    // =========================================================================
    // FASE 2: ESCRITURAS ATÓMICAS
    // =========================================================================
    // Claves estrictamente acotadas a isValidBranchShipmentConfirm en firestore.rules
    tx.update(shipmentRef, {
      status: "RECIBIDA",
      receivedAt: serverTimestamp(),
      receivedByUid: uid,
      receivedNotes,
    });

    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const stockSnap = stockSnaps[i];
      if (!demand || !stockSnap) continue;

      const stockRef = doc(
        db,
        "branches",
        shipment.branchId,
        "stock",
        demand.itemId,
      );

      if (stockSnap.exists()) {
        const currentData = stockSnap.data() as Record<string, unknown>;
        const currentQty = safeNonNegativeNumber(currentData.quantity);
        tx.update(stockRef, {
          ref: demand.ref,
          name: demand.name,
          category: demand.category,
          unitType: demand.unitType,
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

    const movementReason = receivedNotes
      ? `Recepción envío ${shipment.consecutivo}: ${receivedNotes}`
      : `Recepción envío ${shipment.consecutivo}`;

    for (const line of shipment.items) {
      const movRef = doc(
        collection(db, "branches", shipment.branchId, "movements"),
      );
      tx.set(movRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "RECEIPT",
        deltaQty: line.qty,
        unitType: line.unitType,
        invoiceId,
        reason: movementReason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    return {
      shipment,
      updatedItemsCount: aggregated.length,
    };
  });

  return {
    shipment: {
      ...confirmed.shipment,
      status: "RECIBIDA",
      receivedAt: new Date().toISOString(),
      receivedByUid: uid,
      receivedNotes,
    },
    updatedItemsCount: confirmed.updatedItemsCount,
  };
}

export interface CancelInvoiceResult {
  invoiceId: string;
  consecutivo: string;
  revertedFromBranch: boolean;
  cancelReason: string;
}

/**
 * Anula atómicamente una factura interna `EMITIDA` (`ENVIADA` o `RECIBIDA`) con
 * motivo obligatorio (`>= 5` caracteres) y reversión completa auditable (HU-3.3 / RN-05):
 * - Si estaba `ENVIADA`: devuelve cantidades a `inventory_items.stockBodega` y registra `ANULACION_IN`.
 * - Si estaba `RECIBIDA`: verifica saldo suficiente en el PDV (si falta, aborta
 *   exigiendo ajuste previo), descuenta del PDV (`ANULACION_OUT`), devuelve a Bodega (`ANULACION_IN`).
 * - Marca `invoices/{id}` y `branch_shipments/{id}` como `ANULADA` (consecutivo inmutable).
 */
export async function cancelInvoice(
  rawInput: CancelInvoiceInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<CancelInvoiceResult> {
  const uid = requireActorUid(actorUid);
  const parsed = cancelInvoiceInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos de anulación inválidos.",
    );
  }

  const { invoiceId, cancelReason } = parsed.data;
  const invoiceRef = doc(db, "invoices", invoiceId);
  const shipmentRef = doc(db, "branch_shipments", invoiceId);

  return runTransaction(db, async (tx) => {
    // =========================================================================
    // FASE 1: LECTURAS
    // =========================================================================
    const [invoiceSnap, shipmentSnap] = await Promise.all([
      tx.get(invoiceRef),
      tx.get(shipmentRef),
    ]);

    if (!invoiceSnap.exists()) {
      throw new InvoiceDomainError(
        "INVOICE_NOT_FOUND",
        "La factura indicada no existe.",
      );
    }

    const invoice = mapInvoiceDoc(
      invoiceSnap.id,
      invoiceSnap.data() as Record<string, unknown>,
    );

    if (invoice.status === "ANULADA") {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "La factura ya fue anulada y es inmutable.",
      );
    }

    if (invoice.status === "BORRADOR") {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "Una factura en borrador no se anula; elimínala si deseas descartarla.",
      );
    }

    if (!canTransitionInvoiceStatus(invoice.status, "ANULADA")) {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "El estado actual de la factura no permite su anulación.",
      );
    }

    if (!shipmentSnap.exists()) {
      throw new InvoiceDomainError(
        "SHIPMENT_NOT_FOUND",
        "No se encontró el envío asociado a esta factura para sincronizar la anulación.",
      );
    }

    const shipment = mapBranchShipmentDoc(
      shipmentSnap.id,
      shipmentSnap.data() as Record<string, unknown>,
    );

    if (!canTransitionShipmentStatus(shipment.status, "ANULADA")) {
      throw new InvoiceDomainError(
        "INVALID_STATUS_TRANSITION",
        "El envío asociado ya se encuentra anulado.",
      );
    }

    const wasReceivedByBranch = shipment.status === "RECIBIDA";
    const aggregated = aggregateQuantitiesByItemId(invoice.items);

    const bodegaSnaps = await Promise.all(
      aggregated.map((demand) =>
        tx.get(doc(db, "inventory_items", demand.itemId)),
      ),
    );

    const branchStockSnaps = wasReceivedByBranch
      ? await Promise.all(
          aggregated.map((demand) =>
            tx.get(
              doc(db, "branches", invoice.branchId, "stock", demand.itemId),
            ),
          ),
        )
      : [];

    // =========================================================================
    // FASE 2: VALIDACIONES (CERO ESCRITURAS HASTA VALIDAR TODO)
    // =========================================================================
    const currentBodegaStockByItemId = new Map<string, number>();
    for (let i = 0; i < aggregated.length; i++) {
      const demand = aggregated[i];
      const bodegaSnap = bodegaSnaps[i];
      if (!demand || !bodegaSnap) continue;

      if (!bodegaSnap.exists()) {
        throw new InvoiceDomainError(
          "ITEM_NOT_FOUND",
          `El producto '${demand.ref}' no existe en Bodega y no puede revertirse automáticamente.`,
        );
      }

      const bodegaData = bodegaSnap.data() as Record<string, unknown>;
      currentBodegaStockByItemId.set(
        demand.itemId,
        safeNonNegativeNumber(bodegaData.stockBodega),
      );
    }

    const currentBranchStockByItemId = new Map<string, number>();
    if (wasReceivedByBranch) {
      const branchShortages: StockShortageDetail[] = [];

      for (let i = 0; i < aggregated.length; i++) {
        const demand = aggregated[i];
        const branchSnap = branchStockSnaps[i];
        if (!demand) continue;

        const currentQty =
          branchSnap && branchSnap.exists()
            ? safeNonNegativeNumber(
                (branchSnap.data() as Record<string, unknown>).quantity,
              )
            : 0;

        if (currentQty < demand.totalQty) {
          branchShortages.push({
            itemId: demand.itemId,
            ref: demand.ref,
            name: demand.name,
            unitType: demand.unitType,
            availableQty: currentQty,
            requestedQty: demand.totalQty,
          });
        } else {
          currentBranchStockByItemId.set(demand.itemId, currentQty);
        }
      }

      if (branchShortages.length > 0) {
        const locationLabel = invoice.branchName || "el Punto de Venta";
        throw new InvoiceDomainError(
          "INSUFFICIENT_BRANCH_STOCK_FOR_CANCEL",
          `${formatStockShortagesMessage(locationLabel, branchShortages)} Registra un ajuste previo en la sucursal antes de anular.`,
          branchShortages,
        );
      }
    }

    // =========================================================================
    // FASE 3: ESCRITURAS ATÓMICAS
    // =========================================================================
    const consecutivo = invoice.consecutivo ?? shipment.consecutivo;
    const reasonText = `Anulación factura ${consecutivo}: ${cancelReason}`;

    if (wasReceivedByBranch) {
      for (const demand of aggregated) {
        const currentBranchQty = currentBranchStockByItemId.get(demand.itemId) ?? 0;
        tx.update(
          doc(db, "branches", invoice.branchId, "stock", demand.itemId),
          {
            quantity: currentBranchQty - demand.totalQty,
            updatedAt: serverTimestamp(),
          },
        );
      }

      for (const line of invoice.items) {
        const branchMovRef = doc(
          collection(db, "branches", invoice.branchId, "movements"),
        );
        tx.set(branchMovRef, {
          itemId: line.itemId,
          ref: line.ref,
          type: "ANULACION_OUT",
          deltaQty: -line.qty,
          unitType: line.unitType,
          invoiceId,
          reason: reasonText,
          createdByUid: uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    for (const demand of aggregated) {
      const currentBodegaQty = currentBodegaStockByItemId.get(demand.itemId) ?? 0;
      tx.update(doc(db, "inventory_items", demand.itemId), {
        stockBodega: currentBodegaQty + demand.totalQty,
        updatedAt: serverTimestamp(),
      });
    }

    for (const line of invoice.items) {
      const bodegaMovRef = doc(collection(db, "bodega_movements"));
      tx.set(bodegaMovRef, {
        itemId: line.itemId,
        ref: line.ref,
        type: "ANULACION_IN",
        deltaQty: line.qty,
        unitType: line.unitType,
        invoiceId,
        reason: reasonText,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    // Preserva todos los campos inmutables verificados por firestore.rules
    tx.update(invoiceRef, {
      status: "ANULADA",
      cancelReason,
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Claves estrictamente acotadas a isValidBranchShipmentCancel en firestore.rules
    tx.update(shipmentRef, {
      status: "ANULADA",
      cancelledAt: serverTimestamp(),
      cancelReason,
    });

    return {
      invoiceId,
      consecutivo,
      revertedFromBranch: wasReceivedByBranch,
      cancelReason,
    };
  });
}

export interface RecordBranchAdjustmentResult {
  branchId: string;
  itemId: string;
  previousQty: number;
  newQty: number;
  deltaQty: number;
}

/**
 * Registra atómicamente una salida rápida (`OUTFLOW`) o un ajuste por conteo físico
 * (`COUNT_ADJUST`) en el inventario de un Punto de Venta (HU-3.4 / RN-03).
 *
 * Garantiza que el stock resultante nunca sea `< 0` y escribe la bitácora append-only
 * en `branches/{branchId}/movements` sin ningún campo monetario (`RN-01`).
 */
export async function recordBranchOutflowOrCount(
  rawInput: BranchOutflowOrCountInput,
  actorUid: string,
  db: Firestore = getFirestoreDb(),
): Promise<RecordBranchAdjustmentResult> {
  const uid = requireActorUid(actorUid);
  const parsed = branchOutflowOrCountInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Datos del movimiento en PDV inválidos.",
    );
  }

  const { branchId, itemId, mode, unitType, reason, quantityInStorageUnit } =
    parsed.data;
  const stockRef = doc(db, "branches", branchId, "stock", itemId);
  const masterItemRef = doc(db, "inventory_items", itemId);

  return runTransaction(db, async (tx) => {
    // =========================================================================
    // FASE 1: LECTURAS
    // =========================================================================
    const stockSnap = await tx.get(stockRef);
    const masterItemSnap = !stockSnap.exists()
      ? await tx.get(masterItemRef)
      : null;

    // =========================================================================
    // FASE 2: VALIDACIONES
    // =========================================================================
    if (!stockSnap.exists()) {
      if (mode === "OUTFLOW") {
        const masterData =
          masterItemSnap && masterItemSnap.exists()
            ? (masterItemSnap.data() as Record<string, unknown>)
            : null;
        const refLabel =
          typeof masterData?.ref === "string" ? masterData.ref : itemId;
        const nameLabel = masterData
          ? getInventoryDisplayName({
              ref: refLabel,
              nombreIber:
                typeof masterData.nombreIber === "string"
                  ? masterData.nombreIber
                  : "",
              nombreReal:
                typeof masterData.nombreReal === "string"
                  ? masterData.nombreReal
                  : "",
              subCategory:
                typeof masterData.subCategory === "string"
                  ? masterData.subCategory
                  : null,
            })
          : itemId;
        const shortage: StockShortageDetail = {
          itemId,
          ref: refLabel,
          name: nameLabel,
          unitType,
          availableQty: 0,
          requestedQty: quantityInStorageUnit,
        };
        throw new InvoiceDomainError(
          "INSUFFICIENT_BRANCH_STOCK",
          formatStockShortagesMessage("el Punto de Venta", [shortage]),
          [shortage],
        );
      }

      if (!masterItemSnap || !masterItemSnap.exists()) {
        throw new InvoiceDomainError(
          "ITEM_NOT_FOUND",
          "El producto indicado no existe en el inventario maestro.",
        );
      }

      const masterData = masterItemSnap.data() as Record<string, unknown>;
      const masterUnitType = asEnumOrFallback<UnitType>(
        masterData.unitType,
        UNIT_TYPES,
        unitType,
      );
      if (masterUnitType !== unitType) {
        throw new InvoiceDomainError(
          "UNIT_TYPE_MISMATCH",
          "La unidad del movimiento no coincide con la unidad interna del producto.",
        );
      }

      const ref = typeof masterData.ref === "string" ? masterData.ref : itemId;
      const category = asEnumOrFallback<InventoryCategory>(
        masterData.category,
        INVENTORY_CATEGORIES,
        "ENVASE",
      );
      const name = getInventoryDisplayName({
        ref,
        nombreIber:
          typeof masterData.nombreIber === "string"
            ? masterData.nombreIber
            : "",
        nombreReal:
          typeof masterData.nombreReal === "string"
            ? masterData.nombreReal
            : "",
        subCategory:
          typeof masterData.subCategory === "string"
            ? masterData.subCategory
            : null,
      });

      // Escrituras para conteo físico inicial (quantityInStorageUnit >= 0)
      tx.set(stockRef, {
        itemId,
        ref,
        name,
        category,
        unitType: masterUnitType,
        quantity: quantityInStorageUnit,
        minStock: 0,
        updatedAt: serverTimestamp(),
      });

      const movRef = doc(collection(db, "branches", branchId, "movements"));
      tx.set(movRef, {
        itemId,
        ref,
        type: "COUNT_ADJUST",
        deltaQty: quantityInStorageUnit,
        unitType: masterUnitType,
        invoiceId: null,
        reason,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });

      return {
        branchId,
        itemId,
        previousQty: 0,
        newQty: quantityInStorageUnit,
        deltaQty: quantityInStorageUnit,
      };
    }

    const stockItem = mapBranchStockDoc(
      stockSnap.id,
      stockSnap.data() as Record<string, unknown>,
    );

    if (stockItem.unitType !== unitType) {
      throw new InvoiceDomainError(
        "UNIT_TYPE_MISMATCH",
        "La unidad del movimiento no coincide con la unidad del producto en sucursal.",
      );
    }

    const previousQty = stockItem.quantity;
    let newQty: number;
    let deltaQty: number;

    if (mode === "OUTFLOW") {
      if (previousQty < quantityInStorageUnit) {
        const shortage: StockShortageDetail = {
          itemId: stockItem.itemId,
          ref: stockItem.ref || itemId,
          name: stockItem.name || stockItem.ref || itemId,
          unitType: stockItem.unitType,
          availableQty: previousQty,
          requestedQty: quantityInStorageUnit,
        };
        throw new InvoiceDomainError(
          "INSUFFICIENT_BRANCH_STOCK",
          formatStockShortagesMessage("el Punto de Venta", [shortage]),
          [shortage],
        );
      }
      newQty = previousQty - quantityInStorageUnit;
      deltaQty = -quantityInStorageUnit;
    } else {
      newQty = quantityInStorageUnit;
      deltaQty = newQty - previousQty;
    }

    // =========================================================================
    // FASE 3: ESCRITURAS ATÓMICAS
    // =========================================================================
    tx.update(stockRef, {
      quantity: newQty,
      updatedAt: serverTimestamp(),
    });

    const movRef = doc(collection(db, "branches", branchId, "movements"));
    tx.set(movRef, {
      itemId,
      ref: stockItem.ref,
      type: mode,
      deltaQty,
      unitType: stockItem.unitType,
      invoiceId: null,
      reason,
      createdByUid: uid,
      createdAt: serverTimestamp(),
    });

    return {
      branchId,
      itemId,
      previousQty,
      newQty,
      deltaQty,
    };
  });
}

export interface UpdateBranchMinStockResult {
  branchId: string;
  itemId: string;
  previousMinStock: number;
  newMinStock: number;
}

/**
 * Actualiza atómicamente el umbral mínimo de stock (`minStock`) de un producto
 * existente en `branches/{branchId}/stock/{itemId}` (T5.1 — S1).
 *
 * Garantías:
 * - Valida finitud, `>= 0` y conversión exacta (`g`/`kg` → gramos enteros; `Und` → enteros).
 * - No modifica `quantity` ni genera movimientos ficticios.
 * - Regla RN-01: CERO acceso o escritura de campos financieros.
 */
export async function updateBranchMinStock(
  rawInput: UpdateBranchMinStockInput,
  db: Firestore = getFirestoreDb(),
): Promise<UpdateBranchMinStockResult> {
  const parsed = updateBranchMinStockInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new InvoiceDomainError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Umbral mínimo inválido.",
    );
  }

  const { branchId, itemId, unitType, minStockInStorageUnit } = parsed.data;
  const stockRef = doc(db, "branches", branchId, "stock", itemId);

  return runTransaction(db, async (tx) => {
    const stockSnap = await tx.get(stockRef);
    if (!stockSnap.exists()) {
      throw new InvoiceDomainError(
        "ITEM_NOT_FOUND",
        "El producto no tiene existencias registradas en este Punto de Venta.",
      );
    }

    const stockItem = mapBranchStockDoc(
      stockSnap.id,
      stockSnap.data() as Record<string, unknown>,
    );

    if (stockItem.unitType !== unitType) {
      throw new InvoiceDomainError(
        "UNIT_TYPE_MISMATCH",
        "La unidad del umbral no coincide con la unidad del producto en sucursal.",
      );
    }

    tx.update(stockRef, {
      minStock: minStockInStorageUnit,
      updatedAt: serverTimestamp(),
    });

    return {
      branchId,
      itemId,
      previousMinStock: stockItem.minStock,
      newMinStock: minStockInStorageUnit,
    };
  });
}

// =============================================================================
// 2. Lecturas Segregadas Preparatorias (Admin vs. PDV)
// =============================================================================

/**
 * Carga todas las facturas internas combinadas con su envío operativo (`branch_shipments`)
 * para mostrar el estado efectivo unificado (`Borrador`, `Enviada`, `Recibida`, `Anulada`).
 * SOLO ADMIN (enforced por `firestore.rules` en `invoices`).
 */
export async function listAdminInvoices(
  db: Firestore = getFirestoreDb(),
): Promise<AdminInvoiceRecord[]> {
  const [invoicesSnap, shipmentsSnap] = await Promise.all([
    getDocs(query(collection(db, "invoices"), orderBy("createdAt", "desc"))),
    getDocs(collection(db, "branch_shipments")),
  ]);

  const shipmentById = new Map<string, BranchShipment>();
  for (const shipmentDoc of shipmentsSnap.docs) {
    shipmentById.set(
      shipmentDoc.id,
      mapBranchShipmentDoc(
        shipmentDoc.id,
        shipmentDoc.data() as Record<string, unknown>,
      ),
    );
  }

  return invoicesSnap.docs.map((invoiceDoc) => {
    const invoice = mapInvoiceDoc(
      invoiceDoc.id,
      invoiceDoc.data() as Record<string, unknown>,
    );
    const shipment = shipmentById.get(invoice.id) ?? null;
    return {
      invoice,
      shipment,
      effectiveStatus: resolveEffectiveInvoiceStatus(
        invoice.status,
        shipment?.status,
      ),
    };
  });
}

/**
 * Carga una factura interna individual junto con su envío operativo (SOLO ADMIN).
 */
export async function getAdminInvoiceById(
  invoiceId: string,
  db: Firestore = getFirestoreDb(),
): Promise<AdminInvoiceRecord | null> {
  const [invoiceSnap, shipmentSnap] = await Promise.all([
    getDoc(doc(db, "invoices", invoiceId)),
    getDoc(doc(db, "branch_shipments", invoiceId)),
  ]);

  if (!invoiceSnap.exists()) {
    return null;
  }

  const invoice = mapInvoiceDoc(
    invoiceSnap.id,
    invoiceSnap.data() as Record<string, unknown>,
  );
  const shipment = shipmentSnap.exists()
    ? mapBranchShipmentDoc(
        shipmentSnap.id,
        shipmentSnap.data() as Record<string, unknown>,
      )
    : null;

  return {
    invoice,
    shipment,
    effectiveStatus: resolveEffectiveInvoiceStatus(
      invoice.status,
      shipment?.status,
    ),
  };
}

/**
 * Lista los envíos operativos de un Punto de Venta desde `branch_shipments` (CERO dinero).
 * Accesible por el `branch_manager` de esa sucursal o por `admin`.
 */
export async function listBranchShipments(
  branchId: string,
  statusFilter?: ShipmentStatus,
  db: Firestore = getFirestoreDb(),
): Promise<BranchShipment[]> {
  const q = statusFilter
    ? query(
        collection(db, "branch_shipments"),
        where("branchId", "==", branchId),
        where("status", "==", statusFilter),
        orderBy("sentAt", "desc"),
      )
    : query(
        collection(db, "branch_shipments"),
        where("branchId", "==", branchId),
      );

  const snap = await getDocs(q);
  const shipments = snap.docs.map((docSnap) =>
    mapBranchShipmentDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
  );

  if (!statusFilter) {
    shipments.sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""));
  }

  return shipments;
}

/**
 * Lista las existencias operativas de un Punto de Venta (`branches/{branchId}/stock`, CERO dinero).
 */
export async function listBranchStock(
  branchId: string,
  db: Firestore = getFirestoreDb(),
): Promise<BranchStockItem[]> {
  const snap = await getDocs(collection(db, "branches", branchId, "stock"));
  return snap.docs
    .map((docSnap) =>
      mapBranchStockDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
    )
    .sort((a, b) => (a.name || a.ref).localeCompare(b.name || b.ref, "es"));
}

/**
 * Lista el historial reciente de movimientos de un Punto de Venta (`branches/{branchId}/movements`).
 */
export async function listBranchMovements(
  branchId: string,
  maxRecords: number = 25,
  db: Firestore = getFirestoreDb(),
): Promise<BranchMovement[]> {
  const snap = await getDocs(
    query(
      collection(db, "branches", branchId, "movements"),
      orderBy("createdAt", "desc"),
      limit(maxRecords),
    ),
  );

  return snap.docs.map((docSnap) =>
    mapBranchMovementDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
  );
}
