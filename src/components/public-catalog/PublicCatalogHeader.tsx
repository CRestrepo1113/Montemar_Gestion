"use client";

import Image from "next/image";
import { FileDown, MessageCircle } from "lucide-react";
import { buildGeneralWhatsappUrl } from "@/lib/catalog/public-catalog-helpers";
import type { PublicBrandSettings } from "@/types/catalog";

interface PublicCatalogHeaderProps {
  settings: PublicBrandSettings;
  onOpenPdfExport: () => void;
  onScrollToTop: () => void;
}

/**
 * Barra superior del Catálogo Digital Público (`docs/03_DESIGN_SYSTEM.md §4.B`).
 * Prohibido incluir enlaces, botones o íconos de acceso a `/admin` o `/login`.
 */
export function PublicCatalogHeader({
  settings,
  onOpenPdfExport,
  onScrollToTop,
}: PublicCatalogHeaderProps) {
  const whatsappUrl = buildGeneralWhatsappUrl(settings);

  return (
    <header className="sticky top-0 z-30 border-b border-brand-accent/15 bg-brand-primary text-white">
      <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-3 px-4 sm:h-20 sm:px-6">
        <button
          type="button"
          onClick={onScrollToTop}
          aria-label={settings.companyName}
          className="flex min-h-11 items-center rounded-lg py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
        >
          <Image
            src="/brand/logo-nombre.png"
            alt={settings.companyName}
            width={184}
            height={44}
            priority
            className="h-9 w-auto object-contain sm:h-11"
          />
        </button>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onOpenPdfExport}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand-accent/45 bg-transparent px-3 text-xs font-medium text-canvas transition-colors hover:bg-white/10 sm:px-4 sm:text-sm"
          >
            <FileDown
              className="h-4 w-4 shrink-0 text-brand-accent"
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Descargar PDF</span>
            <span className="sm:hidden">PDF</span>
          </button>

          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white/12 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 sm:px-4 sm:text-sm"
            >
              <MessageCircle
                className="h-4 w-4 shrink-0 text-brand-accent"
                aria-hidden="true"
              />
              <span>WhatsApp</span>
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
