import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from "firebase/firestore";
import {
  buildCatalogPublicPayload,
  mergeAdminCatalogRecords,
} from "@/lib/catalog/catalog-helpers";
import { getClientEnv } from "@/lib/env";
import { getFirestoreDb } from "@/lib/firebase/client";
import { assertValidCloudinaryUploadUrl } from "@/lib/media/cloudinary-validation";
import {
  catalogItemUpdateInputSchema,
  publicBrandSettingsInputSchema,
  type CatalogItemUpdateInput,
  type PublicBrandSettingsInput,
} from "@/lib/validators/catalog";
import { listOperationalInventoryItems } from "@/services/inventory.service";
import type {
  AdminCatalogRecord,
  CatalogPublicItem,
  PublicBrandSettings,
} from "@/types/catalog";
import {
  FRAGRANCE_INTENSITIES,
  FRAGRANCE_OCCASIONS,
  INVENTORY_CATEGORIES,
  OLFACTORY_FAMILIES,
  PRODUCT_GENDERS,
  type FragranceIntensity,
  type FragranceOccasion,
  type InventoryCategory,
  type OlfactoryFamily,
  type ProductGender,
} from "@/types/inventory";

const BRAND_SETTINGS_DOC_ID = "brand";

function toIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

function asEnumOrNull<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function getSafeEnvCatalogBaseUrl(): string {
  try {
    return getClientEnv().catalogBaseUrl;
  } catch {
    const raw = process.env.NEXT_PUBLIC_CATALOG_BASE_URL?.trim();
    if (raw && raw.length > 0) {
      return raw;
    }
    if (typeof window !== "undefined" && window.location?.origin) {
      return window.location.origin;
    }
    return "";
  }
}

export function mapPublicBrandSettingsDoc(
  data: Record<string, unknown> | undefined,
): PublicBrandSettings {
  const fallbackBaseUrl = getSafeEnvCatalogBaseUrl();

  return {
    companyName:
      typeof data?.companyName === "string" && data.companyName.trim().length > 0
        ? data.companyName.trim()
        : "Montemar Parfums",
    whatsappNumber:
      typeof data?.whatsappNumber === "string" ? data.whatsappNumber.trim() : "",
    showPublicPricesGlobal: data?.showPublicPricesGlobal === true,
    catalogBaseUrl:
      typeof data?.catalogBaseUrl === "string" &&
      data.catalogBaseUrl.trim().length > 0
        ? data.catalogBaseUrl.trim()
        : fallbackBaseUrl,
    updatedAt: toIsoDate(data?.updatedAt),
  };
}

export function mapCatalogPublicItemDoc(
  id: string,
  data: Record<string, unknown>,
): CatalogPublicItem {
  const category =
    asEnumOrNull<InventoryCategory>(data.category, INVENTORY_CATEGORIES) ??
    "ORIGINAL";

  return {
    id,
    ref: typeof data.ref === "string" ? data.ref : "",
    displayName: typeof data.displayName === "string" ? data.displayName : "",
    brand: typeof data.brand === "string" ? data.brand : "",
    category,
    gender: asEnumOrNull<ProductGender>(data.gender, PRODUCT_GENDERS),
    capacityMl:
      typeof data.capacityMl === "number" && Number.isFinite(data.capacityMl)
        ? data.capacityMl
        : null,
    olfactoryFamily: asEnumOrNull<OlfactoryFamily>(
      data.olfactoryFamily,
      OLFACTORY_FAMILIES,
    ),
    aromaDescription:
      typeof data.aromaDescription === "string" ? data.aromaDescription : "",
    topNotes: typeof data.topNotes === "string" ? data.topNotes : "",
    heartNotes: typeof data.heartNotes === "string" ? data.heartNotes : "",
    baseNotes: typeof data.baseNotes === "string" ? data.baseNotes : "",
    intensity: asEnumOrNull<FragranceIntensity>(
      data.intensity,
      FRAGRANCE_INTENSITIES,
    ),
    occasion: asEnumOrNull<FragranceOccasion>(
      data.occasion,
      FRAGRANCE_OCCASIONS,
    ),
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
    publicPriceUsd:
      typeof data.publicPriceUsd === "number" &&
      Number.isFinite(data.publicPriceUsd) &&
      data.publicPriceUsd >= 0
        ? data.publicPriceUsd
        : null,
    showPublicPrice: data.showPublicPrice === true,
    isPublished: data.isPublished === true,
    sortOrder:
      typeof data.sortOrder === "number" &&
      Number.isInteger(data.sortOrder) &&
      data.sortOrder >= 0
        ? data.sortOrder
        : 0,
    updatedAt: toIsoDate(data.updatedAt),
  };
}

/**
 * Obtiene la configuración pública de marca, WhatsApp y URL del catálogo (`settings_public/brand`).
 */
export async function getPublicBrandSettings(): Promise<PublicBrandSettings> {
  const db = getFirestoreDb();
  const snap = await getDoc(doc(db, "settings_public", BRAND_SETTINGS_DOC_ID));
  return mapPublicBrandSettingsDoc(
    snap.exists() ? (snap.data() as Record<string, unknown>) : undefined,
  );
}

/**
 * Guarda la configuración pública del catálogo en `settings_public/brand` (solo Admin).
 */
export async function savePublicBrandSettings(
  rawInput: PublicBrandSettingsInput,
): Promise<PublicBrandSettings> {
  const parsed = publicBrandSettingsInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ??
        "La configuración pública del catálogo es inválida.",
    );
  }

  const db = getFirestoreDb();
  await setDoc(
    doc(db, "settings_public", BRAND_SETTINGS_DOC_ID),
    {
      companyName: parsed.data.companyName,
      whatsappNumber: parsed.data.whatsappNumber,
      showPublicPricesGlobal: parsed.data.showPublicPricesGlobal,
      catalogBaseUrl: parsed.data.catalogBaseUrl,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  return {
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
}

export interface AdminCatalogBundle {
  records: AdminCatalogRecord[];
  settings: PublicBrandSettings;
}

/**
 * Carga la vista completa de gestión del Catálogo en Admin combinando
 * `inventory_items` (sin leer `inventory_costs`), `catalog_public` y `settings_public/brand`.
 */
export async function listAdminCatalogData(): Promise<AdminCatalogBundle> {
  const db = getFirestoreDb();

  const [items, catalogSnap, settingsSnap] = await Promise.all([
    listOperationalInventoryItems(),
    getDocs(collection(db, "catalog_public")),
    getDoc(doc(db, "settings_public", BRAND_SETTINGS_DOC_ID)),
  ]);

  const catalogDocs = catalogSnap.docs.map((docSnap) =>
    mapCatalogPublicItemDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
  );

  return {
    records: mergeAdminCatalogRecords(items, catalogDocs),
    settings: mapPublicBrandSettingsDoc(
      settingsSnap.exists()
        ? (settingsSnap.data() as Record<string, unknown>)
        : undefined,
    ),
  };
}

/**
 * Lista únicamente los ítems publicados en `catalog_public` (uso en Catálogo Público sin login).
 */
export async function listPublishedCatalogItems(): Promise<CatalogPublicItem[]> {
  const db = getFirestoreDb();
  const snap = await getDocs(
    query(collection(db, "catalog_public"), where("isPublished", "==", true)),
  );

  return snap.docs
    .map((docSnap) =>
      mapCatalogPublicItemDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
    )
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.displayName.localeCompare(b.displayName, "es");
    });
}

export interface PublicCatalogBundle {
  items: CatalogPublicItem[];
  settings: PublicBrandSettings;
}

/**
 * Carga el catálogo digital público leyendo exclusivamente colecciones públicas
 * (`catalog_public` publicado + `settings_public/brand`), sin requerir login ni
 * tocar colecciones internas o financieras (`RN-01`).
 */
export async function loadPublicCatalogBundle(): Promise<PublicCatalogBundle> {
  const [items, settings] = await Promise.all([
    listPublishedCatalogItems(),
    getPublicBrandSettings(),
  ]);

  return { items, settings };
}

/**
 * Actualiza atómicamente el perfil editorial, foto WebP, precio público desacoplado (RN-06)
 * y visibilidad de un producto tanto en `inventory_items/{itemId}` como en `catalog_public/{itemId}`.
 */
export async function saveAdminCatalogItem(
  rawInput: CatalogItemUpdateInput,
): Promise<CatalogPublicItem> {
  const parsed = catalogItemUpdateInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ??
        "Los datos editoriales del producto son inválidos.",
    );
  }

  const data = parsed.data;
  const configuredCloudName =
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim() ?? "";
  if (data.imageUrl.length > 0 && configuredCloudName.length > 0) {
    assertValidCloudinaryUploadUrl(data.imageUrl, configuredCloudName);
  }

  const db = getFirestoreDb();
  const itemRef = doc(db, "inventory_items", data.itemId);
  const catalogRef = doc(db, "catalog_public", data.itemId);

  const savedPayload = await runTransaction(db, async (tx) => {
    const itemSnap = await tx.get(itemRef);
    if (!itemSnap.exists()) {
      throw new Error("El producto no existe en el inventario maestro.");
    }

    const existingItemData = itemSnap.data() as Record<string, unknown>;
    const existingRef =
      typeof existingItemData.ref === "string" ? existingItemData.ref : "";

    const catalogPayload = buildCatalogPublicPayload(
      {
        ref: existingRef,
        nombreReal:
          typeof existingItemData.nombreReal === "string"
            ? existingItemData.nombreReal
            : "",
        nombreIber:
          typeof existingItemData.nombreIber === "string"
            ? existingItemData.nombreIber
            : "",
        subCategory:
          typeof existingItemData.subCategory === "string"
            ? existingItemData.subCategory
            : null,
        brand: data.brand,
        category: data.category,
        gender: data.gender,
        capacityMl: data.capacityMl,
        olfactoryFamily: data.olfactoryFamily,
        aromaDescription: data.aromaDescription,
        topNotes: data.topNotes,
        heartNotes: data.heartNotes,
        baseNotes: data.baseNotes,
        intensity: data.intensity,
        occasion: data.occasion,
        imageUrl: data.imageUrl,
        isPublished: data.isPublished,
      },
      {
        displayName: data.displayName,
        publicPriceUsd: data.publicPriceUsd,
        showPublicPrice: data.showPublicPrice,
        isPublished: data.isPublished,
        sortOrder: data.sortOrder,
      },
    );

    // Sincroniza campos editoriales y de visibilidad en `inventory_items`
    // sin tocar stockBodega, minStockBodega, unitType ni active.
    tx.update(itemRef, {
      brand: catalogPayload.brand,
      gender: catalogPayload.gender,
      capacityMl: catalogPayload.capacityMl,
      olfactoryFamily: catalogPayload.olfactoryFamily,
      aromaDescription: catalogPayload.aromaDescription,
      topNotes: catalogPayload.topNotes,
      heartNotes: catalogPayload.heartNotes,
      baseNotes: catalogPayload.baseNotes,
      intensity: catalogPayload.intensity,
      occasion: catalogPayload.occasion,
      imageUrl: catalogPayload.imageUrl,
      isPublished: catalogPayload.isPublished,
      updatedAt: serverTimestamp(),
    });

    // Proyección pública estricta en `catalog_public` (cero PRECIO 1, cero stockBodega)
    tx.set(catalogRef, {
      ...catalogPayload,
      updatedAt: serverTimestamp(),
    });

    return catalogPayload;
  });

  return {
    id: data.itemId,
    ...savedPayload,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Publica u oculta un producto en `catalog_public` e `inventory_items` de forma atómica.
 * Si el producto se publica por primera vez, conserva `showPublicPrice: false` por defecto (RN-06).
 */
export async function toggleCatalogItemPublished(
  record: AdminCatalogRecord,
  nextIsPublished: boolean,
): Promise<void> {
  const db = getFirestoreDb();
  const itemRef = doc(db, "inventory_items", record.item.id);
  const catalogRef = doc(db, "catalog_public", record.item.id);

  await runTransaction(db, async (tx) => {
    const [itemSnap, catalogSnap] = await Promise.all([
      tx.get(itemRef),
      tx.get(catalogRef),
    ]);

    if (!itemSnap.exists()) {
      throw new Error("El producto no existe en el inventario maestro.");
    }

    const existingCatalog = catalogSnap.exists()
      ? mapCatalogPublicItemDoc(
          catalogSnap.id,
          catalogSnap.data() as Record<string, unknown>,
        )
      : null;

    const payload = buildCatalogPublicPayload(record.item, {
      displayName: existingCatalog?.displayName ?? record.displayName,
      brand: existingCatalog?.brand ?? record.item.brand,
      gender: existingCatalog?.gender ?? record.item.gender,
      capacityMl: existingCatalog?.capacityMl ?? record.item.capacityMl,
      olfactoryFamily:
        existingCatalog?.olfactoryFamily ?? record.item.olfactoryFamily,
      aromaDescription:
        existingCatalog?.aromaDescription ?? record.item.aromaDescription,
      topNotes: existingCatalog?.topNotes ?? record.item.topNotes,
      heartNotes: existingCatalog?.heartNotes ?? record.item.heartNotes,
      baseNotes: existingCatalog?.baseNotes ?? record.item.baseNotes,
      intensity: existingCatalog?.intensity ?? record.item.intensity,
      occasion: existingCatalog?.occasion ?? record.item.occasion,
      imageUrl: existingCatalog?.imageUrl ?? record.imageUrl,
      publicPriceUsd: existingCatalog?.publicPriceUsd ?? null,
      showPublicPrice: existingCatalog?.showPublicPrice ?? false,
      isPublished: nextIsPublished,
      sortOrder: existingCatalog?.sortOrder ?? 0,
    });

    tx.update(itemRef, {
      isPublished: nextIsPublished,
      updatedAt: serverTimestamp(),
    });

    tx.set(catalogRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  });
}
