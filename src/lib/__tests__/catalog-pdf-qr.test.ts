import { deflateSync, inflateSync } from "node:zlib";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_QR_PNG_SIZE_PX,
  generateCatalogQrDataUrl,
  generateCatalogQrSvg,
  resolveCatalogPublicUrl,
} from "@/lib/catalog/qr-generator";
import {
  buildCatalogPdfDocument,
  buildCatalogPdfFilename,
  CATALOG_PDF_MAX_BYTES,
  CatalogPdfAbortError,
  choosePdfImageCompressionProfile,
  formatCatalogPdfFileSize,
  isSafePublicImageUrl,
  sanitizePdfText,
  type CatalogPdfImageAsset,
  type CatalogPdfImageLoader,
  type CatalogPdfProgress,
} from "@/lib/exports/catalog-pdf-export";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";

// =============================================================================
// Helpers deterministas de prueba (PDF text extractor + PNG sintético válido)
// =============================================================================

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i] ?? 0;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

/**
 * Crea un PNG RGB válido (comprimido con zlib) apto para incrustar directamente
 * en `jsPDF.addImage` en el entorno Node de Vitest.
 */
function createSyntheticPngDataUrl(
  width: number,
  height: number,
  seed: number,
  highEntropy = false,
): string {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  let lcgState = (seed * 2654435761 + 1013904223) >>> 0;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 3;
      if (highEntropy) {
        lcgState = (Math.imul(lcgState, 1664525) + 1013904223) >>> 0;
        raw[pxOffset] = (lcgState >>> 24) & 0xff;
        raw[pxOffset + 1] = (lcgState >>> 16) & 0xff;
        raw[pxOffset + 2] = (lcgState >>> 8) & 0xff;
      } else {
        raw[pxOffset] = (x * 7 + seed * 19) & 0xff;
        raw[pxOffset + 1] = (y * 11 + seed * 31) & 0xff;
        raw[pxOffset + 2] = ((x + y) * 5 + seed * 13) & 0xff;
      }
    }
  }

  const compressed = deflateSync(raw);
  const png = Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/**
 * Descomprime todos los streams `FlateDecode` de un PDF real generado con
 * `compress: true` para inspeccionar su contenido textual exacto en pruebas.
 */
function extractReadablePdfContent(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const rawLatin1 = buf.toString("latin1");
  const chunks: string[] = [rawLatin1];

  const streamMarker = Buffer.from("stream");
  const endStreamMarker = Buffer.from("endstream");
  let offset = 0;

  while (offset < buf.length) {
    const startIdx = buf.indexOf(streamMarker, offset);
    if (startIdx === -1) break;

    let dataStart = startIdx + streamMarker.length;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (buf[dataStart] === 0x0a) {
      dataStart += 1;
    } else {
      offset = startIdx + streamMarker.length;
      continue;
    }

    const endIdx = buf.indexOf(endStreamMarker, dataStart);
    if (endIdx === -1) break;

    const slice = buf.subarray(dataStart, endIdx);
    try {
      const inflated = inflateSync(slice);
      chunks.push(inflated.toString("latin1"));
    } catch {
      // Puede ser un stream de imagen o sin FlateDecode; ignorar
    }

    offset = endIdx + endStreamMarker.length;
  }

  return chunks.join("\n");
}

function makeItem(overrides: Partial<CatalogPublicItem> = {}): CatalogPublicItem {
  return {
    id: "item-1",
    ref: "ORIG-001",
    displayName: "Khamrah Eau de Parfum",
    brand: "Lattafa",
    category: "ORIGINAL",
    gender: "UNISEX",
    capacityMl: 100,
    olfactoryFamily: "GOURMAND_DULCE",
    aromaDescription: "Cálido, dulce y especiado con estela envolvente.",
    topNotes: "Canela, nuez moscada, bergamota",
    heartNotes: "Dátiles, praliné",
    baseNotes: "Vainilla, madera de ámbar",
    intensity: "INTENSA",
    occasion: "NOCHE",
    imageUrl:
      "https://res.cloudinary.com/montemar-prod/image/upload/v1/khamrah.webp",
    publicPriceUsd: 48,
    showPublicPrice: true,
    isPublished: true,
    sortOrder: 1,
    updatedAt: null,
    ...overrides,
  };
}

const baseSettings: PublicBrandSettings = {
  companyName: "Montemar Parfums",
  whatsappNumber: "50688889999",
  showPublicPricesGlobal: false,
  catalogBaseUrl: "https://montemar-prod.web.app",
  updatedAt: null,
};

describe("QA-08 — Catálogo PDF Editorial por Sección y Control de Peso < 5 MB (M7)", () => {
  it("genera un PDF filtrado de una sola sección (Perfumes Originales) con diseño editorial, notas olfativas y respeto a RN-06", async () => {
    const items: CatalogPublicItem[] = [
      makeItem({
        id: "orig-1",
        ref: "ORIG-001",
        displayName: "Khamrah Eau de Parfum",
        publicPriceUsd: 48,
        showPublicPrice: true,
      }),
      makeItem({
        id: "orig-hidden",
        ref: "ORIG-999",
        displayName: "Perfume Borrador No Publicado",
        isPublished: false,
      }),
      makeItem({
        id: "rep-1",
        ref: "REP-010",
        displayName: "Sauvage Inspiración Exclusiva",
        category: "REPLICA",
      }),
      makeItem({
        id: "env-1",
        ref: "LZ-100",
        displayName: "Frasco Cilíndrico 100 ml",
        brand: "",
        category: "ENVASE",
        gender: null,
        capacityMl: 100,
        olfactoryFamily: null,
        aromaDescription: "",
        topNotes: "",
        heartNotes: "",
        baseNotes: "",
        intensity: null,
        occasion: null,
      }),
      makeItem({
        id: "es-1",
        ref: "2001",
        displayName: "Esencia Yara Floral",
        category: "ESENCIA",
        gender: "DAMA",
        capacityMl: null,
      }),
    ];

    const smallPng = createSyntheticPngDataUrl(48, 48, 1);
    const mockLoader: CatalogPdfImageLoader = async () => ({
      dataUrl: smallPng,
      format: "PNG",
      width: 48,
      height: 48,
    });

    // 1) Con showPublicPricesGlobal = false (por defecto RN-06)
    const hiddenPricesResult = await buildCatalogPdfDocument({
      items,
      settings: { ...baseSettings, showPublicPricesGlobal: false },
      sections: ["ORIGINAL"],
      generatedAt: new Date("2026-12-03T12:00:00Z"),
      logoDataUrl: null,
      imageLoader: mockLoader,
    });

    expect(hiddenPricesResult.fileName).toBe(
      "Montemar_Catalogo_Perfumes_Originales.pdf",
    );
    expect(hiddenPricesResult.includedSections).toEqual(["ORIGINAL"]);
    expect(hiddenPricesResult.includedItemCount).toBe(1);
    expect(hiddenPricesResult.embeddedImageCount).toBe(1);
    expect(hiddenPricesResult.pageCount).toBe(2); // Portada + 1 página de Originales
    expect(hiddenPricesResult.sizeBytes).toBeLessThan(CATALOG_PDF_MAX_BYTES);

    const textHidden = extractReadablePdfContent(hiddenPricesResult.bytes);
    expect(textHidden.startsWith("%PDF-")).toBe(true);
    expect(textHidden).toContain("MONTEMAR PARFUMS");
    expect(textHidden).toContain("Perfumes Originales");
    expect(textHidden).toContain("Khamrah Eau de Parfum");
    expect(textHidden).toContain("Gourmand / Dulce");
    expect(textHidden).toContain("Salida: Canela, nuez moscada, bergamota");
    expect(textHidden).toContain("WhatsApp: +50688889999");
    expect(textHidden).toContain("https://montemar-prod.web.app");

    // Aislamiento de filtro y borradores
    expect(textHidden).not.toContain("Perfume Borrador No Publicado");
    expect(textHidden).not.toContain("Sauvage Inspiraci");
    expect(textHidden).not.toContain("Frasco Cil");
    expect(textHidden).not.toContain("Esencia Yara Floral");

    // RN-06: precio oculto por defecto
    expect(textHidden).not.toContain("$48.00");

    // 2) Con showPublicPricesGlobal = true -> muestra Precio Público solo en ítems habilitados
    const visiblePricesResult = await buildCatalogPdfDocument({
      items: [
        items[0]!,
        makeItem({
          id: "orig-2",
          ref: "ORIG-002",
          displayName: "Oud Satin Sin Precio",
          publicPriceUsd: 95,
          showPublicPrice: false,
          sortOrder: 2,
        }),
      ],
      settings: { ...baseSettings, showPublicPricesGlobal: true },
      sections: ["ORIGINAL"],
      generatedAt: new Date("2026-12-03T12:00:00Z"),
      logoDataUrl: null,
      imageLoader: mockLoader,
    });

    const textVisible = extractReadablePdfContent(visiblePricesResult.bytes);
    expect(textVisible).toContain("$48.00");
    expect(textVisible).toContain("Oud Satin Sin Precio");
    expect(textVisible).not.toContain("$95.00");
  });

  it("genera el catálogo completo a escala real (40 productos con fotos + 313 esencias) con peso < 5 MB y progreso en vivo", async () => {
    const fullCatalog: CatalogPublicItem[] = [];

    for (let i = 1; i <= 20; i++) {
      fullCatalog.push(
        makeItem({
          id: `orig-${i}`,
          ref: `ORIG-${String(i).padStart(3, "0")}`,
          displayName: `Original Montemar ${i}`,
          brand: "Lattafa",
          category: "ORIGINAL",
          imageUrl: `https://res.cloudinary.com/montemar-prod/image/upload/v1/orig-${i}.webp`,
          sortOrder: i,
        }),
      );
    }

    for (let i = 1; i <= 10; i++) {
      fullCatalog.push(
        makeItem({
          id: `rep-${i}`,
          ref: `REP-${String(i).padStart(3, "0")}`,
          displayName: `Réplica Premium ${i}`,
          brand: "Montemar",
          category: "REPLICA",
          gender: i % 2 === 0 ? "CABALLERO" : "DAMA",
          olfactoryFamily: "AMADERADA",
          imageUrl: `https://res.cloudinary.com/montemar-prod/image/upload/v1/rep-${i}.webp`,
          sortOrder: i,
        }),
      );
    }

    for (let i = 1; i <= 10; i++) {
      fullCatalog.push(
        makeItem({
          id: `env-${i}`,
          ref: `ENV-${String(i).padStart(3, "0")}`,
          displayName: `Frasco Cristal ${i * 10} ml`,
          brand: "",
          category: "ENVASE",
          gender: null,
          capacityMl: i % 3 === 0 ? 100 : i % 2 === 0 ? 60 : 30,
          olfactoryFamily: null,
          aromaDescription: "",
          topNotes: "",
          heartNotes: "",
          baseNotes: "",
          intensity: null,
          occasion: null,
          imageUrl: `https://res.cloudinary.com/montemar-prod/image/upload/v1/env-${i}.webp`,
          sortOrder: i,
        }),
      );
    }

    // 313 esencias (escala real de Inventario.xlsx)
    for (let i = 1; i <= 313; i++) {
      fullCatalog.push(
        makeItem({
          id: `es-${i}`,
          ref: `${1000 + i}`,
          displayName: `Esencia Colección ${String(314 - i).padStart(3, "0")}`,
          brand: "Montemar",
          category: "ESENCIA",
          gender: i % 3 === 0 ? "UNISEX" : i % 2 === 0 ? "CABALLERO" : "DAMA",
          capacityMl: null,
          olfactoryFamily: i % 2 === 0 ? "ORIENTAL_AMBAR" : "FLORAL",
          aromaDescription: "Acorde elegante de larga duración.",
          topNotes: "Bergamota, cardamomo",
          heartNotes: "Rosa, lavanda",
          baseNotes: "Ámbar, almizcle",
          imageUrl: "",
          sortOrder: i,
        }),
      );
    }

    // Simula 40 imágenes distintas optimizadas
    let counter = 0;
    const mockLoader: CatalogPdfImageLoader = async () => {
      counter++;
      const dataUrl = createSyntheticPngDataUrl(64, 64, counter);
      return {
        dataUrl,
        format: "PNG",
        width: 64,
        height: 64,
      };
    };

    const progressEvents: CatalogPdfProgress[] = [];

    const result = await buildCatalogPdfDocument({
      items: fullCatalog,
      settings: baseSettings,
      sections: ["ORIGINAL", "REPLICA", "ENVASE", "ESENCIA"],
      generatedAt: new Date("2026-12-03T12:00:00Z"),
      logoDataUrl: null,
      imageLoader: mockLoader,
      onProgress: (event) => progressEvents.push(event),
    });

    expect(result.fileName).toBe("Montemar_Catalogo_Completo.pdf");
    expect(result.includedSections).toEqual([
      "ORIGINAL",
      "REPLICA",
      "ENVASE",
      "ESENCIA",
    ]);
    expect(result.includedItemCount).toBe(353);
    expect(result.embeddedImageCount).toBe(40);
    expect(result.skippedImageCount).toBe(0);
    // KPI crítico del PRD & QA-08: peso final estrictamente < 5 MB
    expect(result.sizeBytes).toBeGreaterThan(20_000);
    expect(result.sizeBytes).toBeLessThan(CATALOG_PDF_MAX_BYTES);
    expect(result.pageCount).toBeGreaterThan(15);

    // Progreso multi-etapa reportado hasta el 100%
    const stages = new Set(progressEvents.map((ev) => ev.stage));
    expect(stages.has("preparing")).toBe(true);
    expect(stages.has("loading_images")).toBe(true);
    expect(stages.has("rendering")).toBe(true);
    expect(stages.has("finalizing")).toBe(true);
    expect(stages.has("done")).toBe(true);
    expect(progressEvents.at(-1)?.percent).toBe(100);

    const extracted = extractReadablePdfContent(result.bytes);
    expect(extracted).toContain("Original Montemar 1");
    expect(extracted).toContain("Frasco Cristal 10 ml");
    expect(extracted).toContain("Esencia Colecci");
    // Orden alfabético en Esencias: "001" aparece antes que "313"
    expect(extracted.indexOf("001")).toBeLessThan(extracted.indexOf("313"));
    // Cero filtraciones de campos financieros internos (RN-01)
    expect(extracted).not.toContain("precio1Usd");
    expect(extracted).not.toContain("stockBodega");
    expect(extracted).not.toContain("inventory_costs");
  });

  it("maneja imágenes caídas con marcador limpio, cancela con AbortSignal y ejecuta pase compacto si excede 5 MB", async () => {
    const items = [
      makeItem({
        id: "img-ok",
        displayName: "Perfume Con Foto",
        imageUrl:
          "https://res.cloudinary.com/montemar-prod/image/upload/v1/ok.webp",
      }),
      makeItem({
        id: "img-fail",
        displayName: "Perfume Sin Foto",
        imageUrl:
          "https://res.cloudinary.com/montemar-prod/image/upload/v1/broken.webp",
        sortOrder: 2,
      }),
    ];

    const fallbackPng = createSyntheticPngDataUrl(24, 24, 7);
    const partialLoader: CatalogPdfImageLoader = async (url) => {
      if (url.includes("broken")) {
        return null;
      }
      return {
        dataUrl: fallbackPng,
        format: "PNG",
        width: 24,
        height: 24,
      };
    };

    const resilientResult = await buildCatalogPdfDocument({
      items,
      settings: baseSettings,
      sections: ["ORIGINAL"],
      logoDataUrl: null,
      imageLoader: partialLoader,
    });

    expect(resilientResult.embeddedImageCount).toBe(1);
    expect(resilientResult.skippedImageCount).toBe(1);
    expect(resilientResult.sizeBytes).toBeLessThan(CATALOG_PDF_MAX_BYTES);

    // AbortSignal cancela antes de empezar
    const controller = new AbortController();
    controller.abort();
    await expect(
      buildCatalogPdfDocument({
        items,
        settings: baseSettings,
        sections: ["ORIGINAL"],
        logoDataUrl: null,
        imageLoader: partialLoader,
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(CatalogPdfAbortError);

    // Sección vacía rechaza con mensaje claro
    await expect(
      buildCatalogPdfDocument({
        items,
        settings: baseSettings,
        sections: ["ESENCIA"],
        logoDataUrl: null,
        imageLoader: partialLoader,
      }),
    ).rejects.toThrow("Selecciona al menos una sección con productos publicados.");

    // Verifica que el perfil de compresión baja dimensiones/calidad en modo compacto
    const normalProfile = choosePdfImageCompressionProfile(50, false);
    const compactProfile = choosePdfImageCompressionProfile(50, true);
    expect(compactProfile.maxDimensionPx).toBeLessThan(
      normalProfile.maxDimensionPx,
    );
    expect(compactProfile.quality).toBeLessThan(normalProfile.quality);

    // Helpers de nombre, tamaño, texto seguro y URL de imagen segura
    expect(
      buildCatalogPdfFilename(["ORIGINAL", "ESENCIA"], "Montemar Parfums"),
    ).toBe("Montemar_Catalogo_Originales_Esencias.pdf");
    expect(formatCatalogPdfFileSize(512_000)).toBe("500 KB");
    expect(formatCatalogPdfFileSize(2 * 1024 * 1024)).toBe("2.00 MB");
    expect(sanitizePdfText("Ámbar & Vainilla ✨\nNueva línea")).toBe(
      "Ámbar & Vainilla Nueva línea",
    );
    expect(
      isSafePublicImageUrl(
        "https://res.cloudinary.com/montemar-prod/image/upload/v1/foto.webp",
      ),
    ).toBe(true);
    expect(isSafePublicImageUrl("http://insecure.example/foto.webp")).toBe(
      false,
    );
    expect(isSafePublicImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafePublicImageUrl("https://user:pass@evil.example/a.webp")).toBe(
      false,
    );

    // Verifica además que el segundo pase compacto se dispara si el primer pase supera 5 MB
    const manyItems = Array.from({ length: 12 }, (_, idx) =>
      makeItem({
        id: `big-${idx}`,
        displayName: `Fragancia Pesada ${idx + 1}`,
        imageUrl: `https://res.cloudinary.com/montemar-prod/image/upload/v1/big-${idx}.webp`,
        sortOrder: idx + 1,
      }),
    );

    // Generamos PNGs de alta entropía (~500 KB cada uno) en el primer pase
    // para superar 5 MB con 12 fotos y verificar que se activa el pase compacto automáticamente
    const heavyNoisePng = createSyntheticPngDataUrl(420, 420, 99, true);
    const lightPng = createSyntheticPngDataUrl(32, 32, 3, false);
    const requestedMaxDims = new Set<number>();

    const adaptiveLoader: CatalogPdfImageLoader = async (_url, opts) => {
      requestedMaxDims.add(opts.maxDimensionPx);
      const asset: CatalogPdfImageAsset =
        opts.maxDimensionPx > 300
          ? { dataUrl: heavyNoisePng, format: "PNG", width: 420, height: 420 }
          : { dataUrl: lightPng, format: "PNG", width: 32, height: 32 };
      return asset;
    };

    const adaptiveResult = await buildCatalogPdfDocument({
      items: manyItems,
      settings: baseSettings,
      sections: ["ORIGINAL"],
      logoDataUrl: null,
      imageLoader: adaptiveLoader,
    });

    expect(adaptiveResult.sizeBytes).toBeLessThan(CATALOG_PDF_MAX_BYTES);
    expect(requestedMaxDims.size).toBe(2);
  });
});

describe("QA-08 — Código QR del Catálogo Público resolviendo a la URL exacta (M8)", () => {
  it("resuelve a la URL pública de producción y genera PNG 1024×1024 y SVG con la carga útil exacta", async () => {
    const publicUrl = resolveCatalogPublicUrl(
      "https://montemar-prod.web.app/",
      "http://localhost:3000",
    );

    expect(publicUrl).toBe("https://montemar-prod.web.app");
    expect(publicUrl).not.toContain("/admin");
    expect(publicUrl).not.toContain("/login");

    // Valida la carga útil exacta codificada en los segmentos QR (nivel H)
    const qrModel = QRCode.create(publicUrl, { errorCorrectionLevel: "H" });
    const decodedPayload = qrModel.segments
      .map((seg) => {
        if (!("data" in seg)) return "";
        const raw = seg.data as unknown;
        if (raw instanceof Uint8Array) {
          return Buffer.from(raw).toString("utf8");
        }
        return String(raw);
      })
      .join("");
    expect(decodedPayload).toBe(publicUrl);

    // Valida artefactos descargables PNG 1024×1024 y SVG de marca (#022611)
    const pngDataUrl = await generateCatalogQrDataUrl(publicUrl);
    expect(pngDataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const pngBytes = Buffer.from(
      pngDataUrl.slice("data:image/png;base64,".length),
      "base64",
    );
    expect(pngBytes.readUInt32BE(16)).toBe(DEFAULT_QR_PNG_SIZE_PX);
    expect(pngBytes.readUInt32BE(20)).toBe(DEFAULT_QR_PNG_SIZE_PX);

    const svg = await generateCatalogQrSvg(publicUrl);
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#022611");
  });
});
