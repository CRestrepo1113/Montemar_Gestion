"use client";

import { useState } from "react";
import { Package, Truck } from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { PdvShell, type PdvTab } from "@/components/layout/PdvShell";

export default function PdvPage() {
  const [activeTab, setActiveTab] = useState<PdvTab>("envios");

  return (
    <RoleGuard allowedRoles={["branch_manager"]}>
      <PdvShell activeTab={activeTab} onTabChange={setActiveTab}>
        {activeTab === "envios" ? (
          <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <Truck
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Sin envíos pendientes
            </p>
          </section>
        ) : (
          <section className="rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <Package
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Sin existencias registradas
            </p>
          </section>
        )}
      </PdvShell>
    </RoleGuard>
  );
}
