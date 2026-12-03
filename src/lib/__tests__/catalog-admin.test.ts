import { describe, expect, it } from "vitest";
import {
  buildCatalogPublicPayload,
  countCatalogByCategory,
  filterAdminCatalogRecords,
  formatPublicPriceUsd,
  mergeAdminCatalogRecords,
  summarizeAdminCatalog,
} from "@/lib/catalog/catalog-helpers";
import {
  DEFAULT_QR_PNG_SIZE_PX,
  generateCatalogQrDataUrl,
  generateCatalogQrSvg,
  resolveCatalogPublicUrl,
} from "@/lib/catalog/qr-generator";
import {
  buildWhatsappInquiryUrl,
  catalogItemUpdateInputSchema,
  normalizeWhatsappNumber,
  publicBrandSettingsInputSchema,
} from "@/lib/validators/catalog";
import type { CatalogPublicItem } from "@/types/catalog";
import {
  FORBIDDEN_FINANCIAL_FIELDS,
  type InventoryItem,
} from "@/types/inventory";

function makeInventoryItem(
  overrides: Partial<InventoryItem> = {},
): InventoryItem {
  return {
    id: "item-1",
    ref: "ORIG-001",
    refNormalized: "ORIG-001",
    nombreIber: "KHAMRAH",
    nombreReal: "Khamrah Eau de Parfum",
    brand: "Lattafa",
    category: "ORIGINAL",
    subCategory: null,
    unitType: "UNIT",
    stockBodega: 12,
    minStockBodega: 2,
    gender: "UNISEX",
    capacityMl: 100,
    olfactoryFamily: "GOURMAND_DULCE",
    aromaDescription: "Cálido, especiado y dulce con fondo ambarado.",
    topNotes: "Canela, nuez moscada, bergamota",
    heartNotes: "Dátiles, praliné, nardos",
    baseNotes: "Vainilla, haba tonka, madera de ámbar",
    intensity: "INTENSA",
    occasion: "NOCHE",
    imageUrl:
      "https://res.cloudinary.com/montemar-prod/image/upload/v1/khamrah.webp",
    isPublished: true,
    active: true,
    updatedAt: null,
    ...overrides,
  };
}

describe("T4.2 — Validadores de configuración pública y WhatsApp", () => {
  it("normaliza números internacionales de WhatsApp y codifica consultas de forma segura", () => {
    expect(normalizeWhatsappNumber("+506 8888-9999")).toBe("50688889999");

    const url = buildWhatsappInquiryUrl(
      "+506 8888-9999",
      "Hola, consulto por Khamrah & 100ml?",
    );
    expect(url).toBe(
      "https://wa.me/50688889999?text=Hola%2C%20consulto%20por%20Khamrah%20%26%20100ml%3F",
    );
    expect(buildWhatsappInquiryUrl("12345", "Hola")).toBeNull();
  });

  it("valida settings_public/brand manteniendo precios ocultos por defecto (RN-06)", () => {
    const parsed = publicBrandSettingsInputSchema.parse({
      companyName: "  Montemar Parfums  ",
      whatsappNumber: "+57 (300) 123-4567",
      catalogBaseUrl: "https://montemar-prod.web.app/",
    });

    expect(parsed).toEqual({
      companyName: "Montemar Parfums",
      whatsappNumber: "573001234567",
      showPublicPricesGlobal: false,
      catalogBaseUrl: "https://montemar-prod.web.app",
    });

    expect(() =>
      publicBrandSettingsInputSchema.parse({
        companyName: "Montemar",
        whatsappNumber: "123",
        catalogBaseUrl: "https://montemar-prod.web.app",
      }),
    ).toThrow();

    expect(() =>
      publicBrandSettingsInputSchema.parse({
        companyName: "Montemar",
        whatsappNumber: "",
        catalogBaseUrl: "javascript:alert(1)",
      }),
    ).toThrow();
  });
});

describe("T4.2 — Validación editorial, perfil olfativo y aislamiento financiero (RN-01, RN-06)", () => {
  it("exige precio público válido cuando showPublicPrice está activo y limpia perfil olfativo en ENVASE", () => {
    const invalidShowPrice = catalogItemUpdateInputSchema.safeParse({
      itemId: "item-1",
      displayName: "Khamrah",
      category: "ORIGINAL",
      publicPriceUsd: null,
      showPublicPrice: true,
      isPublished: true,
    });
    expect(invalidShowPrice.success).toBe(false);

    const parsedEnvase = catalogItemUpdateInputSchema.parse({
      itemId: "env-1",
      displayName: "Botella 100ml Dorada",
      brand: "Marca ignorada",
      category: "ENVASE",
      gender: "DAMA",
      capacityMl: 100,
      olfactoryFamily: "FLORAL",
      aromaDescription: "Debe limpiarse en ENVASE",
      topNotes: "Rosa",
      heartNotes: "Jazmín",
      baseNotes: "Almizcle",
      intensity: "MODERADA",
      occasion: "DIA",
      publicPriceUsd: 4.556,
      showPublicPrice: true,
      isPublished: true,
    });

    expect(parsedEnvase.brand).toBe("");
    expect(parsedEnvase.gender).toBeNull();
    expect(parsedEnvase.capacityMl).toBe(100);
    expect(parsedEnvase.olfactoryFamily).toBeNull();
    expect(parsedEnvase.aromaDescription).toBe("");
    expect(parsedEnvase.topNotes).toBe("");
    expect(parsedEnvase.heartNotes).toBe("");
    expect(parsedEnvase.baseNotes).toBe("");
    expect(parsedEnvase.intensity).toBeNull();
    expect(parsedEnvase.occasion).toBeNull();
    expect(parsedEnvase.publicPriceUsd).toBe(4.56);
    expect(parsedEnvase.showPublicPrice).toBe(true);
  });

  it("construye proyecciones catalog_public sin ningún campo financiero interno ni stockBodega", () => {
    const item = makeInventoryItem();
    const payload = buildCatalogPublicPayload(item);

    const keys = Object.keys(payload);
    for (const forbidden of FORBIDDEN_FINANCIAL_FIELDS) {
      expect(keys).not.toContain(forbidden);
    }
    expect(keys).not.toContain("stockBodega");
    expect(keys).not.toContain("minStockBodega");
    expect(payload.showPublicPrice).toBe(false);
    expect(payload.publicPriceUsd).toBeNull();
    expect(formatPublicPriceUsd(payload.publicPriceUsd)).toBe("—");
    expect(formatPublicPriceUsd(42.5)).toBe("$42.50");
  });

  it("fusiona, resume y filtra registros del catálogo por categoría, publicación, foto, familia y notas", () => {
    const original = makeInventoryItem({
      id: "orig-1",
      isPublished: true,
    });
    const envase = makeInventoryItem({
      id: "env-1",
      ref: "LZ-698",
      nombreReal: "Frasco Cilíndrico 100ml",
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
      imageUrl: "",
      isPublished: false,
    });
    const inactive = makeInventoryItem({
      id: "old-1",
      active: false,
    });

    const catalogDocs: CatalogPublicItem[] = [
      {
        id: "orig-1",
        ...buildCatalogPublicPayload(original, {
          publicPriceUsd: 55,
          showPublicPrice: true,
          isPublished: true,
          sortOrder: 1,
        }),
        updatedAt: null,
      },
    ];

    const merged = mergeAdminCatalogRecords(
      [envase, original, inactive],
      catalogDocs,
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]?.item.id).toBe("orig-1");
    expect(merged[0]?.publicPriceUsd).toBe(55);
    expect(merged[1]?.item.id).toBe("env-1");

    expect(countCatalogByCategory(merged)).toEqual({
      ALL: 2,
      ORIGINAL: 1,
      REPLICA: 0,
      ENVASE: 1,
      ESENCIA: 0,
    });

    expect(summarizeAdminCatalog(merged)).toEqual({
      totalActive: 2,
      publishedCount: 1,
      withImageCount: 1,
      withOlfactoryCount: 1,
    });

    // Búsqueda por notas olfativas sin acentos ("datiles")
    const byNote = filterAdminCatalogRecords(merged, {
      search: "datiles",
      category: "ALL",
      publication: "PUBLISHED",
      media: "WITH_IMAGE",
      olfactoryFamily: "GOURMAND_DULCE",
    });
    expect(byNote.map((r) => r.item.id)).toEqual(["orig-1"]);

    const withoutImage = filterAdminCatalogRecords(merged, {
      search: "",
      category: "ENVASE",
      publication: "HIDDEN",
      media: "WITHOUT_IMAGE",
      olfactoryFamily: "ALL",
    });
    expect(withoutImage.map((r) => r.item.id)).toEqual(["env-1"]);
  });
});

describe("T4.2 — Generación de Código QR en alta resolución (HU-5.3)", () => {
  it("resuelve y valida la URL pública del catálogo para el QR", () => {
    expect(
      resolveCatalogPublicUrl(
        "https://montemar-prod.web.app/",
        "http://localhost:3000",
      ),
    ).toBe("https://montemar-prod.web.app");

    expect(
      resolveCatalogPublicUrl("", "https://montemar-staging.web.app/"),
    ).toBe("https://montemar-staging.web.app");

    expect(() => resolveCatalogPublicUrl("", "")).toThrow();
    expect(() =>
      resolveCatalogPublicUrl("javascript:alert(1)", ""),
    ).toThrow();
  });

  it("genera PNG de alta resolución (1024×1024) y SVG con los colores de marca Montemar", async () => {
    const targetUrl = "https://montemar-prod.web.app";

    const dataUrl = await generateCatalogQrDataUrl(targetUrl);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);

    const base64 = dataUrl.slice("data:image/png;base64,".length);
    const pngBytes = Buffer.from(base64, "base64");

    // Firma PNG válida + lectura de ancho/alto en chunk IHDR
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50);
    expect(pngBytes[2]).toBe(0x4e);
    expect(pngBytes[3]).toBe(0x47);
    const width = pngBytes.readUInt32BE(16);
    const height = pngBytes.readUInt32BE(20);
    expect(width).toBe(DEFAULT_QR_PNG_SIZE_PX);
    expect(height).toBe(DEFAULT_QR_PNG_SIZE_PX);

    const svg = await generateCatalogQrSvg(targetUrl);
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#022611");
  });
});
