"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileDown,
  Loader2,
  X,
} from "lucide-react";
import {
  countPublishedBySection,
  PUBLIC_CATALOG_SECTIONS,
} from "@/lib/catalog/public-catalog-helpers";
import {
  CatalogPdfAbortError,
  downloadCatalogPdf,
  formatCatalogPdfFileSize,
  type CatalogPdfProgress,
} from "@/lib/exports/catalog-pdf-export";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import type { InventoryCategory } from "@/types/inventory";

interface CatalogPdfModalProps {
  items: ReadonlyArray<CatalogPublicItem>;
  settings: PublicBrandSettings;
  activeSection?: InventoryCategory;
  onClose: () => void;
}

interface CompletedSummary {
  fileName: string;
  sizeLabel: string;
  pageCount: number;
  itemCount: number;
}

export function CatalogPdfModal({
  items,
  settings,
  activeSection,
  onClose,
}: CatalogPdfModalProps) {
  const counts = useMemo(() => countPublishedBySection(items), [items]);

  const availableSections = useMemo(
    () =>
      PUBLIC_CATALOG_SECTIONS.map((sec) => sec.key).filter(
        (key) => counts[key] > 0,
      ),
    [counts],
  );

  const [selectedSections, setSelectedSections] = useState<InventoryCategory[]>(
    () => availableSections,
  );
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<CatalogPdfProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<CompletedSummary | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // Al desmontar el modal, abortar cualquier generación en curso
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Cierre con Escape respetando cancelación limpia
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        abortRef.current?.abort();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const effectiveSelectedSections = useMemo(
    () => selectedSections.filter((key) => counts[key] > 0),
    [counts, selectedSections],
  );

  const selectedItemCount = useMemo(
    () =>
      effectiveSelectedSections.reduce((acc, key) => acc + counts[key], 0),
    [counts, effectiveSelectedSections],
  );

  const allSelected =
    availableSections.length > 0 &&
    availableSections.every((key) => effectiveSelectedSections.includes(key));

  const activeSectionMeta = activeSection
    ? PUBLIC_CATALOG_SECTIONS.find((sec) => sec.key === activeSection)
    : undefined;
  const canQuickSelectActive =
    activeSection !== undefined &&
    counts[activeSection] > 0 &&
    availableSections.length > 1;

  function toggleSection(sectionKey: InventoryCategory) {
    if (generating || counts[sectionKey] === 0) return;
    setError(null);
    setCompleted(null);
    setSelectedSections((prev) =>
      prev.includes(sectionKey)
        ? prev.filter((item) => item !== sectionKey)
        : [...prev, sectionKey],
    );
  }

  function selectAllAvailable() {
    if (generating) return;
    setError(null);
    setCompleted(null);
    setSelectedSections(availableSections);
  }

  function selectOnlyActiveSection() {
    if (generating || !activeSection || counts[activeSection] === 0) return;
    setError(null);
    setCompleted(null);
    setSelectedSections([activeSection]);
  }

  function handleRequestClose() {
    abortRef.current?.abort();
    onClose();
  }

  async function handleGeneratePdf() {
    if (generating || effectiveSelectedSections.length === 0) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setError(null);
    setCompleted(null);
    setProgress({
      stage: "preparing",
      completed: 0,
      total: 1,
      percent: 4,
      message: "Preparando portada editorial",
    });

    try {
      const result = await downloadCatalogPdf({
        items,
        settings,
        sections: effectiveSelectedSections,
        signal: controller.signal,
        onProgress: (nextProgress) => {
          if (!controller.signal.aborted) {
            setProgress(nextProgress);
          }
        },
      });

      if (!controller.signal.aborted) {
        setCompleted({
          fileName: result.fileName,
          sizeLabel: formatCatalogPdfFileSize(result.sizeBytes),
          pageCount: result.pageCount,
          itemCount: result.includedItemCount,
        });
      }
    } catch (err) {
      if (err instanceof CatalogPdfAbortError || controller.signal.aborted) {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible generar el catálogo en PDF.",
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setGenerating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-pdf-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !generating) {
          handleRequestClose();
        }
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-xl">
        {/* Cabecera limpia — cero subtítulos redundantes (RN-10) */}
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileDown
              className="h-5 w-5 text-brand-accent-text"
              aria-hidden="true"
            />
            <h2
              id="catalog-pdf-modal-title"
              className="font-display text-xl font-semibold text-text-primary"
            >
              Catálogo en PDF
            </h2>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          {availableSections.length === 0 ? (
            <div className="rounded-lg border border-border-subtle bg-canvas px-4 py-8 text-center text-sm text-text-secondary">
              Aún no hay productos publicados para exportar.
            </div>
          ) : (
            <>
              {/* Atajos rápidos de selección */}
              {availableSections.length > 1 && (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={selectAllAvailable}
                    className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
                      allSelected
                        ? "border-brand-primary bg-brand-primary text-white"
                        : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
                    }`}
                  >
                    Catálogo completo
                  </button>

                  {canQuickSelectActive && activeSectionMeta && (
                    <button
                      type="button"
                      disabled={generating}
                      onClick={selectOnlyActiveSection}
                      className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
                        effectiveSelectedSections.length === 1 &&
                        effectiveSelectedSections[0] === activeSection
                          ? "border-brand-primary bg-brand-primary text-white"
                          : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
                      }`}
                    >
                      Solo {activeSectionMeta.label}
                    </button>
                  )}
                </div>
              )}

              {/* Lista de 4 secciones seleccionables */}
              <fieldset
                disabled={generating}
                aria-label="Secciones a incluir en el PDF"
                className="space-y-2"
              >
                {PUBLIC_CATALOG_SECTIONS.map((sec) => {
                  const count = counts[sec.key];
                  const disabled = count === 0 || generating;
                  const checked =
                    count > 0 && effectiveSelectedSections.includes(sec.key);

                  return (
                    <button
                      key={sec.key}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      disabled={disabled}
                      onClick={() => toggleSection(sec.key)}
                      className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        checked
                          ? "border-brand-primary bg-canvas"
                          : "border-border-subtle bg-surface hover:bg-surface-muted/60"
                      } ${count === 0 ? "cursor-not-allowed opacity-45" : ""}`}
                    >
                      <span className="flex items-center gap-3">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                            checked
                              ? "border-brand-primary bg-brand-primary text-white"
                              : "border-border-subtle bg-surface"
                          }`}
                          aria-hidden="true"
                        >
                          {checked && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="text-sm font-medium text-text-primary">
                          {sec.fullLabel}
                        </span>
                      </span>

                      <span className="tabular-nums text-xs font-medium text-text-secondary">
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </fieldset>

              {/* Progreso en vivo sin bloquear la pestaña */}
              {generating && progress && (
                <div
                  className="mt-4 rounded-lg border border-border-subtle bg-canvas px-3.5 py-3"
                  aria-live="polite"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-text-primary">
                    <span className="flex items-center gap-2 truncate">
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-primary"
                        aria-hidden="true"
                      />
                      <span className="truncate">{progress.message}</span>
                    </span>
                    <span className="tabular-nums shrink-0 text-text-secondary">
                      {progress.percent}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-brand-primary transition-all duration-200"
                      style={{
                        width: `${Math.min(100, Math.max(4, progress.percent))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Confirmación discreta de descarga */}
              {!generating && completed && (
                <div
                  role="status"
                  className="mt-4 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700"
                >
                  <CheckCircle2
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    Descarga iniciada · {completed.pageCount} páginas ·{" "}
                    {completed.sizeLabel}
                  </span>
                </div>
              )}

              {/* Error recuperable */}
              {error && (
                <div
                  role="alert"
                  className="mt-4 flex items-center gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
                >
                  <AlertCircle
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}

          {/* Acciones inferiores */}
          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleRequestClose}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
            >
              {generating ? "Cancelar" : "Cerrar"}
            </button>

            {availableSections.length > 0 && (
              <button
                type="button"
                disabled={generating || selectedItemCount === 0}
                onClick={() => void handleGeneratePdf()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Generando...</span>
                  </>
                ) : (
                  <>
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                    <span className="tabular-nums">
                      Descargar PDF ({selectedItemCount})
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
