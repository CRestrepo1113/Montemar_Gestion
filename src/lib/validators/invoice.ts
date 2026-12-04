import { z } from "zod";
import {
  calculateInvoiceTotalUsd,
  calculateLineSubtotalUsd,
  getDefaultUnitTypeForCategory,
  isCompatibleInputUnit,
  roundUnitCostUsd,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import {
  inputUnitSchema,
  inventoryCategorySchema,
  nonNegativeFiniteNumberSchema,
  refSchema,
  unitTypeSchema,
} from "@/lib/validators/inventory";
import {
  BRANCH_ADJUSTMENT_MODES,
  type InvoiceItem,
} from "@/types/invoice";

export const MAX_INVOICE_ITEMS = 200;

export const branchAdjustmentModeSchema = z.enum(BRANCH_ADJUSTMENT_MODES, {
  error: "Modo de movimiento inválido (usa OUTFLOW o COUNT_ADJUST).",
});

/**
 * Valida una línea de borrador de factura interna y calcula de forma determinista
 * la cantidad entera en unidad de almacenamiento (`g` o `Und`) y su subtotal USD (RN-02).
 */
export const draftInvoiceLineInputSchema = z
  .object({
    itemId: z
      .string({ error: "Selecciona un producto válido." })
      .trim()
      .min(1, "El identificador del producto es obligatorio."),
    ref: refSchema,
    name: z
      .string({ error: "El nombre del producto es obligatorio." })
      .trim()
      .min(1, "El nombre del producto es obligatorio.")
      .max(160, "El nombre del producto no puede superar 160 caracteres."),
    category: inventoryCategorySchema,
    inputQty: z
      .number({ error: "Ingresa una cantidad válida." })
      .refine((value) => Number.isFinite(value), "La cantidad debe ser finita.")
      .refine((value) => value > 0, "La cantidad de la línea debe ser mayor a 0."),
    inputUnit: inputUnitSchema,
    unitType: unitTypeSchema,
    unitPriceUsd: nonNegativeFiniteNumberSchema,
  })
  .superRefine((data, ctx) => {
    const expectedUnit = getDefaultUnitTypeForCategory(data.category);
    if (data.unitType !== expectedUnit) {
      ctx.addIssue({
        code: "custom",
        path: ["unitType"],
        message:
          data.category === "ESENCIA"
            ? "Las esencias deben usar unidad interna 'GRAM'."
            : `La categoría '${data.category}' debe usar unidad interna 'UNIT'.`,
      });
      return;
    }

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
        data.inputQty,
        data.inputUnit,
        data.unitType,
      );
      if (storageQty <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["inputQty"],
          message: "La cantidad convertida debe ser mayor a 0.",
        });
      }
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        path: ["inputQty"],
        message:
          error instanceof Error
            ? error.message
            : "Cantidad inválida para la unidad seleccionada.",
      });
    }
  })
  .transform((data): InvoiceItem => {
    const qty = toStorageQuantity(data.inputQty, data.inputUnit, data.unitType);
    const unitPriceUsd = roundUnitCostUsd(data.unitPriceUsd);
    const lineTotalUsd = calculateLineSubtotalUsd({
      quantityInStorageUnit: qty,
      unitType: data.unitType,
      unitPriceUsd,
    });

    return {
      itemId: data.itemId,
      ref: data.ref,
      name: data.name,
      category: data.category,
      qty,
      inputUnit: data.inputUnit,
      unitType: data.unitType,
      unitPriceUsd,
      lineTotalUsd,
    };
  });

export type DraftInvoiceLineInput = z.input<typeof draftInvoiceLineInputSchema>;

/**
 * Valida la creación o actualización de una Factura Interna en estado `BORRADOR`.
 */
export const saveDraftInvoiceInputSchema = z
  .object({
    invoiceId: z
      .string()
      .trim()
      .min(1, "El identificador de factura no puede estar vacío.")
      .optional(),
    branchId: z
      .string({ error: "Selecciona un Punto de Venta destino." })
      .trim()
      .min(1, "Selecciona un Punto de Venta destino."),
    items: z
      .array(draftInvoiceLineInputSchema)
      .max(
        MAX_INVOICE_ITEMS,
        `Una factura interna no puede superar ${MAX_INVOICE_ITEMS} líneas.`,
      ),
    notes: z
      .string()
      .trim()
      .max(500, "Las observaciones no pueden superar 500 caracteres.")
      .optional()
      .default(""),
  })
  .superRefine((data, ctx) => {
    const seenIds = new Set<string>();
    for (let i = 0; i < data.items.length; i++) {
      const line = data.items[i];
      if (!line) continue;
      if (seenIds.has(line.itemId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "itemId"],
          message: `El producto '${line.ref}' está duplicado en la factura. Consolida su cantidad en una sola línea.`,
        });
      } else {
        seenIds.add(line.itemId);
      }
    }
  })
  .transform((data) => ({
    ...data,
    totalUsd: calculateInvoiceTotalUsd(
      data.items.map((line) => line.lineTotalUsd),
    ),
  }));

export type SaveDraftInvoiceInput = z.input<typeof saveDraftInvoiceInputSchema>;
export type ParsedSaveDraftInvoiceInput = z.output<
  typeof saveDraftInvoiceInputSchema
>;

export const emitInvoiceInputSchema = z.object({
  invoiceId: z
    .string({ error: "El identificador de la factura es obligatorio." })
    .trim()
    .min(1, "El identificador de la factura es obligatorio."),
});

export type EmitInvoiceInput = z.input<typeof emitInvoiceInputSchema>;

export const confirmShipmentReceiptInputSchema = z.object({
  invoiceId: z
    .string({ error: "El identificador del envío es obligatorio." })
    .trim()
    .min(1, "El identificador del envío es obligatorio."),
  receivedNotes: z
    .string()
    .trim()
    .max(400, "Las observaciones de recepción no pueden superar 400 caracteres.")
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export type ConfirmShipmentReceiptInput = z.input<
  typeof confirmShipmentReceiptInputSchema
>;

export const cancelInvoiceInputSchema = z.object({
  invoiceId: z
    .string({ error: "El identificador de la factura es obligatorio." })
    .trim()
    .min(1, "El identificador de la factura es obligatorio."),
  cancelReason: z
    .string({ error: "Indica el motivo de anulación." })
    .trim()
    .min(5, "El motivo de anulación debe tener al menos 5 caracteres.")
    .max(400, "El motivo de anulación no puede superar 400 caracteres."),
});

export type CancelInvoiceInput = z.input<typeof cancelInvoiceInputSchema>;

/**
 * Valida salidas rápidas (`OUTFLOW`) o ajustes de conteo físico (`COUNT_ADJUST`)
 * en un Punto de Venta (HU-3.4 / RN-03).
 */
export const branchOutflowOrCountInputSchema = z
  .object({
    branchId: z
      .string({ error: "La sucursal es obligatoria." })
      .trim()
      .min(1, "La sucursal es obligatoria."),
    itemId: z
      .string({ error: "Selecciona un producto." })
      .trim()
      .min(1, "Selecciona un producto."),
    mode: branchAdjustmentModeSchema,
    quantity: z
      .number({ error: "Ingresa una cantidad válida." })
      .refine((value) => Number.isFinite(value), "La cantidad debe ser finita."),
    inputUnit: inputUnitSchema,
    unitType: unitTypeSchema,
    reason: z
      .string({ error: "Indica un motivo." })
      .trim()
      .min(3, "Indica un motivo de al menos 3 caracteres.")
      .max(200, "El motivo no puede superar 200 caracteres."),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "OUTFLOW" && data.quantity <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: "La cantidad de salida debe ser mayor a 0.",
      });
      return;
    }

    if (data.mode === "COUNT_ADJUST" && data.quantity < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: "El conteo físico no puede ser negativo.",
      });
      return;
    }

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
      if (data.mode === "OUTFLOW" && storageQty <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: "La cantidad de salida convertida debe ser mayor a 0.",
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

export type BranchOutflowOrCountInput = z.input<
  typeof branchOutflowOrCountInputSchema
>;
export type ParsedBranchOutflowOrCountInput = z.output<
  typeof branchOutflowOrCountInputSchema
>;

/**
 * Valida la configuración del umbral mínimo (`minStock`) de un producto en un
 * Punto de Venta (`branches/{branchId}/stock/{itemId}`), garantizando finitud,
 * `>= 0`, unidad compatible y conversión entera (`g` para ESENCIA, `Und` para resto).
 * Regla RN-01: CERO campos financieros.
 */
export const updateBranchMinStockInputSchema = z
  .object({
    branchId: z
      .string({ error: "La sucursal es obligatoria." })
      .trim()
      .min(1, "La sucursal es obligatoria."),
    itemId: z
      .string({ error: "Selecciona un producto." })
      .trim()
      .min(1, "Selecciona un producto."),
    minStock: nonNegativeFiniteNumberSchema,
    inputUnit: inputUnitSchema,
    unitType: unitTypeSchema,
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
      toStorageQuantity(data.minStock, data.inputUnit, data.unitType);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        path: ["minStock"],
        message:
          error instanceof Error
            ? error.message
            : "Umbral mínimo inválido para la unidad seleccionada.",
      });
    }
  })
  .transform((data) => ({
    ...data,
    minStockInStorageUnit: toStorageQuantity(
      data.minStock,
      data.inputUnit,
      data.unitType,
    ),
  }));

export type UpdateBranchMinStockInput = z.input<
  typeof updateBranchMinStockInputSchema
>;
export type ParsedUpdateBranchMinStockInput = z.output<
  typeof updateBranchMinStockInputSchema
>;
