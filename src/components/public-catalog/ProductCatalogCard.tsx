"use client";

import Image from "next/image";
import { Package, Sparkles } from "lucide-react";
import { formatPublicPriceUsd } from "@/lib/catalog/catalog-helpers";
import { shouldDisplayPublicPrice } from "@/lib/catalog/public-catalog-helpers";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
} from "@/types/inventory";

interface ProductCatalogCardProps {
  item: CatalogPublicItem;
  settings: PublicBrandSettings;
  onSelect: (item: CatalogPublicItem) => void;
}

/**
 * Tarjeta fotográfica editorial (`Originales`, `Réplicas`, `Envases`) inspirada
 * en `Ref_2.webp` y `Ref_3.webp` (`docs/03_DESIGN_SYSTEM.md §4.B`).
 */
export function ProductCatalogCard({
  item,
  settings,
  onSelect,
}: ProductCatalogCardProps) {
  const showPrice = shouldDisplayPublicPrice(item, settings);
  const isEnvase = item.category === "ENVASE";

  const kicker = isEnvase
    ? item.capacityMl !== null
      ? `${item.capacityMl} ML`
      : item.ref
    : item.brand.trim().length > 0
      ? item.brand
      : item.gender
        ? PRODUCT_GENDER_LABELS[item.gender]
        : item.category === "ORIGINAL"
          ? "Original"
          : "Réplica";

  const secondaryTag = isEnvase
    ? item.capacityMl !== null && item.ref
      ? `Ref. ${item.ref}`
      : ""
    : item.olfactoryFamily
      ? OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]
      : item.capacityMl !== null
        ? `${item.capacityMl} ml`
        : item.gender
          ? PRODUCT_GENDER_LABELS[item.gender]
          : "";

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="group flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface text-left transition-colors hover:border-brand-primary/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
    >
      {/* Marco cuadrado 1:1 con espacio negativo generoso (>= 20-28px) */}
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden border-b border-border-subtle/70 bg-canvas p-5 sm:p-7">
        {item.imageUrl ? (
          <Image
            src={item.imageUrl}
            alt={item.displayName}
            width={400}
            height={400}
            unoptimized
            className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center rounded-lg bg-surface-muted/70">
            {isEnvase ? (
              <Package
                className="h-9 w-9 text-text-secondary/35"
                aria-hidden="true"
              />
            ) : (
              <Sparkles
                className="h-9 w-9 text-text-secondary/35"
                aria-hidden="true"
              />
            )}
          </div>
        )}
      </div>

      {/* Pie minimalista */}
      <div className="flex flex-1 flex-col justify-between p-3.5 sm:p-4">
        <div>
          <div className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-text-secondary">
            {kicker}
          </div>
          <h2 className="mt-1 line-clamp-2 text-[14px] font-semibold leading-snug text-text-primary sm:text-[15px]">
            {item.displayName}
          </h2>
        </div>

        {(secondaryTag || showPrice) && (
          <div className="mt-3 flex items-baseline justify-between gap-2 pt-1">
            <span className="truncate text-xs text-text-secondary">
              {secondaryTag}
            </span>
            {showPrice && (
              <span className="tabular-nums shrink-0 text-sm font-semibold text-text-primary">
                {formatPublicPriceUsd(item.publicPriceUsd)}
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
}
