"use client";

import { ChevronRight } from "lucide-react";
import { formatPublicPriceUsd } from "@/lib/catalog/catalog-helpers";
import { shouldDisplayPublicPrice } from "@/lib/catalog/public-catalog-helpers";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
} from "@/types/inventory";

interface EssenceEditorialListProps {
  items: ReadonlyArray<CatalogPublicItem>;
  settings: PublicBrandSettings;
  onSelect: (item: CatalogPublicItem) => void;
}

/**
 * Listado editorial de `Esencias` en 1 columna (móvil) y 2–3 columnas (escritorio),
 * ordenado alfabéticamente (`docs/03_DESIGN_SYSTEM.md §4.B`).
 */
export function EssenceEditorialList({
  items,
  settings,
  onSelect,
}: EssenceEditorialListProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const showPrice = shouldDisplayPublicPrice(item, settings);
        const metaParts: string[] = [];
        if (item.olfactoryFamily) {
          metaParts.push(OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]);
        }
        if (item.gender) {
          metaParts.push(PRODUCT_GENDER_LABELS[item.gender]);
        }
        const metaLine = metaParts.join(" · ");

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className="group flex min-h-[68px] w-full items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3.5 text-left transition-colors hover:border-brand-primary/35 hover:bg-surface-muted/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            <div className="min-w-0 flex-1">
              {item.brand.trim().length > 0 && (
                <div className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-text-secondary">
                  {item.brand}
                </div>
              )}
              <div className="truncate text-[15px] font-semibold text-text-primary">
                {item.displayName}
              </div>
              {metaLine && (
                <div className="mt-0.5 truncate text-xs text-text-secondary">
                  {metaLine}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {showPrice && (
                <span className="tabular-nums text-sm font-semibold text-text-primary">
                  {formatPublicPriceUsd(item.publicPriceUsd)}
                </span>
              )}
              <ChevronRight
                className="h-4 w-4 text-brand-accent-text/75 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}
