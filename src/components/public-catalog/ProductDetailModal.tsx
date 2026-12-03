"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { MessageCircle, Package, Sparkles, X, ZoomIn } from "lucide-react";
import { formatPublicPriceUsd } from "@/lib/catalog/catalog-helpers";
import {
  buildProductWhatsappUrl,
  shouldDisplayPublicPrice,
} from "@/lib/catalog/public-catalog-helpers";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  FRAGRANCE_INTENSITY_LABELS,
  FRAGRANCE_OCCASION_LABELS,
  INVENTORY_CATEGORY_LABELS,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
} from "@/types/inventory";

interface ProductDetailModalProps {
  item: CatalogPublicItem;
  settings: PublicBrandSettings;
  onClose: () => void;
}

interface EditorialSpecRow {
  label: string;
  value: string;
}

/**
 * Ficha Editorial de Fragancia / Producto inspirada en `Ref_1.webp`
 * (`docs/03_DESIGN_SYSTEM.md §4.B`), incluyendo visor de imagen ampliada y
 * botón discreto de consulta por WhatsApp (sin carrito ni precios internos).
 */
export function ProductDetailModal({
  item,
  settings,
  onClose,
}: ProductDetailModalProps) {
  const [zoomOpen, setZoomOpen] = useState(false);

  const showPrice = shouldDisplayPublicPrice(item, settings);
  const whatsappUrl = buildProductWhatsappUrl(item, settings);
  const isEnvase = item.category === "ENVASE";
  const isEsencia = item.category === "ESENCIA";
  const showVisualPanel = item.imageUrl.length > 0 || !isEsencia;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (zoomOpen) {
        setZoomOpen(false);
      } else {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, zoomOpen]);

  const specRows: EditorialSpecRow[] = [];
  if (!isEnvase) {
    if (item.topNotes.trim().length > 0) {
      specRows.push({ label: "Salida", value: item.topNotes.trim() });
    }
    if (item.heartNotes.trim().length > 0) {
      specRows.push({ label: "Corazón", value: item.heartNotes.trim() });
    }
    if (item.baseNotes.trim().length > 0) {
      specRows.push({ label: "Fondo", value: item.baseNotes.trim() });
    }
    if (item.intensity) {
      specRows.push({
        label: "Intensidad",
        value: FRAGRANCE_INTENSITY_LABELS[item.intensity],
      });
    }
    if (item.occasion) {
      specRows.push({
        label: "Ocasión",
        value: FRAGRANCE_OCCASION_LABELS[item.occasion],
      });
    }
  } else {
    if (item.capacityMl !== null) {
      specRows.push({ label: "Capacidad", value: `${item.capacityMl} ml` });
    }
    if (item.ref.trim().length > 0) {
      specRows.push({ label: "Referencia", value: item.ref.trim() });
    }
  }

  const metaTags: string[] = [];
  if (item.gender) metaTags.push(PRODUCT_GENDER_LABELS[item.gender]);
  if (!isEnvase && item.capacityMl !== null) {
    metaTags.push(`${item.capacityMl} ml`);
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="public-product-detail-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className={`relative max-h-[92vh] w-full overflow-y-auto rounded-2xl border border-border-subtle bg-surface ${
            showVisualPanel ? "max-w-3xl" : "max-w-xl"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha"
            className="absolute top-3.5 right-3.5 z-10 flex h-11 w-11 items-center justify-center rounded-lg bg-surface/90 text-text-secondary backdrop-blur-xs transition-colors hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>

          <div
            className={
              showVisualPanel ? "grid md:grid-cols-2" : "block"
            }
          >
            {/* Columna visual (izquierda en escritorio, arriba en móvil) */}
            {showVisualPanel && (
              <div className="relative flex aspect-square items-center justify-center border-b border-border-subtle bg-surface-muted p-7 md:border-r md:border-b-0 md:p-9">
                {item.imageUrl ? (
                  <>
                    <Image
                      src={item.imageUrl}
                      alt={item.displayName}
                      width={640}
                      height={640}
                      unoptimized
                      className="h-full w-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setZoomOpen(true)}
                      aria-label="Ampliar fotografía"
                      className="absolute right-3.5 bottom-3.5 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface/95 px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface"
                    >
                      <ZoomIn
                        className="h-4 w-4 text-brand-accent-text"
                        aria-hidden="true"
                      />
                      <span>Ampliar</span>
                    </button>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center text-text-secondary/40">
                    {isEnvase ? (
                      <Package className="h-12 w-12" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-12 w-12" aria-hidden="true" />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Columna editorial */}
            <div className="flex flex-col justify-between p-6 sm:p-7">
              <div>
                <div className="pr-10 text-[11px] font-medium uppercase tracking-[0.16em] text-text-secondary">
                  {item.brand.trim().length > 0
                    ? item.brand
                    : INVENTORY_CATEGORY_LABELS[item.category]}
                </div>

                <div className="mt-1.5 flex items-baseline justify-between gap-3">
                  <h2
                    id="public-product-detail-title"
                    className="font-display text-2xl font-semibold leading-tight tracking-[-0.01em] text-text-primary sm:text-[28px]"
                  >
                    {item.displayName}
                  </h2>
                  {showPrice && (
                    <span className="tabular-nums shrink-0 text-lg font-semibold text-brand-primary">
                      {formatPublicPriceUsd(item.publicPriceUsd)}
                    </span>
                  )}
                </div>

                {(item.olfactoryFamily || metaTags.length > 0) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {item.olfactoryFamily && (
                      <span className="inline-flex items-center rounded-full border border-brand-accent/45 bg-brand-accent-soft px-2.5 py-0.5 text-xs font-medium text-brand-accent-text">
                        {OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]}
                      </span>
                    )}
                    {metaTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-full border border-border-subtle bg-canvas px-2.5 py-0.5 text-xs font-medium text-text-secondary"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {!isEnvase && item.aromaDescription.trim().length > 0 && (
                  <p className="mt-4 text-sm leading-relaxed text-text-secondary">
                    {item.aromaDescription.trim()}
                  </p>
                )}

                {/* Pirámide olfativa y atributos finamente separados (estilo Ref_1.webp) */}
                {specRows.length > 0 && (
                  <dl className="mt-5 divide-y divide-border-subtle border-y border-border-subtle">
                    {specRows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-start gap-2.5 py-2.5 text-sm"
                      >
                        <span
                          className="mt-0.5 shrink-0 text-[10px] text-brand-accent-text"
                          aria-hidden="true"
                        >
                          ◆
                        </span>
                        <div className="min-w-0 flex-1">
                          <dt className="inline font-medium text-text-primary">
                            {row.label}
                          </dt>
                          <span className="mx-1.5 text-text-secondary">—</span>
                          <dd className="inline text-text-secondary">
                            {row.value}
                          </dd>
                        </div>
                      </div>
                    ))}
                  </dl>
                )}
              </div>

              <div className="mt-6 pt-2">
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
                  >
                    <MessageCircle
                      className="h-4 w-4 text-brand-accent"
                      aria-hidden="true"
                    />
                    <span>Consultar por WhatsApp</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Visor de imagen ampliada (Lightbox) */}
      {zoomOpen && item.imageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-primary/92 p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={`Vista ampliada de ${item.displayName}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomOpen(false);
          }}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Cerrar vista ampliada"
            className="absolute top-4 right-4 flex h-11 w-11 items-center justify-center rounded-lg bg-white/12 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="relative flex max-h-[86vh] max-w-[86vw] items-center justify-center rounded-2xl bg-canvas p-6 sm:p-10">
            <Image
              src={item.imageUrl}
              alt={item.displayName}
              width={800}
              height={800}
              unoptimized
              className="max-h-[74vh] w-auto max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
