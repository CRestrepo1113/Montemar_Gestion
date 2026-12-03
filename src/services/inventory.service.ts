import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import {
  chunkImportEntriesByMaxOps,
  getInventoryDisplayName,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import { toInventoryDocId } from "@/lib/inventory/ref-normalization";
import {
  bodegaEntryInputSchema,
  inventoryCostInputSchema,
  inventoryItemInputSchema,
  type BodegaEntryInput,
  type InventoryItemInput,
} from "@/lib/validators/inventory";
import {
  FRAGRANCE_INTENSITIES,
  FRAGRANCE_OCCASIONS,
  INVENTORY_CATEGORIES,
  OLFACTORY_FAMILIES,
  PRODUCT_GENDERS,
  type BodegaMovement,
  type BodegaMovementType,
  type FragranceIntensity,
  type FragranceOccasion,
  type InventoryCategory,
  type InventoryCost,
  type InventoryItem,
  type OlfactoryFamily,
  type ProductGender,
  type ResolvedExcelImportBatch,
  type UnitType,
} from "@/types/inventory";

function toIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

function asEnumOrNull<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function mapInventoryItemDoc(
  id: string,
  data: Record<string, unknown>,
): InventoryItem {
  const category =
    asEnumOrNull<InventoryCategory>(data.category, INVENTORY_CATEGORIES) ??
    "ENVASE";
  const unitType: UnitType =
    data.unitType === "GRAM" || data.unitType === "UNIT"
      ? data.unitType
      : category === "ESENCIA"
        ? "GRAM"
        : "UNIT";

  return {
    id,
    ref: typeof data.ref === "string" ? data.ref : "",
    refNormalized:
      typeof data.refNormalized === "string"
        ? data.refNormalized
        : typeof data.ref === "string"
          ? data.ref.trim().toUpperCase()
          : "",
    nombreIber: typeof data.nombreIber === "string" ? data.nombreIber : "",
    nombreReal: typeof data.nombreReal === "string" ? data.nombreReal : "",
    brand: typeof data.brand === "string" ? data.brand : "",
    category,
    subCategory:
      typeof data.subCategory === "string" && data.subCategory.trim().length > 0
        ? data.subCategory
        : null,
    unitType,
    stockBodega:
      typeof data.stockBodega === "number" && Number.isFinite(data.stockBodega)
        ? data.stockBodega
        : 0,
    minStockBodega:
      typeof data.minStockBodega === "number" &&
      Number.isFinite(data.minStockBodega)
        ? data.minStockBodega
        : 0,
    gender: asEnumOrNull<ProductGender>(data.gender, PRODUCT_GENDERS),
    capacityMl:
      typeof data.capacityMl === "number" && Number.isFinite(data.capacityMl)
        ? data.capacityMl
        : null,
    olfactoryFamily: asEnumOrNull<OlfactoryFamily>(
      data.olfactoryFamily,
      OLFACTORY_FAMILIES,
    ),
    aromaDescription:
      typeof data.aromaDescription === "string" ? data.aromaDescription : "",
    topNotes: typeof data.topNotes === "string" ? data.topNotes : "",
    heartNotes: typeof data.heartNotes === "string" ? data.heartNotes : "",
    baseNotes: typeof data.baseNotes === "string" ? data.baseNotes : "",
    intensity: asEnumOrNull<FragranceIntensity>(
      data.intensity,
      FRAGRANCE_INTENSITIES,
    ),
    occasion: asEnumOrNull<FragranceOccasion>(
      data.occasion,
      FRAGRANCE_OCCASIONS,
    ),
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
    isPublished: data.isPublished === true,
    active: data.active !== false,
    updatedAt: toIsoDate(data.updatedAt),
  };
}

function mapInventoryCostDoc(
  itemId: string,
  data: Record<string, unknown>,
): InventoryCost {
  return {
    itemId,
    ref: typeof data.ref === "string" ? data.ref : "",
    precio1Usd:
      typeof data.precio1Usd === "number" && Number.isFinite(data.precio1Usd)
        ? data.precio1Usd
        : 0,
    unitType: data.unitType === "GRAM" ? "GRAM" : "UNIT",
    currency: "USD",
    updatedAt: toIsoDate(data.updatedAt),
    updatedByUid:
      typeof data.updatedByUid === "string" ? data.updatedByUid : "",
  };
}

function mapBodegaMovementDoc(
  id: string,
  data: Record<string, unknown>,
): BodegaMovement {
  const validTypes: readonly BodegaMovementType[] = [
    "ENTRY",
    "DISPATCH",
    "ANULACION_IN",
    "RETURN_IN",
    "ADJUST",
  ];
  const type =
    asEnumOrNull<BodegaMovementType>(data.type, validTypes) ?? "ENTRY";

  return {
    id,
    itemId: typeof data.itemId === "string" ? data.itemId : "",
    ref: typeof data.ref === "string" ? data.ref : "",
    type,
    deltaQty:
      typeof data.deltaQty === "number" && Number.isFinite(data.deltaQty)
        ? data.deltaQty
        : 0,
    unitType: data.unitType === "GRAM" ? "GRAM" : "UNIT",
    invoiceId: typeof data.invoiceId === "string" ? data.invoiceId : null,
    reason: typeof data.reason === "string" ? data.reason : "",
    createdByUid:
      typeof data.createdByUid === "string" ? data.createdByUid : "",
    createdAt: toIsoDate(data.createdAt),
  };
}

/**
 * Carga el inventario maestro completo de Bodega + costos internos segregados.
 * SOLO accesible por `admin` (enforced por `firestore.rules` en `inventory_costs`).
 */
export async function listAdminInventory(): Promise<AdminInventoryRecord[]> {
  const db = getFirestoreDb();
  const [itemsSnap, costsSnap] = await Promise.all([
    getDocs(collection(db, "inventory_items")),
    getDocs(collection(db, "inventory_costs")),
  ]);

  const costByItemId = new Map<string, InventoryCost>();
  for (const costDoc of costsSnap.docs) {
    costByItemId.set(
      costDoc.id,
      mapInventoryCostDoc(
        costDoc.id,
        costDoc.data() as Record<string, unknown>,
      ),
    );
  }

  const records: AdminInventoryRecord[] = itemsSnap.docs.map((itemDoc) => {
    const item = mapInventoryItemDoc(
      itemDoc.id,
      itemDoc.data() as Record<string, unknown>,
    );
    return {
      item,
      cost: costByItemId.get(item.id) ?? null,
    };
  });

  return records.sort((a, b) =>
    getInventoryDisplayName(a.item).localeCompare(
      getInventoryDisplayName(b.item),
      "es",
    ),
  );
}

/**
 * Carga únicamente el maestro operativo `inventory_items` SIN acceder a `inventory_costs`.
 * Accesible por `branch_manager` y `admin` cumpliendo estrictamente `RN-01` (cero dinero).
 */
export async function listOperationalInventoryItems(): Promise<InventoryItem[]> {
  const db = getFirestoreDb();
  const itemsSnap = await getDocs(collection(db, "inventory_items"));

  return itemsSnap.docs
    .map((itemDoc) =>
      mapInventoryItemDoc(itemDoc.id, itemDoc.data() as Record<string, unknown>),
    )
    .sort((a, b) =>
      getInventoryDisplayName(a).localeCompare(getInventoryDisplayName(b), "es"),
    );
}

export interface SaveInventoryProductParams {
  existingItemId?: string | null;
  itemInput: InventoryItemInput;
  precio1Usd: number;
  actorUid: string;
}

/**
 * Crea o actualiza un producto individual de cualquiera de las 4 líneas
 * manteniendo segregación física estricta (`inventory_items` sin dinero +
 * `inventory_costs` exclusivo Admin).
 */
export async function saveInventoryProduct({
  existingItemId,
  itemInput,
  precio1Usd,
  actorUid,
}: SaveInventoryProductParams): Promise<AdminInventoryRecord> {
  const parsedItem = inventoryItemInputSchema.safeParse(itemInput);
  if (!parsedItem.success) {
    throw new Error(
      parsedItem.error.issues[0]?.message ?? "Datos del producto inválidos.",
    );
  }

  const parsedCost = inventoryCostInputSchema.safeParse({
    ref: parsedItem.data.ref,
    precio1Usd,
    unitType: parsedItem.data.unitType,
    currency: "USD",
  });
  if (!parsedCost.success) {
    throw new Error(
      parsedCost.error.issues[0]?.message ?? "El valor de PRECIO 1 es inválido.",
    );
  }

  const db = getFirestoreDb();

  // Verifica unicidad lógica por refNormalized
  const duplicateQuery = await getDocs(
    query(
      collection(db, "inventory_items"),
      where("refNormalized", "==", parsedItem.data.refNormalized),
    ),
  );
  const refConflict = duplicateQuery.docs.find(
    (docSnap) => docSnap.id !== existingItemId,
  );
  if (refConflict) {
    throw new Error(
      `Ya existe un producto registrado con el código REF ${parsedItem.data.ref}.`,
    );
  }

  const docId = existingItemId ?? toInventoryDocId(parsedItem.data.ref);
  const itemRef = doc(db, "inventory_items", docId);
  const costRef = doc(db, "inventory_costs", docId);

  const finalStockBodega = await runTransaction(db, async (tx) => {
    const existingSnap = await tx.get(itemRef);

    if (!existingItemId && existingSnap.exists()) {
      throw new Error(
        `Ya existe un producto registrado con el código REF ${parsedItem.data.ref}.`,
      );
    }

    const existingData = existingSnap.exists()
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    // En edición preservamos el stockBodega actual (todo cambio de stock pasa por movimientos auditados)
    const stockBodega = existingItemId
      ? typeof existingData?.stockBodega === "number"
        ? existingData.stockBodega
        : 0
      : parsedItem.data.stockBodega;

    const imageUrl = existingItemId
      ? typeof existingData?.imageUrl === "string"
        ? existingData.imageUrl
        : parsedItem.data.imageUrl
      : parsedItem.data.imageUrl;

    const isPublished = existingItemId
      ? existingData?.isPublished === true
      : parsedItem.data.isPublished;

    // Payload operativo estricto — CERO campos financieros (RN-01)
    tx.set(itemRef, {
      ref: parsedItem.data.ref,
      refNormalized: parsedItem.data.refNormalized,
      nombreIber: parsedItem.data.nombreIber,
      nombreReal: parsedItem.data.nombreReal,
      brand: parsedItem.data.brand,
      category: parsedItem.data.category,
      subCategory: parsedItem.data.subCategory,
      unitType: parsedItem.data.unitType,
      stockBodega,
      minStockBodega: parsedItem.data.minStockBodega,
      gender: parsedItem.data.gender,
      capacityMl: parsedItem.data.capacityMl,
      olfactoryFamily: parsedItem.data.olfactoryFamily,
      aromaDescription: parsedItem.data.aromaDescription,
      topNotes: parsedItem.data.topNotes,
      heartNotes: parsedItem.data.heartNotes,
      baseNotes: parsedItem.data.baseNotes,
      intensity: parsedItem.data.intensity,
      occasion: parsedItem.data.occasion,
      imageUrl,
      isPublished,
      active: parsedItem.data.active,
      updatedAt: serverTimestamp(),
    });

    // Payload financiero segregado (Solo Admin)
    tx.set(costRef, {
      ref: parsedCost.data.ref,
      precio1Usd: parsedCost.data.precio1Usd,
      unitType: parsedCost.data.unitType,
      currency: "USD",
      updatedAt: serverTimestamp(),
      updatedByUid: actorUid,
    });

    if (!existingItemId && stockBodega > 0) {
      const movRef = doc(collection(db, "bodega_movements"));
      tx.set(movRef, {
        itemId: docId,
        ref: parsedItem.data.ref,
        type: "ENTRY",
        deltaQty: stockBodega,
        unitType: parsedItem.data.unitType,
        invoiceId: null,
        reason: "Stock inicial al crear producto",
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      });
    }

    return stockBodega;
  });

  const nowIso = new Date().toISOString();
  return {
    item: {
      id: docId,
      ...parsedItem.data,
      stockBodega: finalStockBodega,
      updatedAt: nowIso,
    },
    cost: {
      itemId: docId,
      ref: parsedCost.data.ref,
      precio1Usd: parsedCost.data.precio1Usd,
      unitType: parsedCost.data.unitType,
      currency: "USD",
      updatedAt: nowIso,
      updatedByUid: actorUid,
    },
  };
}

export async function toggleInventoryItemActive(
  itemId: string,
  active: boolean,
): Promise<void> {
  const db = getFirestoreDb();
  await updateDoc(doc(db, "inventory_items", itemId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Registra una entrada atómica de mercancía a Bodega (HU-2.2):
 * incrementa `inventory_items.stockBodega` (en gramos enteros o unidades enteras)
 * y crea un registro append-only en `bodega_movements`.
 */
export async function recordBodegaEntry(
  rawInput: BodegaEntryInput,
  actorUid: string,
): Promise<{ newStockBodega: number; deltaQty: number }> {
  const parsed = bodegaEntryInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos de entrada a Bodega inválidos.",
    );
  }

  const db = getFirestoreDb();
  const itemRef = doc(db, "inventory_items", parsed.data.itemId);

  return runTransaction(db, async (tx) => {
    const itemSnap = await tx.get(itemRef);
    if (!itemSnap.exists()) {
      throw new Error("El producto seleccionado no existe en Bodega.");
    }

    const data = itemSnap.data() as Record<string, unknown>;
    const currentUnitType: UnitType =
      data.unitType === "GRAM" ? "GRAM" : "UNIT";
    if (currentUnitType !== parsed.data.unitType) {
      throw new Error(
        "La unidad del movimiento no coincide con la unidad interna del producto.",
      );
    }

    const currentStock =
      typeof data.stockBodega === "number" && Number.isFinite(data.stockBodega)
        ? data.stockBodega
        : 0;
    const newStockBodega = currentStock + parsed.data.quantityInStorageUnit;

    tx.update(itemRef, {
      stockBodega: newStockBodega,
      updatedAt: serverTimestamp(),
    });

    const movRef = doc(collection(db, "bodega_movements"));
    tx.set(movRef, {
      itemId: parsed.data.itemId,
      ref: typeof data.ref === "string" ? data.ref : "",
      type: "ENTRY",
      deltaQty: parsed.data.quantityInStorageUnit,
      unitType: currentUnitType,
      invoiceId: null,
      reason: parsed.data.reason,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });

    return {
      newStockBodega,
      deltaQty: parsed.data.quantityInStorageUnit,
    };
  });
}

export async function listBodegaMovements(
  itemId: string,
  maxRecords: number = 15,
): Promise<BodegaMovement[]> {
  const db = getFirestoreDb();
  const snap = await getDocs(
    query(
      collection(db, "bodega_movements"),
      where("itemId", "==", itemId),
      orderBy("createdAt", "desc"),
      limit(maxRecords),
    ),
  );

  return snap.docs.map((docSnap) =>
    mapBodegaMovementDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
  );
}

export interface ExcelCommitProgress {
  committedEntries: number;
  totalEntries: number;
  completedBatches: number;
  totalBatches: number;
}

export interface ExcelCommitResult {
  totalCommitted: number;
  createsCount: number;
  updatesCount: number;
  batchesExecuted: number;
}

/**
 * Persiste un lote resuelto de importación Excel en Firestore utilizando `writeBatch`
 * de <= 450 operaciones (docs/02_ARCHITECTURE.md §4), segregando estrictamente
 * `inventory_items` (sin precios) e `inventory_costs` (solo Admin).
 */
export async function commitExcelImport(params: {
  batch: ResolvedExcelImportBatch;
  actorUid: string;
  onProgress?: (progress: ExcelCommitProgress) => void;
}): Promise<ExcelCommitResult> {
  const { batch, actorUid, onProgress } = params;

  if (!batch.isReady || batch.entries.length === 0) {
    throw new Error(
      "El lote de importación no está listo: resuelve primero los duplicados o errores.",
    );
  }

  const db = getFirestoreDb();
  const chunks = chunkImportEntriesByMaxOps(batch.entries);
  let committedEntries = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk) continue;

    const wb = writeBatch(db);

    for (const entry of chunk) {
      const itemRef = doc(db, "inventory_items", entry.docId);
      const costRef = doc(db, "inventory_costs", entry.docId);

      if (entry.action === "CREATE") {
        wb.set(itemRef, {
          ref: entry.itemPayload.ref,
          refNormalized: entry.itemPayload.refNormalized,
          nombreIber: entry.itemPayload.nombreIber,
          nombreReal: entry.itemPayload.nombreReal,
          brand: entry.itemPayload.brand,
          category: entry.itemPayload.category,
          subCategory: entry.itemPayload.subCategory,
          unitType: entry.itemPayload.unitType,
          stockBodega: entry.itemPayload.stockBodega,
          minStockBodega: entry.itemPayload.minStockBodega,
          gender: entry.itemPayload.gender,
          capacityMl: entry.itemPayload.capacityMl,
          olfactoryFamily: entry.itemPayload.olfactoryFamily,
          aromaDescription: entry.itemPayload.aromaDescription,
          topNotes: entry.itemPayload.topNotes,
          heartNotes: entry.itemPayload.heartNotes,
          baseNotes: entry.itemPayload.baseNotes,
          intensity: entry.itemPayload.intensity,
          occasion: entry.itemPayload.occasion,
          imageUrl: entry.itemPayload.imageUrl,
          isPublished: entry.itemPayload.isPublished,
          active: entry.itemPayload.active,
          updatedAt: serverTimestamp(),
        });

        if (entry.hasExplicitStock && entry.itemPayload.stockBodega > 0) {
          const movRef = doc(collection(db, "bodega_movements"));
          wb.set(movRef, {
            itemId: entry.docId,
            ref: entry.itemPayload.ref,
            type: "ENTRY",
            deltaQty: entry.itemPayload.stockBodega,
            unitType: entry.itemPayload.unitType,
            invoiceId: null,
            reason: "Importación masiva Excel",
            createdByUid: actorUid,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        // En UPDATE preservamos stockBodega (salvo si el Excel trajo stock explícito)
        // y preservamos campos multimedia/olfativos ya curados cuando vienen vacíos en el Excel base.
        const updatePayload: Record<string, unknown> = {
          ref: entry.itemPayload.ref,
          refNormalized: entry.itemPayload.refNormalized,
          nombreIber: entry.itemPayload.nombreIber,
          nombreReal: entry.itemPayload.nombreReal,
          category: entry.itemPayload.category,
          subCategory: entry.itemPayload.subCategory,
          unitType: entry.itemPayload.unitType,
          updatedAt: serverTimestamp(),
        };

        if (entry.itemPayload.brand.length > 0) {
          updatePayload.brand = entry.itemPayload.brand;
        }
        if (entry.itemPayload.gender !== null) {
          updatePayload.gender = entry.itemPayload.gender;
        }
        if (entry.itemPayload.capacityMl !== null) {
          updatePayload.capacityMl = entry.itemPayload.capacityMl;
        }
        if (entry.itemPayload.olfactoryFamily !== null) {
          updatePayload.olfactoryFamily = entry.itemPayload.olfactoryFamily;
        }
        if (entry.itemPayload.aromaDescription.length > 0) {
          updatePayload.aromaDescription = entry.itemPayload.aromaDescription;
        }
        if (entry.itemPayload.topNotes.length > 0) {
          updatePayload.topNotes = entry.itemPayload.topNotes;
        }
        if (entry.itemPayload.heartNotes.length > 0) {
          updatePayload.heartNotes = entry.itemPayload.heartNotes;
        }
        if (entry.itemPayload.baseNotes.length > 0) {
          updatePayload.baseNotes = entry.itemPayload.baseNotes;
        }
        if (entry.itemPayload.intensity !== null) {
          updatePayload.intensity = entry.itemPayload.intensity;
        }
        if (entry.itemPayload.occasion !== null) {
          updatePayload.occasion = entry.itemPayload.occasion;
        }
        if (entry.hasExplicitStock) {
          updatePayload.stockBodega = entry.itemPayload.stockBodega;
        }
        if (entry.itemPayload.minStockBodega > 0) {
          updatePayload.minStockBodega = entry.itemPayload.minStockBodega;
        }
        if (entry.itemPayload.isPublished) {
          updatePayload.isPublished = true;
        }

        wb.set(itemRef, updatePayload, { merge: true });
      }

      // Costo interno segregado (Solo Admin)
      wb.set(costRef, {
        ref: entry.costPayload.ref,
        precio1Usd: entry.costPayload.precio1Usd,
        unitType: entry.costPayload.unitType,
        currency: "USD",
        updatedAt: serverTimestamp(),
        updatedByUid: actorUid,
      });

      // Proyección pública opcional (cero dinero interno ni stockBodega)
      if (
        entry.catalogFields.isPublished ||
        entry.catalogFields.publicPriceUsd !== null
      ) {
        const catalogRef = doc(db, "catalog_public", entry.docId);
        wb.set(
          catalogRef,
          {
            ref: entry.itemPayload.ref,
            displayName: entry.catalogFields.displayName,
            brand: entry.catalogFields.brand,
            category: entry.itemPayload.category,
            gender: entry.itemPayload.gender,
            capacityMl: entry.itemPayload.capacityMl,
            olfactoryFamily: entry.itemPayload.olfactoryFamily,
            aromaDescription: entry.itemPayload.aromaDescription,
            topNotes: entry.itemPayload.topNotes,
            heartNotes: entry.itemPayload.heartNotes,
            baseNotes: entry.itemPayload.baseNotes,
            intensity: entry.itemPayload.intensity,
            occasion: entry.itemPayload.occasion,
            publicPriceUsd: entry.catalogFields.publicPriceUsd,
            showPublicPrice: entry.catalogFields.showPublicPrice,
            isPublished: entry.catalogFields.isPublished,
            sortOrder: 0,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      }
    }

    await wb.commit();
    committedEntries += chunk.length;

    onProgress?.({
      committedEntries,
      totalEntries: batch.entries.length,
      completedBatches: i + 1,
      totalBatches: chunks.length,
    });
  }

  return {
    totalCommitted: committedEntries,
    createsCount: batch.createsCount,
    updatesCount: batch.updatesCount,
    batchesExecuted: chunks.length,
  };
}
