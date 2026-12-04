"use client";

import {
  STOCK_ALERT_LABELS,
  type StockAlertStatus,
} from "@/lib/inventory/stock-alerts";

const STOCK_ALERT_BADGE_CLASSES: Record<StockAlertStatus, string> = {
  STOCK_BAJO: "border-amber-200 bg-amber-50 text-amber-800",
  SIN_STOCK: "border-rose-200 bg-rose-50 text-rose-700",
  NORMAL: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

interface StockAlertBadgeProps {
  status: StockAlertStatus;
  /** Por defecto oculta el badge cuando el stock es `NORMAL` para mantener tablas limpias (RN-10). */
  showNormal?: boolean;
}

export function StockAlertBadge({
  status,
  showNormal = false,
}: StockAlertBadgeProps) {
  if (status === "NORMAL" && !showNormal) {
    return null;
  }

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${STOCK_ALERT_BADGE_CLASSES[status]}`}
    >
      {STOCK_ALERT_LABELS[status]}
    </span>
  );
}
