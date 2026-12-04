import { z } from "zod";
import {
  getDefaultUnitTypeForCategory,
  isCompatibleInputUnit,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import {
  inputUnitSchema,
  inventoryCategorySchema,
  refSchema,
  unitTypeSchema,
} from "@/lib/validators/inventory";
import type { BranchReturnItem } from "@/types/return";

export const MAX_RETURN_ITEMS = 100;

/**
 * Valida una línea de devolución `PDV → Bodega` convirtiendo exactamente a unidad
 * entera de almacenamiento (`g` para ESENCIA, `Und` para resto).
 * Regla RN-01: CERO campos monetarios.
 */
export const returnLineInputSchema = z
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
      .refine(
        (value) => value > 0,
        "La cantidad a devolver debe ser mayor a 0.",
      ),
    inputUnit: inputUnitSchema,
    unitType: unitTypeSchema,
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
  .transform((data): BranchReturnItem => {
    const qty = toStorageQuantity(data.inputQty, data.inputUnit, data.unitType);
    return {
      itemId: data.itemId,
      ref: data.ref,
      name: data.name,
      category: data.category,
      qty,
      inputUnit: data.inputUnit,
      unitType: data.unitType,
    };
  });

export type ReturnLineInput = z.input<typeof returnLineInputSchema>;

function ensureUniqueReturnItems(
  items: ReadonlyArray<BranchReturnItem>,
  ctx: z.RefinementCtx,
) {
  const seenIds = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const line = items[i];
    if (!line) continue;
    if (seenIds.has(line.itemId)) {
      ctx.addIssue({
        code: "custom",
        path: ["items", i, "itemId"],
        message: `El producto '${line.ref}' está duplicado en la devolución. Consolida su cantidad en una sola línea.`,
      });
    } else {
      seenIds.add(line.itemId);
    }
  }
}

export const createBranchReturnInputSchema = z
  .object({
    branchId: z
      .string({ error: "La sucursal es obligatoria." })
      .trim()
      .min(1, "La sucursal es obligatoria."),
    items: z
      .array(returnLineInputSchema)
      .min(1, "Agrega al menos un producto a devolver.")
      .max(
        MAX_RETURN_ITEMS,
        `Una devolución no puede superar ${MAX_RETURN_ITEMS} líneas.`,
      ),
    reason: z
      .string({ error: "Indica el motivo de la devolución." })
      .trim()
      .min(3, "El motivo debe tener al menos 3 caracteres.")
      .max(400, "El motivo no puede superar 400 caracteres."),
  })
  .superRefine((data, ctx) => {
    ensureUniqueReturnItems(data.items, ctx);
  });

export type CreateBranchReturnInput = z.input<
  typeof createBranchReturnInputSchema
>;

export const confirmBranchReturnReceiptInputSchema = z.object({
  returnId: z
    .string({ error: "El identificador de la devolución es obligatorio." })
    .trim()
    .min(1, "El identificador de la devolución es obligatorio."),
  receivedNotes: z
    .string()
    .trim()
    .max(400, "Las observaciones no pueden superar 400 caracteres.")
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export type ConfirmBranchReturnReceiptInput = z.input<
  typeof confirmBranchReturnReceiptInputSchema
>;

export const cancelBranchReturnInputSchema = z.object({
  returnId: z
    .string({ error: "El identificador de la devolución es obligatorio." })
    .trim()
    .min(1, "El identificador de la devolución es obligatorio."),
  cancelReason: z
    .string({ error: "Indica el motivo de cancelación." })
    .trim()
    .min(5, "El motivo de cancelación debe tener al menos 5 caracteres.")
    .max(400, "El motivo de cancelación no puede superar 400 caracteres."),
});

export type CancelBranchReturnInput = z.input<
  typeof cancelBranchReturnInputSchema
>;

export const recordDirectBranchReturnInputSchema = z
  .object({
    branchId: z
      .string({ error: "Selecciona el Punto de Venta origen." })
      .trim()
      .min(1, "Selecciona el Punto de Venta origen."),
    items: z
      .array(returnLineInputSchema)
      .min(1, "Agrega al menos un producto a devolver.")
      .max(
        MAX_RETURN_ITEMS,
        `Una devolución no puede superar ${MAX_RETURN_ITEMS} líneas.`,
      ),
    reason: z
      .string({ error: "Indica el motivo de la devolución." })
      .trim()
      .min(3, "El motivo debe tener al menos 3 caracteres.")
      .max(400, "El motivo no puede superar 400 caracteres."),
    receivedNotes: z
      .string()
      .trim()
      .max(400, "Las observaciones no pueden superar 400 caracteres.")
      .nullable()
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
  })
  .superRefine((data, ctx) => {
    ensureUniqueReturnItems(data.items, ctx);
  });

export type RecordDirectBranchReturnInput = z.input<
  typeof recordDirectBranchReturnInputSchema
>;
