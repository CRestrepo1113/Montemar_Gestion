"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { formatInvoiceItemQuantity } from "@/lib/invoices/invoice-domain";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import {
  countReturnsByStatus,
  filterBranchReturns,
  formatReturnCode,
  type BranchReturnStatusFilter,
} from "@/lib/returns/return-domain";
import {
  cancelBranchReturn,
  confirmBranchReturnReceipt,
  type CancelBranchReturnResult,
  type ConfirmBranchReturnReceiptResult,
} from "@/services/returns.service";
import type { Branch } from "@/types/branch";
import type { BranchReturn } from "@/types/return";

interface AdminReturnsPanelProps {
  returns: BranchReturn[];
  branches: Branch[];
  actorUid: string;
  onOpenNewReturn: () => void;
  onReturnConfirmed: (
    result: ConfirmBranchReturnReceiptResult,
  ) => Promise<void> | void;
  onReturnCancelled: (
    result: CancelBranchReturnResult,
  ) => Promise<void> | void;
}

const RETURN_STATUS_SEGMENTS: ReadonlyArray<{
  key: BranchReturnStatusFilter;
  label: string;
}> = [
  { key: "ALL", label: "Todas" },
  { key: "ENVIADA", label: "Enviadas" },
  { key: "RECIBIDA", label: "Recibidas" },
  { key: "ANULADA", label: "Anuladas" },
];

export function AdminReturnsPanel({
  returns,
  branches,
  actorUid,
  onOpenNewReturn,
  onReturnConfirmed,
  onReturnCancelled,
}: AdminReturnsPanelProps) {
  const [statusFilter, setStatusFilter] =
    useState<BranchReturnStatusFilter>("ALL");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  const statusCounts = useMemo(() => countReturnsByStatus(returns), [returns]);
  const filteredReturns = useMemo(
    () =>
      filterBranchReturns(returns, {
        status: statusFilter,
        branchId: branchFilter,
        search,
      }),
    [branchFilter, returns, search, statusFilter],
  );

  const hasFilters =
    statusFilter !== "ALL" ||
    branchFilter !== "ALL" ||
    search.trim().length > 0;

  function clearFilters() {
    setStatusFilter("ALL");
    setBranchFilter("ALL");
    setSearch("");
  }

  async function handleConfirmReceipt(ret: BranchReturn) {
    setBusyId(ret.id);
    setErrorById((prev) => {
      const next = { ...prev };
      delete next[ret.id];
      return next;
    });
    try {
      const result = await confirmBranchReturnReceipt(
        {
          returnId: ret.id,
          receivedNotes: notesById[ret.id] ?? null,
        },
        actorUid,
      );
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[ret.id];
        return next;
      });
      await onReturnConfirmed(result);
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [ret.id]:
          err instanceof Error
            ? err.message
            : "No fue posible confirmar el ingreso a Bodega.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelReturn(ret: BranchReturn) {
    if (cancelReason.trim().length < 5) {
      setErrorById((prev) => ({
        ...prev,
        [ret.id]: "El motivo de anulación debe tener al menos 5 caracteres.",
      }));
      return;
    }

    setBusyId(ret.id);
    setErrorById((prev) => {
      const next = { ...prev };
      delete next[ret.id];
      return next;
    });
    try {
      const result = await cancelBranchReturn(
        {
          returnId: ret.id,
          cancelReason: cancelReason.trim(),
        },
        actorUid,
      );
      setCancellingId(null);
      setCancelReason("");
      await onReturnCancelled(result);
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [ret.id]:
          err instanceof Error
            ? err.message
            : "No fue posible anular la devolución.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Segmented Control de estados */}
      <div className="overflow-x-auto pb-1">
        <div
          role="tablist"
          aria-label="Filtrar devoluciones por estado"
          className="inline-flex rounded-lg bg-surface-muted p-1"
        >
          {RETURN_STATUS_SEGMENTS.map((seg) => {
            const active = statusFilter === seg.key;
            return (
              <button
                key={seg.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(seg.key)}
                className={`min-h-11 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-surface text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {seg.label} ({statusCounts[seg.key]})
              </button>
            );
          })}
        </div>
      </div>

      {/* Buscador y filtro por sucursal */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por DEV-XXXXXX, sucursal, REF o motivo..."
            aria-label="Buscar devoluciones"
            className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-9 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <select
          aria-label="Filtrar devoluciones por Punto de Venta"
          value={branchFilter}
          onChange={(event) => setBranchFilter(event.target.value)}
          className="h-11 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary sm:w-56"
        >
          <option value="ALL">Todos los PDV</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="min-h-11 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Estado Vacío */}
      {filteredReturns.length === 0 ? (
        <section className="rounded-lg border border-border-subtle bg-surface px-6 py-14 text-center">
          <RotateCcw
            className="mx-auto h-7 w-7 text-text-secondary/60"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-text-primary">
            {returns.length === 0
              ? "Aún no hay devoluciones registradas"
              : "Ninguna devolución coincide con los filtros"}
          </p>
          <div className="mt-4">
            {returns.length === 0 ? (
              <button
                type="button"
                onClick={onOpenNewReturn}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva devolución</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {filteredReturns.map((ret) => {
            const isPending = ret.status === "ENVIADA";
            const isBusy = busyId === ret.id;
            const isCancelling = cancellingId === ret.id;
            const rowError = errorById[ret.id] ?? null;

            const dateLabel =
              ret.status === "RECIBIDA"
                ? `Ingresada ${formatInvoiceDate(ret.receivedAt ?? ret.createdAt, true)}`
                : ret.status === "ANULADA"
                  ? `Anulada ${formatInvoiceDate(ret.cancelledAt ?? ret.createdAt, true)}`
                  : `Enviada ${formatInvoiceDate(ret.createdAt, true)}`;

            return (
              <article
                key={ret.id}
                className="rounded-lg border border-border-subtle bg-surface"
              >
                {/* Encabezado neutro */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-semibold tabular-nums text-text-primary">
                        {formatReturnCode(ret.id)}
                      </h2>
                      <span className="text-sm font-medium text-text-primary">
                        · {ret.branchName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                      {dateLabel} · {ret.items.length}{" "}
                      {ret.items.length === 1 ? "ítem" : "ítems"}
                    </p>
                  </div>
                  <InvoiceStatusBadge status={ret.status} />
                </div>

                {/* Ítems devueltos */}
                <ul className="divide-y divide-border-subtle px-5">
                  {ret.items.map((item) => (
                    <li
                      key={item.itemId}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text-primary">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                          {item.ref}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums text-text-primary">
                        {formatInvoiceItemQuantity(item)}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* Motivo y trazabilidad */}
                <div className="space-y-1 border-t border-border-subtle bg-canvas px-5 py-3 text-xs text-text-secondary">
                  <p>
                    <span className="font-medium text-text-primary">
                      Motivo:
                    </span>{" "}
                    {ret.reason}
                  </p>
                  {ret.receivedNotes && (
                    <p>
                      <span className="font-medium text-text-primary">
                        Bodega:
                      </span>{" "}
                      {ret.receivedNotes}
                    </p>
                  )}
                  {ret.status === "ANULADA" && ret.cancelReason && (
                    <p>
                      <span className="font-medium text-rose-700">
                        Anulación:
                      </span>{" "}
                      {ret.cancelReason}
                    </p>
                  )}
                </div>

                {/* Acciones de Bodega para devoluciones pendientes (ENVIADA) */}
                {isPending && (
                  <div className="space-y-3 border-t border-border-subtle px-5 py-4">
                    {!isCancelling ? (
                      <>
                        <div>
                          <label
                            htmlFor={`return-notes-${ret.id}`}
                            className="block text-xs font-medium text-text-secondary"
                          >
                            Observaciones de Bodega (opcional)
                          </label>
                          <input
                            id={`return-notes-${ret.id}`}
                            type="text"
                            maxLength={400}
                            value={notesById[ret.id] ?? ""}
                            onChange={(event) =>
                              setNotesById((prev) => ({
                                ...prev,
                                [ret.id]: event.target.value,
                              }))
                            }
                            disabled={isBusy}
                            placeholder="Ej. Verificado e ingresado a Bodega"
                            className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
                          />
                        </div>

                        {rowError && (
                          <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
                          >
                            <AlertCircle
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{rowError}</span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingId(ret.id);
                              setCancelReason("");
                              setErrorById((prev) => {
                                const next = { ...prev };
                                delete next[ret.id];
                                return next;
                              });
                            }}
                            disabled={isBusy || busyId !== null}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                          >
                            <Ban
                              className="h-4 w-4 text-rose-700"
                              aria-hidden="true"
                            />
                            <span>Anular</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleConfirmReceipt(ret)}
                            disabled={isBusy || busyId !== null}
                            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-50"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {isBusy ? "Ingresando..." : "Confirmar ingreso"}
                            </span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label
                            htmlFor={`return-cancel-reason-${ret.id}`}
                            className="block text-xs font-medium text-text-secondary"
                          >
                            Motivo de anulación (revierte stock al PDV)
                          </label>
                          <input
                            id={`return-cancel-reason-${ret.id}`}
                            type="text"
                            minLength={5}
                            maxLength={400}
                            value={cancelReason}
                            onChange={(event) => {
                              setCancelReason(event.target.value);
                              setErrorById((prev) => {
                                const next = { ...prev };
                                delete next[ret.id];
                                return next;
                              });
                            }}
                            disabled={isBusy}
                            placeholder="Ej. Error en cantidad reportada por sucursal"
                            className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
                          />
                        </div>

                        {rowError && (
                          <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
                          >
                            <AlertCircle
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{rowError}</span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingId(null);
                              setCancelReason("");
                            }}
                            disabled={isBusy}
                            className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
                          >
                            Volver
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelReturn(ret)}
                            disabled={isBusy}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                          >
                            <Ban className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {isBusy ? "Anulando..." : "Confirmar anulación"}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
