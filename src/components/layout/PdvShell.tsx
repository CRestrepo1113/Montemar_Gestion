"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { LogOut, Package, Truck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getBranchById } from "@/services/branches.service";

export type PdvTab = "envios" | "inventario";

interface PdvShellProps {
  activeTab: PdvTab;
  onTabChange: (tab: PdvTab) => void;
  pendingShipmentsCount?: number;
  inventoryCount?: number;
  children: ReactNode;
}

export function PdvShell({
  activeTab,
  onTabChange,
  pendingShipmentsCount,
  inventoryCount,
  children,
}: PdvShellProps) {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const [branchName, setBranchName] = useState<string>("Punto de Venta");

  useEffect(() => {
    let active = true;
    const branchId = profile?.branchId;
    if (!branchId) return;

    getBranchById(branchId)
      .then((branch) => {
        if (active && branch?.name) {
          setBranchName(branch.name);
        }
      })
      .catch(() => {
        // Mantiene etiqueta neutra si hay fallo temporal de red
      });

    return () => {
      active = false;
    };
  }, [profile?.branchId]);

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between bg-brand-primary px-4 text-white sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/brand/logotipo.png"
            alt="Montemar Parfums"
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 object-contain"
          />
          <span className="truncate font-display text-base font-semibold text-white">
            {branchName}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4 text-brand-accent" aria-hidden="true" />
        </button>
      </header>

      <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
        <div
          role="tablist"
          aria-label="Vistas del Punto de Venta"
          className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "envios"}
            onClick={() => onTabChange("envios")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors ${
              activeTab === "envios"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <Truck className="h-4 w-4" aria-hidden="true" />
            <span>
              {typeof pendingShipmentsCount === "number" &&
              pendingShipmentsCount > 0
                ? `Envíos (${pendingShipmentsCount})`
                : "Envíos"}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "inventario"}
            onClick={() => onTabChange("inventario")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors ${
              activeTab === "inventario"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <Package className="h-4 w-4" aria-hidden="true" />
            <span>
              {typeof inventoryCount === "number" && inventoryCount > 0
                ? `Inventario (${inventoryCount})`
                : "Inventario"}
            </span>
          </button>
        </div>

        <main className="mt-5">{children}</main>
      </div>
    </div>
  );
}
