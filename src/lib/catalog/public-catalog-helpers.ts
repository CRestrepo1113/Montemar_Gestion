import { buildWhatsappInquiryUrl } from "@/lib/validators/catalog";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
  type InventoryCategory,
  type OlfactoryFamily,
  type ProductGender,
} from "@/types/inventory";

export const PUBLIC_CATALOG_SECTIONS: ReadonlyArray<{
  key: InventoryCategory;
  label: string;
  fullLabel: string;
}> = [
  { key: "ORIGINAL", label: "Originales", fullLabel: "Perfumes Originales" },
  { key: "REPLICA", label: "Réplicas", fullLabel: "Réplicas" },
  { key: "ENVASE", label: "Envases", fullLabel: "Envases" },
  { key: "ESENCIA", label: "Esencias", fullLabel: "Esencias" },
];

export interface PublicCatalogFilterOptions {
  section: InventoryCategory;
  search: string;
  gender: "ALL" | ProductGender;
  capacityMl: "ALL" | number;
  olfactoryFamily: "ALL" | OlfactoryFamily;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Regla RN-06: el precio público solo se muestra si está habilitado tanto a nivel
 * global (`settings_public/brand.showPublicPricesGlobal`) como en el producto
 * (`showPublicPrice`) y cuenta con un valor numérico finito >= 0.
 */
export function shouldDisplayPublicPrice(
  item: Pick<CatalogPublicItem, "publicPriceUsd" | "showPublicPrice">,
  settings: Pick<PublicBrandSettings, "showPublicPricesGlobal">,
): boolean {
  return (
    settings.showPublicPricesGlobal === true &&
    item.showPublicPrice === true &&
    item.publicPriceUsd !== null &&
    Number.isFinite(item.publicPriceUsd) &&
    item.publicPriceUsd >= 0
  );
}

export function countPublishedBySection(
  items: ReadonlyArray<CatalogPublicItem>,
): Record<InventoryCategory, number> {
  const counts: Record<InventoryCategory, number> = {
    ORIGINAL: 0,
    REPLICA: 0,
    ENVASE: 0,
    ESENCIA: 0,
  };

  for (const item of items) {
    if (item.isPublished) {
      counts[item.category]++;
    }
  }

  return counts;
}

/**
 * Selecciona la primera sección con productos publicados (priorizando `ORIGINAL`)
 * para evitar aterrizar en una pestaña vacía si el admin aún solo publicó otra línea.
 */
export function pickInitialPublicSection(
  items: ReadonlyArray<CatalogPublicItem>,
): InventoryCategory {
  const counts = countPublishedBySection(items);
  for (const sec of PUBLIC_CATALOG_SECTIONS) {
    if (counts[sec.key] > 0) {
      return sec.key;
    }
  }
  return "ORIGINAL";
}

export function listAvailableCapacitiesMl(
  items: ReadonlyArray<CatalogPublicItem>,
  section: InventoryCategory = "ENVASE",
): number[] {
  const unique = new Set<number>();
  for (const item of items) {
    if (
      item.isPublished &&
      item.category === section &&
      item.capacityMl !== null &&
      item.capacityMl > 0
    ) {
      unique.add(item.capacityMl);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function filterPublicCatalogItems(
  items: ReadonlyArray<CatalogPublicItem>,
  filters: PublicCatalogFilterOptions,
): CatalogPublicItem[] {
  const normalizedQuery = normalizeSearchText(filters.search);
  const isEnvase = filters.section === "ENVASE";

  const filtered = items.filter((item) => {
    if (!item.isPublished || item.category !== filters.section) {
      return false;
    }

    if (isEnvase) {
      if (
        filters.capacityMl !== "ALL" &&
        item.capacityMl !== filters.capacityMl
      ) {
        return false;
      }
    } else {
      if (filters.gender !== "ALL" && item.gender !== filters.gender) {
        return false;
      }
      if (
        filters.olfactoryFamily !== "ALL" &&
        item.olfactoryFamily !== filters.olfactoryFamily
      ) {
        return false;
      }
    }

    if (normalizedQuery.length > 0) {
      const familyLabel = item.olfactoryFamily
        ? OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]
        : "";
      const genderLabel = item.gender ? PRODUCT_GENDER_LABELS[item.gender] : "";
      const capacityLabel = item.capacityMl ? `${item.capacityMl} ml` : "";

      const haystack = normalizeSearchText(
        [
          item.displayName,
          item.brand,
          item.ref,
          familyLabel,
          genderLabel,
          capacityLabel,
          item.aromaDescription,
          item.topNotes,
          item.heartNotes,
          item.baseNotes,
        ].join(" "),
      );

      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });

  if (filters.section === "ESENCIA") {
    return [...filtered].sort((a, b) =>
      a.displayName.localeCompare(b.displayName, "es"),
    );
  }

  return [...filtered].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.displayName.localeCompare(b.displayName, "es");
  });
}

export function buildGeneralWhatsappUrl(
  settings: Pick<PublicBrandSettings, "companyName" | "whatsappNumber">,
): string | null {
  return buildWhatsappInquiryUrl(
    settings.whatsappNumber,
    `Hola, me gustaría consultar sobre el catálogo de ${settings.companyName}.`,
  );
}

export function buildProductWhatsappUrl(
  item: Pick<
    CatalogPublicItem,
    "displayName" | "brand" | "capacityMl" | "ref" | "category"
  >,
  settings: Pick<PublicBrandSettings, "companyName" | "whatsappNumber">,
): string | null {
  const details: string[] = [];
  if (item.brand.trim().length > 0) {
    details.push(item.brand.trim());
  }
  if (item.capacityMl !== null) {
    details.push(`${item.capacityMl} ml`);
  }
  if (item.ref.trim().length > 0) {
    details.push(`Ref. ${item.ref.trim()}`);
  }

  const suffix = details.length > 0 ? ` (${details.join(" · ")})` : "";
  const message = `Hola, me gustaría consultar por ${item.displayName}${suffix} del catálogo de ${settings.companyName}.`;

  return buildWhatsappInquiryUrl(settings.whatsappNumber, message);
}
