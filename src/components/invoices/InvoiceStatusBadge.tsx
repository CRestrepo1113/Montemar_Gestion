"use client";

import {
  EFFECTIVE_INVOICE_STATUS_LABELS,
  type EffectiveInvoiceStatus,
} from "@/types/invoice";

const STATUS_BADGE_CLASSES: Record<EffectiveInvoiceStatus, string> = {
  BORRADOR: "border-amber-200 bg-amber-50 text-amber-800",
  ENVIADA: "border-sky-200 bg-sky-50 text-sky-700",
  RECIBIDA: "border-emerald-200 bg-emerald-50 text-emerald-700",
  ANULADA: "border-rose-200 bg-rose-50 text-rose-700",
};

export function InvoiceStatusBadge({
  status,
}: {
  status: EffectiveInvoiceStatus;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASSES[status]}`}
    >
      {EFFECTIVE_INVOICE_STATUS_LABELS[status]}
    </span>
  );
}
