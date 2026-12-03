import { describe, expect, it } from "vitest";
import {
  extractCapacityMlFromRef,
  normalizeRef,
  toInventoryDocId,
  toRefKey,
  wasRefNormalized,
} from "@/lib/inventory/ref-normalization";
import {
  calculateEssenceSubtotalUsd,
  calculateInvoiceTotalUsd,
  calculateLineSubtotalUsd,
  formatStorageQuantity,
  formatUsd,
  gramsToKg,
  kgToGrams,
  roundUnitCostUsd,
  roundUsd,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import {
  bodegaEntryInputSchema,
  inventoryCostInputSchema,
  inventoryItemInputSchema,
} from "@/lib/validators/inventory";
import { FORBIDDEN_FINANCIAL_FIELDS } from "@/types/inventory";

describe("QA-02: conversión g/kg y redondeo determinista USD (RN-02)", () => {
  it("calcula subtotales exactos para esencia a $34.50/kg en 250 g (0.25 kg) y 333 g", () => {
    const gramsFromKg = toStorageQuantity(0.25, "kg", "GRAM");
    expect(gramsFromKg).toBe(250);

    const subtotal250g = calculateEssenceSubtotalUsd(gramsFromKg, 34.5);
    const subtotal333g = calculateEssenceSubtotalUsd(333, 34.5);

    expect(subtotal250g).toBe(8.63);
    expect(subtotal333g).toBe(11.49);

    expect(
      calculateLineSubtotalUsd({
        quantityInStorageUnit: 250,
        unitType: "GRAM",
        unitPriceUsd: 34.5,
      }),
    ).toBe(8.63);
    expect(
      calculateLineSubtotalUsd({
        quantityInStorageUnit: 333,
        unitType: "GRAM",
        unitPriceUsd: 34.5,
      }),
    ).toBe(11.49);
  });

  it("convierte kg a gramos enteros sin errores IEEE-754 (0.29 kg, 0.57 kg, 2.5 kg)", () => {
    expect(kgToGrams(2.5)).toBe(2500);
    expect(kgToGrams(0.25)).toBe(250);
    expect(kgToGrams(0.29)).toBe(290);
    expect(kgToGrams(0.57)).toBe(570);
    expect(kgToGrams(0.001)).toBe(1);
    expect(kgToGrams(0)).toBe(0);

    expect(gramsToKg(250)).toBe(0.25);
    expect(gramsToKg(2500)).toBe(2.5);
    expect(gramsToKg(0)).toBe(0);
  });

  it("rechaza sub-gramos, decimales en Und, unidades incompatibles, negativos y no finitos", () => {
    expect(() => kgToGrams(0.0005)).toThrow();
    expect(() => kgToGrams(-1)).toThrow();
    expect(() => kgToGrams(Number.NaN)).toThrow();
    expect(() => kgToGrams(Number.POSITIVE_INFINITY)).toThrow();

    expect(() => toStorageQuantity(1.5, "Und", "UNIT")).toThrow();
    expect(() => toStorageQuantity(1.5, "g", "GRAM")).toThrow();
    expect(() => toStorageQuantity(1, "kg", "UNIT")).toThrow();
    expect(() => toStorageQuantity(1, "Und", "GRAM")).toThrow();
    expect(() => toStorageQuantity(-5, "g", "GRAM")).toThrow();
  });

  it("aplica redondeo half-up determinista a 2 decimales evitando artefactos IEEE-754", () => {
    expect(roundUsd(1.005)).toBe(1.01);
    expect(roundUsd(35.855)).toBe(35.86);
    expect(roundUsd(8.625)).toBe(8.63);
    expect(roundUsd(11.4885)).toBe(11.49);
    expect(roundUsd(0.004)).toBe(0);
    expect(roundUsd(0.005)).toBe(0.01);
    expect(Object.is(roundUsd(-0), 0)).toBe(true);
    expect(() => roundUsd(Number.NaN)).toThrow();
  });

  it("preserva hasta 4 decimales en costos unitarios sub-centavo (TIRA) y redondea el subtotal a 2 decimales", () => {
    const tiraUnitCost = roundUnitCostUsd(0.0027396544000000004);
    expect(tiraUnitCost).toBe(0.0027);
    expect(roundUnitCostUsd(0.61091847)).toBe(0.6109);
    expect(roundUnitCostUsd(1.3979575800000001)).toBe(1.398);
    expect(roundUnitCostUsd(34.5)).toBe(34.5);

    const subtotal1000Tiras = calculateLineSubtotalUsd({
      quantityInStorageUnit: 1000,
      unitType: "UNIT",
      unitPriceUsd: tiraUnitCost,
    });
    expect(subtotal1000Tiras).toBe(2.7);
  });

  it("suma totales de factura en centavos enteros sin deriva acumulativa", () => {
    expect(calculateInvoiceTotalUsd([0.1, 0.2])).toBe(0.3);
    expect(calculateInvoiceTotalUsd([8.63, 11.49, 2.7])).toBe(22.82);

    const hundredLines = Array.from({ length: 100 }, () => 8.63);
    expect(calculateInvoiceTotalUsd(hundredLines)).toBe(863);
  });

  it("formatea cantidades y montos USD limpiamente", () => {
    expect(formatStorageQuantity(250, "GRAM")).toBe("250 g");
    expect(formatStorageQuantity(2500, "GRAM")).toBe("2.5 kg");
    expect(formatStorageQuantity(12, "UNIT")).toBe("12 Und");
    expect(formatUsd(8.625)).toBe("$8.63");
  });
});

describe("Normalización de REF y docId determinista (T2.1)", () => {
  it("recorta espacios externos, limpia caracteres de control y preserva puntos reales", () => {
    expect(normalizeRef("  LZ-653  ")).toBe("LZ-653");
    expect(normalizeRef("LZ-579 ")).toBe("LZ-579");
    expect(normalizeRef(2006666)).toBe("2006666");
    expect(normalizeRef("A629-100ML.")).toBe("A629-100ML.");
    expect(normalizeRef("T.PT338C-100ML-02")).toBe("T.PT338C-100ML-02");
    expect(normalizeRef("W-63-100ml.")).toBe("W-63-100ml.");
    expect(wasRefNormalized("LZ-653 ", normalizeRef("LZ-653 "))).toBe(true);
    expect(wasRefNormalized("LZ-653", normalizeRef("LZ-653"))).toBe(false);
  });

  it("genera claves case-insensitive y docIds Firestore biyectivos sin colisiones", () => {
    expect(toRefKey("w-63-100ml.")).toBe("W-63-100ML.");
    expect(toInventoryDocId("2006666")).toBe("ref-2006666");
    expect(toInventoryDocId("LZ-579 ")).toBe("ref-LZ-579");

    const idWithDot = toInventoryDocId("A.");
    const idWithLiteralHex = toInventoryDocId("A_2E");
    expect(idWithDot).toBe("ref-A_2E");
    expect(idWithLiteralHex).toBe("ref-A_5F2E");
    expect(idWithDot).not.toBe(idWithLiteralHex);
    expect(idWithDot).not.toContain("/");
    expect(() => toInventoryDocId("   ")).toThrow();
  });

  it("extrae capacidad ml desde códigos REF de envases cuando existe", () => {
    expect(extractCapacityMlFromRef("LZ-698-100ML")).toBe(100);
    expect(extractCapacityMlFromRef("LZ-747-50ML ")).toBe(50);
    expect(extractCapacityMlFromRef("BALA50ML-1137")).toBe(50);
    expect(extractCapacityMlFromRef("BALAPLAST500ML")).toBe(500);
    expect(extractCapacityMlFromRef("3ML-MOSTRADOR")).toBe(3);
    expect(extractCapacityMlFromRef("W-63-100ml.")).toBe(100);
    expect(extractCapacityMlFromRef("LZ-579")).toBeNull();
    expect(extractCapacityMlFromRef("2006666")).toBeNull();
  });
});

describe("Validadores Zod del dominio de inventario y segregación RN-01 (T2.1)", () => {
  it("valida item operativo y excluye cualquier campo financiero prohibido", () => {
    const parsed = inventoryItemInputSchema.parse({
      ref: "  2006666 ",
      nombreIber: "ADRIANA",
      nombreReal: "212 CH",
      category: "ESENCIA",
      stockBodega: 2500,
      olfactoryFamily: "FLORAL",
      // Simula un objeto contaminado accidentalmente con campos financieros
      precio1Usd: 34.5,
      costUsd: 34.5,
    } as unknown);

    expect(parsed.ref).toBe("2006666");
    expect(parsed.refNormalized).toBe("2006666");
    expect(parsed.unitType).toBe("GRAM");

    for (const forbidden of FORBIDDEN_FINANCIAL_FIELDS) {
      expect(forbidden in parsed).toBe(false);
    }
  });

  it("exige consistencia category <-> unitType y valida URLs Cloudinary", () => {
    expect(
      inventoryItemInputSchema.safeParse({
        ref: "2006666",
        nombreReal: "212 CH",
        category: "ESENCIA",
        unitType: "UNIT",
      }).success,
    ).toBe(false);

    expect(
      inventoryItemInputSchema.safeParse({
        ref: "LZ-579",
        nombreIber: "BOTELLAS",
        category: "ENVASE",
        unitType: "GRAM",
      }).success,
    ).toBe(false);

    expect(
      inventoryItemInputSchema.safeParse({
        ref: "ORIG-01",
        nombreReal: "Khamrah",
        category: "ORIGINAL",
        imageUrl: "https://evil.example.com/pic.webp",
      }).success,
    ).toBe(false);

    expect(
      inventoryItemInputSchema.safeParse({
        ref: "ORIG-01",
        nombreReal: "Khamrah",
        category: "ORIGINAL",
        imageUrl:
          "https://res.cloudinary.com/montemar/image/upload/v1/montemar/prod/khamrah.webp",
      }).success,
    ).toBe(true);
  });

  it("valida inventoryCostInputSchema y bodegaEntryInputSchema (HU-2.2)", () => {
    const cost = inventoryCostInputSchema.parse({
      ref: " TIRA ",
      precio1Usd: 0.0027396544,
      unitType: "UNIT",
    });
    expect(cost.ref).toBe("TIRA");
    expect(cost.precio1Usd).toBe(0.0027);
    expect(cost.currency).toBe("USD");

    expect(
      inventoryCostInputSchema.safeParse({
        ref: "2006666",
        precio1Usd: -1,
        unitType: "GRAM",
      }).success,
    ).toBe(false);

    const entry = bodegaEntryInputSchema.parse({
      itemId: "ref-2006666",
      quantity: 2.5,
      inputUnit: "kg",
      unitType: "GRAM",
      reason: "Reposición proveedor Iber",
    });
    expect(entry.quantityInStorageUnit).toBe(2500);

    expect(
      bodegaEntryInputSchema.safeParse({
        itemId: "ref-2006666",
        quantity: 0,
        inputUnit: "kg",
        unitType: "GRAM",
        reason: "Cantidad cero inválida",
      }).success,
    ).toBe(false);
  });
});
