import { describe, expect, it } from "vitest";
import {
  convertPdvInputUnitValue,
  countBranchStockByCategory,
  countShipmentsByStatus,
  evaluateBranchAdjustmentPreview,
  filterBranchStock,
  filterPdvShipments,
  formatBranchMovementDelta,
  searchOperationalItemsForInitialCount,
} from "@/lib/pdv/pdv-helpers";
import type { InventoryItem } from "@/types/inventory";
import type { BranchShipment, BranchStockItem } from "@/types/invoice";

describe("T3.3 — Helpers operativos del panel PDV (cero campos monetarios — RN-01 / RN-03)", () => {
  it("cuenta y filtra envíos por estado ordenando los más recientes primero", () => {
    const shipments: BranchShipment[] = [
      {
        id: "s1",
        consecutivo: "FAC-0001",
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: [],
        sentAt: "2026-12-01T10:00:00Z",
        receivedAt: null,
        receivedByUid: null,
        receivedNotes: null,
        cancelledAt: null,
        cancelReason: null,
      },
      {
        id: "s2",
        consecutivo: "FAC-0002",
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: [],
        sentAt: "2026-12-03T10:00:00Z",
        receivedAt: null,
        receivedByUid: null,
        receivedNotes: null,
        cancelledAt: null,
        cancelReason: null,
      },
      {
        id: "s3",
        consecutivo: "FAC-0003",
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "RECIBIDA",
        items: [],
        sentAt: "2026-12-02T10:00:00Z",
        receivedAt: "2026-12-02T14:00:00Z",
        receivedByUid: "manager-a",
        receivedNotes: "Completo",
        cancelledAt: null,
        cancelReason: null,
      },
    ];

    expect(countShipmentsByStatus(shipments)).toEqual({
      ENVIADA: 2,
      RECIBIDA: 1,
      ANULADA: 0,
    });

    const pending = filterPdvShipments(shipments, "ENVIADA");
    expect(pending.map((s) => s.consecutivo)).toEqual(["FAC-0002", "FAC-0001"]);
  });

  it("evalúa en vivo salidas rápidas (OUTFLOW) bloqueando sobregiros y convirtiendo g/kg", () => {
    // Salida válida de 0.1 kg (100 g) sobre 250 g disponibles → quedan 150 g
    const valid = evaluateBranchAdjustmentPreview({
      mode: "OUTFLOW",
      currentQty: 250,
      inputQtyStr: "0.1",
      inputUnit: "kg",
      unitType: "GRAM",
    });
    expect(valid).toEqual({
      isValid: true,
      error: null,
      storageQty: 100,
      resultingQty: 150,
      deltaQty: -100,
      exceedsStock: false,
    });

    // Salida excediendo stock disponible bloqueada (RN-03)
    const overflow = evaluateBranchAdjustmentPreview({
      mode: "OUTFLOW",
      currentQty: 250,
      inputQtyStr: "300",
      inputUnit: "g",
      unitType: "GRAM",
    });
    expect(overflow.isValid).toBe(false);
    expect(overflow.exceedsStock).toBe(true);
    expect(overflow.resultingQty).toBeNull();

    // Salida en 0 rechazada
    const zeroOutflow = evaluateBranchAdjustmentPreview({
      mode: "OUTFLOW",
      currentQty: 10,
      inputQtyStr: "0",
      inputUnit: "Und",
      unitType: "UNIT",
    });
    expect(zeroOutflow.isValid).toBe(false);

    // Conmutación g ↔ kg exacta
    expect(convertPdvInputUnitValue("250", "g", "kg")).toBe("0.25");
    expect(convertPdvInputUnitValue("0.25", "kg", "g")).toBe("250");
  });

  it("evalúa conteos físicos (COUNT_ADJUST) hacia arriba, abajo y exactamente a 0", () => {
    const down = evaluateBranchAdjustmentPreview({
      mode: "COUNT_ADJUST",
      currentQty: 250,
      inputQtyStr: "120",
      inputUnit: "g",
      unitType: "GRAM",
    });
    expect(down.isValid).toBe(true);
    expect(down.resultingQty).toBe(120);
    expect(down.deltaQty).toBe(-130);

    const zero = evaluateBranchAdjustmentPreview({
      mode: "COUNT_ADJUST",
      currentQty: 120,
      inputQtyStr: "0",
      inputUnit: "g",
      unitType: "GRAM",
    });
    expect(zero.isValid).toBe(true);
    expect(zero.resultingQty).toBe(0);
    expect(zero.deltaQty).toBe(-120);

    const up = evaluateBranchAdjustmentPreview({
      mode: "COUNT_ADJUST",
      currentQty: 10,
      inputQtyStr: "15",
      inputUnit: "Und",
      unitType: "UNIT",
    });
    expect(up.isValid).toBe(true);
    expect(up.resultingQty).toBe(15);
    expect(up.deltaQty).toBe(5);
  });

  it("filtra inventario del PDV, formatea deltas sin símbolos monetarios y busca ítems para conteo inicial", () => {
    const stock: BranchStockItem[] = [
      {
        itemId: "i1",
        ref: "LZ-100",
        name: "Ámbar Real",
        category: "ESENCIA",
        unitType: "GRAM",
        quantity: 250,
        minStock: 100,
        updatedAt: null,
      },
      {
        itemId: "i2",
        ref: "BOT-100",
        name: "Botella 100 ml",
        category: "ENVASE",
        unitType: "UNIT",
        quantity: 0,
        minStock: 5,
        updatedAt: null,
      },
    ];

    expect(countBranchStockByCategory(stock)).toEqual({
      ALL: 2,
      ESENCIA: 1,
      ENVASE: 1,
      ORIGINAL: 0,
      REPLICA: 0,
    });

    expect(
      filterBranchStock(stock, {
        category: "ALL",
        search: "ambar",
        onlyInStock: true,
      }).map((s) => s.itemId),
    ).toEqual(["i1"]);

    // Formateo de deltas sin ningún símbolo monetario
    const deltas = [
      formatBranchMovementDelta(250, "GRAM"),
      formatBranchMovementDelta(-1500, "GRAM"),
      formatBranchMovementDelta(-3, "UNIT"),
      formatBranchMovementDelta(0, "GRAM"),
    ];
    expect(deltas).toEqual(["+250 g", "-1.5 kg", "-3 Und", "0 g"]);
    expect(deltas.every((d) => !d.includes("$") && !d.includes("USD"))).toBe(
      true,
    );

    // Búsqueda para conteo inicial excluye ítems ya presentes o inactivos
    const masterItems: InventoryItem[] = [
      {
        id: "i1",
        ref: "LZ-100",
        refNormalized: "LZ-100",
        nombreIber: "",
        nombreReal: "Ámbar Real",
        brand: "",
        category: "ESENCIA",
        subCategory: null,
        unitType: "GRAM",
        stockBodega: 1000,
        minStockBodega: 0,
        gender: null,
        capacityMl: null,
        olfactoryFamily: null,
        aromaDescription: "",
        topNotes: "",
        heartNotes: "",
        baseNotes: "",
        intensity: null,
        occasion: null,
        imageUrl: "",
        isPublished: false,
        active: true,
        updatedAt: null,
      },
      {
        id: "i3",
        ref: "LZ-200",
        refNormalized: "LZ-200",
        nombreIber: "",
        nombreReal: "Oud Royal",
        brand: "",
        category: "ESENCIA",
        subCategory: null,
        unitType: "GRAM",
        stockBodega: 500,
        minStockBodega: 0,
        gender: null,
        capacityMl: null,
        olfactoryFamily: null,
        aromaDescription: "",
        topNotes: "",
        heartNotes: "",
        baseNotes: "",
        intensity: null,
        occasion: null,
        imageUrl: "",
        isPublished: false,
        active: true,
        updatedAt: null,
      },
      {
        id: "i4",
        ref: "LZ-200-OLD",
        refNormalized: "LZ-200-OLD",
        nombreIber: "",
        nombreReal: "Oud Inactivo",
        brand: "",
        category: "ESENCIA",
        subCategory: null,
        unitType: "GRAM",
        stockBodega: 0,
        minStockBodega: 0,
        gender: null,
        capacityMl: null,
        olfactoryFamily: null,
        aromaDescription: "",
        topNotes: "",
        heartNotes: "",
        baseNotes: "",
        intensity: null,
        occasion: null,
        imageUrl: "",
        isPublished: false,
        active: false,
        updatedAt: null,
      },
    ];

    const available = searchOperationalItemsForInitialCount(
      masterItems,
      new Set(["i1"]),
      "LZ-200",
    );
    expect(available.map((item) => item.id)).toEqual(["i3"]);
  });

  it("filtra existencias del PDV por alertas de stock bajo y sin stock (T5.1)", () => {
    const branchStock: BranchStockItem[] = [
      {
        itemId: "pdv-normal",
        ref: "ES-1",
        name: "Aroma Normal",
        category: "ESENCIA",
        unitType: "GRAM",
        quantity: 600,
        minStock: 250,
        updatedAt: null,
      },
      {
        itemId: "pdv-no-min",
        ref: "ES-2",
        name: "Aroma Sin Umbral",
        category: "ESENCIA",
        unitType: "GRAM",
        quantity: 50,
        minStock: 0,
        updatedAt: null,
      },
      {
        itemId: "pdv-exact-low",
        ref: "ES-3",
        name: "Aroma Borde Exacto",
        category: "ESENCIA",
        unitType: "GRAM",
        quantity: 250,
        minStock: 250,
        updatedAt: null,
      },
      {
        itemId: "pdv-zero",
        ref: "BOT-1",
        name: "Botella 100 ml",
        category: "ENVASE",
        unitType: "UNIT",
        quantity: 0,
        minStock: 5,
        updatedAt: null,
      },
    ];

    expect(
      filterBranchStock(branchStock, {
        category: "ALL",
        search: "",
        stockFilter: "ALERTS",
      }).map((i) => i.itemId),
    ).toEqual(["pdv-exact-low", "pdv-zero"]);

    expect(
      filterBranchStock(branchStock, {
        category: "ALL",
        search: "",
        stockFilter: "LOW_STOCK",
      }).map((i) => i.itemId),
    ).toEqual(["pdv-exact-low"]);

    expect(
      filterBranchStock(branchStock, {
        category: "ALL",
        search: "",
        stockFilter: "OUT_OF_STOCK",
      }).map((i) => i.itemId),
    ).toEqual(["pdv-zero"]);

    expect(
      filterBranchStock(branchStock, {
        category: "ALL",
        search: "",
        stockFilter: "IN_STOCK",
      }).map((i) => i.itemId),
    ).toEqual(["pdv-normal", "pdv-no-min", "pdv-exact-low"]);
  });
});
