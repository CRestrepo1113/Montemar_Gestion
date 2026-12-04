"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, RefreshCw, X } from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { PdvShell, type PdvTab } from "@/components/layout/PdvShell";
import { BranchMinStockModal } from "@/components/pdv/BranchMinStockModal";
import { BranchMovementModal } from "@/components/pdv/BranchMovementModal";
import { BranchMovementsModal } from "@/components/pdv/BranchMovementsModal";
import { BranchReturnModal } from "@/components/pdv/BranchReturnModal";
import { PdvInventoryView } from "@/components/pdv/PdvInventoryView";
import { PdvShipmentsView } from "@/components/pdv/PdvShipmentsView";
import { useAuth } from "@/contexts/AuthContext";
import { formatReturnCode } from "@/lib/returns/return-domain";
import { listOperationalInventoryItems } from "@/services/inventory.service";
import {
  listBranchMovements,
  listBranchShipments,
  listBranchStock,
  type ConfirmShipmentReceiptResult,
  type RecordBranchAdjustmentResult,
  type UpdateBranchMinStockResult,
} from "@/services/invoices.service";
import {
  listBranchReturns,
  type CancelBranchReturnResult,
} from "@/services/returns.service";
import type { InventoryItem } from "@/types/inventory";
import type {
  BranchAdjustmentMode,
  BranchMovement,
  BranchShipment,
  BranchStockItem,
} from "@/types/invoice";
import type { BranchReturn } from "@/types/return";

export default function PdvPage() {
  const { profile } = useAuth();
  const branchId = profile?.branchId ?? null;
  const actorUid = profile?.uid ?? "";

  const [activeTab, setActiveTab] = useState<PdvTab>("envios");
  const [shipments, setShipments] = useState<BranchShipment[]>([]);
  const [returns, setReturns] = useState<BranchReturn[]>([]);
  const [stockItems, setStockItems] = useState<BranchStockItem[]>([]);
  const [movements, setMovements] = useState<BranchMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Maestro operativo sin precios (solo se carga bajo demanda para conteo inicial)
  const [masterItems, setMasterItems] = useState<InventoryItem[]>([]);
  const [loadingMasterItems, setLoadingMasterItems] = useState(false);

  // Modales operativos
  const [movementModalState, setMovementModalState] = useState<{
    open: boolean;
    stockItem: BranchStockItem | null;
    mode: BranchAdjustmentMode;
  }>({
    open: false,
    stockItem: null,
    mode: "OUTFLOW",
  });
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [minStockItem, setMinStockItem] = useState<BranchStockItem | null>(
    null,
  );
  const [returnModalOpen, setReturnModalOpen] = useState(false);

  const loadBranchData = useCallback(async () => {
    if (!branchId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [loadedShipments, loadedReturns, loadedStock, loadedMovements] =
        await Promise.all([
          listBranchShipments(branchId),
          listBranchReturns(branchId),
          listBranchStock(branchId),
          listBranchMovements(branchId, 40),
        ]);
      setShipments(loadedShipments);
      setReturns(loadedReturns);
      setStockItems(loadedStock);
      setMovements(loadedMovements);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar los datos de tu Punto de Venta.",
      );
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    if (!branchId) {
      return;
    }

    let cancelled = false;
    Promise.all([
      listBranchShipments(branchId),
      listBranchReturns(branchId),
      listBranchStock(branchId),
      listBranchMovements(branchId, 40),
    ])
      .then(([loadedShipments, loadedReturns, loadedStock, loadedMovements]) => {
        if (cancelled) return;
        setShipments(loadedShipments);
        setReturns(loadedReturns);
        setStockItems(loadedStock);
        setMovements(loadedMovements);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar los datos de tu Punto de Venta.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [branchId]);

  const isLoading = Boolean(branchId) && loading;

  const pendingShipmentsCount = useMemo(
    () => shipments.filter((shipment) => shipment.status === "ENVIADA").length,
    [shipments],
  );

  const existingStockIds = useMemo(
    () => new Set(stockItems.map((item) => item.itemId)),
    [stockItems],
  );

  async function ensureMasterItemsLoaded() {
    if (masterItems.length > 0 || loadingMasterItems) return;
    setLoadingMasterItems(true);
    try {
      const items = await listOperationalInventoryItems();
      setMasterItems(items);
    } catch {
      // El modal mostrará estado vacío si hubo fallo temporal
    } finally {
      setLoadingMasterItems(false);
    }
  }

  function handleOpenMovement(
    item: BranchStockItem,
    mode: BranchAdjustmentMode,
  ) {
    setBanner(null);
    setMovementModalState({ open: true, stockItem: item, mode });
  }

  function handleOpenMinStock(item: BranchStockItem) {
    setBanner(null);
    setMinStockItem(item);
  }

  function handleOpenInitialCount() {
    setBanner(null);
    setMovementModalState({
      open: true,
      stockItem: null,
      mode: "COUNT_ADJUST",
    });
    void ensureMasterItemsLoaded();
  }

  async function handleShipmentConfirmed(result: ConfirmShipmentReceiptResult) {
    setBanner(
      `Envío ${result.shipment.consecutivo} recibido y sumado a tu inventario.`,
    );
    await loadBranchData();
  }

  async function handleMovementRecorded(
    _result: RecordBranchAdjustmentResult,
    itemName: string,
    mode: BranchAdjustmentMode,
  ) {
    setMovementModalState({ open: false, stockItem: null, mode: "OUTFLOW" });
    setBanner(
      mode === "OUTFLOW"
        ? `Salida registrada para ${itemName}.`
        : `Conteo actualizado para ${itemName}.`,
    );
    await loadBranchData();
  }

  async function handleMinStockUpdated(
    result: UpdateBranchMinStockResult,
    itemName: string,
  ) {
    setMinStockItem(null);
    setBanner(
      result.newMinStock === 0
        ? `Alerta de stock mínimo desactivada para ${itemName}.`
        : `Stock mínimo actualizado para ${itemName}.`,
    );
    await loadBranchData();
  }

  async function handleReturnCreated(created: BranchReturn) {
    setReturnModalOpen(false);
    setBanner(
      `Devolución ${formatReturnCode(created.id)} enviada a Bodega.`,
    );
    await loadBranchData();
  }

  async function handleReturnCancelled(result: CancelBranchReturnResult) {
    setBanner(
      `Devolución ${formatReturnCode(result.branchReturn.id)} cancelada y reintegrada a tu stock.`,
    );
    await loadBranchData();
  }

  const canCreateReturn = useMemo(
    () => stockItems.some((item) => item.quantity > 0),
    [stockItems],
  );

  return (
    <RoleGuard allowedRoles={["branch_manager"]}>
      <PdvShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        pendingShipmentsCount={pendingShipmentsCount}
        inventoryCount={stockItems.length}
      >
        {/* Banner de confirmación */}
        {banner && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{banner}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Cerrar aviso"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Error de configuración de sucursal */}
        {!branchId && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-surface px-5 py-6 text-center text-sm text-rose-700"
          >
            Tu cuenta no tiene una sucursal asignada. Contacta al administrador.
          </div>
        )}

        {/* Estado Error recuperable */}
        {error && !isLoading && branchId && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-surface px-5 py-4 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={loadBranchData}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {/* Estado Skeleton */}
        {isLoading && (
          <div className="space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
            <div className="h-10 animate-pulse rounded-md bg-surface-muted" />
            <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
            <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
          </div>
        )}

        {/* Vistas principales */}
        {!isLoading && !error && branchId && (
          <>
            {activeTab === "envios" ? (
              <PdvShipmentsView
                shipments={shipments}
                returns={returns}
                canCreateReturn={canCreateReturn}
                actorUid={actorUid}
                onShipmentConfirmed={handleShipmentConfirmed}
                onOpenReturnModal={() => {
                  setBanner(null);
                  setReturnModalOpen(true);
                }}
                onReturnCancelled={handleReturnCancelled}
              />
            ) : (
              <PdvInventoryView
                stockItems={stockItems}
                movementsCount={movements.length}
                onOpenMovement={handleOpenMovement}
                onOpenMinStock={handleOpenMinStock}
                onOpenReturnModal={() => {
                  setBanner(null);
                  setReturnModalOpen(true);
                }}
                onOpenInitialCount={handleOpenInitialCount}
                onOpenHistory={() => setHistoryModalOpen(true)}
              />
            )}
          </>
        )}

        {/* Modal de salida rápida / conteo físico */}
        {movementModalState.open && branchId && (
          <BranchMovementModal
            branchId={branchId}
            actorUid={actorUid}
            stockItem={movementModalState.stockItem}
            initialMode={movementModalState.mode}
            masterItems={masterItems}
            loadingMasterItems={loadingMasterItems}
            existingStockIds={existingStockIds}
            onClose={() =>
              setMovementModalState({
                open: false,
                stockItem: null,
                mode: "OUTFLOW",
              })
            }
            onRecorded={handleMovementRecorded}
          />
        )}

        {/* Modal de umbral mínimo de stock en PDV */}
        {minStockItem && branchId && (
          <BranchMinStockModal
            key={minStockItem.itemId}
            branchId={branchId}
            stockItem={minStockItem}
            onClose={() => setMinStockItem(null)}
            onUpdated={handleMinStockUpdated}
          />
        )}

        {/* Modal de devolución PDV → Bodega */}
        {returnModalOpen && branchId && (
          <BranchReturnModal
            branchId={branchId}
            actorUid={actorUid}
            stockItems={stockItems}
            onClose={() => setReturnModalOpen(false)}
            onCreated={handleReturnCreated}
          />
        )}

        {/* Modal de historial de movimientos */}
        {historyModalOpen && (
          <BranchMovementsModal
            movements={movements}
            onClose={() => setHistoryModalOpen(false)}
          />
        )}
      </PdvShell>
    </RoleGuard>
  );
}
