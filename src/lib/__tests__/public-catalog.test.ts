import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildGeneralWhatsappUrl,
  buildProductWhatsappUrl,
  countPublishedBySection,
  filterPublicCatalogItems,
  listAvailableCapacitiesMl,
  pickInitialPublicSection,
  shouldDisplayPublicPrice,
} from "@/lib/catalog/public-catalog-helpers";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";

function makePublicItem(
  overrides: Partial<CatalogPublicItem> = {},
): CatalogPublicItem {
  return {
    id: "pub-1",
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

describe("T4.3 — Regla RN-06 y visibilidad de Precio Público", () => {
  it("oculta el precio público por defecto salvo que tanto la configuración global como el producto lo habiliten", () => {
    const item = makePublicItem({ publicPriceUsd: 48, showPublicPrice: true });

    expect(
      shouldDisplayPublicPrice(item, { showPublicPricesGlobal: false }),
    ).toBe(false);

    expect(
      shouldDisplayPublicPrice(
        { publicPriceUsd: 48, showPublicPrice: false },
        { showPublicPricesGlobal: true },
      ),
    ).toBe(false);

    expect(
      shouldDisplayPublicPrice(
        { publicPriceUsd: null, showPublicPrice: true },
        { showPublicPricesGlobal: true },
      ),
    ).toBe(false);

    expect(
      shouldDisplayPublicPrice(item, { showPublicPricesGlobal: true }),
    ).toBe(true);
  });
});

describe("T4.3 — Secciones, filtros y ordenamiento del Catálogo Público", () => {
  const catalogItems: CatalogPublicItem[] = [
    makePublicItem({
      id: "orig-1",
      displayName: "Khamrah Eau de Parfum",
      category: "ORIGINAL",
      gender: "UNISEX",
      olfactoryFamily: "GOURMAND_DULCE",
      sortOrder: 2,
    }),
    makePublicItem({
      id: "orig-hidden",
      displayName: "Borrador Oculto",
      category: "ORIGINAL",
      isPublished: false,
    }),
    makePublicItem({
      id: "rep-1",
      ref: "REP-10",
      displayName: "Sauvage Inspiración",
      brand: "Montemar",
      category: "REPLICA",
      gender: "CABALLERO",
      olfactoryFamily: "AROMATICA_FOUGERE",
      topNotes: "Bergamota de Calabria, pimienta",
      heartNotes: "Lavanda, geranio",
      baseNotes: "Ambroxan, cedro",
    }),
    makePublicItem({
      id: "env-100",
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
    }),
    makePublicItem({
      id: "env-30",
      ref: "LZ-30",
      displayName: "Frasco Viajero 30 ml",
      brand: "",
      category: "ENVASE",
      gender: null,
      capacityMl: 30,
      olfactoryFamily: null,
      aromaDescription: "",
      topNotes: "",
      heartNotes: "",
      baseNotes: "",
    }),
    makePublicItem({
      id: "es-z",
      ref: "2001",
      displayName: "Yara",
      brand: "Montemar",
      category: "ESENCIA",
      gender: "DAMA",
      capacityMl: null,
      olfactoryFamily: "FLORAL",
      aromaDescription: "Suave bouquet floral cremoso.",
      topNotes: "Orquídea, mandarina",
      heartNotes: "Acorde gourmand, frutas tropicales",
      baseNotes: "Vainilla, sándalo",
    }),
    makePublicItem({
      id: "es-a",
      ref: "2002",
      displayName: "212 VIP Men",
      brand: "Montemar",
      category: "ESENCIA",
      gender: "CABALLERO",
      capacityMl: null,
      olfactoryFamily: "ORIENTAL_AMBAR",
      aromaDescription: "Fresco y nocturno con notas especiadas.",
      topNotes: "Lima, menta",
      heartNotes: "Jengibre, especias",
      baseNotes: "Ámbar, cuero",
    }),
  ];

  it("cuenta únicamente ítems publicados por sección y selecciona la sección inicial disponible", () => {
    expect(countPublishedBySection(catalogItems)).toEqual({
      ORIGINAL: 1,
      REPLICA: 1,
      ENVASE: 2,
      ESENCIA: 2,
    });

    expect(pickInitialPublicSection(catalogItems)).toBe("ORIGINAL");
    expect(
      pickInitialPublicSection(
        catalogItems.filter((item) => item.category === "ESENCIA"),
      ),
    ).toBe("ESENCIA");
  });

  it("lista capacidades ordenadas en Envases y filtra correctamente por ml", () => {
    expect(listAvailableCapacitiesMl(catalogItems, "ENVASE")).toEqual([30, 100]);

    const only30 = filterPublicCatalogItems(catalogItems, {
      section: "ENVASE",
      search: "",
      gender: "ALL",
      capacityMl: 30,
      olfactoryFamily: "ALL",
    });
    expect(only30.map((i) => i.id)).toEqual(["env-30"]);
  });

  it("filtra fragancias por género, familia olfativa y notas sin acentos, y ordena Esencias alfabéticamente", () => {
    const byNotes = filterPublicCatalogItems(catalogItems, {
      section: "ORIGINAL",
      search: "datiles",
      gender: "UNISEX",
      capacityMl: "ALL",
      olfactoryFamily: "GOURMAND_DULCE",
    });
    expect(byNotes.map((i) => i.id)).toEqual(["orig-1"]);

    const allEssences = filterPublicCatalogItems(catalogItems, {
      section: "ESENCIA",
      search: "",
      gender: "ALL",
      capacityMl: "ALL",
      olfactoryFamily: "ALL",
    });
    expect(allEssences.map((i) => i.displayName)).toEqual([
      "212 VIP Men",
      "Yara",
    ]);

    const damaFloral = filterPublicCatalogItems(catalogItems, {
      section: "ESENCIA",
      search: "",
      gender: "DAMA",
      capacityMl: "ALL",
      olfactoryFamily: "FLORAL",
    });
    expect(damaFloral.map((i) => i.id)).toEqual(["es-z"]);
  });
});

describe("T4.3 — Enlaces de WhatsApp y ausencia de accesos Admin/Login en Catálogo Público", () => {
  it("genera enlaces wa.me codificados para consulta general y por producto", () => {
    const generalUrl = buildGeneralWhatsappUrl(baseSettings);
    expect(generalUrl).toContain("https://wa.me/50688889999?text=");
    expect(decodeURIComponent(generalUrl ?? "")).toContain("Montemar Parfums");

    const productUrl = buildProductWhatsappUrl(makePublicItem(), baseSettings);
    expect(productUrl).toContain("https://wa.me/50688889999?text=");
    const decoded = decodeURIComponent(productUrl ?? "");
    expect(decoded).toContain("Khamrah Eau de Parfum");
    expect(decoded).toContain("100 ml");
    expect(decoded).toContain("ORIG-001");

    expect(
      buildProductWhatsappUrl(makePublicItem(), {
        ...baseSettings,
        whatsappNumber: "",
      }),
    ).toBeNull();
  });

  it("no incluye enlaces ni accesos a /admin, /login, /pdv ni referencias a precio1Usd en la UI pública", () => {
    const publicDir = path.resolve(
      process.cwd(),
      "src/components/public-catalog",
    );
    const files = [
      "PublicCatalogHeader.tsx",
      "PublicCatalogView.tsx",
      "ProductCatalogCard.tsx",
      "EssenceEditorialList.tsx",
      "ProductDetailModal.tsx",
      "CatalogPdfModal.tsx",
    ];

    for (const file of files) {
      const content = readFileSync(path.join(publicDir, file), "utf8");
      expect(content).not.toMatch(/["']\/(admin|login|pdv)/);
      expect(content).not.toContain("precio1Usd");
      expect(content).not.toContain("inventory_costs");
      expect(content).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
