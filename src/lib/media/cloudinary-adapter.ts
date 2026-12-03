import { z } from "zod";
import {
  assertValidCloudinaryUploadUrl,
  getCloudinaryConfig,
  parseCloudinaryConfig,
} from "@/lib/media/cloudinary-validation";
import {
  compressImageToWebP,
  type CompressImageOptions,
} from "@/lib/media/image-compressor";
import {
  MAX_IMAGE_DIMENSION_PX,
  MAX_IMAGE_OUTPUT_BYTES,
  MediaUploadError,
  MediaValidationError,
  type CloudinaryConfig,
  type CompressedImageResult,
  type MediaStorageAdapter,
  type MediaUploadOptions,
  type MediaUploadResult,
} from "@/types/media";

const cloudinaryUploadResponseSchema = z.object({
  secure_url: z.string().min(1),
  public_id: z.string().min(1).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  bytes: z.number().int().positive().optional(),
  format: z.string().optional(),
});

const cloudinaryErrorResponseSchema = z.object({
  error: z
    .object({
      message: z.string().min(1).optional(),
    })
    .optional(),
});

export type ImageCompressorFn = (
  file: Blob,
  options?: CompressImageOptions,
) => Promise<CompressedImageResult>;

export interface CloudinaryMediaStorageAdapterOptions {
  config?: CloudinaryConfig;
  fetchImpl?: typeof fetch;
  compressor?: ImageCompressorFn;
  compressorOptions?: CompressImageOptions;
}

/**
 * Adaptador de almacenamiento multimedia respaldado por Cloudinary Free
 * (Unsigned Upload Preset endurecido).
 *
 * Controles de seguridad (docs/04_SECURITY_PROTOCOL.md §3):
 * - Usa exclusivamente `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` y
 *   `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` (fail-closed si faltan).
 * - Jamás incluye `CLOUDINARY_API_SECRET` ni credenciales privadas en cliente.
 * - Comprime y valida toda imagen a WebP <= 800×800 y <= 1 MB antes de subir.
 * - Verifica estrictamente que `secure_url` pertenezca a
 *   `https://res.cloudinary.com/<cloud_name>/image/upload/...`.
 */
export class CloudinaryMediaStorageAdapter implements MediaStorageAdapter {
  public readonly providerName = "cloudinary";
  private readonly config: CloudinaryConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly compressor: ImageCompressorFn;
  private readonly compressorOptions?: CompressImageOptions;

  constructor(options: CloudinaryMediaStorageAdapterOptions = {}) {
    this.config = options.config
      ? parseCloudinaryConfig({
          NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: options.config.cloudName,
          NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: options.config.uploadPreset,
        })
      : getCloudinaryConfig();

    const resolvedFetch =
      options.fetchImpl ??
      (typeof globalThis.fetch === "function"
        ? globalThis.fetch.bind(globalThis)
        : undefined);
    if (typeof resolvedFetch !== "function") {
      throw new MediaUploadError(
        "No hay una implementación de fetch disponible para subir imágenes.",
      );
    }

    this.fetchImpl = resolvedFetch;
    this.compressor = options.compressor ?? compressImageToWebP;
    this.compressorOptions = options.compressorOptions;
  }

  public getUploadEndpoint(): string {
    return `https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/upload`;
  }

  public async uploadProductImage(
    file: Blob,
    options: MediaUploadOptions = {},
  ): Promise<MediaUploadResult> {
    const compressed = await this.compressor(file, this.compressorOptions);

    if (
      compressed.mimeType !== "image/webp" ||
      compressed.width > MAX_IMAGE_DIMENSION_PX ||
      compressed.height > MAX_IMAGE_DIMENSION_PX ||
      compressed.compressedSizeBytes > MAX_IMAGE_OUTPUT_BYTES
    ) {
      throw new MediaValidationError(
        "La imagen comprimida no cumple el estándar WebP <= 800×800 px y <= 1 MB.",
      );
    }

    const formData = new FormData();
    formData.append("file", compressed.blob, compressed.fileName);
    formData.append("upload_preset", this.config.uploadPreset);

    let response: Response;
    try {
      const fetchFn = this.fetchImpl;
      response = await fetchFn(this.getUploadEndpoint(), {
        method: "POST",
        body: formData,
        signal: options.signal,
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === "AbortError"
          ? "La carga de la imagen fue cancelada."
          : "No se pudo conectar con el servicio de almacenamiento multimedia.";
      throw new MediaUploadError(reason);
    }

    if (!response.ok) {
      let detail = `Error HTTP ${response.status} al subir la imagen.`;
      try {
        const errorJson: unknown = await response.json();
        const parsedError = cloudinaryErrorResponseSchema.safeParse(errorJson);
        if (parsedError.success && parsedError.data.error?.message) {
          detail = `No se pudo subir la imagen (${parsedError.data.error.message}).`;
        }
      } catch {
        // Ignoramos cuerpo no JSON para mantener mensaje controlado.
      }
      throw new MediaUploadError(detail, response.status);
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new MediaUploadError(
        "La respuesta del servicio de almacenamiento multimedia no es JSON válido.",
        response.status,
      );
    }

    const parsed = cloudinaryUploadResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new MediaUploadError(
        "La respuesta de Cloudinary no contiene una URL segura válida.",
        response.status,
      );
    }

    const verifiedUrl = assertValidCloudinaryUploadUrl(
      parsed.data.secure_url,
      this.config.cloudName,
    );

    if (
      parsed.data.format &&
      parsed.data.format.toLowerCase() !== "webp"
    ) {
      throw new MediaUploadError(
        `Formato devuelto por almacenamiento no esperado ('${parsed.data.format}'). Se requiere 'webp'.`,
        response.status,
      );
    }

    return {
      url: verifiedUrl,
      publicId: parsed.data.public_id,
      width: parsed.data.width ?? compressed.width,
      height: parsed.data.height ?? compressed.height,
      bytes: parsed.data.bytes ?? compressed.compressedSizeBytes,
      format: "webp",
    };
  }
}

export function createMediaStorageAdapter(
  options?: CloudinaryMediaStorageAdapterOptions,
): MediaStorageAdapter {
  return new CloudinaryMediaStorageAdapter(options);
}
