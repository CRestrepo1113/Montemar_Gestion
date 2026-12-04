import { describe, expect, it } from "vitest";
import {
  chunkImportEntriesByMaxOps,
  countInventoryByCategory,
  estimateFirestoreOpsForImportEntry,
  filterAdminInventory,
  FIRESTORE_SAFE_BATCH_MAX_OPS,
  formatUnitCostUsd,
  getInventoryDisplayName,
  listEnvaseSubCategories,
  parseInventoryStatusFilterParam,
  parseInventoryStockFilterParam,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import type { ResolvedExcelImportEntry } from "@/types/inventory";

function makeRecord(
  overrides: Partial<AdminInventoryRecord["item"]> & {
    id: string;
    ref: string;
    precio1Usd?: number;
  },
): AdminInventoryRecord {
  const category = overrides.category ?? "ESENCIA";
  const unitType = overrides.unitType ?? (category === "ESENCIA" ? "GRAM" : "UNIT");
  return {
    item: {
      id: overrides.id,
      ref: overrides.ref,
      refNormalized: overrides.ref.trim().toUpperCase(),
      nombreIber: overrides.nombreIber ?? "IBER",
      nombreReal: overrides.nombreReal ?? "AROMA",
      brand: overrides.brand ?? "",
      category,
      subCategory: overrides.subCategory ?? null,
      unitType,
      stockBodega: overrides.stockBodega ?? 0,
      minStockBodega: overrides.minStockBodega ?? 0,
      gender: overrides.gender ?? null,
      capacityMl: overrides.capacityMl ?? null,
      olfactoryFamily: overrides.olfactoryFamily ?? null,
      aromaDescription: overrides.aromaDescription ?? "",
      topNotes: overrides.topNotes ?? "",
      heartNotes: overrides.heartNotes ?? "",
      baseNotes: overrides.baseNotes ?? "",
      intensity: overrides.intensity ?? null,
      occasion: overrides.occasion ?? null,
      imageUrl: overrides.imageUrl ?? "",
      isPublished: overrides.isPublished ?? false,
      active: overrides.active ?? true,
      updatedAt: null,
    },
    cost:
      overrides.precio1Usd !== undefined
        ? {
            itemId: overrides.id,
            ref: overrides.ref,
            precio1Usd: overrides.precio1Usd,
            unitType,
            currency: "USD",
            updatedAt: null,
            updatedByUid: "admin-1",
          }
        : null,
  };
}

describe("Helpers de módulo Admin de Inventario Bodega (T2.3)", () => {
  const sampleRecords: AdminInventoryRecord[] = [
    makeRecord({
      id: "ref-2006666",
      ref: "2006666",
      nombreIber: "ADRIANA",
      nombreReal: "212 CH",
      category: "ESENCIA",
      stockBodega: 2500,
      precio1Usd: 34.5,
      active: true,
    }),
    makeRecord({
      id: "ref-LZ-698-100ML",
      ref: "LZ-698-100ML",
      nombreIber: "BOTELLAS",
      nombreReal: "",
      category: "ENVASE",
      subCategory: "BOTELLAS",
      capacityMl: 100,
      stockBodega: 120,
      precio1Usd: 1.398,
      active: true,
    }),
    makeRecord({
      id: "ref-TIRA",
      ref: "TIRA",
      nombreIber: "TIRA OLFATIVA",
      nombreReal: "",
      category: "ENVASE",
      subCategory: "TIRA OLFATIVA",
      stockBodega: 0,
      precio1Usd: 0.0027,
      active: true,
    }),
    makeRecord({
      id: "ref-ORIG-1",
      ref: "ORIG-1",
      nombreIber: "",
      nombreReal: "Khamrah Árabe",
      brand: "Lattafa",
      category: "ORIGINAL",
      stockBodega: 10,
      precio1Usd: 32,
      active: false,
    }),
  ];

  it("formatea costos unitarios preservando precisión sub-centavo y 2 decimales estándar", () => {
    expect(formatUnitCostUsd(34.5, "GRAM")).toBe("$34.50 / kg");
    expect(formatUnitCostUsd(0.64, "UNIT")).toBe("$0.64 / Und");
    expect(formatUnitCostUsd(0.0027, "UNIT")).toBe("$0.0027 / Und");
    expect(formatUnitCostUsd(1.398, "UNIT")).toBe("$1.398 / Und");
    expect(formatUnitCostUsd(null, "UNIT")).toBe("—");
  });

  it("calcula conteos por línea, subcategorías de envase y nombre de despliegue", () => {
    expect(countInventoryByCategory(sampleRecords)).toEqual({
      ALL: 4,
      ESENCIA: 1,
      ENVASE: 2,
      ORIGINAL: 1,
      REPLICA: 0,
    });

    expect(listEnvaseSubCategories(sampleRecords)).toEqual([
      "BOTELLAS",
      "TIRA OLFATIVA",
    ]);

    expect(getInventoryDisplayName(sampleRecords[0]!.item)).toBe("212 CH");
    expect(getInventoryDisplayName(sampleRecords[1]!.item)).toBe(
      "BOTELLAS LZ-698-100ML",
    );
  });

  it("filtra por búsqueda sin tildes, categoría, subcategoría, estado y stock", () => {
    // Búsqueda insensible a tildes ("arabe" encuentra "Khamrah Árabe")
    const byAccentlessSearch = filterAdminInventory(sampleRecords, {
      search: "arabe",
      category: "ALL",
      subCategory: "ALL",
      status: "ALL",
      stock: "ALL",
    });
    expect(byAccentlessSearch.map((r) => r.item.ref)).toEqual(["ORIG-1"]);

    // Filtro por subcategoría de envases + sin stock
    const envaseOutOfStock = filterAdminInventory(sampleRecords, {
      search: "",
      category: "ENVASE",
      subCategory: "TIRA OLFATIVA",
      status: "ACTIVE",
      stock: "OUT_OF_STOCK",
    });
    expect(envaseOutOfStock.map((r) => r.item.ref)).toEqual(["TIRA"]);

    // Solo activos con existencias
    const activeInStock = filterAdminInventory(sampleRecords, {
      search: "",
      category: "ALL",
      subCategory: "ALL",
      status: "ACTIVE",
      stock: "IN_STOCK",
    });
    expect(activeInStock.map((r) => r.item.ref)).toEqual([
      "2006666",
      "LZ-698-100ML",
    ]);
  });

  it("filtra por alertas de stock bajo (ALERTS, LOW_STOCK, OUT_OF_STOCK) respetando umbral y borde exacto (T5.1)", () => {
    const alertRecords: AdminInventoryRecord[] = [
      makeRecord({
        id: "r-ok",
        ref: "ES-OK",
        category: "ESENCIA",
        stockBodega: 1500,
        minStockBodega: 500,
        active: true,
      }),
      makeRecord({
        id: "r-exact",
        ref: "ES-EXACT",
        category: "ESENCIA",
        stockBodega: 500,
        minStockBodega: 500, // borde exacto -> STOCK_BAJO
        active: true,
      }),
      makeRecord({
        id: "r-disabled",
        ref: "ENV-NO-MIN",
        category: "ENVASE",
        stockBodega: 2,
        minStockBodega: 0, // umbral 0 desactivado -> NORMAL
        active: true,
      }),
      makeRecord({
        id: "r-zero",
        ref: "ORIG-ZERO",
        category: "ORIGINAL",
        stockBodega: 0,
        minStockBodega: 5, // SIN_STOCK
        active: true,
      }),
      makeRecord({
        id: "r-inactive-zero",
        ref: "REP-INACT",
        category: "REPLICA",
        stockBodega: 0,
        minStockBodega: 0,
        active: false,
      }),
    ];

    // Solo alertas activas (igual al filtro rápido de /admin/inventario)
    const activeAlerts = filterAdminInventory(alertRecords, {
      search: "",
      category: "ALL",
      subCategory: "ALL",
      status: "ACTIVE",
      stock: "ALERTS",
    });
    expect(activeAlerts.map((r) => r.item.ref)).toEqual([
      "ES-EXACT",
      "ORIG-ZERO",
    ]);

    // Solo stock bajo (> 0 y <= minStockBodega)
    const onlyLow = filterAdminInventory(alertRecords, {
      search: "",
      category: "ALL",
      subCategory: "ALL",
      status: "ALL",
      stock: "LOW_STOCK",
    });
    expect(onlyLow.map((r) => r.item.ref)).toEqual(["ES-EXACT"]);

    // Solo sin stock
    const onlyOut = filterAdminInventory(alertRecords, {
      search: "",
      category: "ALL",
      subCategory: "ALL",
      status: "ACTIVE",
      stock: "OUT_OF_STOCK",
    });
    expect(onlyOut.map((r) => r.item.ref)).toEqual(["ORIG-ZERO"]);

    // Parseo seguro de query params URL
    expect(parseInventoryStockFilterParam("ALERTS")).toBe("ALERTS");
    expect(parseInventoryStockFilterParam("LOW_STOCK")).toBe("LOW_STOCK");
    expect(parseInventoryStockFilterParam("INVALID")).toBe("ALL");
    expect(parseInventoryStatusFilterParam("ACTIVE")).toBe("ACTIVE");
    expect(parseInventoryStatusFilterParam(null)).toBe("ALL");
  });

  it("particiona 663 entradas en lotes seguros <= 450 operaciones Firestore cada uno", () => {
    const entries: ResolvedExcelImportEntry[] = Array.from(
      { length: 663 },
      (_, idx) => ({
        docId: `ref-ITEM-${idx}`,
        rowNumber: idx + 3,
        ref: `ITEM-${idx}`,
        refKey: `ITEM-${idx}`,
        action: "CREATE",
        hasExplicitStock: idx % 10 === 0,
        itemPayload: {
          ref: `ITEM-${idx}`,
          refNormalized: `ITEM-${idx}`,
          nombreIber: "BOTELLAS",
          nombreReal: "",
          brand: "",
          category: "ENVASE",
          subCategory: "BOTELLAS",
          unitType: "UNIT",
          stockBodega: idx % 10 === 0 ? 50 : 0,
          minStockBodega: 0,
          gender: null,
          capacityMl: 100,
          olfactoryFamily: null,
          aromaDescription: "",
          topNotes: "",
          heartNotes: "",
          baseNotes: "",
          intensity: null,
          occasion: null,
          imageUrl: "",
          isPublished: idx % 5 === 0,
          active: true,
        },
        costPayload: {
          ref: `ITEM-${idx}`,
          precio1Usd: 1.25,
          unitType: "UNIT",
          currency: "USD",
        },
        catalogFields: {
          displayName: `BOTELLAS ITEM-${idx}`,
          brand: "",
          publicPriceUsd: idx % 5 === 0 ? 3.5 : null,
          showPublicPrice: false,
          isPublished: idx % 5 === 0,
        },
      }),
    );

    const chunks = chunkImportEntriesByMaxOps(entries);
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    let totalEntries = 0;
    for (const chunk of chunks) {
      const opsInChunk = chunk.reduce(
        (sum, entry) => sum + estimateFirestoreOpsForImportEntry(entry),
        0,
      );
      expect(opsInChunk).toBeLessThanOrEqual(FIRESTORE_SAFE_BATCH_MAX_OPS);
      totalEntries += chunk.length;
    }

    expect(totalEntries).toBe(663);
  });
});
