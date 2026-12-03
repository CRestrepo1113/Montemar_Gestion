"use client";

import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { AdminShell } from "@/components/layout/AdminShell";

export default function AdminDashboardPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Resumen
          </h1>
          <Link
            href="/admin/sucursales"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>Puntos de Venta</span>
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            href="/admin/sucursales"
            className="group flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-5 transition-colors hover:border-brand-primary/40"
          >
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-secondary">
                Operación
              </p>
              <p className="mt-1.5 font-display text-lg font-semibold text-text-primary">
                Puntos de Venta
              </p>
            </div>
            <ArrowRight
              className="h-4 w-4 text-text-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-brand-primary"
              aria-hidden="true"
            />
          </Link>
        </div>
      </AdminShell>
    </RoleGuard>
  );
}
