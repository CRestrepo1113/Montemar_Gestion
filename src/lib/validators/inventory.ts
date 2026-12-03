import { z } from "zod";
import {
  normalizeRef,
  toRefKey,
} from "@/lib/inventory/ref-normalization";
import {
  getDefaultUnitTypeForCategory,
  isCompatibleInputUnit,
  roundUnitCostUsd,
  roundUsd,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import {
  FRAGRANCE_INTENSITIES,
  FRAGRANCE_OCCASIONS,
  INPUT_UNITS,
  INVENTORY_CATEGORIES,
  OLFACTORY_FAMILIES,
  PRODUCT_GENDERS,
  UNIT_TYPES,
} from "@/types/inventory";

const CLOUDINARY_URL_REGEX =
  /^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\/[^\s]+$/;

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `No puede superar ${maxLen} caracteres.`)
    .optional()
    .default("");

export const inventoryCategorySchema = z.enum(INVENTORY_CATEGORIES, {
  error: "Categoría de inventario inválida.",
});

export const unitTypeSchema = z.enum(UNIT_TYPES, {
  error: "Tipo de unidad inválido.",
});

export const inputUnitSchema = z.enum(INPUT_UNITS, {
  error: "Unidad de captura inválida.",
});

export const productGenderSchema = z.enum(PRODUCT_GENDERS, {
  error: "Género inválido (usa Dama, Caballero o Unisex).",
});

export const olfactoryFamilySchema = z.enum(OLFACTORY_FAMILIES, {
  error: "Familia olfativa inválida.",
});

export const fragranceIntensitySchema = z.enum(FRAGRANCE_INTENSITIES, {
  error: "Intensidad inválida (usa Suave, Moderada o Intensa).",
});

export const fragranceOccasionSchema = z.enum(FRAGRANCE_OCCASIONS, {
  error: "Ocasión inválida (usa Día, Noche o Versátil).",
});

export const refSchema = z
  .union([z.string(), z.number()])
  .transform((value) => normalizeRef(value))
  .refine((value) => value.length >= 1, "El código REF es obligatorio.")
  .refine(
    (value) => value.length <= 60,
    "El código REF no puede superar 60 caracteres.",
  )
  .refine(
    (value) => !value.includes("/"),
    "El código REF no puede contener el carácter '/'.",
  )
  .refine(
    (value) => value !== "." && value !== "..",
    "El código REF no puede ser '.' ni '..'.",
  );

export const cloudinaryImageUrlSchema = z
  .string()
  .trim()
  .default("")
  .refine(
    (url) =>
      url === "" || (CLOUDINARY_URL_REGEX.test(url) && !url.includes("..")),
    "La URL de imagen debe pertenecer a Cloudinary autorizado (https://res.cloudinary.com/...).",
  );

export const nonNegativeFiniteNumberSchema = z
  .number({ error: "Debe ser un número válido." })
  .refine((value) => Number.isFinite(value), "El número debe ser finito.")
  .refine((value) => value >= 0, "El valor no puede ser negativo.");

export const nonNegativeIntSchema = nonNegativeFiniteNumberSchema.refine(
  (value) => Number.isInteger(value),
  "Debe ser un número entero mayor o igual a 0.",
);

export const capacityMlSchema = z
  .number({ error: "La capacidad en ml debe ser un número." })
  .refine((value) => Number.isFinite(value), "La capacidad debe ser finita.")
  .refine((value) => Number.isInteger(value), "La capacidad en ml debe ser entera.")
  .refine(
    (value) => value > 0 && value <= 5000,
    "La capacidad en ml debe estar entre 1 y 5000.",
  );

export const precio1UsdSchema = nonNegativeFiniteNumberSchema.transform((val) =>
  roundUnitCostUsd(val),
);

export const publicPriceUsdSchema = nonNegativeFiniteNumberSchema.transform(
  (val) => roundUsd(val),
);

/**
 * Esquema operativo de `inventory_items/{itemId}`.
 * Regla RN-01: excluye intencionalmente todo campo financiero interno (`precio1Usd`).
 */
export const inventoryItemInputSchema = z
  .object({
    ref: refSchema,
    nombreIber: optionalTrimmedText(120),
    nombreReal: optionalTrimmedText(160),
    brand: optionalTrimmedText(80),
    category: inventoryCategorySchema,
    subCategory: z
      .string()
      .trim()
      .max(60, "La subcategoría no puede superar 60 caracteres.")
      .nullable()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    unitType: unitTypeSchema.optional(),
    stockBodega: nonNegativeIntSchema.optional().default(0),
    minStockBodega: nonNegativeIntSchema.optional().default(0),
    gender: productGenderSchema.nullable().optional().default(null),
    capacityMl: capacityMlSchema.nullable().optional().default(null),
    olfactoryFamily: olfactoryFamilySchema.nullable().optional().default(null),
    aromaDescription: optionalTrimmedText(400),
    topNotes: optionalTrimmedText(200),
    heartNotes: optionalTrimmedText(200),
    baseNotes: optionalTrimmedText(200),
    intensity: fragranceIntensitySchema.nullable().optional().default(null),
    occasion: fragranceOccasionSchema.nullable().optional().default(null),
    imageUrl: cloudinaryImageUrlSchema.optional().default(""),
    isPublished: z.boolean().optional().default(false),
    active: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    const expectedUnit = getDefaultUnitTypeForCategory(data.category);
    if (data.unitType && data.unitType !== expectedUnit) {
      ctx.addIssue({
        code: "custom",
        path: ["unitType"],
        message:
          data.category === "ESENCIA"
            ? "Las esencias deben usar unidad interna 'GRAM'."
            : `La categoría '${data.category}' debe usar unidad interna 'UNIT'.`,
      });
    }

    if (data.nombreIber.length === 0 && data.nombreReal.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["nombreReal"],
        message: "Debe indicar al menos NOMBRE REAL o NOMBRE IBER.",
      });
    }
  })
  .transform((data) => ({
    ...data,
    refNormalized: toRefKey(data.ref),
    unitType: data.unitType ?? getDefaultUnitTypeForCategory(data.category),
  }));

export type InventoryItemInput = z.input<typeof inventoryItemInputSchema>;
export type ParsedInventoryItemPayload = z.output<
  typeof inventoryItemInputSchema
>;

/**
 * Esquema financiero segregado de `inventory_costs/{itemId}` (SOLO ADMIN).
 */
export const inventoryCostInputSchema = z.object({
  ref: refSchema,
  precio1Usd: precio1UsdSchema,
  unitType: unitTypeSchema,
  currency: z.literal("USD").optional().default("USD"),
});

export type InventoryCostInput = z.input<typeof inventoryCostInputSchema>;
export type ParsedInventoryCostPayload = z.output<
  typeof inventoryCostInputSchema
>;

/**
 * Esquema para registrar entradas de mercancía a Bodega (HU-2.2).
 */
export const bodegaEntryInputSchema = z
  .object({
    itemId: z.string().trim().min(1, "Selecciona un producto."),
    quantity: z
      .number({ error: "Ingresa una cantidad válida." })
      .refine((value) => Number.isFinite(value), "La cantidad debe ser finita.")
      .refine((value) => value > 0, "La cantidad de entrada debe ser mayor a 0."),
    inputUnit: inputUnitSchema,
    unitType: unitTypeSchema,
    reason: z
      .string()
      .trim()
      .min(3, "Indica un motivo de al menos 3 caracteres.")
      .max(200, "El motivo no puede superar 200 caracteres."),
  })
  .superRefine((data, ctx) => {
    if (!isCompatibleInputUnit(data.unitType, data.inputUnit)) {
      ctx.addIssue({
        code: "custom",
        path: ["inputUnit"],
        message: `La unidad '${data.inputUnit}' no corresponde a un producto tipo '${data.unitType}'.`,
      });
      return;
    }

    try {
      const storageQty = toStorageQuantity(
        data.quantity,
        data.inputUnit,
        data.unitType,
      );
      if (storageQty <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: "La cantidad convertida debe ser mayor a 0.",
        });
      }
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message:
          error instanceof Error
            ? error.message
            : "Cantidad inválida para la unidad seleccionada.",
      });
    }
  })
  .transform((data) => ({
    ...data,
    quantityInStorageUnit: toStorageQuantity(
      data.quantity,
      data.inputUnit,
      data.unitType,
    ),
  }));

export type BodegaEntryInput = z.input<typeof bodegaEntryInputSchema>;
export type ParsedBodegaEntry = z.output<typeof bodegaEntryInputSchema>;

/**
 * Esquema para decisiones explícitas de resolución de REF duplicados en Excel (RN-07).
 */
export const excelDuplicateResolutionSchema = z.discriminatedUnion("strategy", [
  z.object({
    strategy: z.literal("KEEP_ROW"),
    rowNumber: z
      .number()
      .int("El número de fila debe ser entero.")
      .positive("El número de fila debe ser positivo."),
  }),
  z.object({ strategy: z.literal("KEEP_FIRST") }),
  z.object({ strategy: z.literal("KEEP_LAST") }),
  z.object({ strategy: z.literal("SKIP") }),
]);
