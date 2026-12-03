import {
  ALLOWED_INPUT_IMAGE_EXTENSIONS,
  ALLOWED_INPUT_IMAGE_MIME_TYPES,
  MAX_IMAGE_DIMENSION_PX,
  MAX_IMAGE_INPUT_BYTES,
  MAX_IMAGE_OUTPUT_BYTES,
  MediaValidationError,
  type AllowedInputImageMimeType,
  type CompressedImageResult,
  type ImageDimensions,
} from "@/types/media";

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const RIFF_MAGIC_BYTES = [0x52, 0x49, 0x46, 0x46] as const; // "RIFF"
const WEBP_MAGIC_BYTES = [0x57, 0x45, 0x42, 0x50] as const; // "WEBP"

const DEFAULT_WEBP_QUALITY_STEPS = [0.85, 0.78, 0.7, 0.6, 0.5] as const;

export interface DecodedImageHandle {
  readonly width: number;
  readonly height: number;
  renderToWebP(params: {
    targetWidth: number;
    targetHeight: number;
    quality: number;
    preserveAlpha: true;
  }): Promise<Blob>;
  dispose(): void;
}

export interface ImageCanvasProcessor {
  decode(
    file: Blob,
    detectedMime: AllowedInputImageMimeType,
  ): Promise<DecodedImageHandle>;
}

export interface CompressImageOptions {
  maxDimension?: number;
  maxOutputBytes?: number;
  qualitySteps?: ReadonlyArray<number>;
  processor?: ImageCanvasProcessor;
}

function getFileName(file: Blob): string {
  if ("name" in file && typeof file.name === "string" && file.name.trim().length > 0) {
    return file.name.trim();
  }
  return "producto.png";
}

function getLowercaseExtension(fileName: string): string | null {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return null;
  }
  return fileName.slice(lastDot).toLowerCase();
}

export function buildWebpFileName(originalName: string): string {
  const baseName = originalName
    .replace(/\.[^.]+$/, "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `${baseName.length > 0 ? baseName : "producto"}.webp`;
}

/**
 * Detecta el formato real de imagen a partir de los primeros 12 bytes (magic bytes).
 * Impide bypass de validación renombrando archivos `.exe`, `.svg`, `.html` o `.jpg`.
 */
export function detectImageMimeFromMagicBytes(
  headerBytes: Uint8Array,
): AllowedInputImageMimeType | null {
  if (headerBytes.length >= PNG_MAGIC_BYTES.length) {
    const isPng = PNG_MAGIC_BYTES.every(
      (byte, index) => headerBytes[index] === byte,
    );
    if (isPng) {
      return "image/png";
    }
  }

  if (headerBytes.length >= 12) {
    const isRiff = RIFF_MAGIC_BYTES.every(
      (byte, index) => headerBytes[index] === byte,
    );
    const isWebp = WEBP_MAGIC_BYTES.every(
      (byte, index) => headerBytes[index + 8] === byte,
    );
    if (isRiff && isWebp) {
      return "image/webp";
    }
  }

  return null;
}

function isAllowedMimeType(mime: string): mime is AllowedInputImageMimeType {
  return (ALLOWED_INPUT_IMAGE_MIME_TYPES as ReadonlyArray<string>).includes(mime);
}

/**
 * Valida un archivo de entrada en doble capa (extensión + MIME + magic bytes + tamaño).
 * Regla RN-08: solo acepta PNG o WebP válidos con tamaño <= 10 MB.
 */
export async function validateImageInputFile(file: Blob): Promise<{
  detectedMime: AllowedInputImageMimeType;
  fileName: string;
}> {
  if (!file || typeof file.size !== "number" || file.size <= 0) {
    throw new MediaValidationError("El archivo de imagen está vacío.");
  }

  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    throw new MediaValidationError(
      "La imagen supera el límite máximo de entrada de 10 MB.",
    );
  }

  const fileName = getFileName(file);
  const extension = getLowercaseExtension(fileName);
  if (
    extension !== null &&
    !(ALLOWED_INPUT_IMAGE_EXTENSIONS as ReadonlyArray<string>).includes(extension)
  ) {
    throw new MediaValidationError(
      `Extensión no permitida (${extension}). Solo se admiten imágenes PNG o WebP.`,
    );
  }

  const declaredMime = typeof file.type === "string" ? file.type.trim().toLowerCase() : "";
  if (declaredMime.length > 0 && !isAllowedMimeType(declaredMime)) {
    throw new MediaValidationError(
      `Tipo de archivo no permitido (${declaredMime}). Solo se admiten imágenes PNG o WebP.`,
    );
  }

  const headerBuffer = await file.slice(0, 12).arrayBuffer();
  const detectedMime = detectImageMimeFromMagicBytes(new Uint8Array(headerBuffer));

  if (!detectedMime) {
    throw new MediaValidationError(
      "El contenido del archivo no corresponde a una imagen PNG o WebP válida.",
    );
  }

  if (declaredMime.length > 0 && declaredMime !== detectedMime) {
    throw new MediaValidationError(
      `El contenido real del archivo (${detectedMime}) no coincide con el tipo declarado (${declaredMime}).`,
    );
  }

  return { detectedMime, fileName };
}

/**
 * Calcula las dimensiones finales preservando la relación de aspecto dentro del
 * lienzo máximo (por defecto 800×800 px) sin ampliar imágenes más pequeñas.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number = MAX_IMAGE_DIMENSION_PX,
): ImageDimensions {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new MediaValidationError(
      "Las dimensiones de la imagen de entrada son inválidas.",
    );
  }

  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    throw new MediaValidationError(
      "La dimensión máxima de salida debe ser mayor a 0.",
    );
  }

  if (width <= maxDimension && height <= maxDimension) {
    return {
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  const scale = Math.min(maxDimension / width, maxDimension / height);

  return {
    width: Math.max(1, Math.min(maxDimension, Math.round(width * scale))),
    height: Math.max(1, Math.min(maxDimension, Math.round(height * scale))),
  };
}

async function renderSourceOnBrowserCanvas(
  source: CanvasImageSource,
  targetWidth: number,
  targetHeight: number,
  quality: number,
): Promise<Blob> {
  let offscreenFallbackBlob: Blob | null = null;

  if (
    typeof OffscreenCanvas !== "undefined" &&
    typeof OffscreenCanvas.prototype.convertToBlob === "function"
  ) {
    try {
      const canvas = new OffscreenCanvas(targetWidth, targetHeight);
      const ctx = canvas.getContext("2d", { alpha: true });
      if (ctx) {
        ctx.clearRect(0, 0, targetWidth, targetHeight);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

        const blob = await canvas.convertToBlob({
          type: "image/webp",
          quality,
        });
        if (blob.type === "image/webp" && blob.size > 0) {
          return blob;
        }
        offscreenFallbackBlob = blob;
      }
    } catch {
      // Fallback seguro a HTMLCanvasElement (ej. soporte parcial de WebP en Safari).
    }
  }

  if (typeof document === "undefined") {
    if (offscreenFallbackBlob) {
      return offscreenFallbackBlob;
    }
    throw new MediaValidationError(
      "La compresión de imágenes requiere un entorno de navegador con Canvas API.",
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) {
    throw new MediaValidationError(
      "No fue posible inicializar el lienzo HTML5 para comprimir la imagen.",
    );
  }

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(
            new MediaValidationError(
              "No fue posible generar la imagen optimizada en formato WebP.",
            ),
          );
          return;
        }
        resolve(blob);
      },
      "image/webp",
      quality,
    );
  });
}

async function decodeWithHtmlImage(file: Blob): Promise<DecodedImageHandle> {
  if (
    typeof Image === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new MediaValidationError(
      "El entorno actual no soporta decodificación de imágenes en navegador.",
    );
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(
          new MediaValidationError(
            "No se pudo decodificar la imagen seleccionada.",
          ),
        );
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    return {
      width,
      height,
      renderToWebP: ({ targetWidth, targetHeight, quality }) =>
        renderSourceOnBrowserCanvas(img, targetWidth, targetHeight, quality),
      dispose: () => {
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export const browserImageCanvasProcessor: ImageCanvasProcessor = {
  async decode(file: Blob): Promise<DecodedImageHandle> {
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          width: bitmap.width,
          height: bitmap.height,
          renderToWebP: ({ targetWidth, targetHeight, quality }) =>
            renderSourceOnBrowserCanvas(
              bitmap,
              targetWidth,
              targetHeight,
              quality,
            ),
          dispose: () => {
            bitmap.close();
          },
        };
      } catch {
        // Fallback seguro a HTMLImageElement en navegadores con soporte parcial.
      }
    }

    return decodeWithHtmlImage(file);
  },
};

/**
 * Valida, redimensiona (<= 800×800 px) y comprime una imagen PNG/WebP a `image/webp`
 * preservando el canal alfa (transparencia) y garantizando salida <= 1 MB (RN-08).
 */
export async function compressImageToWebP(
  file: Blob,
  options: CompressImageOptions = {},
): Promise<CompressedImageResult> {
  const { detectedMime, fileName } = await validateImageInputFile(file);

  const maxDimension = options.maxDimension ?? MAX_IMAGE_DIMENSION_PX;
  const maxOutputBytes = options.maxOutputBytes ?? MAX_IMAGE_OUTPUT_BYTES;
  const qualitySteps = options.qualitySteps ?? DEFAULT_WEBP_QUALITY_STEPS;
  const processor = options.processor ?? browserImageCanvasProcessor;

  if (
    qualitySteps.length === 0 ||
    qualitySteps.some((q) => !Number.isFinite(q) || q <= 0 || q > 1)
  ) {
    throw new MediaValidationError(
      "Los niveles de calidad WebP configurados deben estar entre 0 y 1.",
    );
  }

  const handle = await processor.decode(file, detectedMime);

  try {
    const { width: targetWidth, height: targetHeight } = computeTargetDimensions(
      handle.width,
      handle.height,
      maxDimension,
    );

    let lastBlobSize = 0;

    for (const quality of qualitySteps) {
      const renderedBlob = await handle.renderToWebP({
        targetWidth,
        targetHeight,
        quality,
        preserveAlpha: true,
      });

      if (renderedBlob.type !== "image/webp") {
        throw new MediaValidationError(
          `El navegador no produjo salida 'image/webp' válida (recibido: '${renderedBlob.type || "desconocido"}').`,
        );
      }

      if (renderedBlob.size <= 0) {
        throw new MediaValidationError(
          "La imagen optimizada en formato WebP resultó vacía.",
        );
      }

      lastBlobSize = renderedBlob.size;

      if (renderedBlob.size <= maxOutputBytes) {
        return {
          blob: renderedBlob,
          fileName: buildWebpFileName(fileName),
          mimeType: "image/webp",
          width: targetWidth,
          height: targetHeight,
          originalWidth: handle.width,
          originalHeight: handle.height,
          originalSizeBytes: file.size,
          compressedSizeBytes: renderedBlob.size,
          qualityUsed: quality,
          hasAlphaPreserved: true,
        };
      }
    }

    throw new MediaValidationError(
      `No fue posible comprimir la imagen por debajo de 1 MB (tamaño final: ${lastBlobSize} bytes).`,
    );
  } finally {
    handle.dispose();
  }
}
