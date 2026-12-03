import type { InputUnit, InventoryCategory, UnitType } from "@/types/inventory";

export const GRAMS_PER_KG = 1000;
export const USD_DECIMALS = 2;
export const UNIT_COST_USD_DECIMALS = 4;

interface ParsedDecimalParts {
  digits: string;
  exponent: number;
}

function parsePositiveDecimal(absValue: number): ParsedDecimalParts {
  // 15 dígitos significativos limpian artefactos binarios IEEE-754 como
  // 1.005 * 100 = 100.49999999999999 o 0.29 * 1000 = 289.99999999999994.
  const precise = absValue.toPrecision(15);
  const [mantissaPart = "0", expPart] = precise.split("e");
  const baseExp = expPart ? Number.parseInt(expPart, 10) : 0;
  const dotIndex = mantissaPart.indexOf(".");

  if (dotIndex === -1) {
    return { digits: mantissaPart, exponent: baseExp };
  }

  const fractionalLen = mantissaPart.length - dotIndex - 1;
  const digits =
    mantissaPart.slice(0, dotIndex) + mantissaPart.slice(dotIndex + 1);
  return {
    digits: digits.replace(/^0+/, "") || "0",
    exponent: baseExp - fractionalLen,
  };
}

function addOneToDigitString(digits: string): string {
  const chars = digits.split("");
  let carry = 1;

  for (let i = chars.length - 1; i >= 0 && carry > 0; i--) {
    const current = Number(chars[i] ?? "0") + carry;
    if (current >= 10) {
      chars[i] = "0";
      carry = 1;
    } else {
      chars[i] = String(current);
      carry = 0;
    }
  }

  if (carry > 0) {
    chars.unshift("1");
  }

  return chars.join("");
}

/**
 * Redondeo decimal determinista half-up (mitad alejándose de cero) operando en
 * base 10 para evitar errores de representación binaria IEEE-754 (p. ej. `1.005`).
 */
export function roundDecimalHalfUp(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("El valor numérico a redondear debe ser finito.");
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) {
    throw new Error("La cantidad de decimales debe ser un entero entre 0 y 8.");
  }

  if (value === 0) {
    return 0;
  }

  const sign = value < 0 ? -1 : 1;
  const { digits, exponent } = parsePositiveDecimal(Math.abs(value));
  const shiftedExp = exponent + decimals;

  let roundedIntStr: string;

  if (shiftedExp >= 0) {
    roundedIntStr = digits === "0" ? "0" : `${digits}${"0".repeat(shiftedExp)}`;
  } else {
    const dropCount = -shiftedExp;
    if (dropCount > digits.length) {
      roundedIntStr = "0";
    } else if (dropCount === digits.length) {
      const firstDropped = Number(digits[0] ?? "0");
      roundedIntStr = firstDropped >= 5 ? "1" : "0";
    } else {
      const keepLen = digits.length - dropCount;
      const kept = digits.slice(0, keepLen);
      const firstDropped = Number(digits[keepLen] ?? "0");
      roundedIntStr = firstDropped >= 5 ? addOneToDigitString(kept) : kept;
    }
  }

  if (roundedIntStr === "0" || /^0+$/.test(roundedIntStr)) {
    return 0;
  }

  let resultStr: string;
  if (decimals === 0) {
    resultStr = roundedIntStr;
  } else if (roundedIntStr.length <= decimals) {
    resultStr = `0.${"0".repeat(decimals - roundedIntStr.length)}${roundedIntStr}`;
  } else {
    const splitAt = roundedIntStr.length - decimals;
    resultStr = `${roundedIntStr.slice(0, splitAt)}.${roundedIntStr.slice(splitAt)}`;
  }

  const parsed = Number(resultStr) * sign;
  return parsed === 0 ? 0 : parsed;
}

/**
 * Redondeo determinista obligatorio a 2 decimales USD para subtotales de línea,
 * totales de factura, cálculos proporcionales `g/kg` y `publicPriceUsd` (RN-02).
 */
export function roundUsd(amount: number): number {
  return roundDecimalHalfUp(amount, USD_DECIMALS);
}

/**
 * Redondeo determinista para costos unitarios importados (`precio1Usd`), conservando
 * hasta 4 decimales para limpiar ruido flotante sin colapsar insumos sub-centavo
 * (como `TIRA OLFATIVA` a `$0.0027/Und`) a `$0.00`.
 */
export function roundUnitCostUsd(
  amount: number,
  decimals: number = UNIT_COST_USD_DECIMALS,
): number {
  return roundDecimalHalfUp(amount, decimals);
}

/**
 * Unidad de almacenamiento canónica según línea comercial (docs/02_ARCHITECTURE.md §3).
 */
export function getDefaultUnitTypeForCategory(
  category: InventoryCategory,
): UnitType {
  return category === "ESENCIA" ? "GRAM" : "UNIT";
}

/**
 * Verifica que la unidad capturada en UI/Excel sea compatible con la unidad interna.
 */
export function isCompatibleInputUnit(
  unitType: UnitType,
  inputUnit: InputUnit,
): boolean {
  if (unitType === "GRAM") {
    return inputUnit === "g" || inputUnit === "kg";
  }
  return inputUnit === "Und";
}

/**
 * Convierte kilogramos a gramos enteros exactos (`1 kg = 1000 g`), rechazando
 * valores negativos, no finitos o con precisión inferior a 1 gramo (> 3 decimales).
 */
export function kgToGrams(kilograms: number): number {
  if (!Number.isFinite(kilograms) || kilograms < 0) {
    throw new Error("La cantidad en kilogramos debe ser un número finito >= 0.");
  }

  if (kilograms === 0) {
    return 0;
  }

  const scaled = roundDecimalHalfUp(kilograms * GRAMS_PER_KG, 6);
  if (!Number.isInteger(scaled)) {
    throw new Error(
      "Las cantidades en kg deben equivaler a gramos enteros (máximo 3 decimales).",
    );
  }

  return scaled;
}

/**
 * Convierte gramos enteros a kilogramos exactos (`250 g → 0.25 kg`).
 */
export function gramsToKg(grams: number): number {
  if (!Number.isFinite(grams) || !Number.isInteger(grams) || grams < 0) {
    throw new Error("La cantidad en gramos debe ser un número entero >= 0.");
  }

  if (grams === 0) {
    return 0;
  }

  return roundDecimalHalfUp(grams / GRAMS_PER_KG, 3);
}

/**
 * Convierte cualquier cantidad de entrada (`g`, `kg` o `Und`) a su unidad entera
 * de almacenamiento en Firestore (`GRAM` en gramos enteros; `UNIT` en unidades enteras).
 */
export function toStorageQuantity(
  quantity: number,
  inputUnit: InputUnit,
  unitType: UnitType,
): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error("La cantidad debe ser un número finito mayor o igual a 0.");
  }

  if (!isCompatibleInputUnit(unitType, inputUnit)) {
    throw new Error(
      `La unidad '${inputUnit}' no es compatible con el tipo de unidad '${unitType}'.`,
    );
  }

  if (unitType === "GRAM") {
    if (inputUnit === "kg") {
      return kgToGrams(quantity);
    }
    if (!Number.isInteger(quantity)) {
      throw new Error("La cantidad en gramos debe ser un número entero.");
    }
    return quantity;
  }

  if (!Number.isInteger(quantity)) {
    throw new Error("La cantidad en unidades (Und) debe ser un número entero.");
  }
  return quantity;
}

/**
 * Calcula el subtotal USD de una esencia a partir de gramos enteros y precio/kg:
 * `roundUsd((gramos / 1000) * precio1UsdPerKg)` (RN-02 / QA-02).
 */
export function calculateEssenceSubtotalUsd(
  grams: number,
  precio1UsdPerKg: number,
): number {
  if (!Number.isFinite(grams) || !Number.isInteger(grams) || grams < 0) {
    throw new Error("Los gramos de esencia deben ser un entero >= 0.");
  }
  if (!Number.isFinite(precio1UsdPerKg) || precio1UsdPerKg < 0) {
    throw new Error("El precio USD por kg debe ser un número finito >= 0.");
  }

  return roundUsd((grams * precio1UsdPerKg) / GRAMS_PER_KG);
}

/**
 * Calcula el subtotal USD de cualquier línea de factura (`GRAM` o `UNIT`),
 * aplicando redondeo determinista a 2 decimales.
 */
export function calculateLineSubtotalUsd(params: {
  quantityInStorageUnit: number;
  unitType: UnitType;
  unitPriceUsd: number;
}): number {
  const { quantityInStorageUnit, unitType, unitPriceUsd } = params;

  if (
    !Number.isFinite(quantityInStorageUnit) ||
    !Number.isInteger(quantityInStorageUnit) ||
    quantityInStorageUnit < 0
  ) {
    throw new Error("La cantidad almacenada debe ser un entero >= 0.");
  }
  if (!Number.isFinite(unitPriceUsd) || unitPriceUsd < 0) {
    throw new Error("El precio unitario USD debe ser un número finito >= 0.");
  }

  if (unitType === "GRAM") {
    return calculateEssenceSubtotalUsd(quantityInStorageUnit, unitPriceUsd);
  }

  return roundUsd(quantityInStorageUnit * unitPriceUsd);
}

/**
 * Suma segura de subtotales de factura en centavos enteros para evitar deriva
 * acumulativa de punto flotante (`[0.1, 0.2] → 0.3`).
 */
export function calculateInvoiceTotalUsd(
  lineSubtotalsUsd: ReadonlyArray<number>,
): number {
  let totalCents = 0;

  for (const subtotal of lineSubtotalsUsd) {
    if (!Number.isFinite(subtotal) || subtotal < 0) {
      throw new Error("Todos los subtotales de línea deben ser finitos >= 0.");
    }
    totalCents += Math.round(roundUsd(subtotal) * 100);
  }

  return roundUsd(totalCents / 100);
}

/**
 * Formatea una cantidad almacenada para visualización sobria en tablas/tarjetas.
 */
export function formatStorageQuantity(
  quantity: number,
  unitType: UnitType,
): string {
  if (!Number.isFinite(quantity) || quantity < 0) {
    return unitType === "GRAM" ? "0 g" : "0 Und";
  }

  if (unitType === "UNIT") {
    return `${Math.trunc(quantity)} Und`;
  }

  if (quantity >= GRAMS_PER_KG) {
    const kg = gramsToKg(Math.trunc(quantity));
    return `${kg} kg`;
  }

  return `${Math.trunc(quantity)} g`;
}

/**
 * Formatea un monto monetario en USD con exactamente 2 decimales.
 */
export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? roundUsd(amount) : 0;
  return `$${safe.toFixed(2)}`;
}
