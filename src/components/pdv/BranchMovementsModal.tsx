"use client";

import { History, X } from "lucide-react";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import { formatBranchMovementDelta } from "@/lib/pdv/pdv-helpers";
import {
  BRANCH_MOVEMENT_TYPE_LABELS,
  type BranchMovement,
} from "@/types/invoice";

interface BranchMovementsModalProps {
  movements: BranchMovement[];
  onClose: () => void;
}

export function BranchMovementsModal({
  movements,
  onClose,
}: BranchMovementsModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdv-movements-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-xl border border-border-subtle bg-surface shadow-xl sm:rounded-lg">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2
            id="pdv-movements-title"
            className="font-display text-lg font-semibold text-text-primary"
          >
            Historial de movimientos
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar historial"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {movements.length === 0 ? (
            <div className="py-10 text-center">
              <History
                className="mx-auto h-7 w-7 text-text-secondary/60"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-text-primary">
                Sin movimientos registrados
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {movements.map((mov) => {
                const isPositive = mov.deltaQty > 0;
                const isNegative = mov.deltaQty < 0;
                return (
                  <li
                    key={mov.id}
                    className="flex items-start justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium tabular-nums text-text-primary">
                          {mov.ref}
                        </span>
                        <span className="rounded-full border border-border-subtle bg-canvas px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                          {BRANCH_MOVEMENT_TYPE_LABELS[mov.type]}
                        </span>
                      </div>
                      {mov.reason && (
                        <p className="mt-1 text-xs text-text-secondary">
                          {mov.reason}
                        </p>
                      )}
                      <p className="mt-0.5 text-[11px] tabular-nums text-text-secondary/80">
                        {formatInvoiceDate(mov.createdAt, true)}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 font-semibold tabular-nums ${
                        isPositive
                          ? "text-emerald-700"
                          : isNegative
                            ? "text-rose-700"
                            : "text-text-secondary"
                      }`}
                    >
                      {formatBranchMovementDelta(mov.deltaQty, mov.unitType)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex justify-end border-t border-border-subtle px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg bg-brand-primary px-5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
