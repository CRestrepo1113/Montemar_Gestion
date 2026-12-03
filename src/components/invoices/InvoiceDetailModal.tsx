"use client";

import { useState } from "react";
import { AlertCircle, Ban, FileDown, FileSpreadsheet, X } from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import {
  downloadAdminInvoiceExcel,
  downloadAdminInvoicePdf,
  toAdminInvoiceExportInput,
} from "@/lib/exports/admin-invoice-exports";
import { formatUnitCostUsd } from "@/lib/inventory/inventory-helpers";
import { formatUsd } from "@/lib/inventory/units-and-money";
import { formatInvoiceItemQuantity } from "@/lib/invoices/invoice-domain";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import type { AdminInvoiceRecord } from "@/types/invoice";

interface InvoiceDetailModalProps {
  record: AdminInvoiceRecord;
  onClose: () => void;
  onRequestCancel: (record: AdminInvoiceRecord) => void;
}

export function InvoiceDetailModal({
  record,
  onClose,
  onRequestCancel,
}: InvoiceDetailModalProps) {
  const { invoice, shipment, effectiveStatus } = record;
  const canCancel =
    effectiveStatus === "ENVIADA" || effectiveStatus === "RECIBIDA";
  const [exporting, setExporting] = useState<"pdf" | "excel" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function handleExport(format: "pdf" | "excel") {
    setExporting(format);
    setExportError(null);
    try {
      const payload = toAdminInvoiceExportInput(record);
      if (format === "pdf") {
        await downloadAdminInvoicePdf(payload);
      } else {
        await downloadAdminInvoiceExcel(payload);
      }
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "No fue posible generar el documento.",
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg border border-border-subtle bg-surface shadow-xl">
        {/* Encabezado */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2
              id="invoice-detail-title"
              className="font-display text-xl font-semibold tabular-nums text-text-primary"
            >
              {invoice.consecutivo ?? "Borrador"}
            </h2>
            <InvoiceStatusBadge status={effectiveStatus} />
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Contenido desplazable */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Metadatos */}
          <dl className="grid grid-cols-2 gap-4 rounded-lg border border-border-subtle bg-canvas p-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-text-secondary">Destino</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {invoice.branchName || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">Emitida</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-text-primary">
                {formatInvoiceDate(invoice.sentAt ?? invoice.createdAt, true)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">
                {effectiveStatus === "ANULADA" ? "Anulada" : "Recibida"}
              </dt>
              <dd className="mt-0.5 font-medium tabular-nums text-text-primary">
                {effectiveStatus === "ANULADA"
                  ? formatInvoiceDate(invoice.cancelledAt, true)
                  : formatInvoiceDate(shipment?.receivedAt ?? null, true)}
              </dd>
            </div>
            <div className="sm:text-right">
              <dt className="text-xs text-text-secondary">Total USD</dt>
              <dd className="mt-0.5 font-display text-lg font-semibold tabular-nums text-text-primary">
                {formatUsd(invoice.totalUsd)}
              </dd>
            </div>
          </dl>

          {/* Notas de despacho, recepción o motivo de anulación */}
          {invoice.notes.trim().length > 0 && (
            <div className="rounded-lg border border-border-subtle bg-surface px-4 py-3 text-sm">
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                Observaciones de despacho
              </p>
              <p className="mt-1 text-text-primary">{invoice.notes}</p>
            </div>
          )}

          {shipment?.receivedNotes && (
            <div className="rounded-lg border border-border-subtle bg-surface px-4 py-3 text-sm">
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                Observaciones de recepción (PDV)
              </p>
              <p className="mt-1 text-text-primary">{shipment.receivedNotes}</p>
            </div>
          )}

          {effectiveStatus === "ANULADA" && invoice.cancelReason && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 px-4 py-3 text-sm">
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-rose-700">
                Motivo de anulación
              </p>
              <p className="mt-1 text-text-primary">{invoice.cancelReason}</p>
            </div>
          )}

          {/* Tabla de líneas */}
          <div className="overflow-hidden rounded-lg border border-border-subtle">
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                    <th className="px-4 py-2.5">REF</th>
                    <th className="px-4 py-2.5">Producto</th>
                    <th className="px-4 py-2.5 text-right">Cantidad</th>
                    <th className="px-4 py-2.5 text-right">Precio Unit.</th>
                    <th className="px-4 py-2.5 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {invoice.items.map((line) => (
                    <tr key={line.itemId}>
                      <td className="px-4 py-3 text-xs font-medium tabular-nums text-text-secondary">
                        {line.ref}
                      </td>
                      <td className="px-4 py-3 font-medium text-text-primary">
                        {line.name}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-text-primary">
                        {formatInvoiceItemQuantity(line)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-text-secondary">
                        {formatUnitCostUsd(line.unitPriceUsd, line.unitType)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-text-primary">
                        {formatUsd(line.lineTotalUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border-subtle bg-canvas">
                    <td
                      colSpan={4}
                      className="px-4 py-3 text-right text-xs font-medium uppercase tracking-[0.06em] text-text-secondary"
                    >
                      Total USD
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-text-primary">
                      {formatUsd(invoice.totalUsd)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Tarjetas móviles */}
            <div className="divide-y divide-border-subtle sm:hidden">
              {invoice.items.map((line) => (
                <div key={line.itemId} className="space-y-1 p-3.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-text-primary">
                      {line.name}
                    </span>
                    <span className="font-semibold tabular-nums text-text-primary">
                      {formatUsd(line.lineTotalUsd)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary tabular-nums">
                    <span>
                      {line.ref} · {formatInvoiceItemQuantity(line)}
                    </span>
                    <span>
                      {formatUnitCostUsd(line.unitPriceUsd, line.unitType)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          {exportError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{exportError}</span>
            </div>
          )}
        </div>

        {/* Pie del modal */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport("pdf")}
              disabled={exporting !== null}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
            >
              <FileDown
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>{exporting === "pdf" ? "Generando..." : "Descargar PDF"}</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport("excel")}
              disabled={exporting !== null}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
            >
              <FileSpreadsheet
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>{exporting === "excel" ? "Generando..." : "Excel"}</span>
            </button>

            {canCancel && (
              <button
                type="button"
                onClick={() => onRequestCancel(record)}
                disabled={exporting !== null}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
              >
                <Ban className="h-4 w-4 text-rose-700" aria-hidden="true" />
                <span>Anular</span>
              </button>
            )}
          </div>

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
