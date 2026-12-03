import { z } from "zod";
import {
  capacityMlSchema,
  cloudinaryImageUrlSchema,
  fragranceIntensitySchema,
  fragranceOccasionSchema,
  inventoryCategorySchema,
  olfactoryFamilySchema,
  productGenderSchema,
  publicPriceUsdSchema,
} from "@/lib/validators/inventory";

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `No puede superar ${maxLen} caracteres.`)
    .optional()
    .default("");

/**
 * Normaliza un número de WhatsApp eliminando separadores visuales y prefijo `+`,
 * conservando únicamente dígitos en formato internacional para `https://wa.me/<digits>`.
 */
export function normalizeWhatsappNumber(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}

/**
 * Construye un enlace seguro de WhatsApp con codificación estricta de parámetros
 * (`docs/04_SECURITY_PROTOCOL.md §5`).
 */
export function buildWhatsappInquiryUrl(
  whatsappNumber: string,
  message?: string,
): string | null {
  const digits = normalizeWhatsappNumber(whatsappNumber);
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  const base = `https://wa.me/${digits}`;
  const trimmedMessage = message?.trim() ?? "";
  if (trimmedMessage.length === 0) {
    return base;
  }

  return `${base}?text=${encodeURIComponent(trimmedMessage)}`;
}

/**
 * Normaliza y valida una URL pública de catálogo (`http:` o `https:`).
 */
export function normalizePublicHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("La URL pública debe usar protocolo http o https.");
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("La URL pública no puede incluir credenciales embebidas.");
  }

  const normalized = parsed.toString();
  // Si la URL es únicamente origen + "/", removemos barra final para consistencia de QR y enlaces.
  if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    return normalized.replace(/\/$/, "");
  }
  return normalized;
}

export const whatsappNumberSchema = z
  .string()
  .trim()
  .transform((value) => normalizeWhatsappNumber(value))
  .refine(
    (digits) => digits.length === 0 || (digits.length >= 8 && digits.length <= 15),
    "Ingresa un número de WhatsApp internacional válido (entre 8 y 15 dígitos, incluyendo código de país).",
  );

export const catalogBaseUrlSchema = z
  .string({ error: "La URL pública del catálogo es obligatoria." })
  .trim()
  .min(1, "La URL pública del catálogo es obligatoria.")
  .refine((value) => {
    try {
      normalizePublicHttpUrl(value);
      return true;
    } catch {
      return false;
    }
  }, "Ingresa una URL pública válida con protocolo http:// o https://.")
  .transform((value) => normalizePublicHttpUrl(value));

export const publicBrandSettingsInputSchema = z.object({
  companyName: z
    .string({ error: "El nombre comercial es obligatorio." })
    .trim()
    .min(1, "El nombre comercial es obligatorio.")
    .max(100, "El nombre comercial no puede superar 100 caracteres."),
  whatsappNumber: whatsappNumberSchema,
  showPublicPricesGlobal: z.boolean().default(false),
  catalogBaseUrl: catalogBaseUrlSchema,
});

export type PublicBrandSettingsInput = z.input<
  typeof publicBrandSettingsInputSchema
>;
export type ParsedPublicBrandSettings = z.output<
  typeof publicBrandSettingsInputSchema
>;

export const catalogItemUpdateInputSchema = z
  .object({
    itemId: z.string().trim().min(1, "El identificador del producto es obligatorio."),
    displayName: z
      .string({ error: "El nombre en catálogo es obligatorio." })
      .trim()
      .min(1, "El nombre en catálogo es obligatorio.")
      .max(160, "El nombre en catálogo no puede superar 160 caracteres."),
    brand: optionalTrimmedText(80),
    category: inventoryCategorySchema,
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
    publicPriceUsd: publicPriceUsdSchema.nullable().optional().default(null),
    showPublicPrice: z.boolean().optional().default(false),
    isPublished: z.boolean().optional().default(false),
    sortOrder: z
      .number({ error: "El orden debe ser un número entero." })
      .int("El orden debe ser un número entero.")
      .min(0, "El orden no puede ser negativo.")
      .max(999999, "El orden no puede superar 999999.")
      .optional()
      .default(0),
  })
  .superRefine((data, ctx) => {
    if (data.showPublicPrice && data.publicPriceUsd === null) {
      ctx.addIssue({
        code: "custom",
        path: ["publicPriceUsd"],
        message:
          "Ingresa un Precio Público válido antes de activar su visualización.",
      });
    }
  })
  .transform((data) => {
    const isEnvase = data.category === "ENVASE";
    const isEsencia = data.category === "ESENCIA";

    return {
      ...data,
      brand: isEnvase ? "" : data.brand,
      gender: isEnvase ? null : data.gender,
      capacityMl: isEsencia ? null : data.capacityMl,
      olfactoryFamily: isEnvase ? null : data.olfactoryFamily,
      aromaDescription: isEnvase ? "" : data.aromaDescription,
      topNotes: isEnvase ? "" : data.topNotes,
      heartNotes: isEnvase ? "" : data.heartNotes,
      baseNotes: isEnvase ? "" : data.baseNotes,
      intensity: isEnvase ? null : data.intensity,
      occasion: isEnvase ? null : data.occasion,
    };
  });

export type CatalogItemUpdateInput = z.input<
  typeof catalogItemUpdateInputSchema
>;
export type ParsedCatalogItemUpdate = z.output<
  typeof catalogItemUpdateInputSchema
>;
