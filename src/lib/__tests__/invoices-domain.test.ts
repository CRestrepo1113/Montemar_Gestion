import { describe, expect, it } from "vitest";
import {
  aggregateQuantitiesByItemId,
  buildBranchShipmentItem,
  buildBranchShipmentProjection,
  canTransitionInvoiceStatus,
  canTransitionShipmentStatus,
  findForbiddenFinancialFieldsDeep,
  formatInvoiceConsecutivo,
  formatInvoiceItemQuantity,
  formatStockShortagesMessage,
  InvoiceDomainError,
  recalculateInvoiceFinancials,
  resolveEffectiveInvoiceStatus,
} from "@/lib/invoices/invoice-domain";
import {
  branchOutflowOrCountInputSchema,
  cancelInvoiceInputSchema,
  confirmShipmentReceiptInputSchema,
  draftInvoiceLineInputSchema,
  saveDraftInvoiceInputSchema,
} from "@/lib/validators/invoice";
import type { InvoiceItem } from "@/types/invoice";

describe("T3.1 — Dominio de facturas internas y consecutivos (RN-01, RN-02, RN-04, RN-05)", () => {
  it("formatea consecutivos inmutables FAC-XXXX y rechaza secuencias inválidas (RN-04)", () => {
    expect(formatInvoiceConsecutivo(1)).toBe("FAC-0001");
    expect(formatInvoiceConsecutivo(42)).toBe("FAC-0042");
    expect(formatInvoiceConsecutivo(9999)).toBe("FAC-9999");
    expect(formatInvoiceConsecutivo(10000)).toBe("FAC-10000");

    expect(() => formatInvoiceConsecutivo(0)).toThrow(InvoiceDomainError);
    expect(() => formatInvoiceConsecutivo(-1)).toThrow(InvoiceDomainError);
    expect(() => formatInvoiceConsecutivo(1.5)).toThrow(InvoiceDomainError);
    expect(() => formatInvoiceConsecutivo(Number.NaN)).toThrow(
      InvoiceDomainError,
    );
  });

  it("valida líneas de borrador convirtiendo g/kg a gramos enteros y calculando subtotales USD (RN-02)", () => {
    const esenciaKg = draftInvoiceLineInputSchema.parse({
      itemId: "item-oud",
      ref: " LZ-100 ",
      name: "Oud Royal",
      category: "ESENCIA",
      inputQty: 0.25,
      inputUnit: "kg",
      unitType: "GRAM",
      unitPriceUsd: 34.5,
    });

    expect(esenciaKg).toEqual({
      itemId: "item-oud",
      ref: "LZ-100",
      name: "Oud Royal",
      category: "ESENCIA",
      qty: 250,
      inputUnit: "kg",
      unitType: "GRAM",
      unitPriceUsd: 34.5,
      lineTotalUsd: 8.63,
    });
    expect(formatInvoiceItemQuantity(esenciaKg)).toBe("0.25 kg");

    const esenciaG = draftInvoiceLineInputSchema.parse({
      itemId: "item-amber",
      ref: "LZ-200",
      name: "Ámbar Intenso",
      category: "ESENCIA",
      inputQty: 333,
      inputUnit: "g",
      unitType: "GRAM",
      unitPriceUsd: 34.5,
    });

    expect(esenciaG.qty).toBe(333);
    expect(esenciaG.lineTotalUsd).toBe(11.49);
    expect(formatInvoiceItemQuantity(esenciaG)).toBe("333 g");

    const tiraSubCentavo = draftInvoiceLineInputSchema.parse({
      itemId: "item-tira",
      ref: "TIRA-01",
      name: "Tira Olfativa",
      category: "ENVASE",
      inputQty: 1000,
      inputUnit: "Und",
      unitType: "UNIT",
      unitPriceUsd: 0.002739,
    });

    expect(tiraSubCentavo.unitPriceUsd).toBe(0.0027);
    expect(tiraSubCentavo.lineTotalUsd).toBe(2.7);
    expect(formatInvoiceItemQuantity(tiraSubCentavo)).toBe("1000 Und");
  });

  it("valida borradores completos, suma totales en centavos y rechaza ítems duplicados o inválidos", () => {
    const parsedDraft = saveDraftInvoiceInputSchema.parse({
      branchId: "branch-a",
      notes: "  Despacho semanal  ",
      items: [
        {
          itemId: "item-oud",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          inputQty: 0.25,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
        },
        {
          itemId: "item-amber",
          ref: "LZ-200",
          name: "Ámbar Intenso",
          category: "ESENCIA",
          inputQty: 333,
          inputUnit: "g",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
        },
        {
          itemId: "item-tira",
          ref: "TIRA-01",
          name: "Tira Olfativa",
          category: "ENVASE",
          inputQty: 1000,
          inputUnit: "Und",
          unitType: "UNIT",
          unitPriceUsd: 0.0027,
        },
      ],
    });

    expect(parsedDraft.totalUsd).toBe(22.82);
    expect(parsedDraft.notes).toBe("Despacho semanal");

    // Borrador temporal vacío permitido (emitInvoice exigirá >= 1 ítem)
    const emptyDraft = saveDraftInvoiceInputSchema.parse({
      branchId: "branch-a",
      items: [],
    });
    expect(emptyDraft.totalUsd).toBe(0);

    // Rechaza duplicado de itemId dentro del mismo borrador
    const duplicateResult = saveDraftInvoiceInputSchema.safeParse({
      branchId: "branch-a",
      items: [
        {
          itemId: "item-oud",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          inputQty: 100,
          inputUnit: "g",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
        },
        {
          itemId: "item-oud",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          inputQty: 50,
          inputUnit: "g",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
        },
      ],
    });
    expect(duplicateResult.success).toBe(false);

    // Rechaza cantidad <= 0, precio negativo, NaN, unidad incompatible y sub-gramos
    expect(
      draftInvoiceLineInputSchema.safeParse({
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        inputQty: 0,
        inputUnit: "g",
        unitType: "GRAM",
        unitPriceUsd: 34.5,
      }).success,
    ).toBe(false);

    expect(
      draftInvoiceLineInputSchema.safeParse({
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        inputQty: 100,
        inputUnit: "g",
        unitType: "GRAM",
        unitPriceUsd: -1,
      }).success,
    ).toBe(false);

    expect(
      draftInvoiceLineInputSchema.safeParse({
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        inputQty: 0.0005,
        inputUnit: "kg",
        unitType: "GRAM",
        unitPriceUsd: 34.5,
      }).success,
    ).toBe(false);

    expect(
      draftInvoiceLineInputSchema.safeParse({
        itemId: "item-env",
        ref: "BOT-100",
        name: "Botella 100 ml",
        category: "ENVASE",
        inputQty: 5,
        inputUnit: "g",
        unitType: "UNIT",
        unitPriceUsd: 1.25,
      }).success,
    ).toBe(false);

    expect(
      draftInvoiceLineInputSchema.safeParse({
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        inputQty: 1,
        inputUnit: "Und",
        unitType: "UNIT",
        unitPriceUsd: 34.5,
      }).success,
    ).toBe(false);
  });

  it("proyecta branch_shipments libre de cualquier campo financiero en raíz e items[] (RN-01)", () => {
    const financialItems: InvoiceItem[] = [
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
    ];

    const projection = buildBranchShipmentProjection({
      consecutivo: "FAC-0001",
      branchId: "branch-a",
      branchName: "PDV Norte",
      items: financialItems,
    });

    expect(findForbiddenFinancialFieldsDeep(projection)).toEqual([]);
    expect(projection.items[0]).toEqual(
      buildBranchShipmentItem(financialItems[0]!),
    );
    expect("unitPriceUsd" in (projection.items[0] ?? {})).toBe(false);
    expect("lineTotalUsd" in (projection.items[0] ?? {})).toBe(false);
    expect("totalUsd" in projection).toBe(false);

    // Comprueba que el detector sí atrapa campos prohibidos en raíz o anidados
    expect(
      findForbiddenFinancialFieldsDeep({
        consecutivo: "FAC-0001",
        totalUsd: 10,
        items: [{ itemId: "1", unitPriceUsd: 5, precio1Usd: 3 }],
      }),
    ).toEqual(["totalUsd", "items[0].unitPriceUsd", "items[0].precio1Usd"]);
  });

  it("recalcula totales financieros determinísticamente frente a subtotales alterados (RN-02)", () => {
    const tampered: InvoiceItem[] = [
      {
        itemId: "item-oud",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        qty: 250,
        inputUnit: "g",
        unitType: "GRAM",
        unitPriceUsd: 34.5,
        lineTotalUsd: 0.01,
      },
    ];

    const recalculated = recalculateInvoiceFinancials(tampered);
    expect(recalculated.items[0]?.lineTotalUsd).toBe(8.63);
    expect(recalculated.totalUsd).toBe(8.63);
  });

  it("resuelve estado efectivo unificado y máquina de estados estricta (RN-05)", () => {
    expect(resolveEffectiveInvoiceStatus("BORRADOR", null)).toBe("BORRADOR");
    expect(resolveEffectiveInvoiceStatus("EMITIDA", "ENVIADA")).toBe("ENVIADA");
    expect(resolveEffectiveInvoiceStatus("EMITIDA", "RECIBIDA")).toBe(
      "RECIBIDA",
    );
    expect(resolveEffectiveInvoiceStatus("ANULADA", "ANULADA")).toBe("ANULADA");
    expect(resolveEffectiveInvoiceStatus("ANULADA", null)).toBe("ANULADA");

    expect(canTransitionInvoiceStatus("BORRADOR", "BORRADOR")).toBe(true);
    expect(canTransitionInvoiceStatus("BORRADOR", "EMITIDA")).toBe(true);
    expect(canTransitionInvoiceStatus("BORRADOR", "ANULADA")).toBe(false);
    expect(canTransitionInvoiceStatus("EMITIDA", "ANULADA")).toBe(true);
    expect(canTransitionInvoiceStatus("EMITIDA", "BORRADOR")).toBe(false);
    expect(canTransitionInvoiceStatus("ANULADA", "EMITIDA")).toBe(false);
    expect(canTransitionInvoiceStatus("ANULADA", "ANULADA")).toBe(false);

    expect(canTransitionShipmentStatus("ENVIADA", "RECIBIDA")).toBe(true);
    expect(canTransitionShipmentStatus("ENVIADA", "ANULADA")).toBe(true);
    expect(canTransitionShipmentStatus("RECIBIDA", "ANULADA")).toBe(true);
    expect(canTransitionShipmentStatus("RECIBIDA", "RECIBIDA")).toBe(false);
    expect(canTransitionShipmentStatus("ANULADA", "RECIBIDA")).toBe(false);
  });

  it("valida motivos de anulación, notas de recepción y movimientos de PDV (OUTFLOW vs COUNT_ADJUST)", () => {
    expect(
      cancelInvoiceInputSchema.safeParse({
        invoiceId: "inv-1",
        cancelReason: "1234",
      }).success,
    ).toBe(false);
    expect(
      cancelInvoiceInputSchema.parse({
        invoiceId: "inv-1",
        cancelReason: "  Error en cantidad enviada  ",
      }).cancelReason,
    ).toBe("Error en cantidad enviada");

    expect(
      confirmShipmentReceiptInputSchema.parse({
        invoiceId: "inv-1",
        receivedNotes: "   ",
      }).receivedNotes,
    ).toBeNull();
    expect(
      confirmShipmentReceiptInputSchema.parse({
        invoiceId: "inv-1",
        receivedNotes: "  Todo completo  ",
      }).receivedNotes,
    ).toBe("Todo completo");

    // OUTFLOW rechaza 0 y negativos; acepta > 0
    expect(
      branchOutflowOrCountInputSchema.safeParse({
        branchId: "branch-a",
        itemId: "item-1",
        mode: "OUTFLOW",
        quantity: 0,
        inputUnit: "g",
        unitType: "GRAM",
        reason: "Venta diaria",
      }).success,
    ).toBe(false);

    const validOutflow = branchOutflowOrCountInputSchema.parse({
      branchId: "branch-a",
      itemId: "item-1",
      mode: "OUTFLOW",
      quantity: 0.15,
      inputUnit: "kg",
      unitType: "GRAM",
      reason: "Venta mostrador",
    });
    expect(validOutflow.quantityInStorageUnit).toBe(150);

    // COUNT_ADJUST permite 0 pero rechaza negativos
    const zeroCount = branchOutflowOrCountInputSchema.parse({
      branchId: "branch-a",
      itemId: "item-1",
      mode: "COUNT_ADJUST",
      quantity: 0,
      inputUnit: "g",
      unitType: "GRAM",
      reason: "Conteo físico semanal",
    });
    expect(zeroCount.quantityInStorageUnit).toBe(0);

    expect(
      branchOutflowOrCountInputSchema.safeParse({
        branchId: "branch-a",
        itemId: "item-1",
        mode: "COUNT_ADJUST",
        quantity: -5,
        inputUnit: "g",
        unitType: "GRAM",
        reason: "Conteo físico semanal",
      }).success,
    ).toBe(false);
  });

  it("agrupa demandas repetidas por itemId y formatea mensajes claros de faltantes", () => {
    const grouped = aggregateQuantitiesByItemId([
      {
        itemId: "item-1",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        qty: 100,
        unitType: "GRAM",
      },
      {
        itemId: "item-1",
        ref: "LZ-100",
        name: "Oud Royal",
        category: "ESENCIA",
        qty: 150,
        unitType: "GRAM",
      },
    ]);

    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.totalQty).toBe(250);

    const message = formatStockShortagesMessage("Bodega", [
      {
        itemId: "item-1",
        ref: "LZ-100",
        name: "Oud Royal",
        unitType: "GRAM",
        availableQty: 200,
        requestedQty: 250,
      },
    ]);
    expect(message).toContain("Bodega");
    expect(message).toContain("LZ-100");
    expect(message).toContain("200 g");
    expect(message).toContain("250 g");
  });
});
