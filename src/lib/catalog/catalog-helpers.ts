import { getInventoryDisplayName } from "@/lib/inventory/inventory-helpers";
import { roundUsd } from "@/lib/inventory/units-and-money";
import type {
  AdminCatalogFilterOptions,
  AdminCatalogRecord,
  CatalogCategoryFilter,
  CatalogPublicItem,
  CatalogPublicPayload,
} from "@/types/catalog";
import {
  OLFACTORY_FAMILY_LABELS,
  type InventoryItem,
  type OlfactoryProfile,
} from "@/types/inventory";

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function hasOlfactoryProfile(profile: OlfactoryProfile): boolean {
  return Boolean(
    profile.olfactoryFamily ||
      profile.aromaDescription.trim().length > 0 ||
      profile.topNotes.trim().length > 0 ||
      profile.heartNotes.trim().length > 0 ||
      profile.baseNotes.trim().length > 0 ||
      profile.intensity ||
      profile.occasion,
  );
}

export function formatPublicPriceUsd(
  publicPriceUsd: number | null | undefined,
): string {
  if (
    publicPriceUsd === null ||
    publicPriceUsd === undefined ||
    !Number.isFinite(publicPriceUsd)
  ) {
    return "—";
  }
  return `$${roundUsd(publicPriceUsd).toFixed(2)}`;
}

/**
 * Construye una proyección limpia de `catalog_public/{itemId}` garantizando por
 * construcción el aislamiento financiero (`RN-01`, `RN-06`): cero `precio1Usd`,
 * cero `stockBodega`, y `showPublicPrice = false` por defecto.
 */
export function buildCatalogPublicPayload(
  item: Pick<
    InventoryItem,
    | "ref"
    | "nombreReal"
    | "nombreIber"
    | "subCategory"
    | "brand"
    | "category"
    | "gender"
    | "capacityMl"
    | "olfactoryFamily"
    | "aromaDescription"
    | "topNotes"
    | "heartNotes"
    | "baseNotes"
    | "intensity"
    | "occasion"
    | "imageUrl"
    | "isPublished"
  >,
  overrides: Partial<
    Pick<
      CatalogPublicPayload,
      | "displayName"
      | "brand"
      | "gender"
      | "capacityMl"
      | "olfactoryFamily"
      | "aromaDescription"
      | "topNotes"
      | "heartNotes"
      | "baseNotes"
      | "intensity"
      | "occasion"
      | "imageUrl"
      | "publicPriceUsd"
      | "showPublicPrice"
      | "isPublished"
      | "sortOrder"
    >
  > = {},
): CatalogPublicPayload {
  const isEnvase = item.category === "ENVASE";
  const isEsencia = item.category === "ESENCIA";

  const rawPrice =
    overrides.publicPriceUsd !== undefined ? overrides.publicPriceUsd : null;
  const publicPriceUsd =
    rawPrice !== null && Number.isFinite(rawPrice) && rawPrice >= 0
      ? roundUsd(rawPrice)
      : null;

  const showPublicPrice =
    publicPriceUsd !== null && overrides.showPublicPrice === true;

  const displayName =
    overrides.displayName && overrides.displayName.trim().length > 0
      ? overrides.displayName.trim()
      : getInventoryDisplayName(item);

  return {
    ref: item.ref,
    displayName,
    brand: isEnvase ? "" : (overrides.brand ?? item.brand).trim(),
    category: item.category,
    gender: isEnvase
      ? null
      : overrides.gender !== undefined
        ? overrides.gender
        : item.gender,
    capacityMl: isEsencia
      ? null
      : overrides.capacityMl !== undefined
        ? overrides.capacityMl
        : item.capacityMl,
    olfactoryFamily: isEnvase
      ? null
      : overrides.olfactoryFamily !== undefined
        ? overrides.olfactoryFamily
        : item.olfactoryFamily,
    aromaDescription: isEnvase
      ? ""
      : (overrides.aromaDescription ?? item.aromaDescription).trim(),
    topNotes: isEnvase ? "" : (overrides.topNotes ?? item.topNotes).trim(),
    heartNotes: isEnvase
      ? ""
      : (overrides.heartNotes ?? item.heartNotes).trim(),
    baseNotes: isEnvase ? "" : (overrides.baseNotes ?? item.baseNotes).trim(),
    intensity: isEnvase
      ? null
      : overrides.intensity !== undefined
        ? overrides.intensity
        : item.intensity,
    occasion: isEnvase
      ? null
      : overrides.occasion !== undefined
        ? overrides.occasion
        : item.occasion,
    imageUrl: (overrides.imageUrl ?? item.imageUrl).trim(),
    publicPriceUsd,
    showPublicPrice,
    isPublished:
      overrides.isPublished !== undefined
        ? overrides.isPublished
        : item.isPublished,
    sortOrder:
      typeof overrides.sortOrder === "number" &&
      Number.isInteger(overrides.sortOrder) &&
      overrides.sortOrder >= 0
        ? overrides.sortOrder
        : 0,
  };
}

/**
 * Fusiona los productos operativos (`inventory_items`, sin costos) con sus
 * documentos públicos (`catalog_public`) para el gestor Admin del Catálogo.
 */
export function mergeAdminCatalogRecords(
  items: ReadonlyArray<InventoryItem>,
  catalogDocs: ReadonlyArray<CatalogPublicItem>,
): AdminCatalogRecord[] {
  const catalogById = new Map<string, CatalogPublicItem>();
  for (const doc of catalogDocs) {
    catalogById.set(doc.id, doc);
  }

  return items
    .filter((item) => item.active)
    .map((item) => {
      const catalog = catalogById.get(item.id) ?? null;
      const displayName =
        catalog && catalog.displayName.trim().length > 0
          ? catalog.displayName
          : getInventoryDisplayName(item);
      const imageUrl =
        catalog && catalog.imageUrl.trim().length > 0
          ? catalog.imageUrl
          : item.imageUrl;
      const isPublished =
        catalog !== null ? catalog.isPublished : item.isPublished;

      return {
        item,
        catalog,
        displayName,
        isPublished,
        imageUrl,
        publicPriceUsd: catalog?.publicPriceUsd ?? null,
        showPublicPrice: catalog?.showPublicPrice ?? false,
        sortOrder: catalog?.sortOrder ?? 0,
      };
    })
    .sort((a, b) => {
      if (a.isPublished !== b.isPublished) {
        return a.isPublished ? -1 : 1;
      }
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.displayName.localeCompare(b.displayName, "es");
    });
}

export function countCatalogByCategory(
  records: ReadonlyArray<AdminCatalogRecord>,
): Record<CatalogCategoryFilter, number> {
  const counts: Record<CatalogCategoryFilter, number> = {
    ALL: records.length,
    ORIGINAL: 0,
    REPLICA: 0,
    ENVASE: 0,
    ESENCIA: 0,
  };

  for (const record of records) {
    counts[record.item.category]++;
  }

  return counts;
}

export interface AdminCatalogSummary {
  totalActive: number;
  publishedCount: number;
  withImageCount: number;
  withOlfactoryCount: number;
}

export function summarizeAdminCatalog(
  records: ReadonlyArray<AdminCatalogRecord>,
): AdminCatalogSummary {
  let publishedCount = 0;
  let withImageCount = 0;
  let withOlfactoryCount = 0;

  for (const record of records) {
    if (record.isPublished) publishedCount++;
    if (record.imageUrl.trim().length > 0) withImageCount++;
    if (
      record.item.category !== "ENVASE" &&
      hasOlfactoryProfile(record.catalog ?? record.item)
    ) {
      withOlfactoryCount++;
    }
  }

  return {
    totalActive: records.length,
    publishedCount,
    withImageCount,
    withOlfactoryCount,
  };
}

export function filterAdminCatalogRecords(
  records: ReadonlyArray<AdminCatalogRecord>,
  filters: AdminCatalogFilterOptions,
): AdminCatalogRecord[] {
  const normalizedQuery = normalizeSearchText(filters.search);

  return records.filter((record) => {
    const { item, catalog } = record;

    if (filters.category !== "ALL" && item.category !== filters.category) {
      return false;
    }

    if (filters.publication === "PUBLISHED" && !record.isPublished) {
      return false;
    }
    if (filters.publication === "HIDDEN" && record.isPublished) {
      return false;
    }

    const hasImage = record.imageUrl.trim().length > 0;
    if (filters.media === "WITH_IMAGE" && !hasImage) {
      return false;
    }
    if (filters.media === "WITHOUT_IMAGE" && hasImage) {
      return false;
    }

    const effectiveFamily = catalog?.olfactoryFamily ?? item.olfactoryFamily;
    if (
      filters.olfactoryFamily !== "ALL" &&
      effectiveFamily !== filters.olfactoryFamily
    ) {
      return false;
    }

    if (normalizedQuery.length > 0) {
      const familyLabel = effectiveFamily
        ? OLFACTORY_FAMILY_LABELS[effectiveFamily]
        : "";
      const haystack = normalizeSearchText(
        [
          item.ref,
          record.displayName,
          catalog?.brand ?? item.brand,
          item.nombreReal,
          item.nombreIber,
          familyLabel,
          catalog?.aromaDescription ?? item.aromaDescription,
          catalog?.topNotes ?? item.topNotes,
          catalog?.heartNotes ?? item.heartNotes,
          catalog?.baseNotes ?? item.baseNotes,
        ].join(" "),
      );
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}
