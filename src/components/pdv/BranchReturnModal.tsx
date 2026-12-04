"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Check, Plus, Search, Trash2, X } from "lucide-react";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import { convertPdvInputUnitValue } from "@/lib/pdv/pdv-helpers";
import {
  evaluateReturnLineQty,
  formatReturnCode,
} from "@/lib/returns/return-domain";
import { createBranchReturn } from "@/services/returns.service";
import type { InputUnit } from "@/types/inventory";
import type { BranchStockItem } from "@/types/invoice";
import type { BranchReturn } from "@/types/return";

interface BranchReturnModalProps {
  branchId: string;
  actorUid: string;
  stockItems: BranchStockItem[];
  onClose: () => void;
  onCreated: (created: BranchReturn) => Promise<void> | void;
}

interface DraftReturnLine {
  item: BranchStockItem;
  inputQtyStr: string;
  inputUnit: InputUnit;
}

const RETURN_REASON_PRESETS = [
  "Excedente de tienda",
  "Rotación de inventario",
  "Envase defectuoso",
] as const;

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function BranchReturnModal({
  branchId,
  actorUid,
  stockItems,
  onClose,
  onCreated,
}: BranchReturnModalProps) {
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<DraftReturnLine[]>([]);
  const [reason, setReason] = useState<string>("Excedente de tienda");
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

  const selectedIds = useMemo(
    () => new Set(lines.map((line) => line.item.itemId)),
    [lines],
  );

  const availableCandidates = useMemo(() => {
    const query = normalizeText(search);
    return stockItems
      .filter((item) => item.quantity > 0 && !selectedIds.has(item.itemId))
      .filter((item) => {
        if (query.length === 0) return true;
        return normalizeText(`${item.ref} ${item.name}`).includes(query);
      })
      .slice(0, 8);
  }, [search, selectedIds, stockItems]);

  const evaluatedLines = useMemo(
    () =>
      lines.map((line) => ({
        line,
        evalResult: evaluateReturnLineQty({
          availableQty: line.item.quantity,
          inputQtyStr: line.inputQtyStr,
          inputUnit: line.inputUnit,
          unitType: line.item.unitType,
        }),
      })),
    [lines],
  );

  function addItem(item: BranchStockItem) {
    setLines((prev) => [
      ...prev,
      {
        item,
        inputQtyStr: "",
        inputUnit: item.unitType === "GRAM" ? "g" : "Und",
      },
    ]);
    setSearch("");
    setError(null);
  }

  function removeLine(itemId: string) {
    setLines((prev) => prev.filter((line) => line.item.itemId !== itemId));
    setError(null);
  }

  function updateLineQty(itemId: string, nextValue: string) {
    setLines((prev) =>
      prev.map((line) =>
        line.item.itemId === itemId
          ? { ...line, inputQtyStr: nextValue }
          : line,
      ),
    );
    setError(null);
  }

  function switchLineUnit(itemId: string, nextUnit: "g" | "kg") {
    setLines((prev) =>
      prev.map((line) => {
        if (
          line.item.itemId !== itemId ||
          line.item.unitType !== "GRAM" ||
          line.inputUnit === nextUnit
        ) {
          return line;
        }
        return {
          ...line,
          inputQtyStr: convertPdvInputUnitValue(
            line.inputQtyStr,
            line.inputUnit,
            nextUnit,
          ),
          inputUnit: nextUnit,
        };
      }),
    );
    setError(null);
  }

  const allLinesValid =
    evaluatedLines.length > 0 &&
    evaluatedLines.every((entry) => entry.evalResult.isValid);
  const canSubmit = !submitting && allLinesValid && reason.trim().length >= 3;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lines.length === 0) {
      setError("Agrega al menos un producto para devolver a Bodega.");
      return;
    }

    const invalid = evaluatedLines.find((entry) => !entry.evalResult.isValid);
    if (invalid) {
      setError(
        `${invalid.line.item.ref}: ${invalid.evalResult.error ?? "Cantidad inválida."}`,
      );
      return;
    }

    if (reason.trim().length < 3) {
      setError("Indica un motivo de al menos 3 caracteres.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await createBranchReturn(
        {
          branchId,
          reason: reason.trim(),
          items: lines.map((line) => ({
            itemId: line.item.itemId,
            ref: line.item.ref,
            name: line.item.name,
            category: line.item.category,
            inputQty: Number(line.inputQtyStr.trim().replace(",", ".")),
            inputUnit: line.inputUnit,
            unitType: line.item.unitType,
          })),
        },
        actorUid,
      );
      await onCreated(created);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible registrar la devolución.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdv-return-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-xl border border-border-subtle bg-surface shadow-xl sm:rounded-lg">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2
            id="pdv-return-modal-title"
            className="font-display text-lg font-semibold text-text-primary"
          >
            Devolver a Bodega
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
          noValidate
          className="flex-1 space-y-5 overflow-y-auto p-5"
        >
          {/* Buscador de productos con stock disponible en el PDV (CERO dinero — RN-01) */}
          <div className="space-y-2.5">
            <label
              htmlFor="pdv-return-search"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Agregar producto en stock
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <input
                id="pdv-return-search"
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={submitting}
                placeholder="Buscar por REF o nombre..."
                className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
              />
            </div>

            {availableCandidates.length > 0 ? (
              <div className="max-h-44 overflow-y-auto rounded-lg border border-border-subtle">
                <ul className="divide-y divide-border-subtle">
                  {availableCandidates.map((item) => (
                    <li key={item.itemId}>
                      <button
                        type="button"
                        onClick={() => addItem(item)}
                        disabled={submitting}
                        className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-surface-muted"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-text-primary">
                            {item.name}
                          </p>
                          <p className="text-xs tabular-nums text-text-secondary">
                            {item.ref} · Disponible:{" "}
                            {formatStorageQuantity(item.quantity, item.unitType)}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-text-primary">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Agregar
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-lg border border-border-subtle bg-canvas px-4 py-3 text-center text-xs text-text-secondary">
                {stockItems.some((item) => item.quantity > 0)
                  ? "No hay más productos disponibles que coincidan."
                  : "No hay existencias disponibles para devolver."}
              </p>
            )}
          </div>

          {/* Líneas seleccionadas */}
          {evaluatedLines.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                  Productos a devolver ({evaluatedLines.length})
                </span>
              </div>

              <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {evaluatedLines.map(({ line, evalResult }) => (
                  <div key={line.item.itemId} className="space-y-2.5 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">
                          {line.item.name}
                        </p>
                        <p className="text-xs tabular-nums text-text-secondary">
                          {line.item.ref} · Disponible:{" "}
                          {formatStorageQuantity(
                            line.item.quantity,
                            line.item.unitType,
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLine(line.item.itemId)}
                        disabled={submitting}
                        aria-label={`Quitar ${line.item.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Cantidad a devolver de ${line.item.name}`}
                        value={line.inputQtyStr}
                        onChange={(event) =>
                          updateLineQty(line.item.itemId, event.target.value)
                        }
                        disabled={submitting}
                        placeholder={
                          line.item.unitType === "GRAM" ? "Ej. 250" : "Ej. 5"
                        }
                        className="h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3 text-right text-sm font-medium tabular-nums text-text-primary outline-none focus:border-brand-primary"
                      />

                      {line.item.unitType === "GRAM" ? (
                        <div
                          role="group"
                          aria-label={`Unidad de ${line.item.name}`}
                          className="inline-flex rounded-lg bg-surface-muted p-1"
                        >
                          {(["g", "kg"] as const).map((unit) => (
                            <button
                              key={unit}
                              type="button"
                              onClick={() =>
                                switchLineUnit(line.item.itemId, unit)
                              }
                              disabled={submitting}
                              className={`h-9 min-w-10 rounded-md px-2.5 text-xs font-medium transition-colors ${
                                line.inputUnit === unit
                                  ? "bg-surface text-text-primary shadow-xs"
                                  : "text-text-secondary hover:text-text-primary"
                              }`}
                            >
                              {unit}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex h-11 items-center rounded-lg border border-border-subtle bg-canvas px-3 text-xs font-medium text-text-secondary">
                          Und
                        </span>
                      )}
                    </div>

                    {line.inputQtyStr.trim().length > 0 && (
                      <div className="text-xs">
                        {evalResult.isValid &&
                        evalResult.remainingQty !== null ? (
                          <p className="tabular-nums text-text-secondary">
                            Queda en tienda:{" "}
                            <span className="font-semibold text-text-primary">
                              {formatStorageQuantity(
                                evalResult.remainingQty,
                                line.item.unitType,
                              )}
                            </span>
                          </p>
                        ) : evalResult.error ? (
                          <p className="text-rose-700">{evalResult.error}</p>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Motivo */}
          <div>
            <label
              htmlFor="pdv-return-reason"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Motivo de devolución
            </label>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {RETURN_REASON_PRESETS.map((preset) => {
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
              id="pdv-return-reason"
              type="text"
              required
              minLength={3}
              maxLength={400}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              disabled={submitting}
              placeholder="Motivo breve de la devolución..."
              className="mt-2.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
            />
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
              <span>
                {submitting ? "Enviando..." : "Enviar devolución"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export { formatReturnCode };
