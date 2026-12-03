import type {
  InventoryCategory,
  InventoryItem,
  OlfactoryFamily,
  OlfactoryProfile,
  ProductGender,
} from "@/types/inventory";

/**
 * Documento público singleton `settings_public/brand` (docs/02_ARCHITECTURE.md §3).
 * Cero datos internos, financieros ni de stock.
 */
export interface PublicBrandSettings {
  companyName: string;
  whatsappNumber: string;
  showPublicPricesGlobal: boolean;
  catalogBaseUrl: string;
  updatedAt: string | null;
}

/**
 * Documento público `catalog_public/{itemId}` (docs/02_ARCHITECTURE.md §3).
 * Regla RN-01 / RN-06: Jamás contiene `precio1Usd` ni `stockBodega`.
 */
export interface CatalogPublicPayload extends OlfactoryProfile {
  ref: string;
  displayName: string;
  brand: string;
  category: InventoryCategory;
  gender: ProductGender | null;
  capacityMl: number | null;
  imageUrl: string;
  publicPriceUsd: number | null;
  showPublicPrice: boolean;
  isPublished: boolean;
  sortOrder: number;
}

export interface CatalogPublicItem extends CatalogPublicPayload {
  id: string;
  updatedAt: string | null;
}

/**
 * Registro combinado para gestión del Catálogo en Admin (sin leer `inventory_costs`).
 */
export interface AdminCatalogRecord {
  item: InventoryItem;
  catalog: CatalogPublicItem | null;
  displayName: string;
  isPublished: boolean;
  imageUrl: string;
  publicPriceUsd: number | null;
  showPublicPrice: boolean;
  sortOrder: number;
}

export type CatalogCategoryFilter = "ALL" | InventoryCategory;
export type CatalogPublicationFilter = "ALL" | "PUBLISHED" | "HIDDEN";
export type CatalogMediaFilter = "ALL" | "WITH_IMAGE" | "WITHOUT_IMAGE";
export type CatalogOlfactoryFilter = "ALL" | OlfactoryFamily;

export interface AdminCatalogFilterOptions {
  search: string;
  category: CatalogCategoryFilter;
  publication: CatalogPublicationFilter;
  media: CatalogMediaFilter;
  olfactoryFamily: CatalogOlfactoryFilter;
}
