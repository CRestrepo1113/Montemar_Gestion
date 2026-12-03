import { describe, expect, it, vi } from "vitest";
import {
  CloudinaryMediaStorageAdapter,
} from "@/lib/media/cloudinary-adapter";
import {
  assertValidCloudinaryUploadUrl,
  getCloudinaryConfig,
  isValidCloudinaryUploadUrl,
  parseCloudinaryConfig,
} from "@/lib/media/cloudinary-validation";
import {
  browserImageCanvasProcessor,
  buildWebpFileName,
  compressImageToWebP,
  computeTargetDimensions,
  detectImageMimeFromMagicBytes,
  validateImageInputFile,
  type ImageCanvasProcessor,
} from "@/lib/media/image-compressor";
import { uploadCatalogImage } from "@/services/media.service";
import {
  MAX_IMAGE_DIMENSION_PX,
  MAX_IMAGE_INPUT_BYTES,
  MAX_IMAGE_OUTPUT_BYTES,
  MediaConfigurationError,
  MediaUploadError,
  MediaValidationError,
} from "@/types/media";

/**
 * Construye un archivo PNG mínimo con firma binaria válida y chunk IHDR
 * especificando dimensiones exactas y tipo de color RGBA (6 = canal alfa).
 */
function createMockPngFile(
  width: number,
  height: number,
  options: {
    name?: string;
    type?: string;
    hasAlpha?: boolean;
    extraBytes?: number;
  } = {},
): File {
  const {
    name = "perfume-original.png",
    type = "image/png",
    hasAlpha = true,
    extraBytes = 64,
  } = options;

  // 8 bytes firma PNG + 25 bytes chunk IHDR (4 len + 4 'IHDR' + 13 data + 4 CRC)
  const buffer = new Uint8Array(33 + extraBytes);
  const view = new DataView(buffer.buffer);

  // Firma PNG
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // Longitud del chunk IHDR = 13
  view.setUint32(8, 13, false);
  // Tipo 'IHDR'
  buffer.set([0x49, 0x48, 0x44, 0x52], 12);
  // Ancho y alto (big-endian)
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  // Bit depth = 8
  buffer[24] = 8;
  // Color type: 6 = Truecolour with alpha (RGBA), 2 = Truecolour sin alfa
  buffer[25] = hasAlpha ? 6 : 2;

  return new File([buffer], name, { type });
}

/**
 * Construye un Blob WebP sintético con cabecera RIFF/WEBP VP8X y flag de canal alfa (bit 4 = 0x10).
 */
function createMockWebpBlob(
  sizeBytes: number,
  options: { preserveAlpha?: boolean; mimeType?: string } = {},
): Blob {
  const { preserveAlpha = true, mimeType = "image/webp" } = options;
  const bytes = new Uint8Array(Math.max(30, sizeBytes));
  // "RIFF"
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  // "WEBP"
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  // "VP8X"
  bytes.set([0x56, 0x50, 0x38, 0x58], 12);
  // Flags VP8X en byte 20: bit 0x10 indica presencia de canal alfa
  bytes[20] = preserveAlpha ? 0x10 : 0x00;

  return new Blob([bytes], { type: mimeType });
}

function readPngDimensionsAndAlpha(bytes: Uint8Array): {
  width: number;
  height: number;
  hasAlpha: boolean;
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    hasAlpha: bytes[25] === 6 || bytes[25] === 4,
  };
}

function hasWebpAlphaFlag(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 21 &&
    bytes[12] === 0x56 &&
    bytes[13] === 0x50 &&
    bytes[14] === 0x38 &&
    bytes[15] === 0x58 &&
    ((bytes[20] ?? 0) & 0x10) !== 0
  );
}

/**
 * Procesador determinista para pruebas en Node (Vitest) que lee dimensiones
 * reales desde la cabecera PNG y produce WebP verificando `preserveAlpha: true`.
 */
function createDeterministicCanvasProcessor(options: {
  sizeByQuality?: (quality: number) => number;
  outputMime?: string;
  onRender?: (params: {
    targetWidth: number;
    targetHeight: number;
    quality: number;
    preserveAlpha: true;
  }) => void;
} = {}): ImageCanvasProcessor {
  return {
    async decode(file, detectedMime) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const meta =
        detectedMime === "image/png"
          ? readPngDimensionsAndAlpha(bytes)
          : { width: 1600, height: 1200, hasAlpha: true };

      return {
        width: meta.width,
        height: meta.height,
        async renderToWebP(params) {
          options.onRender?.(params);
          const outputSize = options.sizeByQuality
            ? options.sizeByQuality(params.quality)
            : 68 * 1024; // ~68 KB típico de WebP 800x800
          return createMockWebpBlob(outputSize, {
            preserveAlpha: params.preserveAlpha && meta.hasAlpha,
            mimeType: options.outputMime ?? "image/webp",
          });
        },
        dispose() {
          // Liberación simulada
        },
      };
    },
  };
}

describe("QA-07 — Compresor de imágenes WebP <= 800×800 y validación de archivos (RN-08)", () => {
  it("convierte un PNG 2400×2400 con transparencia a WebP 800×800 <= 1 MB preservando canal alfa", async () => {
    const png2400 = createMockPngFile(2400, 2400, {
      name: "Montemar Dior Sauvage.PNG",
      hasAlpha: true,
    });

    const renderCalls: Array<{
      targetWidth: number;
      targetHeight: number;
      quality: number;
      preserveAlpha: true;
    }> = [];

    const processor = createDeterministicCanvasProcessor({
      onRender: (params) => renderCalls.push(params),
    });

    const result = await compressImageToWebP(png2400, { processor });

    expect(result.mimeType).toBe("image/webp");
    expect(result.originalWidth).toBe(2400);
    expect(result.originalHeight).toBe(2400);
    expect(result.width).toBe(800);
    expect(result.height).toBe(800);
    expect(result.width).toBeLessThanOrEqual(MAX_IMAGE_DIMENSION_PX);
    expect(result.height).toBeLessThanOrEqual(MAX_IMAGE_DIMENSION_PX);
    expect(result.compressedSizeBytes).toBeLessThanOrEqual(
      MAX_IMAGE_OUTPUT_BYTES,
    );
    expect(result.hasAlphaPreserved).toBe(true);
    expect(result.fileName).toBe("Montemar-Dior-Sauvage.webp");

    expect(renderCalls).toHaveLength(1);
    expect(renderCalls[0]).toMatchObject({
      targetWidth: 800,
      targetHeight: 800,
      preserveAlpha: true,
    });

    const outputBytes = new Uint8Array(await result.blob.arrayBuffer());
    expect(detectImageMimeFromMagicBytes(outputBytes)).toBe("image/webp");
    expect(hasWebpAlphaFlag(outputBytes)).toBe(true);
  });

  it("preserva la relación de aspecto al redimensionar y no amplía imágenes <= 800×800", () => {
    expect(computeTargetDimensions(2400, 2400)).toEqual({
      width: 800,
      height: 800,
    });
    expect(computeTargetDimensions(2400, 1200)).toEqual({
      width: 800,
      height: 400,
    });
    expect(computeTargetDimensions(1200, 2400)).toEqual({
      width: 400,
      height: 800,
    });
    expect(computeTargetDimensions(600, 450)).toEqual({
      width: 600,
      height: 450,
    });
  });

  it("reduce progresivamente la calidad WebP hasta cumplir el límite <= 1 MB", async () => {
    const png = createMockPngFile(2400, 2400);
    const triedQualities: number[] = [];

    const processor = createDeterministicCanvasProcessor({
      onRender: ({ quality }) => triedQualities.push(quality),
      sizeByQuality: (quality) =>
        quality > 0.7 ? MAX_IMAGE_OUTPUT_BYTES + 200_000 : 420 * 1024,
    });

    const result = await compressImageToWebP(png, { processor });

    expect(triedQualities).toEqual([0.85, 0.78, 0.7]);
    expect(result.qualityUsed).toBe(0.7);
    expect(result.compressedSizeBytes).toBeLessThanOrEqual(
      MAX_IMAGE_OUTPUT_BYTES,
    );
  });

  it("falla de forma segura si el resultado supera 1 MB incluso en la calidad mínima o no es WebP", async () => {
    const png = createMockPngFile(2400, 2400);

    const oversizedProcessor = createDeterministicCanvasProcessor({
      sizeByQuality: () => MAX_IMAGE_OUTPUT_BYTES + 1024,
    });
    await expect(
      compressImageToWebP(png, { processor: oversizedProcessor }),
    ).rejects.toThrow(MediaValidationError);

    const nonWebpProcessor = createDeterministicCanvasProcessor({
      outputMime: "image/png",
    });
    await expect(
      compressImageToWebP(png, { processor: nonWebpProcessor }),
    ).rejects.toThrow(MediaValidationError);
  });

  it("rechaza archivos maliciosos o no permitidos (.exe, .svg, .exe renombrado a .png, .jpg, vacío y > 10 MB)", async () => {
    // 1. Ejecutable .exe estándar
    const exeFile = new File(
      [new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00])],
      "payload.exe",
      { type: "application/x-msdownload" },
    );
    await expect(validateImageInputFile(exeFile)).rejects.toThrow(
      MediaValidationError,
    );

    // 2. Ejecutable .exe disfrazado como .png con MIME falsificado
    const spoofedExeAsPng = new File(
      [new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00])],
      "perfume.png",
      { type: "image/png" },
    );
    await expect(validateImageInputFile(spoofedExeAsPng)).rejects.toThrow(
      MediaValidationError,
    );

    // 3. Archivo SVG con potencial XSS
    const svgFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      "logo.svg",
      { type: "image/svg+xml" },
    );
    await expect(validateImageInputFile(svgFile)).rejects.toThrow(
      MediaValidationError,
    );

    // 4. SVG disfrazado de PNG
    const spoofedSvgAsPng = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'],
      "frasco.png",
      { type: "image/png" },
    );
    await expect(validateImageInputFile(spoofedSvgAsPng)).rejects.toThrow(
      MediaValidationError,
    );

    // 5. JPEG no permitido (RN-08 exige PNG o WebP)
    const jpgFile = new File(
      [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])],
      "foto.jpg",
      { type: "image/jpeg" },
    );
    await expect(validateImageInputFile(jpgFile)).rejects.toThrow(
      MediaValidationError,
    );

    // 6. Archivo vacío
    const emptyFile = new File([], "vacio.png", { type: "image/png" });
    await expect(validateImageInputFile(emptyFile)).rejects.toThrow(
      MediaValidationError,
    );

    // 7. Archivo superior a 10 MB
    const oversizedBuffer = new Uint8Array(MAX_IMAGE_INPUT_BYTES + 1);
    oversizedBuffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const oversizedFile = new File([oversizedBuffer], "gigante.png", {
      type: "image/png",
    });
    await expect(validateImageInputFile(oversizedFile)).rejects.toThrow(
      MediaValidationError,
    );

    // 8. Discrepancia entre MIME declarado (image/png) y contenido real (image/webp)
    const webpBytes = new Uint8Array(await createMockWebpBlob(64).arrayBuffer());
    const mismatchedMime = new File([webpBytes], "confundido.png", {
      type: "image/png",
    });
    await expect(validateImageInputFile(mismatchedMime)).rejects.toThrow(
      MediaValidationError,
    );
  });

  it("normaliza el nombre de archivo de salida a extensión .webp segura", () => {
    expect(buildWebpFileName("Frasco 100ml (Dorado).png")).toBe(
      "Frasco-100ml-Dorado.webp",
    );
    expect(buildWebpFileName("   ")).toBe("producto.webp");
  });

  it("acepta entrada image/webp válida, redimensiona a <= 800×800 y libera recursos con dispose() en éxito y error", async () => {
    const webpBytes = new Uint8Array(await createMockWebpBlob(2048).arrayBuffer());
    const webpFile = new File([webpBytes], "fragancia.webp", {
      type: "image/webp",
    });

    let disposeCount = 0;
    const trackingProcessor: ImageCanvasProcessor = {
      async decode() {
        return {
          width: 1600,
          height: 1200,
          async renderToWebP() {
            return createMockWebpBlob(54 * 1024, { preserveAlpha: true });
          },
          dispose() {
            disposeCount++;
          },
        };
      },
    };

    const okResult = await compressImageToWebP(webpFile, {
      processor: trackingProcessor,
    });
    expect(okResult.width).toBe(800);
    expect(okResult.height).toBe(600);
    expect(okResult.mimeType).toBe("image/webp");
    expect(okResult.hasAlphaPreserved).toBe(true);
    expect(disposeCount).toBe(1);

    // También debe llamar dispose() si renderToWebP falla
    const failingProcessor: ImageCanvasProcessor = {
      async decode() {
        return {
          width: 1600,
          height: 1200,
          async renderToWebP() {
            throw new Error("Fallo simulado de codificación");
          },
          dispose() {
            disposeCount++;
          },
        };
      },
    };

    await expect(
      compressImageToWebP(webpFile, { processor: failingProcessor }),
    ).rejects.toThrow("Fallo simulado de codificación");
    expect(disposeCount).toBe(2);
  });

  it("hace fallback a HTMLCanvasElement si OffscreenCanvas no produce image/webp (compatibilidad Safari)", async () => {
    const png = createMockPngFile(1200, 1200);
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const originalOffscreenCanvas = globalThis.OffscreenCanvas;
    const originalDocument = globalThis.document;

    let bitmapClosed = false;
    let htmlCanvasUsed = false;

    const fakeCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
    };

    class SafariLikeOffscreenCanvas {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return fakeCtx;
      }
      async convertToBlob() {
        // Simula Safari devolviendo image/png en lugar de image/webp
        return new Blob([new Uint8Array(64)], { type: "image/png" });
      }
    }

    const fakeDocument = {
      createElement(tag: string) {
        if (tag !== "canvas") throw new Error(`Tag inesperado: ${tag}`);
        htmlCanvasUsed = true;
        return {
          width: 0,
          height: 0,
          getContext() {
            return fakeCtx;
          },
          toBlob(callback: (blob: Blob | null) => void, type?: string) {
            callback(
              createMockWebpBlob(32 * 1024, {
                preserveAlpha: true,
                mimeType: type ?? "image/webp",
              }),
            );
          },
        };
      },
    };

    try {
      Object.defineProperty(globalThis, "createImageBitmap", {
        configurable: true,
        writable: true,
        value: vi.fn(async () => ({
          width: 1200,
          height: 1200,
          close() {
            bitmapClosed = true;
          },
        })),
      });
      Object.defineProperty(globalThis, "OffscreenCanvas", {
        configurable: true,
        writable: true,
        value: SafariLikeOffscreenCanvas,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: fakeDocument,
      });

      const result = await compressImageToWebP(png, {
        processor: browserImageCanvasProcessor,
      });

      expect(htmlCanvasUsed).toBe(true);
      expect(bitmapClosed).toBe(true);
      expect(result.mimeType).toBe("image/webp");
      expect(result.width).toBe(800);
      expect(result.height).toBe(800);
      expect(fakeCtx.clearRect).toHaveBeenCalledWith(0, 0, 800, 800);
    } finally {
      Object.defineProperty(globalThis, "createImageBitmap", {
        configurable: true,
        writable: true,
        value: originalCreateImageBitmap,
      });
      Object.defineProperty(globalThis, "OffscreenCanvas", {
        configurable: true,
        writable: true,
        value: originalOffscreenCanvas,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: originalDocument,
      });
    }
  });
});

describe("QA-07 — Configuración fail-closed de Cloudinary y lista blanca de URLs", () => {
  it("falla de forma segura (fail-closed) cuando faltan variables públicas de Cloudinary o son inválidas", () => {
    expect(() =>
      parseCloudinaryConfig({
        NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "",
        NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "montemar_unsigned",
      }),
    ).toThrow(MediaConfigurationError);

    expect(() =>
      parseCloudinaryConfig({
        NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "montemar-staging",
        NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "",
      }),
    ).toThrow(MediaConfigurationError);

    expect(() =>
      parseCloudinaryConfig({
        NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "montemar/invalido",
        NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "montemar_unsigned",
      }),
    ).toThrow(MediaConfigurationError);

    expect(
      parseCloudinaryConfig({
        NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "montemar-prod",
        NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "montemar_prod_unsigned",
      }),
    ).toEqual({
      cloudName: "montemar-prod",
      uploadPreset: "montemar_prod_unsigned",
    });

    // Verifica lectura fail-closed directa desde process.env en getCloudinaryConfig()
    const prevCloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const prevPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
    try {
      delete process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      delete process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
      expect(() => getCloudinaryConfig()).toThrow(MediaConfigurationError);

      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "montemar-local";
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET = "montemar_local_preset";
      expect(getCloudinaryConfig()).toEqual({
        cloudName: "montemar-local",
        uploadPreset: "montemar_local_preset",
      });
    } finally {
      if (prevCloudName === undefined) {
        delete process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      } else {
        process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = prevCloudName;
      }
      if (prevPreset === undefined) {
        delete process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
      } else {
        process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET = prevPreset;
      }
    }
  });

  it("valida estrictamente la lista blanca de URLs Cloudinary conforme a docs/04_SECURITY_PROTOCOL.md §3 y firestore.rules", () => {
    const cloudName = "montemar-prod";

    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/v1733240000/montemar/prod/perfume-01.webp",
        cloudName,
      ),
    ).toBe(true);

    // Rechaza otro cloud_name
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/otro-cloud/image/upload/v1/foto.webp",
        cloudName,
      ),
    ).toBe(false);

    // Rechaza HTTP no cifrado
    expect(
      isValidCloudinaryUploadUrl(
        "http://res.cloudinary.com/montemar-prod/image/upload/v1/foto.webp",
        cloudName,
      ),
    ).toBe(false);

    // Rechaza dominios externos, javascript:, data:
    expect(
      isValidCloudinaryUploadUrl("https://evil.example.com/foto.webp", cloudName),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl("javascript:alert(1)", cloudName),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl("data:image/webp;base64,AAAA", cloudName),
    ).toBe(false);

    // Rechaza path traversal (.. crudo y codificado), espacios y rutas fuera de /image/upload/
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/../raw/upload/x.webp",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/%2e%2e/x.webp",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/con espacio.webp",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/raw/upload/v1/archivo.exe",
        cloudName,
      ),
    ).toBe(false);

    // Rechaza query strings, fragmentos, doble codificación y doble barra
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/v1/foto.webp?tracker=1",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/v1/foto.webp#hash",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/%252e%252e/foto.webp",
        cloudName,
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload//v1/foto.webp",
        cloudName,
      ),
    ).toBe(false);

    expect(() =>
      assertValidCloudinaryUploadUrl(
        "https://res.cloudinary.com/otro-cloud/image/upload/v1/foto.webp",
        cloudName,
      ),
    ).toThrow(MediaUploadError);
  });
});

describe("QA-07 — CloudinaryMediaStorageAdapter y uploadCatalogImage", () => {
  it("comprime PNG 2400×2400, sube solo file + upload_preset (cero secretos) y valida secure_url", async () => {
    const png2400 = createMockPngFile(2400, 2400, {
      name: "Oud Royale.png",
      hasAlpha: true,
    });

    let capturedUrl = "";
    let capturedFormData: FormData | null = null;

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      capturedUrl = String(input);
      capturedFormData = init?.body instanceof FormData ? init.body : null;

      return new Response(
        JSON.stringify({
          secure_url:
            "https://res.cloudinary.com/montemar-staging/image/upload/v1733241000/montemar/staging/oud-royale.webp",
          public_id: "montemar/staging/oud-royale",
          width: 800,
          height: 800,
          bytes: 69632,
          format: "webp",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const adapter = new CloudinaryMediaStorageAdapter({
      config: {
        cloudName: "montemar-staging",
        uploadPreset: "montemar_staging_unsigned",
      },
      fetchImpl: mockFetch,
      compressorOptions: {
        processor: createDeterministicCanvasProcessor(),
      },
    });

    const result = await uploadCatalogImage(png2400, undefined, adapter);

    expect(capturedUrl).toBe(
      "https://api.cloudinary.com/v1_1/montemar-staging/image/upload",
    );
    expect(capturedFormData).not.toBeNull();

    const keys = Array.from(capturedFormData!.keys());
    expect(keys.sort()).toEqual(["file", "upload_preset"]);
    expect(capturedFormData!.get("upload_preset")).toBe(
      "montemar_staging_unsigned",
    );
    expect(capturedFormData!.get("api_secret")).toBeNull();
    expect(capturedFormData!.get("api_key")).toBeNull();
    expect(capturedFormData!.get("signature")).toBeNull();

    const uploadedFile = capturedFormData!.get("file");
    expect(uploadedFile).toBeInstanceOf(File);
    expect((uploadedFile as File).type).toBe("image/webp");
    expect((uploadedFile as File).name).toBe("Oud-Royale.webp");

    expect(result).toEqual({
      url: "https://res.cloudinary.com/montemar-staging/image/upload/v1733241000/montemar/staging/oud-royale.webp",
      publicId: "montemar/staging/oud-royale",
      width: 800,
      height: 800,
      bytes: 69632,
      format: "webp",
    });
  });

  it("rechaza la subida si Cloudinary devuelve una URL fuera de la lista blanca o un error HTTP", async () => {
    const png = createMockPngFile(1200, 1200);

    const maliciousUrlFetch: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          secure_url:
            "https://res.cloudinary.com/attacker-cloud/image/upload/v1/malicious.webp",
          format: "webp",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const adapterBadUrl = new CloudinaryMediaStorageAdapter({
      config: {
        cloudName: "montemar-staging",
        uploadPreset: "montemar_staging_unsigned",
      },
      fetchImpl: maliciousUrlFetch,
      compressorOptions: {
        processor: createDeterministicCanvasProcessor(),
      },
    });

    await expect(
      adapterBadUrl.uploadProductImage(png),
    ).rejects.toThrow(MediaUploadError);

    const httpErrorFetch: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { message: "Invalid upload preset" } }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    });

    const adapterHttpError = new CloudinaryMediaStorageAdapter({
      config: {
        cloudName: "montemar-staging",
        uploadPreset: "montemar_staging_unsigned",
      },
      fetchImpl: httpErrorFetch,
      compressorOptions: {
        processor: createDeterministicCanvasProcessor(),
      },
    });

    await expect(
      adapterHttpError.uploadProductImage(png),
    ).rejects.toThrow(/Invalid upload preset/);
  });

  it("invoca globalThis.fetch preservando el receptor global (evita TypeError: Illegal invocation en navegadores)", async () => {
    const png = createMockPngFile(1200, 1200);
    const originalFetch = globalThis.fetch;

    const browserStrictFetch = function (
      this: unknown,
      input: RequestInfo | URL,
    ): Promise<Response> {
      if (this !== globalThis) {
        throw new TypeError(
          "Failed to execute 'fetch' on 'Window': Illegal invocation",
        );
      }
      expect(String(input)).toBe(
        "https://api.cloudinary.com/v1_1/montemar-staging/image/upload",
      );
      return Promise.resolve(
        new Response(
          JSON.stringify({
            secure_url:
              "https://res.cloudinary.com/montemar-staging/image/upload/v1/ok.webp",
            format: "webp",
            width: 800,
            height: 800,
            bytes: 40000,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    } as typeof fetch;

    try {
      globalThis.fetch = browserStrictFetch;

      const adapter = new CloudinaryMediaStorageAdapter({
        config: {
          cloudName: "montemar-staging",
          uploadPreset: "montemar_staging_unsigned",
        },
        compressorOptions: {
          processor: createDeterministicCanvasProcessor(),
        },
      });

      const result = await adapter.uploadProductImage(png);
      expect(result.url).toBe(
        "https://res.cloudinary.com/montemar-staging/image/upload/v1/ok.webp",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
