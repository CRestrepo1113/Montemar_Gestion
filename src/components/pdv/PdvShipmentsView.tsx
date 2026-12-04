"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  FileDown,
  RotateCcw,
  Truck,
} from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { downloadPdvDeliveryReceiptPdf } from "@/lib/exports/pdv-receipt-exports";
import { formatInvoiceItemQuantity } from "@/lib/invoices/invoice-domain";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import {
  countShipmentsByStatus,
  filterPdvShipments,
} from "@/lib/pdv/pdv-helpers";
import { formatReturnCode } from "@/lib/returns/return-domain";
import {
  confirmShipmentReceipt,
  type ConfirmShipmentReceiptResult,
} from "@/services/invoices.service";
import {
  cancelBranchReturn,
  type CancelBranchReturnResult,
} from "@/services/returns.service";
import type { BranchShipment, ShipmentStatus } from "@/types/invoice";
import type { BranchReturn } from "@/types/return";

type ShipmentsTabKey = ShipmentStatus | "DEVOLUCIONES";

interface PdvShipmentsViewProps {
  shipments: BranchShipment[];
  returns: BranchReturn[];
  canCreateReturn: boolean;
  actorUid: string;
  onShipmentConfirmed: (
    result: ConfirmShipmentReceiptResult,
  ) => Promise<void> | void;
  onOpenReturnModal: () => void;
  onReturnCancelled: (result: CancelBranchReturnResult) => Promise<void> | void;
}

const SHIPMENT_SEGMENTS: ReadonlyArray<{
  key: ShipmentsTabKey;
  label: string;
}> = [
  { key: "ENVIADA", label: "Pendientes" },
  { key: "RECIBIDA", label: "Recibidos" },
  { key: "ANULADA", label: "Anulados" },
  { key: "DEVOLUCIONES", label: "Devoluciones" },
];

export function PdvShipmentsView({
  shipments,
  returns,
  canCreateReturn,
  actorUid,
  onShipmentConfirmed,
  onOpenReturnModal,
  onReturnCancelled,
}: PdvShipmentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<ShipmentsTabKey>("ENVIADA");
  const [notesByShipmentId, setNotesByShipmentId] = useState<
    Record<string, string>
  >({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorByShipmentId, setErrorByShipmentId] = useState<
    Record<string, string>
  >({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Cancelación de devoluciones ENVIADA
  const [cancellingReturnId, setCancellingReturnId] = useState<string | null>(
    null,
  );
  const [cancelReturnReason, setCancelReturnReason] = useState("");
  const [busyReturnId, setBusyReturnId] = useState<string | null>(null);
  const [errorByReturnId, setErrorByReturnId] = useState<
    Record<string, string>
  >({});

  async function handleDownloadReceipt(shipment: BranchShipment) {
    setDownloadingId(shipment.id);
    setErrorByShipmentId((prev) => {
      const next = { ...prev };
      delete next[shipment.id];
      return next;
    });
    try {
      await downloadPdvDeliveryReceiptPdf(shipment);
    } catch (err) {
      setErrorByShipmentId((prev) => ({
        ...prev,
        [shipment.id]:
          err instanceof Error
            ? err.message
            : "No fue posible descargar el comprobante PDF.",
      }));
    } finally {
      setDownloadingId(null);
    }
  }

  const counts = useMemo(() => countShipmentsByStatus(shipments), [shipments]);
  const visibleShipments = useMemo(
    () =>
      statusFilter === "DEVOLUCIONES"
        ? []
        : filterPdvShipments(shipments, statusFilter),
    [shipments, statusFilter],
  );

  async function handleCancelReturn(ret: BranchReturn) {
    if (cancelReturnReason.trim().length < 5) {
      setErrorByReturnId((prev) => ({
        ...prev,
        [ret.id]: "El motivo de cancelación debe tener al menos 5 caracteres.",
      }));
      return;
    }

    setBusyReturnId(ret.id);
    setErrorByReturnId((prev) => {
      const next = { ...prev };
      delete next[ret.id];
      return next;
    });
    try {
      const result = await cancelBranchReturn(
        {
          returnId: ret.id,
          cancelReason: cancelReturnReason.trim(),
        },
        actorUid,
      );
      setCancellingReturnId(null);
      setCancelReturnReason("");
      await onReturnCancelled(result);
    } catch (err) {
      setErrorByReturnId((prev) => ({
        ...prev,
        [ret.id]:
          err instanceof Error
            ? err.message
            : "No fue posible cancelar la devolución.",
      }));
    } finally {
      setBusyReturnId(null);
    }
  }

  function toggleExpanded(shipmentId: string) {
    setExpandedIds((prev) => ({ ...prev, [shipmentId]: !prev[shipmentId] }));
  }

  async function handleConfirmReceipt(shipment: BranchShipment) {
    setConfirmingId(shipment.id);
    setErrorByShipmentId((prev) => {
      const next = { ...prev };
      delete next[shipment.id];
      return next;
    });

    try {
      const result = await confirmShipmentReceipt(
        {
          invoiceId: shipment.id,
          receivedNotes: notesByShipmentId[shipment.id] ?? null,
        },
        actorUid,
      );
      setNotesByShipmentId((prev) => {
        const next = { ...prev };
        delete next[shipment.id];
        return next;
      });
      await onShipmentConfirmed(result);
    } catch (err) {
      setErrorByShipmentId((prev) => ({
        ...prev,
        [shipment.id]:
          err instanceof Error
            ? err.message
            : "No fue posible confirmar la recepción del envío.",
      }));
    } finally {
      setConfirmingId(null);
    }
  }

  const emptyLabel =
    statusFilter === "ENVIADA"
      ? "Sin envíos pendientes"
      : statusFilter === "RECIBIDA"
        ? "Sin envíos recibidos"
        : "Sin envíos anulados";

  return (
    <div className="space-y-4">
      {/* Segmented Control de envíos y devoluciones */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="overflow-x-auto pb-1">
          <div
            role="tablist"
            aria-label="Estado de envíos y devoluciones"
            className="inline-flex rounded-lg bg-surface-muted p-1"
          >
            {SHIPMENT_SEGMENTS.map((seg) => {
              const active = statusFilter === seg.key;
              const segCount =
                seg.key === "DEVOLUCIONES" ? returns.length : counts[seg.key];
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
                  {seg.label} ({segCount})
                </button>
              );
            })}
          </div>
        </div>

        {statusFilter === "DEVOLUCIONES" && (
          <button
            type="button"
            onClick={onOpenReturnModal}
            disabled={!canCreateReturn}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Devolver a Bodega</span>
          </button>
        )}
      </div>

      {/* Vista Devoluciones PDV → Bodega */}
      {statusFilter === "DEVOLUCIONES" ? (
        returns.length === 0 ? (
          <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <RotateCcw
              className="mx-auto h-7 w-7 text-text-secondary/60"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Sin devoluciones registradas
            </p>
            {canCreateReturn && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={onOpenReturnModal}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Devolver a Bodega</span>
                </button>
              </div>
            )}
          </section>
        ) : (
          <div className="space-y-4">
            {returns.map((ret) => {
              const isPending = ret.status === "ENVIADA";
              const isCancelling = cancellingReturnId === ret.id;
              const isBusy = busyReturnId === ret.id;
              const retError = errorByReturnId[ret.id] ?? null;

              const dateLabel =
                ret.status === "RECIBIDA"
                  ? `Recibida en Bodega ${formatInvoiceDate(ret.receivedAt ?? ret.createdAt, true)}`
                  : ret.status === "ANULADA"
                    ? `Anulada ${formatInvoiceDate(ret.cancelledAt ?? ret.createdAt, true)}`
                    : `Enviada ${formatInvoiceDate(ret.createdAt, true)}`;

              return (
                <article
                  key={ret.id}
                  className="rounded-lg border border-border-subtle bg-surface"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3.5 sm:px-5">
                    <div>
                      <h2 className="font-display text-lg font-semibold tabular-nums text-text-primary">
                        {formatReturnCode(ret.id)}
                      </h2>
                      <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                        {dateLabel} · {ret.items.length}{" "}
                        {ret.items.length === 1 ? "ítem" : "ítems"}
                      </p>
                    </div>
                    <InvoiceStatusBadge status={ret.status} />
                  </div>

                  <ul className="divide-y divide-border-subtle px-4 sm:px-5">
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

                  <div className="space-y-1 border-t border-border-subtle bg-canvas px-4 py-3 text-xs text-text-secondary sm:px-5">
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
                          Cancelación:
                        </span>{" "}
                        {ret.cancelReason}
                      </p>
                    )}
                  </div>

                  {isPending && (
                    <div className="border-t border-border-subtle px-4 py-3.5 sm:px-5">
                      {!isCancelling ? (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingReturnId(ret.id);
                              setCancelReturnReason("");
                              setErrorByReturnId((prev) => {
                                const next = { ...prev };
                                delete next[ret.id];
                                return next;
                              });
                            }}
                            disabled={busyReturnId !== null}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                          >
                            <Ban
                              className="h-3.5 w-3.5 text-rose-700"
                              aria-hidden="true"
                            />
                            <span>Cancelar devolución</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div>
                            <label
                              htmlFor={`pdv-cancel-return-${ret.id}`}
                              className="block text-xs font-medium text-text-secondary"
                            >
                              Motivo de cancelación (revierte a tu stock)
                            </label>
                            <input
                              id={`pdv-cancel-return-${ret.id}`}
                              type="text"
                              minLength={5}
                              maxLength={400}
                              value={cancelReturnReason}
                              onChange={(event) => {
                                setCancelReturnReason(event.target.value);
                                setErrorByReturnId((prev) => {
                                  const next = { ...prev };
                                  delete next[ret.id];
                                  return next;
                                });
                              }}
                              disabled={isBusy}
                              placeholder="Ej. Registro duplicado o cantidad errónea"
                              className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none focus:border-brand-primary"
                            />
                          </div>

                          {retError && (
                            <div
                              role="alert"
                              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
                            >
                              <AlertCircle
                                className="mt-0.5 h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{retError}</span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCancellingReturnId(null);
                                setCancelReturnReason("");
                              }}
                              disabled={isBusy}
                              className="min-h-10 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
                            >
                              Volver
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelReturn(ret)}
                              disabled={isBusy}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {isBusy
                                  ? "Cancelando..."
                                  : "Confirmar cancelación"}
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
        )
      ) : visibleShipments.length === 0 ? (
        <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
          <Truck
            className="mx-auto h-7 w-7 text-text-secondary/60"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-text-primary">
            {emptyLabel}
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {visibleShipments.map((shipment) => {
            const isPending = shipment.status === "ENVIADA";
            const isConfirming = confirmingId === shipment.id;
            const shipmentError = errorByShipmentId[shipment.id] ?? null;
            const isExpanded = Boolean(expandedIds[shipment.id]);
            const shouldCollapseItems = !isPending && shipment.items.length > 4;
            const itemsToShow =
              shouldCollapseItems && !isExpanded
                ? shipment.items.slice(0, 4)
                : shipment.items;

            const dateLabel =
              shipment.status === "RECIBIDA"
                ? `Recibido ${formatInvoiceDate(shipment.receivedAt, true)}`
                : shipment.status === "ANULADA"
                  ? `Anulado ${formatInvoiceDate(shipment.cancelledAt, true)}`
                  : `Enviado ${formatInvoiceDate(shipment.sentAt, true)}`;

            return (
              <article
                key={shipment.id}
                className="rounded-lg border border-border-subtle bg-surface"
              >
                {/* Encabezado de tarjeta */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3.5 sm:px-5">
                  <div>
                    <h2 className="font-display text-lg font-semibold tabular-nums text-text-primary">
                      {shipment.consecutivo}
                    </h2>
                    <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                      {dateLabel} · {shipment.items.length}{" "}
                      {shipment.items.length === 1 ? "ítem" : "ítems"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadReceipt(shipment)}
                      disabled={downloadingId !== null}
                      aria-label={`Descargar comprobante ${shipment.consecutivo}`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                    >
                      <FileDown
                        className="h-3.5 w-3.5 text-brand-accent-text"
                        aria-hidden="true"
                      />
                      <span>
                        {downloadingId === shipment.id
                          ? "PDF..."
                          : "Comprobante"}
                      </span>
                    </button>
                    <InvoiceStatusBadge status={shipment.status} />
                  </div>
                </div>

                {/* Listado operativo de ítems (CERO precios — RN-01) */}
                <ul className="divide-y divide-border-subtle px-4 sm:px-5">
                  {itemsToShow.map((item) => (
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

                {shouldCollapseItems && (
                  <div className="border-t border-border-subtle px-4 py-2 sm:px-5">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(shipment.id)}
                      className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                          <span>Ver menos</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Ver {shipment.items.length - 4} ítems adicionales
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Observaciones de recepción o anulación en histórico */}
                {!isPending && shipment.receivedNotes && (
                  <div className="border-t border-border-subtle bg-canvas px-4 py-3 text-xs text-text-secondary sm:px-5">
                    <span className="font-medium text-text-primary">
                      Observaciones:
                    </span>{" "}
                    {shipment.receivedNotes}
                  </div>
                )}

                {shipment.status === "ANULADA" && shipment.cancelReason && (
                  <div className="border-t border-border-subtle bg-canvas px-4 py-3 text-xs text-text-secondary sm:px-5">
                    <span className="font-medium text-rose-700">Motivo:</span>{" "}
                    {shipment.cancelReason}
                  </div>
                )}

                {/* Acción de confirmación para envíos pendientes */}
                {isPending && (
                  <div className="space-y-3 border-t border-border-subtle bg-canvas/60 px-4 py-4 sm:px-5">
                    <div>
                      <label
                        htmlFor={`receipt-notes-${shipment.id}`}
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Observaciones (opcional)
                      </label>
                      <input
                        id={`receipt-notes-${shipment.id}`}
                        type="text"
                        maxLength={400}
                        value={notesByShipmentId[shipment.id] ?? ""}
                        onChange={(event) =>
                          setNotesByShipmentId((prev) => ({
                            ...prev,
                            [shipment.id]: event.target.value,
                          }))
                        }
                        disabled={isConfirming}
                        placeholder="Ej. Recibido completo sin novedades"
                        className="mt-1.5 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
                      />
                    </div>

                    {shipmentError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
                      >
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{shipmentError}</span>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleConfirmReceipt(shipment)}
                        disabled={isConfirming || confirmingId !== null}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {isConfirming
                            ? "Confirmando..."
                            : "Confirmar recepción"}
                        </span>
                      </button>
                    </div>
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
