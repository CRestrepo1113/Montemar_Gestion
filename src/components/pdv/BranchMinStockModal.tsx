"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Check, X } from "lucide-react";
import { StockAlertBadge } from "@/components/inventory/StockAlertBadge";
import {
  classifyStockAlert,
  convertMinStockInputUnit,
  evaluateMinStockInput,
  getPreferredMinStockDisplay,
} from "@/lib/inventory/stock-alerts";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import {
  updateBranchMinStock,
  type UpdateBranchMinStockResult,
} from "@/services/invoices.service";
import type { InputUnit } from "@/types/inventory";
import type { BranchStockItem } from "@/types/invoice";

interface BranchMinStockModalProps {
  branchId: string;
  stockItem: BranchStockItem;
  onClose: () => void;
  onUpdated: (
    result: UpdateBranchMinStockResult,
    itemName: string,
  ) => Promise<void> | void;
}

export function BranchMinStockModal({
  branchId,
  stockItem,
  onClose,
  onUpdated,
}: BranchMinStockModalProps) {
  const initialDisplay = getPreferredMinStockDisplay(
    stockItem.minStock,
    stockItem.unitType,
  );

  const [inputUnit, setInputUnit] = useState<InputUnit>(
    initialDisplay.inputUnit,
  );
  const [inputQtyStr, setInputQtyStr] = useState<string>(
    initialDisplay.inputValue,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const evaluation = useMemo(
    () =>
      evaluateMinStockInput({
        rawValue: inputQtyStr,
        inputUnit,
        unitType: stockItem.unitType,
        allowEmptyAsZero: true,
      }),
    [inputQtyStr, inputUnit, stockItem.unitType],
  );

  const previewAlertStatus = useMemo(() => {
    if (!evaluation.isValid || evaluation.storageQty === null) {
      return null;
    }
    return classifyStockAlert(stockItem.quantity, evaluation.storageQty);
  }, [evaluation.isValid, evaluation.storageQty, stockItem.quantity]);

  function handleUnitSwitch(nextUnit: "g" | "kg") {
    if (stockItem.unitType !== "GRAM" || inputUnit === nextUnit) return;
    setInputQtyStr((prev) =>
      convertMinStockInputUnit(prev, inputUnit, nextUnit),
    );
    setInputUnit(nextUnit);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!evaluation.isValid || evaluation.storageQty === null) {
      setError(evaluation.error ?? "Ingresa un umbral mínimo válido.");
      return;
    }

    const numericValue =
      inputQtyStr.trim().length === 0
        ? 0
        : Number(inputQtyStr.trim().replace(",", "."));

    setSubmitting(true);
    setError(null);
    try {
      const result = await updateBranchMinStock({
        branchId,
        itemId: stockItem.itemId,
        minStock: numericValue,
        inputUnit,
        unitType: stockItem.unitType,
      });
      await onUpdated(result, stockItem.name || stockItem.ref);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el stock mínimo.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = !submitting && evaluation.isValid;
  const hasNonZeroInput =
    evaluation.isValid &&
    evaluation.storageQty !== null &&
    evaluation.storageQty > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-min-stock-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-t-xl border border-border-subtle bg-surface shadow-xl sm:rounded-lg">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2
            id="branch-min-stock-title"
            className="font-display text-lg font-semibold text-text-primary"
          >
            Stock mínimo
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

        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-5">
          {/* Resumen operativo neutro (CERO datos financieros — RN-01) */}
          <div className="rounded-lg border border-border-subtle bg-canvas px-4 py-3">
            <p className="truncate font-medium text-text-primary">
              {stockItem.name}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
              {stockItem.ref} · Actual:{" "}
              {formatStorageQuantity(stockItem.quantity, stockItem.unitType)}
            </p>
          </div>

          {/* Captura de umbral con g/kg para esencias o Und para resto */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="pdv-min-stock-input"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Umbral de alerta
              </label>

              {hasNonZeroInput && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setInputQtyStr("0");
                    setError(null);
                  }}
                  className="text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
                >
                  Desactivar (0)
                </button>
              )}
            </div>

            <div className="mt-2 flex items-center gap-2">
              <input
                id="pdv-min-stock-input"
                type="text"
                inputMode="decimal"
                value={inputQtyStr}
                onChange={(event) => {
                  setInputQtyStr(event.target.value);
                  setError(null);
                }}
                disabled={submitting}
                placeholder="0"
                className="h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-right text-base font-medium tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
              />

              {stockItem.unitType === "GRAM" ? (
                <div
                  role="group"
                  aria-label="Unidad de umbral"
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

            {/* Vista previa en vivo del estado con este umbral */}
            <div className="mt-2.5 min-h-6 text-xs">
              {evaluation.isValid &&
              evaluation.storageQty !== null &&
              previewAlertStatus ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
                  <span className="tabular-nums">
                    {evaluation.storageQty === 0
                      ? "Alerta de stock bajo desactivada"
                      : `Alerta al llegar a ${formatStorageQuantity(
                          evaluation.storageQty,
                          stockItem.unitType,
                        )}`}
                  </span>
                  <StockAlertBadge status={previewAlertStatus} showNormal />
                </div>
              ) : evaluation.error ? (
                <p className="text-rose-700">{evaluation.error}</p>
              ) : null}
            </div>
          </div>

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
              <span>{submitting ? "Guardando..." : "Guardar mínimo"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
