"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import {
  buildExtendedTemplateWorkbook,
  previewExcelImport,
  resolveExcelImportDuplicates,
} from "@/lib/inventory/excel-importer";
import {
  formatUnitCostUsd,
  getInventoryDisplayName,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import {
  commitExcelImport,
  type ExcelCommitProgress,
  type ExcelCommitResult,
} from "@/services/inventory.service";
import {
  INVENTORY_CATEGORY_LABELS,
  type ExcelDuplicateResolution,
  type ExcelImportPreview,
} from "@/types/inventory";

interface ExcelImportModalProps {
  existingRecords: ReadonlyArray<AdminInventoryRecord>;
  actorUid: string;
  onClose: () => void;
  onCommitted: () => Promise<void>;
}

type PreviewTab = "ALL" | "CREATE" | "UPDATE" | "DUPLICATES";

export function ExcelImportModal({
  existingRecords,
  actorUid,
  onClose,
  onCommitted,
}: ExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [parsing, setParsing] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<ExcelImportPreview | null>(null);
  const [resolutions, setResolutions] = useState<
    Record<string, ExcelDuplicateResolution>
  >({});
  const [ignoreInvalidRows, setIgnoreInvalidRows] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("ALL");

  const [committing, setCommitting] = useState(false);
  const [progress, setProgress] = useState<ExcelCommitProgress | null>(null);
  const [commitResult, setCommitResult] = useState<ExcelCommitResult | null>(
    null,
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !committing && !parsing) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [committing, onClose, parsing]);

  const existingRefsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const record of existingRecords) {
      map.set(record.item.refNormalized, record.item.id);
    }
    return map;
  }, [existingRecords]);

  const resolvedBatch = useMemo(() => {
    if (!preview) return null;
    return resolveExcelImportDuplicates(preview, resolutions, {
      ignoreInvalidRows,
    });
  }, [ignoreInvalidRows, preview, resolutions]);

  const visiblePreviewRows = useMemo(() => {
    if (!preview) return [];
    const filtered = preview.rows.filter((row) => {
      if (previewTab === "CREATE") return row.action === "CREATE";
      if (previewTab === "UPDATE") return row.action === "UPDATE";
      if (previewTab === "DUPLICATES") return row.hasDuplicateConflict;
      return true;
    });
    return filtered.slice(0, 25);
  }, [preview, previewTab]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setParsing(true);
    setPreview(null);
    setResolutions({});
    setIgnoreInvalidRows(false);
    setCommitResult(null);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const result = await previewExcelImport(arrayBuffer, {
        fileName: file.name,
        fileSizeBytes: file.size,
        existingRefs: existingRefsMap,
      });
      setPreview(result);
      setPreviewTab(result.hasBlockingDuplicates ? "DUPLICATES" : "ALL");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible analizar el archivo Excel.",
      );
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleDownloadTemplate() {
    setDownloadingTemplate(true);
    setError(null);
    try {
      const buffer = await buildExtendedTemplateWorkbook();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Plantilla_Montemar_Inventario.xlsx";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("No fue posible generar la plantilla Excel.");
    } finally {
      setDownloadingTemplate(false);
    }
  }

  function applyGlobalDuplicateStrategy(strategy: "KEEP_FIRST" | "KEEP_LAST") {
    if (!preview) return;
    const next: Record<string, ExcelDuplicateResolution> = {};
    for (const group of preview.duplicates) {
      next[group.refKey] = { strategy };
    }
    setResolutions(next);
  }

  function setDuplicateResolution(
    refKey: string,
    decision: ExcelDuplicateResolution,
  ) {
    setResolutions((prev) => ({
      ...prev,
      [refKey]: decision,
    }));
  }

  async function handleCommit() {
    if (!resolvedBatch || !resolvedBatch.isReady) return;
    setError(null);
    setCommitting(true);
    setProgress({
      committedEntries: 0,
      totalEntries: resolvedBatch.readyCount,
      completedBatches: 0,
      totalBatches: 1,
    });

    try {
      const result = await commitExcelImport({
        batch: resolvedBatch,
        actorUid,
        onProgress: setProgress,
      });
      setCommitResult(result);
      await onCommitted();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al guardar los registros en Bodega.",
      );
    } finally {
      setCommitting(false);
    }
  }

  const progressPct =
    progress && progress.totalEntries > 0
      ? Math.round((progress.committedEntries / progress.totalEntries) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface">
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-4 border-b border-border-subtle px-6 py-4">
          <h2
            id="excel-import-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Importar Excel
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={committing || parsing}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Contenido desplazable */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          {/* Estado final: importación completada */}
          {commitResult ? (
            <div className="py-8 text-center">
              <CheckCircle2
                className="mx-auto h-10 w-10 text-emerald-700"
                aria-hidden="true"
              />
              <h3 className="mt-3 font-display text-xl font-semibold text-text-primary">
                Importación completada
              </h3>
              <div className="tabular-nums mx-auto mt-5 grid max-w-md grid-cols-3 gap-3">
                <div className="rounded-lg border border-border-subtle bg-canvas p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Guardados
                  </div>
                  <div className="mt-1 text-lg font-semibold text-text-primary">
                    {commitResult.totalCommitted}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-canvas p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Altas
                  </div>
                  <div className="mt-1 text-lg font-semibold text-emerald-700">
                    {commitResult.createsCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-canvas p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Actualizados
                  </div>
                  <div className="mt-1 text-lg font-semibold text-sky-700">
                    {commitResult.updatesCount}
                  </div>
                </div>
              </div>
            </div>
          ) : committing ? (
            <div className="py-10 text-center">
              <Loader2
                className="mx-auto h-8 w-8 animate-spin text-brand-primary"
                aria-hidden="true"
              />
              <p className="mt-4 text-sm font-medium text-text-primary">
                Guardando registros en Bodega...
              </p>
              <div className="mx-auto mt-4 h-2.5 w-full max-w-md overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-brand-primary transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {progress && (
                <p className="tabular-nums mt-2 text-xs text-text-secondary">
                  {progress.committedEntries} / {progress.totalEntries} registros
                  · Lote {progress.completedBatches} de {progress.totalBatches}
                </p>
              )}
            </div>
          ) : !preview ? (
            /* Paso 1: Selección de archivo */
            <div className="space-y-4">
              <div className="rounded-xl border border-dashed border-border-subtle bg-canvas px-6 py-10 text-center">
                <FileSpreadsheet
                  className="mx-auto h-9 w-9 text-brand-accent-text"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-text-primary">
                  Sube Inventario.xlsx (4 columnas) o la plantilla extendida
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileChange}
                  disabled={parsing}
                  className="hidden"
                />
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {parsing ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Upload className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{parsing ? "Analizando..." : "Seleccionar archivo"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={downloadingTemplate || parsing}
                    onClick={() => void handleDownloadTemplate()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-60"
                  >
                    <Download
                      className="h-4 w-4 text-brand-accent-text"
                      aria-hidden="true"
                    />
                    <span>Descargar plantilla</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Paso 2: Vista previa + resolución de duplicados */
            <div className="space-y-5">
              {/* Encabezado de archivo analizado */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas px-4 py-3">
                <div className="flex items-center gap-2.5 text-sm">
                  <FileSpreadsheet
                    className="h-4 w-4 text-brand-accent-text"
                    aria-hidden="true"
                  />
                  <span className="font-medium text-text-primary">
                    {preview.fileName}
                  </span>
                  <span className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-xs text-text-secondary">
                    {preview.detectedFormat === "INVENTARIO_BASE"
                      ? "Formato base (4 col.)"
                      : "Plantilla extendida"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setResolutions({});
                    setError(null);
                  }}
                  className="min-h-9 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                >
                  Cambiar archivo
                </button>
              </div>

              {/* Resumen cuantitativo */}
              <div className="tabular-nums grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Filas
                  </div>
                  <div className="mt-1 text-lg font-semibold text-text-primary">
                    {preview.summary.totalRows}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Altas
                  </div>
                  <div className="mt-1 text-lg font-semibold text-emerald-700">
                    {preview.summary.createsCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Actualiz.
                  </div>
                  <div className="mt-1 text-lg font-semibold text-sky-700">
                    {preview.summary.updatesCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Esencias
                  </div>
                  <div className="mt-1 text-lg font-semibold text-text-primary">
                    {preview.summary.byCategory.ESENCIA}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Envases
                  </div>
                  <div className="mt-1 text-lg font-semibold text-text-primary">
                    {preview.summary.byCategory.ENVASE}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-text-secondary">
                    Duplicados
                  </div>
                  <div
                    className={`mt-1 text-lg font-semibold ${
                      preview.duplicates.length > 0
                        ? "text-amber-800"
                        : "text-text-primary"
                    }`}
                  >
                    {preview.duplicates.length}
                  </div>
                </div>
              </div>

              {/* Bloque obligatorio de resolución de REF duplicados (RN-07) */}
              {preview.duplicates.length > 0 && (
                <section className="rounded-lg border border-amber-200 bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className="h-4 w-4 text-amber-800"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-text-primary">
                        REF duplicados ({preview.duplicates.length})
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => applyGlobalDuplicateStrategy("KEEP_FIRST")}
                        className="min-h-9 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                      >
                        Usar primera fila
                      </button>
                      <button
                        type="button"
                        onClick={() => applyGlobalDuplicateStrategy("KEEP_LAST")}
                        className="min-h-9 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                      >
                        Usar última fila
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-3">
                    {preview.duplicates.map((group) => {
                      const selected = resolutions[group.refKey];
                      return (
                        <div
                          key={group.refKey}
                          className="rounded-lg border border-border-subtle bg-canvas p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="tabular-nums text-sm font-semibold text-text-primary">
                              REF {group.ref}
                            </span>
                            {selected ? (
                              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                                Resuelto
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                Pendiente
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {group.occurrences.map((occ, index) => {
                              const isChosen =
                                (selected?.strategy === "KEEP_ROW" &&
                                  selected.rowNumber === occ.rowNumber) ||
                                (selected?.strategy === "KEEP_FIRST" &&
                                  index === 0) ||
                                (selected?.strategy === "KEEP_LAST" &&
                                  index === group.occurrences.length - 1);

                              return (
                                <button
                                  key={occ.rowNumber}
                                  type="button"
                                  onClick={() =>
                                    setDuplicateResolution(group.refKey, {
                                      strategy: "KEEP_ROW",
                                      rowNumber: occ.rowNumber,
                                    })
                                  }
                                  className={`tabular-nums min-h-10 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors ${
                                    isChosen
                                      ? "border-brand-primary bg-brand-primary text-white"
                                      : "border-border-subtle bg-surface text-text-primary hover:bg-surface-muted"
                                  }`}
                                >
                                  <div className="font-medium">
                                    Fila {occ.rowNumber} ·{" "}
                                    {formatUnitCostUsd(
                                      occ.precio1Usd,
                                      occ.unitType,
                                    )}
                                  </div>
                                  <div
                                    className={
                                      isChosen
                                        ? "text-white/80"
                                        : "text-text-secondary"
                                    }
                                  >
                                    {occ.nombreReal || occ.nombreIber}
                                  </div>
                                </button>
                              );
                            })}

                            <button
                              type="button"
                              onClick={() =>
                                setDuplicateResolution(group.refKey, {
                                  strategy: "SKIP",
                                })
                              }
                              className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                selected?.strategy === "SKIP"
                                  ? "border-rose-700 bg-rose-700 text-white"
                                  : "border-border-subtle bg-surface text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                              }`}
                            >
                              Omitir REF
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Filas inválidas */}
              {preview.invalidRows.length > 0 && (
                <section className="rounded-lg border border-rose-200 bg-surface p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle
                        className="h-4 w-4 text-rose-700"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-text-primary">
                        Filas inválidas ({preview.invalidRows.length})
                      </h3>
                    </div>
                  </div>

                  <ul className="mt-2.5 max-h-36 space-y-1.5 overflow-y-auto text-xs text-rose-700">
                    {preview.invalidRows.slice(0, 30).map((inv) => (
                      <li key={inv.rowNumber} className="tabular-nums">
                        <span className="font-semibold">
                          Fila {inv.rowNumber}
                          {inv.rawRef ? ` (${inv.rawRef.trim()})` : ""}:
                        </span>{" "}
                        {inv.errors.join(" · ")}
                      </li>
                    ))}
                  </ul>

                  <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-2.5 text-xs font-medium text-text-primary">
                    <input
                      type="checkbox"
                      checked={ignoreInvalidRows}
                      onChange={(e) => setIgnoreInvalidRows(e.target.checked)}
                      className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
                    />
                    <span>
                      Omitir las {preview.invalidRows.length} filas inválidas e
                      importar únicamente las válidas
                    </span>
                  </label>
                </section>
              )}

              {/* Vista previa tabular */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Filtro de vista previa"
                    className="inline-flex rounded-lg bg-surface-muted p-1 text-xs"
                  >
                    {(
                      [
                        ["ALL", `Todas (${preview.summary.validRows})`],
                        ["CREATE", `Altas (${preview.summary.createsCount})`],
                        ["UPDATE", `Actualiz. (${preview.summary.updatesCount})`],
                        [
                          "DUPLICATES",
                          `Duplicados (${preview.summary.duplicateRowsCount})`,
                        ],
                      ] as const
                    ).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={previewTab === tab}
                        onClick={() => setPreviewTab(tab)}
                        className={`min-h-9 rounded-md px-3 font-medium transition-colors ${
                          previewTab === tab
                            ? "bg-surface text-text-primary shadow-xs"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {preview.summary.trimmedRefsCount > 0 && (
                    <span className="tabular-nums text-xs text-text-secondary">
                      {preview.summary.trimmedRefsCount} REF normalizados
                    </span>
                  )}
                </div>

                <div className="mt-3 overflow-x-auto rounded-lg border border-border-subtle">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle bg-surface-muted/60 uppercase tracking-[0.06em] text-text-secondary">
                        <th className="px-3 py-2.5 font-medium">Fila</th>
                        <th className="px-3 py-2.5 font-medium">REF</th>
                        <th className="px-3 py-2.5 font-medium">Producto</th>
                        <th className="px-3 py-2.5 font-medium">Línea</th>
                        <th className="px-3 py-2.5 font-medium">Acción</th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          PRECIO 1
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {visiblePreviewRows.map((row) => (
                        <tr key={`${row.rowNumber}-${row.refKey}`}>
                          <td className="tabular-nums px-3 py-2 text-text-secondary">
                            {row.rowNumber}
                          </td>
                          <td className="tabular-nums px-3 py-2 font-medium text-text-primary">
                            {row.ref}
                          </td>
                          <td className="px-3 py-2 text-text-primary">
                            {getInventoryDisplayName(row.itemPayload)}
                          </td>
                          <td className="px-3 py-2 text-text-secondary">
                            {INVENTORY_CATEGORY_LABELS[row.itemPayload.category]}
                          </td>
                          <td className="px-3 py-2">
                            {row.hasDuplicateConflict ? (
                              <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                Duplicado
                              </span>
                            ) : row.action === "CREATE" ? (
                              <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                Alta
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                                Actualiz.
                              </span>
                            )}
                          </td>
                          <td className="tabular-nums px-3 py-2 text-right font-medium text-text-primary">
                            {formatUnitCostUsd(
                              row.costPayload.precio1Usd,
                              row.costPayload.unitType,
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {preview.rows.length > 25 && (
                  <p className="tabular-nums mt-2 text-right text-xs text-text-secondary">
                    Mostrando primeros {visiblePreviewRows.length} registros de
                    vista previa
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Pie de modal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle px-6 py-4">
          <div className="tabular-nums text-xs text-text-secondary">
            {preview && resolvedBatch && !commitResult && (
              <>
                {resolvedBatch.unresolvedDuplicateRefs.length > 0
                  ? `Faltan ${resolvedBatch.unresolvedDuplicateRefs.length} duplicados por resolver`
                  : `${resolvedBatch.readyCount} registros listos para guardar`}
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={committing || parsing}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
            >
              {commitResult ? "Cerrar" : "Cancelar"}
            </button>

            {preview && !commitResult && (
              <button
                type="button"
                disabled={
                  committing || !resolvedBatch || !resolvedBatch.isReady
                }
                onClick={() => void handleCommit()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                Confirmar importación
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
