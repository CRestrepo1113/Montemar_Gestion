import { describe, expect, it } from "vitest";
import type { AdminInventoryRecord } from "@/lib/inventory/inventory-helpers";
import {
  convertDraftLineUnit,
  countInvoicesByEffectiveStatus,
  createDraftRowFromInventoryRecord,
  createDraftRowsFromInvoice,
  evaluateDraftLine,
  evaluateDraftLines,
  filterAdminInvoices,
  searchDispatchableInventory,
  type DraftLineRow,
} from "@/lib/invoices/invoice-ui-helpers";
import type { AdminInvoiceRecord } from "@/types/invoice";

function makeInventoryRecord(
  overrides: Partial<AdminInventoryRecord["item"]> & { precio1Usd?: number },
): AdminInventoryRecord {
  const { precio1Usd = 34.5, ...itemOverrides } = overrides;
  const category = itemOverrides.category ?? "ESENCIA";
  const unitType =
    itemOverrides.unitType ?? (category === "ESENCIA" ? "GRAM" : "UNIT");
  const id = itemOverrides.id ?? "item-1";
  const ref = itemOverrides.ref ?? "LZ-100";

  return {
    item: {
      id,
      ref,
      refNormalized: ref.toUpperCase(),
      nombreIber: "OUD ROYAL IBER",
      nombreReal: "Oud Royal",
      brand: "Montemar",
      category,
      subCategory: null,
      unitType,
      stockBodega: 1000,
      minStockBodega: 100,
      gender: "UNISEX",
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
      ...itemOverrides,
    },
    cost: {
      itemId: id,
      ref,
      precio1Usd,
      unitType,
      currency: "USD",
      updatedAt: null,
      updatedByUid: "admin-1",
    },
  };
}

describe("T3.2 — Helpers UI del generador e historial de Facturas Internas", () => {
  it("evalúa filas en vivo con conversión g/kg, subtotal USD determinista y alerta de stock", () => {
    const esenciaRecord = makeInventoryRecord({
      id: "item-oud",
      ref: "LZ-100",
      nombreReal: "Oud Royal",
      stockBodega: 500,
      precio1Usd: 34.5,
    });

    const initialRow = createDraftRowFromInventoryRecord(esenciaRecord);
    expect(initialRow.inputUnit).toBe("g");
    expect(initialRow.inputQtyStr).toBe("100");
    expect(initialRow.unitPriceUsdStr).toBe("34.50");

    // 250 g a $34.50/kg → $8.63
    const row250g: DraftLineRow = { ...initialRow, inputQtyStr: "250" };
    const eval250g = evaluateDraftLine(row250g);
    expect(eval250g.isValid).toBe(true);
    expect(eval250g.storageQty).toBe(250);
    expect(eval250g.lineTotalUsd).toBe(8.63);
    expect(eval250g.exceedsStock).toBe(false);

    // Conmutar g → kg preserva exactamente 0.25 kg y $8.63
    const rowKg = convertDraftLineUnit(row250g, "kg");
    expect(rowKg.inputUnit).toBe("kg");
    expect(rowKg.inputQtyStr).toBe("0.25");
    expect(evaluateDraftLine(rowKg).lineTotalUsd).toBe(8.63);

    // Conmutar de vuelta kg → g regresa exactamente a 250 g
    const backToGrams = convertDraftLineUnit(rowKg, "g");
    expect(backToGrams.inputUnit).toBe("g");
    expect(backToGrams.inputQtyStr).toBe("250");

    // Exceder stock disponible (600 g > 500 g) se detecta en vivo
    const exceeding = evaluateDraftLine({ ...row250g, inputQtyStr: "600" });
    expect(exceeding.isValid).toBe(true);
    expect(exceeding.exceedsStock).toBe(true);
  });

  it("calcula resumen total en centavos enteros y detecta filas inválidas o con faltante", () => {
    const summary = evaluateDraftLines([
      {
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        unitType: "GRAM",
        inputQtyStr: "0.25",
        inputUnit: "kg",
        unitPriceUsdStr: "34.50",
        stockBodegaAvailable: 1000,
      },
      {
        itemId: "item-tira",
        ref: "TIRA-01",
        name: "Tira Olfativa",
        category: "ENVASE",
        unitType: "UNIT",
        inputQtyStr: "1000",
        inputUnit: "Und",
        unitPriceUsdStr: "0.0027",
        stockBodegaAvailable: 500,
      },
    ]);

    expect(summary.linesCount).toBe(2);
    expect(summary.validLinesCount).toBe(2);
    expect(summary.hasInvalidLines).toBe(false);
    expect(summary.hasStockShortages).toBe(true);
    expect(summary.shortageCount).toBe(1);
    expect(summary.totalUsd).toBe(11.33); // 8.63 + 2.70
  });

  it("reconstruye filas de un borrador existente reflejando el stock actual de Bodega", () => {
    const record = makeInventoryRecord({
      id: "item-oud",
      ref: "LZ-100",
      stockBodega: 120,
    });
    const map = new Map([[record.item.id, record]]);

    const rows = createDraftRowsFromInvoice(
      {
        id: "inv-1",
        consecutivo: null,
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "BORRADOR",
        items: [
          {
            itemId: "item-oud",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            qty: 250,
            inputUnit: "kg",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
            lineTotalUsd: 8.63,
          },
        ],
        totalUsd: 8.63,
        notes: "",
        cancelReason: null,
        createdByUid: "admin-1",
        createdAt: null,
        updatedAt: null,
        sentAt: null,
        cancelledAt: null,
      },
      map,
    );

    expect(rows[0]?.inputQtyStr).toBe("0.25");
    expect(rows[0]?.inputUnit).toBe("kg");
    expect(rows[0]?.stockBodegaAvailable).toBe(120);
    expect(evaluateDraftLine(rows[0]!).exceedsStock).toBe(true);
  });

  it("busca productos despachables excluyendo inactivos/ya agregados y priorizando REF exacto", () => {
    const records = [
      makeInventoryRecord({
        id: "i1",
        ref: "LZ-1000",
        nombreReal: "Ámbar Real",
        stockBodega: 300,
      }),
      makeInventoryRecord({
        id: "i2",
        ref: "LZ-100",
        nombreReal: "Oud Royal",
        stockBodega: 500,
      }),
      makeInventoryRecord({
        id: "i3",
        ref: "LZ-100-INACTIVO",
        nombreReal: "Inactivo",
        active: false,
      }),
      makeInventoryRecord({
        id: "i4",
        ref: "BOT-100",
        nombreReal: "Botella 100 ml",
        category: "ENVASE",
        unitType: "UNIT",
      }),
    ];

    const results = searchDispatchableInventory(
      records,
      "LZ-100",
      new Set(["i4"]),
    );
    expect(results.map((r) => r.item.id)).toEqual(["i2", "i1"]);
  });

  it("cuenta y filtra el historial por estado efectivo, sucursal y texto sin tildes", () => {
    const records: AdminInvoiceRecord[] = [
      {
        invoice: {
          id: "inv-1",
          consecutivo: null,
          branchId: "branch-a",
          branchName: "PDV Norte",
          status: "BORRADOR",
          items: [],
          totalUsd: 0,
          notes: "Pendiente completar",
          cancelReason: null,
          createdByUid: "admin-1",
          createdAt: "2026-12-03T10:00:00Z",
          updatedAt: null,
          sentAt: null,
          cancelledAt: null,
        },
        shipment: null,
        effectiveStatus: "BORRADOR",
      },
      {
        invoice: {
          id: "inv-2",
          consecutivo: "FAC-0001",
          branchId: "branch-a",
          branchName: "PDV Norte",
          status: "EMITIDA",
          items: [
            {
              itemId: "i1",
              ref: "LZ-100",
              name: "Ámbar Intenso",
              category: "ESENCIA",
              qty: 250,
              inputUnit: "g",
              unitType: "GRAM",
              unitPriceUsd: 34.5,
              lineTotalUsd: 8.63,
            },
          ],
          totalUsd: 8.63,
          notes: "",
          cancelReason: null,
          createdByUid: "admin-1",
          createdAt: "2026-12-03T11:00:00Z",
          updatedAt: null,
          sentAt: "2026-12-03T11:05:00Z",
          cancelledAt: null,
        },
        shipment: {
          id: "inv-2",
          consecutivo: "FAC-0001",
          branchId: "branch-a",
          branchName: "PDV Norte",
          status: "RECIBIDA",
          items: [],
          sentAt: "2026-12-03T11:05:00Z",
          receivedAt: "2026-12-03T12:00:00Z",
          receivedByUid: "manager-a",
          receivedNotes: "Recibido sin novedades",
          cancelledAt: null,
          cancelReason: null,
        },
        effectiveStatus: "RECIBIDA",
      },
      {
        invoice: {
          id: "inv-3",
          consecutivo: "FAC-0002",
          branchId: "branch-b",
          branchName: "PDV Sur",
          status: "ANULADA",
          items: [],
          totalUsd: 12.5,
          notes: "",
          cancelReason: "Error de destino",
          createdByUid: "admin-1",
          createdAt: "2026-12-03T12:00:00Z",
          updatedAt: null,
          sentAt: "2026-12-03T12:05:00Z",
          cancelledAt: "2026-12-03T12:10:00Z",
        },
        shipment: null,
        effectiveStatus: "ANULADA",
      },
    ];

    expect(countInvoicesByEffectiveStatus(records)).toEqual({
      ALL: 3,
      BORRADOR: 1,
      ENVIADA: 0,
      RECIBIDA: 1,
      ANULADA: 1,
    });

    expect(
      filterAdminInvoices(records, {
        status: "RECIBIDA",
        branchId: "branch-a",
        search: "ambar",
      }).map((r) => r.invoice.id),
    ).toEqual(["inv-2"]);

    expect(
      filterAdminInvoices(records, {
        status: "ALL",
        branchId: "ALL",
        search: "FAC-0002",
      }).map((r) => r.invoice.id),
    ).toEqual(["inv-3"]);
  });
});
