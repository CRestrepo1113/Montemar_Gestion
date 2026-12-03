"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  FileDown,
  FileSpreadsheet,
  Package,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import {
  downloadAdminInvoiceExcel,
  downloadAdminInvoicePdf,
  type AdminInvoiceExportInput,
} from "@/lib/exports/admin-invoice-exports";
import {
  formatUnitCostUsd,
  getInventoryDisplayName,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import {
  formatStorageQuantity,
  formatUsd,
} from "@/lib/inventory/units-and-money";
import {
  convertDraftLineUnit,
  createDraftRowFromInventoryRecord,
  createDraftRowsFromInvoice,
  evaluateDraftLines,
  searchDispatchableInventory,
  type DraftLineRow,
} from "@/lib/invoices/invoice-ui-helpers";
import {
  deleteDraftInvoice,
  emitInvoice,
  saveDraftInvoice,
  type EmitInvoiceResult,
} from "@/services/invoices.service";
import type { Branch } from "@/types/branch";
import { INVENTORY_CATEGORY_LABELS } from "@/types/inventory";
import type { Invoice, InvoiceItem } from "@/types/invoice";

interface InvoiceBuilderProps {
  initialDraft: Invoice | null;
  branches: Branch[];
  inventoryRecords: AdminInventoryRecord[];
  actorUid: string;
  onCancel: () => void;
  onDraftSaved: (invoice: Invoice) => Promise<void> | void;
  onDraftDeleted: () => Promise<void> | void;
  onEmitted: (result: EmitInvoiceResult) => Promise<void> | void;
}

export function InvoiceBuilder({
  initialDraft,
  branches,
  inventoryRecords,
  actorUid,
  onCancel,
  onDraftSaved,
  onDraftDeleted,
  onEmitted,
}: InvoiceBuilderProps) {
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.active),
    [branches],
  );

  const inventoryByItemId = useMemo(() => {
    const map = new Map<string, AdminInventoryRecord>();
    for (const record of inventoryRecords) {
      map.set(record.item.id, record);
    }
    return map;
  }, [inventoryRecords]);

  const [currentInvoiceId, setCurrentInvoiceId] = useState<string | null>(
    initialDraft?.id ?? null,
  );
  const [branchId, setBranchId] = useState<string>(
    initialDraft?.branchId ??
      (activeBranches.length === 1 ? (activeBranches[0]?.id ?? "") : ""),
  );
  const [notes, setNotes] = useState<string>(initialDraft?.notes ?? "");
  const [rows, setRows] = useState<DraftLineRow[]>(() =>
    initialDraft
      ? createDraftRowsFromInvoice(initialDraft, inventoryByItemId)
      : [],
  );

  const [itemQuery, setItemQuery] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<
    "save" | "emit" | "delete" | "pdf" | "excel" | null
  >(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedItemIds = useMemo(
    () => new Set(rows.map((row) => row.itemId)),
    [rows],
  );

  const searchResults = useMemo(
    () =>
      searchDispatchableInventory(
        inventoryRecords,
        itemQuery,
        selectedItemIds,
        10,
      ),
    [inventoryRecords, itemQuery, selectedItemIds],
  );

  const summary = useMemo(() => evaluateDraftLines(rows), [rows]);

  const selectedBranch = useMemo(
    () => branches.find((branch) => branch.id === branchId) ?? null,
    [branches, branchId],
  );

  const isSelectedBranchInactive =
    selectedBranch !== null && !selectedBranch.active;

  function handleAddInventoryRecord(record: AdminInventoryRecord) {
    setRows((prev) => {
      if (prev.some((row) => row.itemId === record.item.id)) {
        return prev;
      }
      return [...prev, createDraftRowFromInventoryRecord(record)];
    });
    setItemQuery("");
    setDropdownOpen(false);
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handleRemoveRow(itemId: string) {
    setRows((prev) => prev.filter((row) => row.itemId !== itemId));
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handleQtyChange(itemId: string, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? { ...row, inputQtyStr: value } : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handleUnitSwitch(itemId: string, nextUnit: "g" | "kg") {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? convertDraftLineUnit(row, nextUnit) : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handlePriceChange(itemId: string, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? { ...row, unitPriceUsdStr: value } : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  async function handleSaveDraft() {
    if (!branchId) {
      setErrorMessage("Selecciona un Punto de Venta destino.");
      return;
    }
    if (isSelectedBranchInactive) {
      setErrorMessage(
        "El Punto de Venta seleccionado está inactivo. Elige una sucursal activa.",
      );
      return;
    }
    if (summary.hasInvalidLines) {
      setErrorMessage("Corrige las cantidades o precios inválidos antes de guardar.");
      return;
    }

    setBusyAction("save");
    setErrorMessage(null);
    setSavedFeedback(false);
    try {
      const saved = await saveDraftInvoice(
        {
          invoiceId: currentInvoiceId ?? undefined,
          branchId,
          items: summary.payloadItems,
          notes,
        },
        actorUid,
      );
      setCurrentInvoiceId(saved.id);
      setSavedFeedback(true);
      await onDraftSaved(saved);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el borrador.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEmitInvoice() {
    if (!branchId) {
      setErrorMessage("Selecciona un Punto de Venta destino.");
      return;
    }
    if (isSelectedBranchInactive) {
      setErrorMessage(
        "El Punto de Venta seleccionado está inactivo. Elige una sucursal activa.",
      );
      return;
    }
    if (summary.linesCount === 0) {
      setErrorMessage("Agrega al menos un producto antes de emitir el envío.");
      return;
    }
    if (summary.hasInvalidLines) {
      setErrorMessage("Corrige las líneas inválidas antes de emitir el envío.");
      return;
    }
    if (summary.hasStockShortages) {
      setErrorMessage(
        "Ajusta las cantidades que superan el stock disponible en Bodega.",
      );
      return;
    }

    setBusyAction("emit");
    setErrorMessage(null);
    setSavedFeedback(false);
    try {
      // 1. Persiste borrador actualizado antes de emitir atómicamente
      const saved = await saveDraftInvoice(
        {
          invoiceId: currentInvoiceId ?? undefined,
          branchId,
          items: summary.payloadItems,
          notes,
        },
        actorUid,
      );
      setCurrentInvoiceId(saved.id);

      // 2. Transacción ACID: consecutivo FAC-XXXX, descuento Bodega y branch_shipments sin precios
      const emitted = await emitInvoice({ invoiceId: saved.id }, actorUid);
      await onEmitted(emitted);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible emitir la factura interna.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteDraft() {
    if (!currentInvoiceId) return;
    setBusyAction("delete");
    setErrorMessage(null);
    try {
      await deleteDraftInvoice(currentInvoiceId);
      await onDraftDeleted();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el borrador.",
      );
      setConfirmingDelete(false);
    } finally {
      setBusyAction(null);
    }
  }

  function buildCurrentDraftExportInput(): AdminInvoiceExportInput {
    const items: InvoiceItem[] = [];
    for (const evaluated of summary.lines) {
      if (
        evaluated.isValid &&
        evaluated.storageQty !== null &&
        evaluated.unitPriceUsd !== null &&
        evaluated.lineTotalUsd !== null
      ) {
        items.push({
          itemId: evaluated.row.itemId,
          ref: evaluated.row.ref,
          name: evaluated.row.name,
          category: evaluated.row.category,
          qty: evaluated.storageQty,
          inputUnit: evaluated.row.inputUnit,
          unitType: evaluated.row.unitType,
          unitPriceUsd: evaluated.unitPriceUsd,
          lineTotalUsd: evaluated.lineTotalUsd,
        });
      }
    }

    return {
      consecutivo: initialDraft?.consecutivo ?? null,
      branchName: selectedBranch?.name ?? initialDraft?.branchName ?? "Sin destino",
      effectiveStatus: "BORRADOR",
      dateIso: initialDraft?.createdAt ?? new Date().toISOString(),
      items,
      totalUsd: summary.totalUsd,
      notes,
    };
  }

  async function handleExportDraft(format: "pdf" | "excel") {
    if (summary.linesCount === 0 || summary.hasInvalidLines) {
      setErrorMessage("Agrega líneas válidas antes de descargar el documento.");
      return;
    }

    setBusyAction(format);
    setErrorMessage(null);
    try {
      const exportInput = buildCurrentDraftExportInput();
      if (format === "pdf") {
        await downloadAdminInvoicePdf(exportInput);
      } else {
        await downloadAdminInvoiceExcel(exportInput);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible generar el archivo de descarga.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  const isBusy = busyAction !== null;
  const canExportDraft =
    !isBusy && summary.linesCount > 0 && !summary.hasInvalidLines;
  const canEmit =
    !isBusy &&
    branchId.length > 0 &&
    !isSelectedBranchInactive &&
    summary.linesCount > 0 &&
    !summary.hasInvalidLines &&
    !summary.hasStockShortages;

  return (
    <div>
      {/* Encabezado de 1 sola línea (docs/03_DESIGN_SYSTEM.md §4C) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Volver al historial de facturas"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            {currentInvoiceId ? "Editar borrador" : "Nueva factura interna"}
          </h1>

          <InvoiceStatusBadge status="BORRADOR" />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentInvoiceId && !confirmingDelete && (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={isBusy}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4 text-rose-700" aria-hidden="true" />
              <span>Eliminar</span>
            </button>
          )}

          {currentInvoiceId && confirmingDelete && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-surface px-3 py-1.5">
              <span className="text-xs font-medium text-rose-700">
                ¿Eliminar borrador?
              </span>
              <button
                type="button"
                onClick={handleDeleteDraft}
                disabled={isBusy}
                className="min-h-8 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                Sí, eliminar
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                disabled={isBusy}
                className="min-h-8 rounded-md border border-border-subtle px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
              >
                Cancelar
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={isBusy || !branchId || isSelectedBranchInactive}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savedFeedback ? (
              <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            ) : (
              <Save
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
            )}
            <span>
              {busyAction === "save"
                ? "Guardando..."
                : savedFeedback
                  ? "Guardado"
                  : "Guardar borrador"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleExportDraft("pdf")}
            disabled={!canExportDraft}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown
              className="h-4 w-4 text-brand-accent-text"
              aria-hidden="true"
            />
            <span>{busyAction === "pdf" ? "PDF..." : "PDF"}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportDraft("excel")}
            disabled={!canExportDraft}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileSpreadsheet
              className="h-4 w-4 text-brand-accent-text"
              aria-hidden="true"
            />
            <span>{busyAction === "excel" ? "Excel..." : "Excel"}</span>
          </button>
        </div>
      </div>

      {/* Layout de 2 columnas (docs/03_DESIGN_SYSTEM.md §4C) */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {/* Columna izquierda: Destino + Buscador + Tabla de ítems */}
        <div className="space-y-5">
          {/* Selector holgado de Punto de Venta */}
          <section className="rounded-lg border border-border-subtle bg-surface p-5">
            <label
              htmlFor="invoice-branch-select"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Punto de Venta destino
            </label>

            {activeBranches.length === 0 ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas px-4 py-3 text-sm text-text-secondary">
                <span>No hay Puntos de Venta activos registrados.</span>
                <Link
                  href="/admin/sucursales"
                  className="font-medium text-brand-primary underline-offset-4 hover:underline"
                >
                  Crear PDV
                </Link>
              </div>
            ) : (
              <select
                id="invoice-branch-select"
                value={branchId}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setErrorMessage(null);
                  setSavedFeedback(false);
                }}
                disabled={isBusy}
                className="mt-2 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary disabled:opacity-60"
              >
                <option value="">Selecciona un Punto de Venta...</option>
                {activeBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </option>
                ))}
                {isSelectedBranchInactive && selectedBranch && (
                  <option value={selectedBranch.id} disabled>
                    {selectedBranch.name} ({selectedBranch.code}) — Inactivo
                  </option>
                )}
              </select>
            )}

            {isSelectedBranchInactive && (
              <p className="mt-2 text-xs text-rose-700">
                La sucursal guardada en este borrador está inactiva. Selecciona
                otra sucursal activa.
              </p>
            )}
          </section>

          {/* Buscador rápido de ítems + Tabla de líneas */}
          <section className="rounded-lg border border-border-subtle bg-surface">
            <div className="border-b border-border-subtle p-5">
              <label
                htmlFor="invoice-item-search"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Agregar productos
              </label>

              <div className="relative mt-2">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  id="invoice-item-search"
                  type="text"
                  value={itemQuery}
                  onFocus={() => setDropdownOpen(true)}
                  onBlur={() => {
                    window.setTimeout(() => setDropdownOpen(false), 160);
                  }}
                  onChange={(event) => {
                    setItemQuery(event.target.value);
                    setDropdownOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && searchResults.length > 0) {
                      event.preventDefault();
                      const first = searchResults[0];
                      if (first) {
                        handleAddInventoryRecord(first);
                      }
                    } else if (event.key === "Escape") {
                      setDropdownOpen(false);
                    }
                  }}
                  placeholder="Buscar por REF o nombre (Enter para agregar)"
                  disabled={isBusy}
                  className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-10 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
                />
                {itemQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemQuery("");
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-72 overflow-y-auto rounded-lg border border-border-subtle bg-surface shadow-lg">
                    {searchResults.length === 0 ? (
                      <div className="px-4 py-4 text-center text-sm text-text-secondary">
                        Sin productos disponibles que coincidan.
                      </div>
                    ) : (
                      <ul role="listbox" aria-label="Resultados de productos">
                        {searchResults.map((record) => {
                          const displayName = getInventoryDisplayName(
                            record.item,
                          );
                          const noStock = record.item.stockBodega <= 0;
                          return (
                            <li
                              key={record.item.id}
                              className="border-b border-border-subtle last:border-b-0"
                            >
                              <button
                                type="button"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  handleAddInventoryRecord(record);
                                }}
                                className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-muted"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="tabular-nums text-xs font-medium text-text-secondary">
                                      {record.item.ref}
                                    </span>
                                    <span className="truncate text-sm font-medium text-text-primary">
                                      {displayName}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                                    <span>
                                      {
                                        INVENTORY_CATEGORY_LABELS[
                                          record.item.category
                                        ]
                                      }
                                    </span>
                                    <span>·</span>
                                    <span
                                      className={`tabular-nums ${
                                        noStock
                                          ? "font-medium text-rose-700"
                                          : ""
                                      }`}
                                    >
                                      Bodega:{" "}
                                      {formatStorageQuantity(
                                        record.item.stockBodega,
                                        record.item.unitType,
                                      )}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-3">
                                  <span className="tabular-nums text-xs font-medium text-text-primary">
                                    {formatUnitCostUsd(
                                      record.cost?.precio1Usd,
                                      record.item.unitType,
                                    )}
                                  </span>
                                  <Plus
                                    className="h-4 w-4 text-brand-primary"
                                    aria-hidden="true"
                                  />
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Líneas de la factura */}
            {rows.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Package
                  className="mx-auto h-7 w-7 text-text-secondary/60"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-text-primary">
                  Aún no hay productos en la factura
                </p>
              </div>
            ) : (
              <>
                {/* Vista escritorio */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border-subtle text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                        <th className="px-5 py-3">Producto</th>
                        <th className="px-3 py-3">Cantidad</th>
                        <th className="px-3 py-3 text-right">Precio USD</th>
                        <th className="px-3 py-3 text-right">Subtotal</th>
                        <th className="w-12 px-3 py-3 text-right">
                          <span className="sr-only">Eliminar</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {summary.lines.map((evaluated) => {
                        const { row } = evaluated;
                        const isEssence = row.unitType === "GRAM";

                        return (
                          <tr key={row.itemId} className="align-top">
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-text-primary">
                                {row.name}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                                <span className="tabular-nums">{row.ref}</span>
                                <span>·</span>
                                <span
                                  className={`tabular-nums ${
                                    evaluated.exceedsStock
                                      ? "font-medium text-rose-700"
                                      : ""
                                  }`}
                                >
                                  Disp.:{" "}
                                  {formatStorageQuantity(
                                    row.stockBodegaAvailable,
                                    row.unitType,
                                  )}
                                </span>
                              </div>
                            </td>

                            <td className="px-3 py-3.5">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={`Cantidad para ${row.name}`}
                                  value={row.inputQtyStr}
                                  onChange={(event) =>
                                    handleQtyChange(
                                      row.itemId,
                                      event.target.value,
                                    )
                                  }
                                  disabled={isBusy}
                                  className={`h-10 w-24 rounded-lg border bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary ${
                                    evaluated.error || evaluated.exceedsStock
                                      ? "border-rose-300"
                                      : "border-border-subtle"
                                  }`}
                                />

                                {isEssence ? (
                                  <div
                                    role="group"
                                    aria-label={`Unidad para ${row.name}`}
                                    className="inline-flex rounded-lg bg-surface-muted p-0.5"
                                  >
                                    {(["g", "kg"] as const).map((unit) => (
                                      <button
                                        key={unit}
                                        type="button"
                                        onClick={() =>
                                          handleUnitSwitch(row.itemId, unit)
                                        }
                                        disabled={isBusy}
                                        className={`h-9 min-w-9 rounded-md px-2 text-xs font-medium transition-colors ${
                                          row.inputUnit === unit
                                            ? "bg-surface text-text-primary shadow-xs"
                                            : "text-text-secondary hover:text-text-primary"
                                        }`}
                                      >
                                        {unit}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="inline-flex h-10 items-center px-1.5 text-xs font-medium text-text-secondary">
                                    Und
                                  </span>
                                )}
                              </div>

                              {evaluated.error && (
                                <p className="mt-1 text-xs text-rose-700">
                                  {evaluated.error}
                                </p>
                              )}
                              {!evaluated.error && evaluated.exceedsStock && (
                                <p className="mt-1 text-xs text-rose-700">
                                  Supera stock en Bodega
                                </p>
                              )}
                            </td>

                            <td className="px-3 py-3.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                <span className="text-xs text-text-secondary">
                                  $
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={`Precio USD para ${row.name}`}
                                  value={row.unitPriceUsdStr}
                                  onChange={(event) =>
                                    handlePriceChange(
                                      row.itemId,
                                      event.target.value,
                                    )
                                  }
                                  disabled={isBusy}
                                  className="h-10 w-24 rounded-lg border border-border-subtle bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
                                />
                              </div>
                              <div className="mt-0.5 text-[11px] text-text-secondary">
                                {isEssence ? "/ kg" : "/ Und"}
                              </div>
                            </td>

                            <td className="px-3 py-3.5 text-right font-medium tabular-nums text-text-primary">
                              {evaluated.lineTotalUsd !== null
                                ? formatUsd(evaluated.lineTotalUsd)
                                : "—"}
                            </td>

                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.itemId)}
                                disabled={isBusy}
                                aria-label={`Eliminar ${row.name}`}
                                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-muted hover:text-rose-700 disabled:opacity-50"
                              >
                                <X className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Vista móvil apilada */}
                <div className="divide-y divide-border-subtle md:hidden">
                  {summary.lines.map((evaluated) => {
                    const { row } = evaluated;
                    const isEssence = row.unitType === "GRAM";

                    return (
                      <div key={row.itemId} className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-text-primary">
                              {row.name}
                            </p>
                            <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                              {row.ref} · Disp.:{" "}
                              <span
                                className={
                                  evaluated.exceedsStock
                                    ? "font-medium text-rose-700"
                                    : ""
                                }
                              >
                                {formatStorageQuantity(
                                  row.stockBodegaAvailable,
                                  row.unitType,
                                )}
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.itemId)}
                            disabled={isBusy}
                            aria-label={`Eliminar ${row.name}`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-rose-700"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-text-secondary">
                              Cantidad
                            </label>
                            <div className="mt-1 flex items-center gap-1.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.inputQtyStr}
                                onChange={(event) =>
                                  handleQtyChange(
                                    row.itemId,
                                    event.target.value,
                                  )
                                }
                                disabled={isBusy}
                                className={`h-11 w-full rounded-lg border bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none focus:border-brand-primary ${
                                  evaluated.error || evaluated.exceedsStock
                                    ? "border-rose-300"
                                    : "border-border-subtle"
                                }`}
                              />
                              {isEssence ? (
                                <div className="inline-flex shrink-0 rounded-lg bg-surface-muted p-0.5">
                                  {(["g", "kg"] as const).map((unit) => (
                                    <button
                                      key={unit}
                                      type="button"
                                      onClick={() =>
                                        handleUnitSwitch(row.itemId, unit)
                                      }
                                      disabled={isBusy}
                                      className={`h-10 min-w-9 rounded-md px-2 text-xs font-medium ${
                                        row.inputUnit === unit
                                          ? "bg-surface text-text-primary shadow-xs"
                                          : "text-text-secondary"
                                      }`}
                                    >
                                      {unit}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-text-secondary">
                                  Und
                                </span>
                              )}
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs text-text-secondary">
                              Precio ({isEssence ? "$/kg" : "$/Und"})
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.unitPriceUsdStr}
                              onChange={(event) =>
                                handlePriceChange(
                                  row.itemId,
                                  event.target.value,
                                )
                              }
                              disabled={isBusy}
                              className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none focus:border-brand-primary"
                            />
                          </div>
                        </div>

                        {(evaluated.error || evaluated.exceedsStock) && (
                          <p className="text-xs text-rose-700">
                            {evaluated.error ?? "Supera stock disponible en Bodega"}
                          </p>
                        )}

                        <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 text-sm">
                          <span className="text-text-secondary">Subtotal</span>
                          <span className="font-semibold tabular-nums text-text-primary">
                            {evaluated.lineTotalUsd !== null
                              ? formatUsd(evaluated.lineTotalUsd)
                              : "—"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </div>

        {/* Columna derecha: Resumen fijo + Observaciones + único CTA primario */}
        <aside className="rounded-lg border border-border-subtle bg-surface p-5 lg:sticky lg:top-6">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
            Resumen
          </h2>

          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-text-secondary">Destino</dt>
              <dd className="truncate font-medium text-text-primary">
                {selectedBranch ? selectedBranch.name : "Sin seleccionar"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-text-secondary">Ítems</dt>
              <dd className="font-medium tabular-nums text-text-primary">
                {summary.linesCount}
              </dd>
            </div>
          </dl>

          <div className="mt-4 border-t border-border-subtle pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-text-secondary">
                Total USD
              </span>
              <span className="font-display text-2xl font-semibold tabular-nums text-text-primary">
                {formatUsd(summary.totalUsd)}
              </span>
            </div>
          </div>

          <div className="mt-5">
            <label
              htmlFor="invoice-notes"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Observaciones
            </label>
            <textarea
              id="invoice-notes"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setSavedFeedback(false);
              }}
              disabled={isBusy}
              placeholder="Instrucciones de entrega u observaciones..."
              className="mt-2 w-full resize-none rounded-lg border border-border-subtle bg-surface px-3 py-2.5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
            />
          </div>

          {summary.hasStockShortages && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                {summary.shortageCount === 1
                  ? "1 línea supera el stock disponible en Bodega."
                  : `${summary.shortageCount} líneas superan el stock disponible en Bodega.`}
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleEmitInvoice}
            disabled={!canEmit}
            className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {busyAction === "emit" ? "Emitiendo envío..." : "Emitir envío"}
            </span>
          </button>
        </aside>
      </div>
    </div>
  );
}
