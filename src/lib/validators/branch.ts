import { z } from "zod";

export const branchInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "El nombre de la sucursal debe tener al menos 2 caracteres.")
    .max(80, "El nombre no puede superar 80 caracteres."),
  code: z
    .string()
    .trim()
    .min(2, "El código debe tener al menos 2 caracteres.")
    .max(20, "El código no puede superar 20 caracteres.")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "El código solo permite letras, números, guiones y guion bajo.",
    )
    .transform((value) => value.toUpperCase()),
  address: z
    .string()
    .trim()
    .max(160, "La dirección no puede superar 160 caracteres.")
    .optional()
    .default(""),
  phone: z
    .string()
    .trim()
    .max(30, "El teléfono no puede superar 30 caracteres.")
    .optional()
    .default(""),
  active: z.boolean().default(true),
});

export type BranchInput = z.infer<typeof branchInputSchema>;
