import { describe, expect, it } from "vitest";
import {
  classifyStockAlert,
  convertMinStockInputUnit,
  evaluateMinStockInput,
  getPreferredMinStockDisplay,
  isStockAlertActive,
  STOCK_ALERT_LABELS,
  summarizeBodegaStockAlerts,
  summarizeBranchStockAlerts,
} from "@/lib/inventory/stock-alerts";
import { kgToGrams } from "@/lib/inventory/units-and-money";
import { inventoryItemInputSchema } from "@/lib/validators/inventory";
import { updateBranchMinStockInputSchema } from "@/lib/validators/invoice";
import { FORBIDDEN_FINANCIAL_FIELDS } from "@/types/inventory";
import type { BranchStockItem } from "@/types/invoice";

describe("T5.1 (S1) — Dominio de alertas de stock bajo y umbrales en Bodega y PDV", () => {
  describe("classifyStockAlert", () => {
    it("clasifica correctamente SIN_STOCK, STOCK_BAJO (incluyendo borde exacto) y NORMAL", () => {
      // Sin stock (siempre prioritario, tenga o no umbral configurado)
      expect(classifyStockAlert(0, 0)).toBe("SIN_STOCK");
      expect(classifyStockAlert(0, 500)).toBe("SIN_STOCK");
      expect(classifyStockAlert(-10, 100)).toBe("SIN_STOCK");

      // Umbral 0 = alerta de stock bajo desactivada cuando hay existencias
      expect(classifyStockAlert(1, 0)).toBe("NORMAL");
      expect(classifyStockAlert(2500, 0)).toBe("NORMAL");

      // Borde exacto stock === minStock -> STOCK_BAJO
      expect(classifyStockAlert(100, 100)).toBe("STOCK_BAJO");
      expect(classifyStockAlert(1, 1)).toBe("STOCK_BAJO");

      // Por debajo y por encima del umbral
      expect(classifyStockAlert(99, 100)).toBe("STOCK_BAJO");
      expect(classifyStockAlert(101, 100)).toBe("NORMAL");
    });

    it("opera con exactitud sobre gramos enteros convertidos desde kg (RN-02)", () => {
      const umbralEnGramos = kgToGrams(0.25); // 250 g
      expect(umbralEnGramos).toBe(250);

      expect(classifyStockAlert(0, umbralEnGramos)).toBe("SIN_STOCK");
      expect(classifyStockAlert(249, umbralEnGramos)).toBe("STOCK_BAJO");
      expect(classifyStockAlert(250, umbralEnGramos)).toBe("STOCK_BAJO");
      expect(classifyStockAlert(251, umbralEnGramos)).toBe("NORMAL");
      expect(classifyStockAlert(kgToGrams(1), kgToGrams(1))).toBe("STOCK_BAJO");
      expect(classifyStockAlert(kgToGrams(1.001), kgToGrams(1))).toBe("NORMAL");
    });

    it("maneja defensivamente valores no finitos (NaN / Infinity)", () => {
      expect(classifyStockAlert(Number.NaN, 100)).toBe("SIN_STOCK");
      expect(classifyStockAlert(Number.POSITIVE_INFINITY, 100)).toBe(
        "SIN_STOCK",
      );
      expect(classifyStockAlert(50, Number.NaN)).toBe("NORMAL");
      expect(classifyStockAlert(50, Number.POSITIVE_INFINITY)).toBe("NORMAL");
      expect(classifyStockAlert(50, -20)).toBe("NORMAL");
    });

    it("expone etiquetas compactas oficiales y predicado de alerta activa", () => {
      expect(STOCK_ALERT_LABELS).toEqual({
        SIN_STOCK: "Sin stock",
        STOCK_BAJO: "Stock bajo",
        NORMAL: "Disponible",
      });
      expect(isStockAlertActive("SIN_STOCK")).toBe(true);
      expect(isStockAlertActive("STOCK_BAJO")).toBe(true);
      expect(isStockAlertActive("NORMAL")).toBe(false);
    });
  });

  describe("Resumen de alertas en Bodega y PDV", () => {
    it("resume Bodega excluyendo productos inactivos por defecto y permitiendo incluirlos", () => {
      const items = [
        { stockBodega: 0, minStockBodega: 0, active: true }, // SIN_STOCK
        { stockBodega: 250, minStockBodega: 250, active: true }, // STOCK_BAJO (borde)
        { stockBodega: 100, minStockBodega: 500, active: true }, // STOCK_BAJO
        { stockBodega: 500, minStockBodega: 0, active: true }, // NORMAL (umbral 0)
        { stockBodega: 600, minStockBodega: 500, active: true }, // NORMAL
        { stockBodega: 0, minStockBodega: 100, active: false }, // INACTIVO
      ];

      expect(summarizeBodegaStockAlerts(items)).toEqual({
        totalEvaluated: 5,
        sinStockCount: 1,
        stockBajoCount: 2,
        alertsCount: 3,
        normalCount: 2,
      });

      expect(
        summarizeBodegaStockAlerts(items, { includeInactive: true }),
      ).toEqual({
        totalEvaluated: 6,
        sinStockCount: 2,
        stockBajoCount: 2,
        alertsCount: 4,
        normalCount: 2,
      });
    });

    it("resume existencias de PDV sin ningún campo financiero (RN-01)", () => {
      const branchStock: BranchStockItem[] = [
        {
          itemId: "es-1",
          ref: "2006666",
          name: "212 VIP",
          category: "ESENCIA",
          unitType: "GRAM",
          quantity: 250,
          minStock: 250,
          updatedAt: null,
        },
        {
          itemId: "env-1",
          ref: "BOT-100",
          name: "Botella 100 ml",
          category: "ENVASE",
          unitType: "UNIT",
          quantity: 0,
          minStock: 10,
          updatedAt: null,
        },
        {
          itemId: "orig-1",
          ref: "ORIG-1",
          name: "Khamrah",
          category: "ORIGINAL",
          unitType: "UNIT",
          quantity: 4,
          minStock: 0,
          updatedAt: null,
        },
        {
          itemId: "rep-1",
          ref: "REP-1",
          name: "Sauvage Réplica",
          category: "REPLICA",
          unitType: "UNIT",
          quantity: 12,
          minStock: 5,
          updatedAt: null,
        },
      ];

      expect(summarizeBranchStockAlerts(branchStock)).toEqual({
        totalEvaluated: 4,
        sinStockCount: 1,
        stockBajoCount: 1,
        alertsCount: 2,
        normalCount: 2,
      });
    });
  });

  describe("Captura, validación y conversión g / kg de umbrales mínimos", () => {
    it("convierte correctamente entradas válidas en g, kg y Und", () => {
      expect(
        evaluateMinStockInput({
          rawValue: "",
          inputUnit: "g",
          unitType: "GRAM",
        }),
      ).toEqual({ isValid: true, error: null, storageQty: 0 });

      expect(
        evaluateMinStockInput({
          rawValue: "0",
          inputUnit: "Und",
          unitType: "UNIT",
        }),
      ).toEqual({ isValid: true, error: null, storageQty: 0 });

      expect(
        evaluateMinStockInput({
          rawValue: "0,25",
          inputUnit: "kg",
          unitType: "GRAM",
        }),
      ).toEqual({ isValid: true, error: null, storageQty: 250 });

      expect(
        evaluateMinStockInput({
          rawValue: "1.5",
          inputUnit: "kg",
          unitType: "GRAM",
        }),
      ).toEqual({ isValid: true, error: null, storageQty: 1500 });

      expect(
        evaluateMinStockInput({
          rawValue: "15",
          inputUnit: "Und",
          unitType: "UNIT",
        }),
      ).toEqual({ isValid: true, error: null, storageQty: 15 });
    });

    it("rechaza valores negativos, decimales inválidos, exceso de precisión y unidades incompatibles", () => {
      // Negativo
      expect(
        evaluateMinStockInput({
          rawValue: "-5",
          inputUnit: "Und",
          unitType: "UNIT",
        }).isValid,
      ).toBe(false);

      // Texto no numérico / basura tras número
      expect(
        evaluateMinStockInput({
          rawValue: "10abc",
          inputUnit: "g",
          unitType: "GRAM",
        }).isValid,
      ).toBe(false);

      // Decimales en gramos o unidades enteras
      expect(
        evaluateMinStockInput({
          rawValue: "12.5",
          inputUnit: "g",
          unitType: "GRAM",
        }).isValid,
      ).toBe(false);
      expect(
        evaluateMinStockInput({
          rawValue: "2.5",
          inputUnit: "Und",
          unitType: "UNIT",
        }).isValid,
      ).toBe(false);

      // Más de 3 decimales en kg (sub-gramo)
      expect(
        evaluateMinStockInput({
          rawValue: "0.0005",
          inputUnit: "kg",
          unitType: "GRAM",
        }).isValid,
      ).toBe(false);

      // Unidad incompatible
      expect(
        evaluateMinStockInput({
          rawValue: "10",
          inputUnit: "Und",
          unitType: "GRAM",
        }).isValid,
      ).toBe(false);
      expect(
        evaluateMinStockInput({
          rawValue: "10",
          inputUnit: "g",
          unitType: "UNIT",
        }).isValid,
      ).toBe(false);

      // Vacío cuando allowEmptyAsZero es false
      expect(
        evaluateMinStockInput({
          rawValue: "   ",
          inputUnit: "Und",
          unitType: "UNIT",
          allowEmptyAsZero: false,
        }).isValid,
      ).toBe(false);
    });

    it("conmuta g ↔ kg y elige unidad preferida de visualización", () => {
      expect(convertMinStockInputUnit("250", "g", "kg")).toBe("0.25");
      expect(convertMinStockInputUnit("1.25", "kg", "g")).toBe("1250");
      expect(convertMinStockInputUnit("0", "g", "kg")).toBe("0");
      expect(convertMinStockInputUnit("", "g", "kg")).toBe("");

      expect(getPreferredMinStockDisplay(0, "GRAM")).toEqual({
        inputValue: "0",
        inputUnit: "g",
      });
      expect(getPreferredMinStockDisplay(250, "GRAM")).toEqual({
        inputValue: "250",
        inputUnit: "g",
      });
      expect(getPreferredMinStockDisplay(1000, "GRAM")).toEqual({
        inputValue: "1",
        inputUnit: "kg",
      });
      expect(getPreferredMinStockDisplay(1500, "GRAM")).toEqual({
        inputValue: "1.5",
        inputUnit: "kg",
      });
      expect(getPreferredMinStockDisplay(12, "UNIT")).toEqual({
        inputValue: "12",
        inputUnit: "Und",
      });
    });
  });

  describe("Validadores Zod de umbral en Bodega y PDV", () => {
    it("valida minStockBodega finito >= 0 entero en inventoryItemInputSchema", () => {
      const ok = inventoryItemInputSchema.safeParse({
        ref: "2006666",
        nombreReal: "212 VIP",
        category: "ESENCIA",
        minStockBodega: 500,
      });
      expect(ok.success).toBe(true);
      if (ok.success) {
        expect(ok.data.minStockBodega).toBe(500);
      }

      const okZero = inventoryItemInputSchema.safeParse({
        ref: "BOT-100",
        nombreIber: "BOTELLAS",
        category: "ENVASE",
        minStockBodega: 0,
      });
      expect(okZero.success).toBe(true);

      for (const badValue of [-1, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const res = inventoryItemInputSchema.safeParse({
          ref: "2006666",
          nombreReal: "212 VIP",
          category: "ESENCIA",
          minStockBodega: badValue,
        });
        expect(res.success).toBe(false);
      }
    });

    it("valida updateBranchMinStockInputSchema con conversión g/kg/Und y cero campos financieros (RN-01)", () => {
      const parsedKg = updateBranchMinStockInputSchema.safeParse({
        branchId: "branch-centro",
        itemId: "ref-2006666",
        minStock: 0.75,
        inputUnit: "kg",
        unitType: "GRAM",
      });
      expect(parsedKg.success).toBe(true);
      if (parsedKg.success) {
        expect(parsedKg.data.minStockInStorageUnit).toBe(750);
        const keys = Object.keys(parsedKg.data);
        for (const forbidden of FORBIDDEN_FINANCIAL_FIELDS) {
          expect(keys).not.toContain(forbidden);
        }
      }

      const parsedZero = updateBranchMinStockInputSchema.safeParse({
        branchId: "branch-centro",
        itemId: "ref-BOT-100",
        minStock: 0,
        inputUnit: "Und",
        unitType: "UNIT",
      });
      expect(parsedZero.success).toBe(true);
      if (parsedZero.success) {
        expect(parsedZero.data.minStockInStorageUnit).toBe(0);
      }

      // Casos rechazados
      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-BOT-100",
          minStock: -5,
          inputUnit: "Und",
          unitType: "UNIT",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-BOT-100",
          minStock: Number.NaN,
          inputUnit: "Und",
          unitType: "UNIT",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-BOT-100",
          minStock: Number.POSITIVE_INFINITY,
          inputUnit: "Und",
          unitType: "UNIT",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-BOT-100",
          minStock: 2.5,
          inputUnit: "Und",
          unitType: "UNIT",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-2006666",
          minStock: 0.0004,
          inputUnit: "kg",
          unitType: "GRAM",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: "branch-centro",
          itemId: "ref-2006666",
          minStock: 100,
          inputUnit: "Und",
          unitType: "GRAM",
        }).success,
      ).toBe(false);

      expect(
        updateBranchMinStockInputSchema.safeParse({
          branchId: " ",
          itemId: "ref-2006666",
          minStock: 100,
          inputUnit: "g",
          unitType: "GRAM",
        }).success,
      ).toBe(false);
    });
  });
});
