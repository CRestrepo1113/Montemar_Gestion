"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, History, Loader2, X } from "lucide-react";
import { getInventoryDisplayName } from "@/lib/inventory/inventory-helpers";
import {
  formatStorageQuantity,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import {
  listBodegaMovements,
  recordBodegaEntry,
} from "@/services/inventory.service";
import type { BodegaMovement, InputUnit, InventoryItem } from "@/types/inventory";

interface BodegaEntryModalProps {
  item: InventoryItem;
  actorUid: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const MOVEMENT_TYPE_LABELS: Record<BodegaMovement["type"], string> = {
  ENTRY: "Entrada",
  DISPATCH: "Despacho",
  ANULACION_IN: "Anulación",
  RETURN_IN: "Devolución",
  ADJUST: "Ajuste",
};

export function BodegaEntryModal({
  item,
  actorUid,
  onClose,
  onSaved,
}: BodegaEntryModalProps) {
  const isGram = item.unitType === "GRAM";
  const [inputUnit, setInputUnit] = useState<InputUnit>(isGram ? "kg" : "Und");
  const [quantityInput, setQuantityInput] = useState("");
  const [reason, setReason] = useState("Reposición de Bodega");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [movements, setMovements] = useState<BodegaMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(true);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  useEffect(() => {
    let cancelled = false;
    listBodegaMovements(item.id, 5)
      .then((rows) => {
        if (!cancelled) {
          setMovements(rows);
        }
      })
      .catch(() => {
        // Historial reciente es informativo; no bloquea el registro de entrada.
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMovements(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [item.id]);

  const previewDelta = useMemo(() => {
    const trimmed = quantityInput.trim().replace(",", ".");
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    try {
      return toStorageQuantity(num, inputUnit, item.unitType);
    } catch {
      return null;
    }
  }, [inputUnit, item.unitType, quantityInput]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedNum = Number(quantityInput.trim().replace(",", "."));
    if (
      quantityInput.trim().length === 0 ||
      !Number.isFinite(parsedNum) ||
      parsedNum <= 0
    ) {
      setError("La cantidad de entrada debe ser mayor a 0.");
      return;
    }

    setSaving(true);
    try {
      await recordBodegaEntry(
        {
          itemId: item.id,
          quantity: parsedNum,
          inputUnit,
          unitType: item.unitType,
          reason,
        },
        actorUid,
      );
      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible registrar la entrada.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bodega-entry-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="bodega-entry-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Entrada a Bodega
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Resumen compacto del producto */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-text-primary">
              {getInventoryDisplayName(item)}
            </div>
            <div className="tabular-nums text-xs text-text-secondary">
              REF {item.ref}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[11px] uppercase tracking-[0.1em] text-text-secondary">
              Stock actual
            </div>
            <div className="tabular-nums text-sm font-semibold text-text-primary">
              {formatStorageQuantity(item.stockBodega, item.unitType)}
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="entry-quantity"
              className="block text-sm font-medium text-text-primary"
            >
              Cantidad a ingresar
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="entry-quantity"
                type="number"
                min="0"
                step={inputUnit === "kg" ? "0.001" : "1"}
                required
                disabled={saving}
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                placeholder={inputUnit === "kg" ? "2.5" : isGram ? "500" : "50"}
                className="tabular-nums min-h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
              {isGram ? (
                <div
                  role="group"
                  aria-label="Unidad de entrada"
                  className="inline-flex rounded-lg bg-surface-muted p-1"
                >
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setInputUnit("g")}
                    className={`min-h-9 rounded-md px-3.5 text-xs font-medium transition-colors ${
                      inputUnit === "g"
                        ? "bg-surface text-text-primary shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    g
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setInputUnit("kg")}
                    className={`min-h-9 rounded-md px-3.5 text-xs font-medium transition-colors ${
                      inputUnit === "kg"
                        ? "bg-surface text-text-primary shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    kg
                  </button>
                </div>
              ) : (
                <span className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-muted px-3.5 text-xs font-medium text-text-secondary">
                  Und
                </span>
              )}
            </div>

            {previewDelta !== null && (
              <div className="tabular-nums mt-2 flex items-center justify-between rounded-md bg-brand-accent-soft px-3 py-1.5 text-xs text-brand-accent-text">
                <span>
                  +{previewDelta.toLocaleString("es-CO")}{" "}
                  {isGram ? "g" : "Und"}
                </span>
                <span>
                  Resultante:{" "}
                  {formatStorageQuantity(
                    item.stockBodega + previewDelta,
                    item.unitType,
                  )}
                </span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="entry-reason"
              className="block text-sm font-medium text-text-primary"
            >
              Motivo
            </label>
            <input
              id="entry-reason"
              type="text"
              required
              disabled={saving}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Compra proveedor Iber"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Registrar entrada
            </button>
          </div>
        </form>

        {/* Últimos movimientos */}
        <div className="mt-6 border-t border-border-subtle pt-4">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Movimientos recientes</span>
          </div>

          {loadingMovements ? (
            <div className="mt-2.5 space-y-2">
              <div className="h-8 animate-pulse rounded-md bg-surface-muted" />
              <div className="h-8 animate-pulse rounded-md bg-surface-muted" />
            </div>
          ) : movements.length === 0 ? (
            <p className="mt-2 text-xs text-text-secondary">
              Sin movimientos registrados aún.
            </p>
          ) : (
            <ul className="mt-2.5 divide-y divide-border-subtle text-xs">
              {movements.map((mov) => (
                <li
                  key={mov.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-text-primary">
                      {MOVEMENT_TYPE_LABELS[mov.type]}
                    </span>
                    {mov.reason && (
                      <span className="ml-2 truncate text-text-secondary">
                        {mov.reason}
                      </span>
                    )}
                  </div>
                  <span
                    className={`tabular-nums shrink-0 font-medium ${
                      mov.deltaQty >= 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {mov.deltaQty >= 0 ? "+" : ""}
                    {formatStorageQuantity(Math.abs(mov.deltaQty), mov.unitType)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
