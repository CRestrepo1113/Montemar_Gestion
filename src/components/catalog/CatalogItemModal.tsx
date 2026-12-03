"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { saveAdminCatalogItem } from "@/services/catalog.service";
import { uploadCatalogImage } from "@/services/media.service";
import type { AdminCatalogRecord } from "@/types/catalog";
import {
  FRAGRANCE_INTENSITIES,
  FRAGRANCE_INTENSITY_LABELS,
  FRAGRANCE_OCCASIONS,
  FRAGRANCE_OCCASION_LABELS,
  INVENTORY_CATEGORY_LABELS,
  OLFACTORY_FAMILIES,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDERS,
  PRODUCT_GENDER_LABELS,
  type FragranceIntensity,
  type FragranceOccasion,
  type OlfactoryFamily,
  type ProductGender,
} from "@/types/inventory";

interface CatalogItemModalProps {
  record: AdminCatalogRecord;
  showPublicPricesGlobal: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function formatBytesKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function CatalogItemModal({
  record,
  showPublicPricesGlobal,
  onClose,
  onSaved,
}: CatalogItemModalProps) {
  const { item, catalog } = record;
  const supportsOlfactoryProfile = item.category !== "ENVASE";
  const supportsCapacity = item.category !== "ESENCIA";
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState(record.displayName);
  const [brand, setBrand] = useState(catalog?.brand ?? item.brand);
  const [gender, setGender] = useState<ProductGender | "">(
    catalog?.gender ?? item.gender ?? "",
  );
  const [capacityMlInput, setCapacityMlInput] = useState(
    (catalog?.capacityMl ?? item.capacityMl) !== null
      ? String(catalog?.capacityMl ?? item.capacityMl)
      : "",
  );
  const [sortOrderInput, setSortOrderInput] = useState(
    String(record.sortOrder),
  );

  const [olfactoryFamily, setOlfactoryFamily] = useState<OlfactoryFamily | "">(
    catalog?.olfactoryFamily ?? item.olfactoryFamily ?? "",
  );
  const [intensity, setIntensity] = useState<FragranceIntensity | "">(
    catalog?.intensity ?? item.intensity ?? "",
  );
  const [occasion, setOccasion] = useState<FragranceOccasion | "">(
    catalog?.occasion ?? item.occasion ?? "",
  );
  const [aromaDescription, setAromaDescription] = useState(
    catalog?.aromaDescription ?? item.aromaDescription,
  );
  const [topNotes, setTopNotes] = useState(catalog?.topNotes ?? item.topNotes);
  const [heartNotes, setHeartNotes] = useState(
    catalog?.heartNotes ?? item.heartNotes,
  );
  const [baseNotes, setBaseNotes] = useState(
    catalog?.baseNotes ?? item.baseNotes,
  );

  const [imageUrl, setImageUrl] = useState(record.imageUrl);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadMeta, setUploadMeta] = useState<string | null>(null);

  const [publicPriceInput, setPublicPriceInput] = useState(
    record.publicPriceUsd !== null ? record.publicPriceUsd.toFixed(2) : "",
  );
  const [showPublicPrice, setShowPublicPrice] = useState(
    record.showPublicPrice,
  );
  const [isPublished, setIsPublished] = useState(record.isPublished);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving && !uploadingImage) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving, uploadingImage]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setUploadMeta(null);
    setUploadingImage(true);
    try {
      const uploaded = await uploadCatalogImage(file);
      setImageUrl(uploaded.url);
      setUploadMeta(
        `${uploaded.width}×${uploaded.height} WebP · ${formatBytesKb(uploaded.bytes)}`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible optimizar y subir la imagen.",
      );
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    let capacityMl: number | null = null;
    if (supportsCapacity && capacityMlInput.trim().length > 0) {
      const parsedCap = Number.parseInt(capacityMlInput.trim(), 10);
      if (!Number.isInteger(parsedCap) || parsedCap <= 0 || parsedCap > 5000) {
        setError("La capacidad en ml debe ser un entero entre 1 y 5000.");
        return;
      }
      capacityMl = parsedCap;
    }

    let publicPriceUsd: number | null = null;
    if (publicPriceInput.trim().length > 0) {
      const parsedPrice = Number(publicPriceInput.trim().replace(",", "."));
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        setError("El Precio Público debe ser un número mayor o igual a 0.");
        return;
      }
      publicPriceUsd = parsedPrice;
    }

    const parsedSortOrder = Number.parseInt(sortOrderInput.trim() || "0", 10);
    if (!Number.isInteger(parsedSortOrder) || parsedSortOrder < 0) {
      setError("El orden debe ser un número entero mayor o igual a 0.");
      return;
    }

    setSaving(true);
    try {
      await saveAdminCatalogItem({
        itemId: item.id,
        displayName,
        brand: supportsOlfactoryProfile ? brand : "",
        category: item.category,
        gender: supportsOlfactoryProfile ? gender || null : null,
        capacityMl,
        olfactoryFamily: supportsOlfactoryProfile
          ? olfactoryFamily || null
          : null,
        aromaDescription: supportsOlfactoryProfile ? aromaDescription : "",
        topNotes: supportsOlfactoryProfile ? topNotes : "",
        heartNotes: supportsOlfactoryProfile ? heartNotes : "",
        baseNotes: supportsOlfactoryProfile ? baseNotes : "",
        intensity: supportsOlfactoryProfile ? intensity || null : null,
        occasion: supportsOlfactoryProfile ? occasion || null : null,
        imageUrl,
        publicPriceUsd,
        showPublicPrice: publicPriceUsd !== null ? showPublicPrice : false,
        isPublished,
        sortOrder: parsedSortOrder,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar los cambios del catálogo.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-item-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="tabular-nums text-[11px] uppercase tracking-[0.14em] text-text-secondary">
              {item.ref} · {INVENTORY_CATEGORY_LABELS[item.category]}
            </div>
            <h2
              id="catalog-item-modal-title"
              className="mt-0.5 font-display text-xl font-semibold text-text-primary"
            >
              Editar ficha de catálogo
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || uploadingImage}
            aria-label="Cerrar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-5">
          {/* Bloque Fotografía WebP 800x800 + Datos Públicos */}
          <div className="grid gap-5 md:grid-cols-[200px_1fr]">
            <div>
              <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-muted p-4">
                {imageUrl ? (
                  <Image
                    src={imageUrl}
                    alt={displayName || item.ref}
                    width={320}
                    height={320}
                    unoptimized
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ImagePlus
                    className="h-8 w-8 text-text-secondary/50"
                    aria-hidden="true"
                  />
                )}
                {uploadingImage && (
                  <div className="absolute inset-0 flex items-center justify-center bg-surface/85">
                    <Loader2
                      className="h-6 w-6 animate-spin text-brand-primary"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/webp,.png,.webp"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
                aria-label="Seleccionar fotografía PNG o WebP"
              />

              <div className="mt-2.5 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={saving || uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                >
                  {uploadingImage ? (
                    <Loader2
                      className="h-4 w-4 animate-spin text-brand-accent-text"
                      aria-hidden="true"
                    />
                  ) : (
                    <ImagePlus
                      className="h-4 w-4 text-brand-accent-text"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {uploadingImage
                      ? "Optimizando..."
                      : imageUrl
                        ? "Cambiar foto"
                        : "Subir foto"}
                  </span>
                </button>

                {imageUrl && (
                  <button
                    type="button"
                    disabled={saving || uploadingImage}
                    onClick={() => {
                      setImageUrl("");
                      setUploadMeta(null);
                    }}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quitar foto</span>
                  </button>
                )}
              </div>

              {uploadMeta ? (
                <p className="tabular-nums mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{uploadMeta}</span>
                </p>
              ) : (
                <p className="mt-2 text-center text-[11px] text-text-secondary">
                  PNG / WebP · máx. 800×800 WebP
                </p>
              )}
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="cat-display-name"
                  className="block text-sm font-medium text-text-primary"
                >
                  Nombre en catálogo
                </label>
                <input
                  id="cat-display-name"
                  type="text"
                  required
                  disabled={saving}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {supportsOlfactoryProfile && (
                  <div>
                    <label
                      htmlFor="cat-brand"
                      className="block text-sm font-medium text-text-primary"
                    >
                      Marca
                    </label>
                    <input
                      id="cat-brand"
                      type="text"
                      disabled={saving}
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Ej. Lattafa"
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                    />
                  </div>
                )}

                {supportsOlfactoryProfile && (
                  <div>
                    <label
                      htmlFor="cat-gender"
                      className="block text-sm font-medium text-text-primary"
                    >
                      Género
                    </label>
                    <select
                      id="cat-gender"
                      value={gender}
                      disabled={saving}
                      onChange={(e) =>
                        setGender(e.target.value as ProductGender | "")
                      }
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                    >
                      <option value="">Sin especificar</option>
                      {PRODUCT_GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {PRODUCT_GENDER_LABELS[g]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {supportsCapacity && (
                  <div>
                    <label
                      htmlFor="cat-capacity"
                      className="block text-sm font-medium text-text-primary"
                    >
                      Capacidad (ml)
                    </label>
                    <input
                      id="cat-capacity"
                      type="number"
                      min="1"
                      max="5000"
                      step="1"
                      disabled={saving}
                      value={capacityMlInput}
                      onChange={(e) => setCapacityMlInput(e.target.value)}
                      placeholder="100"
                      className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="cat-sort-order"
                    className="block text-sm font-medium text-text-primary"
                  >
                    Orden de catálogo
                  </label>
                  <input
                    id="cat-sort-order"
                    type="number"
                    min="0"
                    max="999999"
                    step="1"
                    disabled={saving}
                    value={sortOrderInput}
                    onChange={(e) => setSortOrderInput(e.target.value)}
                    className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              {/* Precio Público desacoplado (RN-06) + Visibilidad */}
              <div className="rounded-lg border border-border-subtle bg-canvas/70 p-4">
                <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                  <div>
                    <label
                      htmlFor="cat-public-price"
                      className="block text-sm font-medium text-text-primary"
                    >
                      Precio Público (USD)
                    </label>
                    <input
                      id="cat-public-price"
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={saving}
                      value={publicPriceInput}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setPublicPriceInput(nextVal);
                        if (nextVal.trim().length === 0) {
                          setShowPublicPrice(false);
                        }
                      }}
                      placeholder="Opcional"
                      className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                    />
                  </div>

                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text-primary">
                    <input
                      type="checkbox"
                      checked={showPublicPrice}
                      disabled={saving || publicPriceInput.trim().length === 0}
                      onChange={(e) => setShowPublicPrice(e.target.checked)}
                      className="h-4 w-4 rounded border-border-subtle accent-brand-primary disabled:opacity-40"
                    />
                    <span>Mostrar precio público</span>
                  </label>
                </div>

                {showPublicPrice && !showPublicPricesGlobal && (
                  <p className="mt-2.5 text-xs text-brand-accent-text">
                    Los precios globales están ocultos en Configuración; actívalos
                    allí para hacerlos visibles al cliente.
                  </p>
                )}

                <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 border-t border-border-subtle pt-3 text-sm font-medium text-text-primary">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    disabled={saving}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
                  />
                  <span>Publicado en catálogo digital</span>
                </label>
              </div>
            </div>
          </div>

          {/* Perfil Olfativo — Solo Originales, Réplicas y Esencias (HU-5.1 CA-2) */}
          {supportsOlfactoryProfile && (
            <section className="space-y-4 rounded-lg border border-border-subtle bg-canvas/70 p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Perfil olfativo
              </h3>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="cat-olfactory-family"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Familia olfativa
                  </label>
                  <select
                    id="cat-olfactory-family"
                    value={olfactoryFamily}
                    disabled={saving}
                    onChange={(e) =>
                      setOlfactoryFamily(e.target.value as OlfactoryFamily | "")
                    }
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  >
                    <option value="">Sin especificar</option>
                    {OLFACTORY_FAMILIES.map((family) => (
                      <option key={family} value={family}>
                        {OLFACTORY_FAMILY_LABELS[family]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cat-intensity"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Intensidad
                  </label>
                  <select
                    id="cat-intensity"
                    value={intensity}
                    disabled={saving}
                    onChange={(e) =>
                      setIntensity(e.target.value as FragranceIntensity | "")
                    }
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  >
                    <option value="">Sin especificar</option>
                    {FRAGRANCE_INTENSITIES.map((val) => (
                      <option key={val} value={val}>
                        {FRAGRANCE_INTENSITY_LABELS[val]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cat-occasion"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Ocasión
                  </label>
                  <select
                    id="cat-occasion"
                    value={occasion}
                    disabled={saving}
                    onChange={(e) =>
                      setOccasion(e.target.value as FragranceOccasion | "")
                    }
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  >
                    <option value="">Sin especificar</option>
                    {FRAGRANCE_OCCASIONS.map((val) => (
                      <option key={val} value={val}>
                        {FRAGRANCE_OCCASION_LABELS[val]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="cat-aroma-desc"
                  className="block text-xs font-medium text-text-secondary"
                >
                  Descripción del aroma
                </label>
                <textarea
                  id="cat-aroma-desc"
                  rows={2}
                  disabled={saving}
                  value={aromaDescription}
                  onChange={(e) => setAromaDescription(e.target.value)}
                  placeholder="Descripción breve y elegante (1 a 2 líneas)"
                  className="mt-1 w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="cat-top-notes"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Notas de salida
                  </label>
                  <input
                    id="cat-top-notes"
                    type="text"
                    disabled={saving}
                    value={topNotes}
                    onChange={(e) => setTopNotes(e.target.value)}
                    placeholder="Bergamota, canela"
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cat-heart-notes"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Notas de corazón
                  </label>
                  <input
                    id="cat-heart-notes"
                    type="text"
                    disabled={saving}
                    value={heartNotes}
                    onChange={(e) => setHeartNotes(e.target.value)}
                    placeholder="Lavanda, praliné"
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cat-base-notes"
                    className="block text-xs font-medium text-text-secondary"
                  >
                    Notas de fondo
                  </label>
                  <input
                    id="cat-base-notes"
                    type="text"
                    disabled={saving}
                    value={baseNotes}
                    onChange={(e) => setBaseNotes(e.target.value)}
                    placeholder="Vainilla, madera de ámbar"
                    className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  />
                </div>
              </div>
            </section>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving || uploadingImage}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingImage}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>Guardar cambios</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
