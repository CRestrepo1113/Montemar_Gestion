"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Ban, X } from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { cancelInvoiceInputSchema } from "@/lib/validators/invoice";
import {
  cancelInvoice,
  type CancelInvoiceResult,
} from "@/services/invoices.service";
import type { AdminInvoiceRecord } from "@/types/invoice";

interface CancelInvoiceModalProps {
  record: AdminInvoiceRecord;
  actorUid: string;
  onClose: () => void;
  onCancelled: (result: CancelInvoiceResult) => Promise<void> | void;
}

export function CancelInvoiceModal({
  record,
  actorUid,
  onClose,
  onCancelled,
}: CancelInvoiceModalProps) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReceived = record.effectiveStatus === "RECIBIDA";
  const consecutivo = record.invoice.consecutivo ?? "Sin consecutivo";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = cancelInvoiceInputSchema.safeParse({
      invoiceId: record.invoice.id,
      cancelReason: reason,
    });

    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          "Indica un motivo de al menos 5 caracteres.",
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await cancelInvoice(
        {
          invoiceId: record.invoice.id,
          cancelReason: parsed.data.cancelReason,
        },
        actorUid,
      );
      await onCancelled(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible anular la factura interna.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-invoice-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="w-full max-w-lg rounded-lg border border-border-subtle bg-surface shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="cancel-invoice-title"
              className="font-display text-lg font-semibold text-text-primary"
            >
              Anular factura
            </h2>
            <span className="tabular-nums text-sm font-medium text-text-secondary">
              {consecutivo}
            </span>
            <InvoiceStatusBadge status={record.effectiveStatus} />
          </div>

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

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-lg border border-border-subtle bg-canvas px-4 py-3 text-xs leading-relaxed text-text-secondary">
            {isReceived
              ? `Esta factura ya fue recibida por ${record.invoice.branchName}. Al anularla, las cantidades se descontarán del stock del Punto de Venta (si mantiene saldo suficiente) y retornarán a Bodega. El consecutivo ${consecutivo} permanecerá inmutable.`
              : `Las cantidades despachadas retornarán a Bodega y el consecutivo ${consecutivo} quedará marcado como Anulada de forma permanente.`}
          </div>

          <div>
            <label
              htmlFor="cancel-reason-input"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Motivo de anulación
            </label>
            <textarea
              id="cancel-reason-input"
              rows={3}
              required
              minLength={5}
              maxLength={400}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              disabled={submitting}
              placeholder="Describe el motivo de la anulación (mínimo 5 caracteres)..."
              className="mt-2 w-full resize-none rounded-lg border border-border-subtle bg-surface px-3 py-2.5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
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
              disabled={submitting || reason.trim().length < 5}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Ban className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? "Anulando..." : "Confirmar anulación"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
