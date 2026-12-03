"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  FileDown,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { EssenceEditorialList } from "@/components/public-catalog/EssenceEditorialList";
import { ProductCatalogCard } from "@/components/public-catalog/ProductCatalogCard";
import { ProductDetailModal } from "@/components/public-catalog/ProductDetailModal";
import { PublicCatalogHeader } from "@/components/public-catalog/PublicCatalogHeader";
import {
  countPublishedBySection,
  filterPublicCatalogItems,
  listAvailableCapacitiesMl,
  pickInitialPublicSection,
  PUBLIC_CATALOG_SECTIONS,
} from "@/lib/catalog/public-catalog-helpers";
import { loadPublicCatalogBundle } from "@/services/catalog.service";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  OLFACTORY_FAMILIES,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDERS,
  PRODUCT_GENDER_LABELS,
  type InventoryCategory,
  type OlfactoryFamily,
  type ProductGender,
} from "@/types/inventory";

export function PublicCatalogView() {
  const [items, setItems] = useState<CatalogPublicItem[]>([]);
  const [settings, setSettings] = useState<PublicBrandSettings>({
    companyName: "Montemar Parfums",
    whatsappNumber: "",
    showPublicPricesGlobal: false,
    catalogBaseUrl: "",
    updatedAt: null,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [section, setSection] = useState<InventoryCategory>("ORIGINAL");
  const [search, setSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState<"ALL" | ProductGender>("ALL");
  const [capacityFilter, setCapacityFilter] = useState<"ALL" | number>("ALL");
  const [olfactoryFilter, setOlfactoryFilter] = useState<
    "ALL" | OlfactoryFamily
  >("ALL");

  const [selectedItem, setSelectedItem] = useState<CatalogPublicItem | null>(
    null,
  );
  const [pdfNoticeOpen, setPdfNoticeOpen] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bundle = await loadPublicCatalogBundle();
      setItems(bundle.items);
      setSettings(bundle.settings);
      setSection(pickInitialPublicSection(bundle.items));
    } catch {
      setError("No fue posible cargar el catálogo en este momento.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPublicCatalogBundle()
      .then((bundle) => {
        if (cancelled) return;
        setItems(bundle.items);
        setSettings(bundle.settings);
        setSection(pickInitialPublicSection(bundle.items));
        setError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setError("No fue posible cargar el catálogo en este momento.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const sectionCounts = useMemo(() => countPublishedBySection(items), [items]);
  const envaseCapacities = useMemo(
    () => listAvailableCapacitiesMl(items, "ENVASE"),
    [items],
  );

  const filteredItems = useMemo(
    () =>
      filterPublicCatalogItems(items, {
        section,
        search,
        gender: genderFilter,
        capacityMl: capacityFilter,
        olfactoryFamily: olfactoryFilter,
      }),
    [capacityFilter, genderFilter, items, olfactoryFilter, search, section],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    (section === "ENVASE"
      ? capacityFilter !== "ALL"
      : genderFilter !== "ALL" || olfactoryFilter !== "ALL");

  function handleSelectSection(nextSection: InventoryCategory) {
    setSection(nextSection);
    if (nextSection === "ENVASE") {
      setGenderFilter("ALL");
      setOlfactoryFilter("ALL");
    } else {
      setCapacityFilter("ALL");
    }
  }

  function clearFilters() {
    setSearch("");
    setGenderFilter("ALL");
    setCapacityFilter("ALL");
    setOlfactoryFilter("ALL");
  }

  function handleScrollToTop() {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  return (
    <div id="top" className="flex min-h-screen flex-col bg-canvas">
      <PublicCatalogHeader
        settings={settings}
        onOpenPdfExport={() => setPdfNoticeOpen(true)}
        onScrollToTop={handleScrollToTop}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {/* Navegación de 4 Secciones — Segmented Control (#F3F1EC) */}
        <div className="overflow-x-auto pb-1">
          <div
            role="tablist"
            aria-label="Secciones del catálogo"
            className="inline-flex rounded-xl bg-surface-muted p-1"
          >
            {PUBLIC_CATALOG_SECTIONS.map((sec) => {
              const active = section === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectSection(sec.key)}
                  className={`min-h-11 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors ${
                    active
                      ? "bg-surface text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {sec.label} ({sectionCounts[sec.key]})
                </button>
              );
            })}
          </div>
        </div>

        {/* Buscador sobrio y filtros contextuales */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:min-w-[260px]">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                section === "ENVASE"
                  ? "Buscar envase o capacidad"
                  : "Buscar por nombre, marca o notas"
              }
              aria-label="Buscar en el catálogo"
              className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pr-10 pl-10 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpiar búsqueda"
                className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {section === "ENVASE" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCapacityFilter("ALL")}
                className={`min-h-11 rounded-lg border px-3.5 text-sm font-medium transition-colors ${
                  capacityFilter === "ALL"
                    ? "border-brand-primary bg-brand-primary text-white"
                    : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
                }`}
              >
                Todas
              </button>
              {envaseCapacities.map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => setCapacityFilter(cap)}
                  className={`tabular-nums min-h-11 rounded-lg border px-3.5 text-sm font-medium transition-colors ${
                    capacityFilter === cap
                      ? "border-brand-primary bg-brand-primary text-white"
                      : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
                  }`}
                >
                  {cap} ml
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filtrar por género"
                className="inline-flex rounded-lg bg-surface-muted p-1"
              >
                <button
                  type="button"
                  onClick={() => setGenderFilter("ALL")}
                  className={`min-h-9 rounded-md px-3 text-xs font-medium transition-colors sm:text-sm ${
                    genderFilter === "ALL"
                      ? "bg-surface text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  Todos
                </button>
                {PRODUCT_GENDERS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenderFilter(g)}
                    className={`min-h-9 rounded-md px-3 text-xs font-medium transition-colors sm:text-sm ${
                      genderFilter === g
                        ? "bg-surface text-text-primary shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {PRODUCT_GENDER_LABELS[g]}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filtrar por familia olfativa"
                value={olfactoryFilter}
                onChange={(e) =>
                  setOlfactoryFilter(
                    e.target.value as "ALL" | OlfactoryFamily,
                  )
                }
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              >
                <option value="ALL">Todas las familias</option>
                {OLFACTORY_FAMILIES.map((family) => (
                  <option key={family} value={family}>
                    {OLFACTORY_FAMILY_LABELS[family]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Error recuperable */}
        {error && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {/* Contenido principal */}
        {loading ? (
          <div
            className="mt-6 grid grid-cols-2 gap-3.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4"
            aria-busy="true"
          >
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-border-subtle bg-surface"
              >
                <div className="aspect-square animate-pulse bg-surface-muted" />
                <div className="space-y-2 p-4">
                  <div className="h-3 w-1/3 animate-pulse rounded bg-surface-muted" />
                  <div className="h-4 w-4/5 animate-pulse rounded bg-surface-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <section className="mt-8 rounded-xl border border-border-subtle bg-surface px-6 py-14 text-center">
            <Sparkles
              className="mx-auto h-7 w-7 text-text-secondary/60"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              {hasActiveFilters
                ? "No encontramos coincidencias con tu búsqueda"
                : "Aún no hay productos disponibles en esta sección"}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
              >
                Limpiar filtros
              </button>
            )}
          </section>
        ) : section === "ESENCIA" ? (
          <div className="mt-6">
            <EssenceEditorialList
              items={filteredItems}
              settings={settings}
              onSelect={setSelectedItem}
            />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {filteredItems.map((item) => (
              <ProductCatalogCard
                key={item.id}
                item={item}
                settings={settings}
                onSelect={setSelectedItem}
              />
            ))}
          </div>
        )}
      </main>

      {/* Pie sobrio de marca — cero accesos internos */}
      <footer className="mt-12 border-t border-border-subtle bg-surface/60">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6 text-xs text-text-secondary sm:px-6">
          <span className="font-display text-sm font-semibold text-brand-primary">
            {settings.companyName}
          </span>
          <span>Catálogo digital</span>
        </div>
      </footer>

      {/* Ficha editorial de detalle */}
      {selectedItem && (
        <ProductDetailModal
          item={selectedItem}
          settings={settings}
          onClose={() => setSelectedItem(null)}
        />
      )}

      {/* Diálogo temporal limpio para el botón PDF (se conecta al generador PDF real en T4.4) */}
      {pdfNoticeOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-placeholder-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPdfNoticeOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-border-subtle bg-surface p-6 text-center">
            <FileDown
              className="mx-auto h-7 w-7 text-brand-accent-text"
              aria-hidden="true"
            />
            <h2
              id="pdf-placeholder-title"
              className="mt-3 font-display text-xl font-semibold text-text-primary"
            >
              Catálogo en PDF
            </h2>
            <p className="mt-2 text-sm text-text-secondary">
              La descarga en PDF por sección estará disponible próximamente.
            </p>
            <button
              type="button"
              onClick={() => setPdfNoticeOpen(false)}
              className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
