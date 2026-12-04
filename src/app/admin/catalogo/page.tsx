"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileDown,
  Image as ImageIcon,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { CatalogItemModal } from "@/components/catalog/CatalogItemModal";
import { CatalogQrModal } from "@/components/catalog/CatalogQrModal";
import { CatalogSettingsModal } from "@/components/catalog/CatalogSettingsModal";
import { AdminShell } from "@/components/layout/AdminShell";
import { CatalogPdfModal } from "@/components/public-catalog/CatalogPdfModal";
import {
  buildCatalogPublicPayload,
  countCatalogByCategory,
  filterAdminCatalogRecords,
  formatPublicPriceUsd,
  hasOlfactoryProfile,
  summarizeAdminCatalog,
} from "@/lib/catalog/catalog-helpers";
import {
  listAdminCatalogData,
  toggleCatalogItemPublished,
} from "@/services/catalog.service";
import type {
  AdminCatalogRecord,
  CatalogCategoryFilter,
  CatalogMediaFilter,
  CatalogOlfactoryFilter,
  CatalogPublicationFilter,
  CatalogPublicItem,
  PublicBrandSettings,
} from "@/types/catalog";
import {
  INVENTORY_CATEGORY_LABELS,
  OLFACTORY_FAMILIES,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
} from "@/types/inventory";

const PAGE_SIZE = 50;

const CATEGORY_SEGMENTS: ReadonlyArray<{
  key: CatalogCategoryFilter;
  label: string;
}> = [
  { key: "ALL", label: "Todos" },
  { key: "ORIGINAL", label: "Originales" },
  { key: "REPLICA", label: "Réplicas" },
  { key: "ENVASE", label: "Envases" },
  { key: "ESENCIA", label: "Esencias" },
];

function PublicationBadge({ published }: { published: boolean }) {
  return published ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
      Publicado
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-border-subtle bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-text-secondary">
      Oculto
    </span>
  );
}

function getRecordMetaLine(record: AdminCatalogRecord): string {
  const { item, catalog } = record;
  const parts: string[] = [];
  const brand = catalog?.brand ?? item.brand;
  const gender = catalog?.gender ?? item.gender;
  const capacityMl = catalog?.capacityMl ?? item.capacityMl;
  const family = catalog?.olfactoryFamily ?? item.olfactoryFamily;

  if (brand) parts.push(brand);
  if (gender) parts.push(PRODUCT_GENDER_LABELS[gender]);
  if (capacityMl) parts.push(`${capacityMl} ml`);
  if (family) parts.push(OLFACTORY_FAMILY_LABELS[family]);

  return parts.join(" · ");
}

export default function AdminCatalogoPage() {
  const [records, setRecords] = useState<AdminCatalogRecord[]>([]);
  const [settings, setSettings] = useState<PublicBrandSettings>({
    companyName: "Montemar Parfums",
    whatsappNumber: "",
    showPublicPricesGlobal: false,
    catalogBaseUrl: "",
    updatedAt: null,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] =
    useState<CatalogCategoryFilter>("ALL");
  const [publicationFilter, setPublicationFilter] =
    useState<CatalogPublicationFilter>("ALL");
  const [mediaFilter, setMediaFilter] = useState<CatalogMediaFilter>("ALL");
  const [olfactoryFilter, setOlfactoryFilter] =
    useState<CatalogOlfactoryFilter>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [editingRecord, setEditingRecord] =
    useState<AdminCatalogRecord | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bundle = await listAdminCatalogData();
      setRecords(bundle.records);
      setSettings(bundle.settings);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar la gestión del catálogo.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listAdminCatalogData()
      .then((bundle) => {
        if (cancelled) return;
        setRecords(bundle.records);
        setSettings(bundle.settings);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar la gestión del catálogo.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const categoryCounts = useMemo(
    () => countCatalogByCategory(records),
    [records],
  );

  const summary = useMemo(() => summarizeAdminCatalog(records), [records]);

  const publishedCatalogItems = useMemo<CatalogPublicItem[]>(() => {
    return records
      .filter((record) => record.isPublished)
      .map((record) => {
        if (record.catalog) {
          return record.catalog;
        }
        return {
          id: record.item.id,
          ...buildCatalogPublicPayload(record.item, {
            displayName: record.displayName,
            imageUrl: record.imageUrl,
            publicPriceUsd: record.publicPriceUsd,
            showPublicPrice: record.showPublicPrice,
            isPublished: record.isPublished,
            sortOrder: record.sortOrder,
          }),
          updatedAt: record.item.updatedAt,
        };
      });
  }, [records]);

  const filteredRecords = useMemo(
    () =>
      filterAdminCatalogRecords(records, {
        search,
        category: categoryFilter,
        publication: publicationFilter,
        media: mediaFilter,
        olfactoryFamily:
          categoryFilter === "ENVASE" ? "ALL" : olfactoryFilter,
      }),
    [
      categoryFilter,
      mediaFilter,
      olfactoryFilter,
      publicationFilter,
      records,
      search,
    ],
  );

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedRecords = useMemo(
    () => filteredRecords.slice(pageStartIndex, pageStartIndex + PAGE_SIZE),
    [filteredRecords, pageStartIndex],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    categoryFilter !== "ALL" ||
    publicationFilter !== "ALL" ||
    mediaFilter !== "ALL" ||
    olfactoryFilter !== "ALL";

  function clearFilters() {
    setSearch("");
    setCategoryFilter("ALL");
    setPublicationFilter("ALL");
    setMediaFilter("ALL");
    setOlfactoryFilter("ALL");
    setPage(1);
  }

  async function handleTogglePublished(record: AdminCatalogRecord) {
    setBusyId(record.item.id);
    setError(null);
    try {
      await toggleCatalogItemPublished(record, !record.isPublished);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar la publicación del producto.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        {/* Encabezado de 2 niveles — cero subtítulos redundantes (RN-10) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Catálogo &amp; QR
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPdfModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
            >
              <FileDown
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>Descargar PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
            >
              <Settings
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>Configuración</span>
            </button>

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>Código QR</span>
            </button>
          </div>
        </div>

        {/* Resumen compacto en tarjetas neutras */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border-subtle bg-surface px-4 py-3.5">
            <div className="text-xs font-medium uppercase tracking-[0.1em] text-text-secondary">
              Publicados
            </div>
            <div className="tabular-nums mt-1 text-2xl font-semibold text-text-primary">
              {loading ? "—" : summary.publishedCount}
              {!loading && (
                <span className="ml-1.5 text-sm font-normal text-text-secondary">
                  / {summary.totalActive}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border-subtle bg-surface px-4 py-3.5">
            <div className="text-xs font-medium uppercase tracking-[0.1em] text-text-secondary">
              Con foto WebP
            </div>
            <div className="tabular-nums mt-1 text-2xl font-semibold text-text-primary">
              {loading ? "—" : summary.withImageCount}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="rounded-lg border border-border-subtle bg-surface px-4 py-3.5 text-left transition-colors hover:bg-surface-muted/50"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium uppercase tracking-[0.1em] text-text-secondary">
              <span>WhatsApp &amp; Precios</span>
              <span className="font-medium normal-case tracking-normal text-brand-accent-text">
                {settings.showPublicPricesGlobal ? "Precios visibles" : "Precios ocultos"}
              </span>
            </div>
            <div className="tabular-nums mt-1 truncate text-base font-semibold text-text-primary">
              {settings.whatsappNumber
                ? `+${settings.whatsappNumber}`
                : "Sin configurar"}
            </div>
          </button>
        </div>

        {/* Segmented Control por línea */}
        <div className="mt-6 overflow-x-auto pb-1">
          <div
            role="tablist"
            aria-label="Secciones del catálogo"
            className="inline-flex rounded-lg bg-surface-muted p-1"
          >
            {CATEGORY_SEGMENTS.map((seg) => (
              <button
                key={seg.key}
                type="button"
                role="tab"
                aria-selected={categoryFilter === seg.key}
                onClick={() => {
                  setCategoryFilter(seg.key);
                  if (seg.key === "ENVASE") {
                    setOlfactoryFilter("ALL");
                  }
                  setPage(1);
                }}
                className={`min-h-11 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ${
                  categoryFilter === seg.key
                    ? "bg-surface text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {seg.label} ({categoryCounts[seg.key]})
              </button>
            ))}
          </div>
        </div>

        {/* Buscador y filtros compactos */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:min-w-[260px]">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nombre, REF, marca o notas"
              aria-label="Buscar en catálogo"
              className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pr-10 pl-10 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                aria-label="Limpiar búsqueda"
                className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por publicación"
              value={publicationFilter}
              onChange={(e) => {
                setPublicationFilter(
                  e.target.value as CatalogPublicationFilter,
                );
                setPage(1);
              }}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              <option value="ALL">Todos los estados</option>
              <option value="PUBLISHED">Publicados</option>
              <option value="HIDDEN">Ocultos</option>
            </select>

            <select
              aria-label="Filtrar por fotografía"
              value={mediaFilter}
              onChange={(e) => {
                setMediaFilter(e.target.value as CatalogMediaFilter);
                setPage(1);
              }}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              <option value="ALL">Todas las fotos</option>
              <option value="WITH_IMAGE">Con foto</option>
              <option value="WITHOUT_IMAGE">Sin foto</option>
            </select>

            {categoryFilter !== "ENVASE" && (
              <select
                aria-label="Filtrar por familia olfativa"
                value={olfactoryFilter}
                onChange={(e) => {
                  setOlfactoryFilter(e.target.value as CatalogOlfactoryFilter);
                  setPage(1);
                }}
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              >
                <option value="ALL">Todas las familias</option>
                {OLFACTORY_FAMILIES.map((family) => (
                  <option key={family} value={family}>
                    {OLFACTORY_FAMILY_LABELS[family]}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Error recuperable */}
        {error && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {/* Contenido */}
        {loading ? (
          <div className="mt-5 space-y-3" aria-busy="true">
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
          </div>
        ) : records.length === 0 ? (
          <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <BookOpen
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Aún no hay productos activos para publicar
            </p>
            <Link
              href="/admin/inventario"
              className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
            >
              Ir a Inventario
            </Link>
          </section>
        ) : filteredRecords.length === 0 ? (
          <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <BookOpen
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No hay productos que coincidan con los filtros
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
        ) : (
          <div className="mt-5">
            {/* Tabla escritorio */}
            <div className="hidden overflow-hidden rounded-lg border border-border-subtle bg-surface md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-surface-muted/60 text-xs uppercase tracking-[0.08em] text-text-secondary">
                    <th className="px-4 py-3 font-medium">Producto</th>
                    <th className="px-4 py-3 font-medium">Línea</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Precio Público
                    </th>
                    <th className="px-4 py-3 font-medium">Catálogo</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {paginatedRecords.map((record) => {
                    const { item, catalog } = record;
                    const metaLine = getRecordMetaLine(record);
                    const hasProfile =
                      item.category !== "ENVASE" &&
                      hasOlfactoryProfile(catalog ?? item);
                    const isBusy = busyId === item.id;

                    return (
                      <tr key={item.id} className="hover:bg-surface-muted/35">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3.5">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-muted p-1">
                              {record.imageUrl ? (
                                <Image
                                  src={record.imageUrl}
                                  alt={record.displayName}
                                  width={48}
                                  height={48}
                                  unoptimized
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <ImageIcon
                                  className="h-4 w-4 text-text-secondary/50"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-text-primary">
                                  {record.displayName}
                                </span>
                                {hasProfile && (
                                  <Sparkles
                                    className="h-3.5 w-3.5 shrink-0 text-brand-accent-text"
                                    aria-label="Con perfil olfativo"
                                  />
                                )}
                              </div>
                              <div className="tabular-nums truncate text-xs text-text-secondary">
                                {item.ref}
                                {metaLine ? ` · ${metaLine}` : ""}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3 text-xs text-text-secondary">
                          {INVENTORY_CATEGORY_LABELS[item.category]}
                        </td>

                        <td className="tabular-nums whitespace-nowrap px-4 py-3 text-right">
                          <div className="font-medium text-text-primary">
                            {formatPublicPriceUsd(record.publicPriceUsd)}
                          </div>
                          {record.publicPriceUsd !== null && (
                            <div className="text-[11px] text-text-secondary">
                              {record.showPublicPrice ? "Visible" : "Oculto"}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <PublicationBadge published={record.isPublished} />
                        </td>

                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingRecord(record)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                            >
                              <Pencil
                                className="h-3.5 w-3.5 text-brand-accent-text"
                                aria-hidden="true"
                              />
                              <span>Editar</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTogglePublished(record)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                            >
                              {record.isPublished ? (
                                <>
                                  <EyeOff
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Ocultar</span>
                                </>
                              ) : (
                                <>
                                  <Eye
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Publicar</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tarjetas móvil */}
            <div className="space-y-3 md:hidden">
              {paginatedRecords.map((record) => {
                const { item } = record;
                const metaLine = getRecordMetaLine(record);
                const isBusy = busyId === item.id;

                return (
                  <article
                    key={item.id}
                    className="rounded-lg border border-border-subtle bg-surface p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-muted p-1">
                        {record.imageUrl ? (
                          <Image
                            src={record.imageUrl}
                            alt={record.displayName}
                            width={56}
                            height={56}
                            unoptimized
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <ImageIcon
                            className="h-5 w-5 text-text-secondary/50"
                            aria-hidden="true"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="tabular-nums text-[11px] uppercase tracking-[0.12em] text-text-secondary">
                            {item.ref} · {INVENTORY_CATEGORY_LABELS[item.category]}
                          </div>
                          <PublicationBadge published={record.isPublished} />
                        </div>
                        <h2 className="mt-0.5 font-medium text-text-primary">
                          {record.displayName}
                        </h2>
                        {metaLine && (
                          <p className="mt-0.5 text-xs text-text-secondary">
                            {metaLine}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="tabular-nums mt-3 flex items-center justify-between border-t border-border-subtle pt-3 text-sm">
                      <span className="text-xs text-text-secondary">
                        Precio Público
                      </span>
                      <span className="font-semibold text-text-primary">
                        {formatPublicPriceUsd(record.publicPriceUsd)}
                        {record.publicPriceUsd !== null && (
                          <span className="ml-1.5 text-xs font-normal text-text-secondary">
                            ({record.showPublicPrice ? "Visible" : "Oculto"})
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRecord(record)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                      >
                        <Pencil
                          className="h-4 w-4 text-brand-accent-text"
                          aria-hidden="true"
                        />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTogglePublished(record)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
                      >
                        {record.isPublished ? (
                          <>
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            <span>Publicar</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Paginación */}
            {filteredRecords.length > PAGE_SIZE && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="tabular-nums text-xs text-text-secondary">
                  Mostrando {pageStartIndex + 1}–
                  {Math.min(pageStartIndex + PAGE_SIZE, filteredRecords.length)}{" "}
                  de {filteredRecords.length}
                </p>

                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Anterior
                  </button>
                  <span className="tabular-nums px-2 text-xs font-medium text-text-secondary">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-40"
                  >
                    Siguiente
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modales */}
        {editingRecord && (
          <CatalogItemModal
            key={editingRecord.item.id}
            record={editingRecord}
            showPublicPricesGlobal={settings.showPublicPricesGlobal}
            onClose={() => setEditingRecord(null)}
            onSaved={loadData}
          />
        )}

        {settingsModalOpen && (
          <CatalogSettingsModal
            settings={settings}
            onClose={() => setSettingsModalOpen(false)}
            onSaved={(updated) => setSettings(updated)}
          />
        )}

        {qrModalOpen && (
          <CatalogQrModal
            settings={settings}
            onClose={() => setQrModalOpen(false)}
            onOpenSettings={() => setSettingsModalOpen(true)}
          />
        )}

        {pdfModalOpen && (
          <CatalogPdfModal
            items={publishedCatalogItems}
            settings={settings}
            activeSection={
              categoryFilter === "ALL" ? undefined : categoryFilter
            }
            onClose={() => setPdfModalOpen(false)}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
