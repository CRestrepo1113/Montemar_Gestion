import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Ingresa tu correo electrónico.")
    .email("Ingresa un correo electrónico válido.")
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(6, "La contraseña debe tener al menos 6 caracteres."),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const userProfileDocSchema = z
  .object({
    email: z.string().trim().email(),
    displayName: z.string().trim().min(1).default("Usuario"),
    role: z.enum(["admin", "branch_manager"]),
    branchId: z.string().trim().min(1).nullable().optional().default(null),
    active: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.role === "branch_manager" && !data.branchId) {
      ctx.addIssue({
        code: "custom",
        path: ["branchId"],
        message: "Un encargado de PDV debe tener una sucursal asignada.",
      });
    }
  });

export const createBranchManagerSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "El correo es obligatorio.")
    .email("Ingresa un correo electrónico válido.")
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres.")
    .max(128, "La contraseña no puede superar 128 caracteres."),
  displayName: z
    .string()
    .trim()
    .min(2, "El nombre debe tener al menos 2 caracteres.")
    .max(80, "El nombre es demasiado largo."),
  branchId: z.string().trim().min(1, "Selecciona un Punto de Venta."),
});

export type CreateBranchManagerInput = z.infer<
  typeof createBranchManagerSchema
>;

export const updateBranchManagerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "El nombre debe tener al menos 2 caracteres.")
    .max(80, "El nombre es demasiado largo."),
  branchId: z.string().trim().min(1, "Selecciona un Punto de Venta."),
  active: z.boolean(),
});

export type UpdateBranchManagerInput = z.infer<
  typeof updateBranchManagerSchema
>;
