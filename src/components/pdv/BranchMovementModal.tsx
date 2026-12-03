"use client";

import { useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Check, Search, X } from "lucide-react";
import { getInventoryDisplayName } from "@/lib/inventory/inventory-helpers";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import {
  convertPdvInputUnitValue,
  evaluateBranchAdjustmentPreview,
  formatBranchMovementDelta,
  searchOperationalItemsForInitialCount,
} from "@/lib/pdv/pdv-helpers";
import {
  recordBranchOutflowOrCount,
  type RecordBranchAdjustmentResult,
} from "@/services/invoices.service";
import type { InputUnit, InventoryItem } from "@/types/inventory";
import type { BranchAdjustmentMode, BranchStockItem } from "@/types/invoice";

interface BranchMovementModalProps {
  branchId: string;
  actorUid: string;
  stockItem: BranchStockItem | null;
  initialMode: BranchAdjustmentMode;
  masterItems: InventoryItem[];
  loadingMasterItems: boolean;
  existingStockIds: ReadonlySet<string>;
  onClose: () => void;
  onRecorded: (
    result: RecordBranchAdjustmentResult,
    itemName: string,
    mode: BranchAdjustmentMode,
  ) => Promise<void> | void;
}

const OUTFLOW_REASON_PRESETS = ["Venta", "Consumo", "Merma"] as const;
const COUNT_REASON_PRESETS = [
  "Conteo físico",
  "Ajuste de vitrina",
  "Inventario inicial",
] as const;

export function BranchMovementModal({
  branchId,
  actorUid,
  stockItem,
  initialMode,
  masterItems,
  loadingMasterItems,
  existingStockIds,
  onClose,
  onRecorded,
}: BranchMovementModalProps) {
  const isInitialCountFlow = stockItem === null;

  const [selectedMasterItem, setSelectedMasterItem] =
    useState<InventoryItem | null>(null);
  const [masterSearch, setMasterSearch] = useState("");

  const [mode, setMode] = useState<BranchAdjustmentMode>(
    isInitialCountFlow ? "COUNT_ADJUST" : initialMode,
  );
  const activeUnitType =
    stockItem?.unitType ?? selectedMasterItem?.unitType ?? "UNIT";
  const activeCurrentQty = stockItem?.quantity ?? 0;
  const activeItemId = stockItem?.itemId ?? selectedMasterItem?.id ?? "";
  const activeItemRef = stockItem?.ref ?? selectedMasterItem?.ref ?? "";
  const activeItemName =
    stockItem?.name ??
    (selectedMasterItem ? getInventoryDisplayName(selectedMasterItem) : "");

  const [inputUnit, setInputUnit] = useState<InputUnit>(
    activeUnitType === "GRAM" ? "g" : "Und",
  );
  const [inputQtyStr, setInputQtyStr] = useState<string>(() => {
    if (isInitialCountFlow) return "";
    if (initialMode === "COUNT_ADJUST") {
      return String(stockItem.quantity);
    }
    return "";
  });
  const [reason, setReason] = useState<string>(
    isInitialCountFlow
      ? "Inventario inicial"
      : initialMode === "OUTFLOW"
        ? "Venta"
        : "Conteo físico",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const masterCandidates = useMemo(
    () =>
      isInitialCountFlow
        ? searchOperationalItemsForInitialCount(
            masterItems,
            existingStockIds,
            masterSearch,
            8,
          )
        : [],
    [existingStockIds, isInitialCountFlow, masterItems, masterSearch],
  );

  const preview = useMemo(() => {
    if (!activeItemId) return null;
    return evaluateBranchAdjustmentPreview({
      mode,
      currentQty: activeCurrentQty,
      inputQtyStr,
      inputUnit,
      unitType: activeUnitType,
    });
  }, [activeCurrentQty, activeItemId, activeUnitType, inputQtyStr, inputUnit, mode]);

  function handleSelectMasterItem(item: InventoryItem) {
    setSelectedMasterItem(item);
    setInputUnit(item.unitType === "GRAM" ? "g" : "Und");
    setInputQtyStr("");
    setError(null);
  }

  function handleModeChange(nextMode: BranchAdjustmentMode) {
    if (isInitialCountFlow || mode === nextMode) return;
    setMode(nextMode);
    setError(null);
    if (nextMode === "OUTFLOW") {
      setInputQtyStr("");
      if (
        (COUNT_REASON_PRESETS as readonly string[]).includes(reason.trim()) ||
        reason.trim().length === 0
      ) {
        setReason("Venta");
      }
    } else {
      setInputUnit(activeUnitType === "GRAM" ? "g" : "Und");
      setInputQtyStr(String(activeCurrentQty));
      if (
        (OUTFLOW_REASON_PRESETS as readonly string[]).includes(reason.trim()) ||
        reason.trim().length === 0
      ) {
        setReason("Conteo físico");
      }
    }
  }

  function handleUnitSwitch(nextUnit: "g" | "kg") {
    if (activeUnitType !== "GRAM" || inputUnit === nextUnit) return;
    setInputQtyStr((prev) => convertPdvInputUnitValue(prev, inputUnit, nextUnit));
    setInputUnit(nextUnit);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeItemId) {
      setError("Selecciona un producto para registrar el conteo.");
      return;
    }
    if (!preview?.isValid) {
      setError(preview?.error ?? "Revisa la cantidad ingresada.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Indica un motivo de al menos 3 caracteres.");
      return;
    }

    const numericQty = Number(inputQtyStr.trim().replace(",", "."));
    setSubmitting(true);
    setError(null);
    try {
      const result = await recordBranchOutflowOrCount(
        {
          branchId,
          itemId: activeItemId,
          mode,
          quantity: numericQty,
          inputUnit,
          unitType: activeUnitType,
          reason: reason.trim(),
        },
        actorUid,
      );
      await onRecorded(result, activeItemName || activeItemRef, mode);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible registrar el movimiento.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const reasonPresets =
    mode === "OUTFLOW" ? OUTFLOW_REASON_PRESETS : COUNT_REASON_PRESETS;
  const canSubmit =
    !submitting &&
    activeItemId.length > 0 &&
    Boolean(preview?.isValid) &&
    reason.trim().length >= 3;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-movement-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-xl border border-border-subtle bg-surface shadow-xl sm:rounded-lg">
        {/* Encabezado */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2
            id="branch-movement-title"
            className="font-display text-lg font-semibold text-text-primary"
          >
            {isInitialCountFlow
              ? "Conteo inicial"
              : mode === "OUTFLOW"
                ? "Registrar salida"
                : "Conteo físico"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto p-5"
        >
          {/* Conmutador Salida vs Conteo (solo para productos ya existentes en PDV) */}
          {!isInitialCountFlow && (
            <div
              role="tablist"
              aria-label="Tipo de movimiento"
              className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "OUTFLOW"}
                disabled={submitting || activeCurrentQty <= 0}
                onClick={() => handleModeChange("OUTFLOW")}
                className={`min-h-11 rounded-md px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  mode === "OUTFLOW"
                    ? "bg-surface text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Salida rápida
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "COUNT_ADJUST"}
                disabled={submitting}
                onClick={() => handleModeChange("COUNT_ADJUST")}
                className={`min-h-11 rounded-md px-3 text-sm font-medium transition-colors ${
                  mode === "COUNT_ADJUST"
                    ? "bg-surface text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Conteo físico
              </button>
            </div>
          )}

          {/* Selección de producto en flujo de Conteo inicial */}
          {isInitialCountFlow && !selectedMasterItem && (
            <div className="space-y-3">
              <label
                htmlFor="pdv-master-search"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Producto
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  id="pdv-master-search"
                  type="text"
                  value={masterSearch}
                  onChange={(event) => setMasterSearch(event.target.value)}
                  placeholder="Buscar por REF o nombre..."
                  className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
                />
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border border-border-subtle">
                {loadingMasterItems ? (
                  <div className="space-y-2 p-3">
                    <div className="h-10 animate-pulse rounded bg-surface-muted" />
                    <div className="h-10 animate-pulse rounded bg-surface-muted" />
                  </div>
                ) : masterCandidates.length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-text-secondary">
                    Sin productos disponibles para agregar.
                  </p>
                ) : (
                  <ul className="divide-y divide-border-subtle">
                    {masterCandidates.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectMasterItem(item)}
                          className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-surface-muted"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-text-primary">
                              {getInventoryDisplayName(item)}
                            </p>
                            <p className="text-xs tabular-nums text-text-secondary">
                              {item.ref}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs text-text-secondary">
                            {item.unitType === "GRAM" ? "g / kg" : "Und"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Resumen de producto activo */}
          {activeItemId && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-text-primary">
                    {activeItemName}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                    {activeItemRef} · Actual:{" "}
                    {formatStorageQuantity(activeCurrentQty, activeUnitType)}
                  </p>
                </div>
                {isInitialCountFlow && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMasterItem(null);
                      setInputQtyStr("");
                    }}
                    className="min-h-9 shrink-0 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                  >
                    Cambiar
                  </button>
                )}
              </div>

              {/* Cantidad y unidad */}
              <div>
                <label
                  htmlFor="pdv-movement-qty"
                  className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
                >
                  {mode === "OUTFLOW"
                    ? "Cantidad a descontar"
                    : "Existencia real contada"}
                </label>

                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="pdv-movement-qty"
                    type="text"
                    inputMode="decimal"
                    value={inputQtyStr}
                    onChange={(event) => {
                      setInputQtyStr(event.target.value);
                      setError(null);
                    }}
                    disabled={submitting}
                    placeholder={
                      mode === "OUTFLOW"
                        ? activeUnitType === "GRAM"
                          ? "Ej. 100"
                          : "Ej. 3"
                        : "0"
                    }
                    className="h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-right text-base font-medium tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
                  />

                  {activeUnitType === "GRAM" ? (
                    <div
                      role="group"
                      aria-label="Unidad de captura"
                      className="inline-flex rounded-lg bg-surface-muted p-1"
                    >
                      {(["g", "kg"] as const).map((unit) => (
                        <button
                          key={unit}
                          type="button"
                          onClick={() => handleUnitSwitch(unit)}
                          disabled={submitting}
                          className={`h-9 min-w-11 rounded-md px-3 text-sm font-medium transition-colors ${
                            inputUnit === unit
                              ? "bg-surface text-text-primary shadow-xs"
                              : "text-text-secondary hover:text-text-primary"
                          }`}
                        >
                          {unit}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="inline-flex h-11 items-center rounded-lg border border-border-subtle bg-canvas px-3.5 text-sm font-medium text-text-secondary">
                      Und
                    </span>
                  )}
                </div>

                {/* Vista previa en vivo del stock resultante */}
                {inputQtyStr.trim().length > 0 && preview && (
                  <div className="mt-2 text-xs">
                    {preview.isValid &&
                    preview.resultingQty !== null &&
                    preview.deltaQty !== null ? (
                      <p className="tabular-nums text-text-secondary">
                        Stock resultante:{" "}
                        <span className="font-semibold text-text-primary">
                          {formatStorageQuantity(
                            preview.resultingQty,
                            activeUnitType,
                          )}
                        </span>{" "}
                        (
                        {formatBranchMovementDelta(
                          preview.deltaQty,
                          activeUnitType,
                        )}
                        )
                      </p>
                    ) : preview.error ? (
                      <p className="text-rose-700">{preview.error}</p>
                    ) : null}
                  </div>
                )}
              </div>

              {/* Motivo con atajos rápidos táctiles */}
              <div>
                <label
                  htmlFor="pdv-movement-reason"
                  className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
                >
                  Motivo
                </label>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {reasonPresets.map((preset) => {
                    const selected = reason.trim() === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setReason(preset);
                          setError(null);
                        }}
                        disabled={submitting}
                        className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors ${
                          selected
                            ? "border-brand-primary bg-brand-primary text-white"
                            : "border-border-subtle bg-surface text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <input
                  id="pdv-movement-reason"
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  placeholder="Describe brevemente el motivo..."
                  className="mt-2.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary"
                />
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? "Guardando..."
                  : mode === "OUTFLOW"
                    ? "Registrar salida"
                    : "Guardar conteo"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
