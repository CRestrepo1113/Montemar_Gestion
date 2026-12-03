export const INVENTORY_CATEGORIES = [
  "ESENCIA",
  "ENVASE",
  "ORIGINAL",
  "REPLICA",
] as const;
export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number];

export const UNIT_TYPES = ["GRAM", "UNIT"] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const INPUT_UNITS = ["g", "kg", "Und"] as const;
export type InputUnit = (typeof INPUT_UNITS)[number];

export const PRODUCT_GENDERS = ["DAMA", "CABALLERO", "UNISEX"] as const;
export type ProductGender = (typeof PRODUCT_GENDERS)[number];

export const OLFACTORY_FAMILIES = [
  "AMADERADA",
  "ORIENTAL_AMBAR",
  "FLORAL",
  "CITRICA",
  "FRESCA_ACUATICA",
  "GOURMAND_DULCE",
  "FRUTAL",
  "ESPECIADA",
  "AROMATICA_FOUGERE",
  "CHIPRE",
] as const;
export type OlfactoryFamily = (typeof OLFACTORY_FAMILIES)[number];

export const FRAGRANCE_INTENSITIES = ["SUAVE", "MODERADA", "INTENSA"] as const;
export type FragranceIntensity = (typeof FRAGRANCE_INTENSITIES)[number];

export const FRAGRANCE_OCCASIONS = ["DIA", "NOCHE", "VERSATIL"] as const;
export type FragranceOccasion = (typeof FRAGRANCE_OCCASIONS)[number];

export const BODEGA_MOVEMENT_TYPES = [
  "ENTRY",
  "DISPATCH",
  "ANULACION_IN",
  "RETURN_IN",
  "ADJUST",
] as const;
export type BodegaMovementType = (typeof BODEGA_MOVEMENT_TYPES)[number];

export const INVENTORY_CATEGORY_LABELS: Record<InventoryCategory, string> = {
  ESENCIA: "Esencia",
  ENVASE: "Envase / Insumo",
  ORIGINAL: "Perfume Original",
  REPLICA: "Réplica",
};

export const OLFACTORY_FAMILY_LABELS: Record<OlfactoryFamily, string> = {
  AMADERADA: "Amaderada",
  ORIENTAL_AMBAR: "Oriental / Ámbar",
  FLORAL: "Floral",
  CITRICA: "Cítrica",
  FRESCA_ACUATICA: "Fresca / Acuática",
  GOURMAND_DULCE: "Gourmand / Dulce",
  FRUTAL: "Frutal",
  ESPECIADA: "Especiada",
  AROMATICA_FOUGERE: "Aromática / Fougère",
  CHIPRE: "Chipre",
};

export const PRODUCT_GENDER_LABELS: Record<ProductGender, string> = {
  DAMA: "Dama",
  CABALLERO: "Caballero",
  UNISEX: "Unisex",
};

export const FRAGRANCE_INTENSITY_LABELS: Record<FragranceIntensity, string> = {
  SUAVE: "Suave",
  MODERADA: "Moderada",
  INTENSA: "Intensa",
};

export const FRAGRANCE_OCCASION_LABELS: Record<FragranceOccasion, string> = {
  DIA: "Día",
  NOCHE: "Noche",
  VERSATIL: "Versátil",
};

/**
 * Campos prohibidos en colecciones operativas/públicas (espejo de firestore.rules).
 */
export const FORBIDDEN_FINANCIAL_FIELDS = [
  "precio1Usd",
  "precio1UsdPerKg",
  "precio1UsdPerUnit",
  "unitPriceUsd",
  "lineTotalUsd",
  "totalUsd",
  "costUsd",
] as const;

export interface OlfactoryProfile {
  olfactoryFamily: OlfactoryFamily | null;
  aromaDescription: string;
  topNotes: string;
  heartNotes: string;
  baseNotes: string;
  intensity: FragranceIntensity | null;
  occasion: FragranceOccasion | null;
}

/**
 * Documento operativo de `inventory_items/{itemId}`.
 * Regla RN-01: NUNCA contiene campos financieros internos (`precio1Usd`).
 */
export interface InventoryItemPayload extends OlfactoryProfile {
  ref: string;
  refNormalized: string;
  nombreIber: string;
  nombreReal: string;
  brand: string;
  category: InventoryCategory;
  subCategory: string | null;
  unitType: UnitType;
  /** Gramos enteros para ESENCIA (`GRAM`) o unidades enteras para `UNIT`. */
  stockBodega: number;
  minStockBodega: number;
  gender: ProductGender | null;
  capacityMl: number | null;
  imageUrl: string;
  isPublished: boolean;
  active: boolean;
}

export interface InventoryItem extends InventoryItemPayload {
  id: string;
  updatedAt: string | null;
}

/**
 * Documento financiero segregado en `inventory_costs/{itemId}` (SOLO ADMIN).
 */
export interface InventoryCostPayload {
  ref: string;
  /** Precio base interno USD (`$/kg` si `unitType === "GRAM"`, `$/Und` si `"UNIT"`). */
  precio1Usd: number;
  unitType: UnitType;
  currency: "USD";
}

export interface InventoryCost extends InventoryCostPayload {
  itemId: string;
  updatedAt: string | null;
  updatedByUid: string;
}

/**
 * Campos opcionales de proyección pública (`catalog_public/{itemId}`),
 * desacoplados de `PRECIO 1` (RN-06).
 */
export interface CatalogProjectionFields {
  displayName: string;
  brand: string;
  publicPriceUsd: number | null;
  showPublicPrice: boolean;
  isPublished: boolean;
}

export interface BodegaMovement {
  id: string;
  itemId: string;
  ref: string;
  type: BodegaMovementType;
  deltaQty: number;
  unitType: UnitType;
  invoiceId: string | null;
  reason: string;
  createdByUid: string;
  createdAt: string | null;
}

// =============================================================================
// Tipos del Importador Masivo Excel (T2.2)
// =============================================================================

export type ExcelImportFormat = "INVENTARIO_BASE" | "PLANTILLA_EXTENDIDA";
export type ExcelImportAction = "CREATE" | "UPDATE";

export interface ExcelParsedRow {
  rowNumber: number;
  rawRef: string;
  ref: string;
  refKey: string;
  wasRefTrimmed: boolean;
  action: ExcelImportAction;
  existingItemId: string | null;
  hasDuplicateConflict: boolean;
  /** Indica si el archivo incluyó stock inicial explícito para esta fila. */
  hasExplicitStock: boolean;
  itemPayload: InventoryItemPayload;
  costPayload: InventoryCostPayload;
  catalogFields: CatalogProjectionFields;
}

export interface ExcelInvalidRow {
  rowNumber: number;
  rawRef: string;
  rawValues: Record<string, string>;
  errors: string[];
}

export interface ExcelDuplicateOccurrence {
  rowNumber: number;
  rawRef: string;
  ref: string;
  nombreIber: string;
  nombreReal: string;
  category: InventoryCategory;
  subCategory: string | null;
  unitType: UnitType;
  precio1Usd: number;
}

export interface ExcelDuplicateGroup {
  refKey: string;
  ref: string;
  hasPriceConflict: boolean;
  occurrences: ExcelDuplicateOccurrence[];
}

export type ExcelDuplicateResolution =
  | { strategy: "KEEP_ROW"; rowNumber: number }
  | { strategy: "KEEP_FIRST" }
  | { strategy: "KEEP_LAST" }
  | { strategy: "SKIP" };

export interface ExcelImportSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  trimmedRefsCount: number;
  duplicateGroupsCount: number;
  duplicateRowsCount: number;
  createsCount: number;
  updatesCount: number;
  byCategory: Record<InventoryCategory, number>;
}

export interface ExcelImportPreview {
  fileName: string;
  sheetName: string;
  headerRowNumber: number;
  detectedFormat: ExcelImportFormat;
  recognizedHeaders: string[];
  summary: ExcelImportSummary;
  rows: ExcelParsedRow[];
  invalidRows: ExcelInvalidRow[];
  duplicates: ExcelDuplicateGroup[];
  hasBlockingDuplicates: boolean;
  hasInvalidRows: boolean;
  canCommit: boolean;
}

export interface ResolvedExcelImportEntry {
  docId: string;
  rowNumber: number;
  ref: string;
  refKey: string;
  action: ExcelImportAction;
  hasExplicitStock: boolean;
  itemPayload: InventoryItemPayload;
  costPayload: InventoryCostPayload;
  catalogFields: CatalogProjectionFields;
}

export interface ResolvedExcelImportBatch {
  isReady: boolean;
  unresolvedDuplicateRefs: string[];
  invalidResolutionRefs: string[];
  entries: ResolvedExcelImportEntry[];
  readyCount: number;
  createsCount: number;
  updatesCount: number;
  skippedDuplicatesCount: number;
}
