"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Check, Plus, Search, Trash2, X } from "lucide-react";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import { convertPdvInputUnitValue } from "@/lib/pdv/pdv-helpers";
import { evaluateReturnLineQty } from "@/lib/returns/return-domain";
import { listBranchStock } from "@/services/invoices.service";
import { recordDirectBranchReturn } from "@/services/returns.service";
import type { Branch } from "@/types/branch";
import type { InputUnit } from "@/types/inventory";
import type { BranchStockItem } from "@/types/invoice";
import type { BranchReturn } from "@/types/return";

interface AdminDirectReturnModalProps {
  branches: Branch[];
  actorUid: string;
  onClose: () => void;
  onRecorded: (recorded: BranchReturn) => Promise<void> | void;
}

interface DraftReturnLine {
  item: BranchStockItem;
  inputQtyStr: string;
  inputUnit: InputUnit;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function AdminDirectReturnModal({
  branches,
  actorUid,
  onClose,
  onRecorded,
}: AdminDirectReturnModalProps) {
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.active),
    [branches],
  );

  const [branchId, setBranchId] = useState<string>(
    activeBranches[0]?.id ?? "",
  );
  const [branchStock, setBranchStock] = useState<BranchStockItem[]>([]);
  const [loadingStock, setLoadingStock] = useState(Boolean(activeBranches[0]));
  const [stockLoadError, setStockLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<DraftReturnLine[]>([]);
  const [reason, setReason] = useState("Devolución a Bodega");
  const [receivedNotes, setReceivedNotes] = useState("");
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

  useEffect(() => {
    if (!branchId) {
      return;
    }

    let cancelled = false;
    listBranchStock(branchId)
      .then((loaded) => {
        if (cancelled) return;
        setBranchStock(loaded);
        setStockLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setBranchStock([]);
        setStockLoadError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar el stock de la sucursal.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingStock(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [branchId]);

  function handleBranchChange(nextBranchId: string) {
    setBranchId(nextBranchId);
    setBranchStock([]);
    setLines([]);
    setSearch("");
    setError(null);
    setStockLoadError(null);
    setLoadingStock(Boolean(nextBranchId));
  }

  const selectedIds = useMemo(
    () => new Set(lines.map((line) => line.item.itemId)),
    [lines],
  );

  const availableCandidates = useMemo(() => {
    const query = normalizeText(search);
    return branchStock
      .filter((item) => item.quantity > 0 && !selectedIds.has(item.itemId))
      .filter((item) => {
        if (query.length === 0) return true;
        return normalizeText(`${item.ref} ${item.name}`).includes(query);
      })
      .slice(0, 8);
  }, [branchStock, search, selectedIds]);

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
  const canSubmit =
    !submitting &&
    branchId.length > 0 &&
    allLinesValid &&
    reason.trim().length >= 3;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branchId) {
      setError("Selecciona el Punto de Venta origen.");
      return;
    }
    if (lines.length === 0) {
      setError("Agrega al menos un producto a devolver.");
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
      const recorded = await recordDirectBranchReturn(
        {
          branchId,
          reason: reason.trim(),
          receivedNotes: receivedNotes.trim() || null,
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
      await onRecorded(recorded);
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
      aria-labelledby="admin-return-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-xl border border-border-subtle bg-surface shadow-xl sm:rounded-lg">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2
            id="admin-return-modal-title"
            className="font-display text-lg font-semibold text-text-primary"
          >
            Nueva devolución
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
          {/* Punto de Venta origen */}
          <div>
            <label
              htmlFor="admin-return-branch"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Punto de Venta origen
            </label>
            <select
              id="admin-return-branch"
              value={branchId}
              onChange={(event) => handleBranchChange(event.target.value)}
              disabled={submitting || activeBranches.length === 0}
              className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
            >
              {activeBranches.length === 0 ? (
                <option value="">Sin Puntos de Venta activos</option>
              ) : (
                activeBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Buscador de stock del PDV */}
          {branchId && (
            <div className="space-y-2.5">
              <label
                htmlFor="admin-return-search"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Productos en el PDV
              </label>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  id="admin-return-search"
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  disabled={submitting || loadingStock}
                  placeholder="Buscar por REF o nombre..."
                  className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
                />
              </div>

              {loadingStock ? (
                <div className="space-y-2 rounded-lg border border-border-subtle p-3">
                  <div className="h-10 animate-pulse rounded bg-surface-muted" />
                  <div className="h-10 animate-pulse rounded bg-surface-muted" />
                </div>
              ) : stockLoadError ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                  {stockLoadError}
                </p>
              ) : availableCandidates.length > 0 ? (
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
                              {item.ref} · En PDV:{" "}
                              {formatStorageQuantity(
                                item.quantity,
                                item.unitType,
                              )}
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
                  {branchStock.some((item) => item.quantity > 0)
                    ? "No hay más productos disponibles que coincidan."
                    : "Este Punto de Venta no tiene stock disponible."}
                </p>
              )}
            </div>
          )}

          {/* Líneas seleccionadas */}
          {evaluatedLines.length > 0 && (
            <div className="space-y-2.5">
              <span className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
                Mercancía a ingresar a Bodega ({evaluatedLines.length})
              </span>

              <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {evaluatedLines.map(({ line, evalResult }) => (
                  <div key={line.item.itemId} className="space-y-2.5 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">
                          {line.item.name}
                        </p>
                        <p className="text-xs tabular-nums text-text-secondary">
                          {line.item.ref} · Disponible PDV:{" "}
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

                    {line.inputQtyStr.trim().length > 0 &&
                      !evalResult.isValid &&
                      evalResult.error && (
                        <p className="text-xs text-rose-700">
                          {evalResult.error}
                        </p>
                      )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Motivo y observaciones */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="admin-return-reason"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Motivo
              </label>
              <input
                id="admin-return-reason"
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
                className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
              />
            </div>

            <div>
              <label
                htmlFor="admin-return-notes"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Observaciones Bodega (opcional)
              </label>
              <input
                id="admin-return-notes"
                type="text"
                maxLength={400}
                value={receivedNotes}
                onChange={(event) => setReceivedNotes(event.target.value)}
                disabled={submitting}
                placeholder="Ej. Recibido completo"
                className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
              />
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
              <span>
                {submitting ? "Registrando..." : "Confirmar ingreso"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
