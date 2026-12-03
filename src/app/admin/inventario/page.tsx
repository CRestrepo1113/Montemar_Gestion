"use client";

import { Package } from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { AdminShell } from "@/components/layout/AdminShell";

export default function AdminInventarioPlaceholderPage() {
  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
          Inventario
        </h1>
        <section className="mt-6 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
          <Package
            className="mx-auto h-7 w-7 text-text-secondary/70"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-text-primary">
            Módulo planificado para el Hito 2
          </p>
        </section>
      </AdminShell>
    </RoleGuard>
  );
}
