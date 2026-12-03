export const MAX_IMAGE_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMAGE_OUTPUT_BYTES = 1 * 1024 * 1024; // 1 MB
export const MAX_IMAGE_DIMENSION_PX = 800;

export const ALLOWED_INPUT_IMAGE_MIME_TYPES = [
  "image/png",
  "image/webp",
] as const;

export type AllowedInputImageMimeType =
  (typeof ALLOWED_INPUT_IMAGE_MIME_TYPES)[number];

export const ALLOWED_INPUT_IMAGE_EXTENSIONS = [".png", ".webp"] as const;

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface CompressedImageResult {
  blob: Blob;
  fileName: string;
  mimeType: "image/webp";
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  qualityUsed: number;
  hasAlphaPreserved: true;
}

export interface CloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
}

export interface MediaUploadOptions {
  signal?: AbortSignal;
}

export interface MediaUploadResult {
  url: string;
  publicId?: string;
  width: number;
  height: number;
  bytes: number;
  format: "webp";
}

export interface MediaStorageAdapter {
  readonly providerName: string;
  uploadProductImage(
    file: Blob,
    options?: MediaUploadOptions,
  ): Promise<MediaUploadResult>;
}

export class MediaError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "MediaError";
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class MediaValidationError extends MediaError {
  constructor(message: string) {
    super("MEDIA_VALIDATION_ERROR", message);
    this.name = "MediaValidationError";
  }
}

export class MediaConfigurationError extends MediaError {
  public readonly issues: ReadonlyArray<string>;

  constructor(issues: ReadonlyArray<string>) {
    super(
      "MEDIA_CONFIGURATION_ERROR",
      `Configuración de Cloudinary inválida o incompleta (fail-closed): ${issues.join(" | ")}`,
    );
    this.name = "MediaConfigurationError";
    this.issues = issues;
  }
}

export class MediaUploadError extends MediaError {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super("MEDIA_UPLOAD_ERROR", message);
    this.name = "MediaUploadError";
    this.statusCode = statusCode;
  }
}
