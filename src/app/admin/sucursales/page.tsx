"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Pencil,
  Plus,
  RefreshCw,
  Store,
  UserPlus,
  Users,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { AdminShell } from "@/components/layout/AdminShell";
import { BranchFormModal } from "@/components/branches/BranchFormModal";
import { BranchManagerModal } from "@/components/branches/BranchManagerModal";
import {
  listBranchManagers,
  listBranches,
  toggleBranchActive,
  updateBranchManagerAccess,
} from "@/services/branches.service";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";

type ActiveSegment = "branches" | "managers";

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
      Activo
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
      Inactivo
    </span>
  );
}

export default function AdminBranchesPage() {
  const [segment, setSegment] = useState<ActiveSegment>("branches");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [managers, setManagers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);

  const [managerModalOpen, setManagerModalOpen] = useState(false);
  const [editingManager, setEditingManager] = useState<UserProfile | null>(
    null,
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedBranches, loadedManagers] = await Promise.all([
        listBranches(),
        listBranchManagers(),
      ]);
      setBranches(loadedBranches);
      setManagers(loadedManagers);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar los Puntos de Venta.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listBranches(), listBranchManagers()])
      .then(([loadedBranches, loadedManagers]) => {
        if (cancelled) return;
        setBranches(loadedBranches);
        setManagers(loadedManagers);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar los Puntos de Venta.",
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
  }, []);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches) {
      map.set(branch.id, `${branch.name} (${branch.code})`);
    }
    return map;
  }, [branches]);

  async function handleToggleBranch(branch: Branch) {
    setBusyId(branch.id);
    setError(null);
    try {
      await toggleBranchActive(branch.id, !branch.active);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar la sucursal.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleManager(manager: UserProfile) {
    if (!manager.branchId) return;
    setBusyId(manager.uid);
    setError(null);
    try {
      await updateBranchManagerAccess(manager.uid, {
        displayName: manager.displayName,
        branchId: manager.branchId,
        active: !manager.active,
      });
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar el estado del encargado.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Puntos de Venta
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setEditingManager(null);
                setManagerModalOpen(true);
              }}
              disabled={branches.length === 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UserPlus
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>Nuevo encargado</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingBranch(null);
                setBranchModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nuevo PDV</span>
            </button>
          </div>
        </div>

        {/* Segmented Control */}
        <div
          role="tablist"
          aria-label="Secciones de Puntos de Venta"
          className="mt-6 inline-flex rounded-lg bg-surface-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={segment === "branches"}
            onClick={() => setSegment("branches")}
            className={`min-h-11 rounded-md px-4 text-sm font-medium transition-colors ${
              segment === "branches"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            Sucursales ({branches.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={segment === "managers"}
            onClick={() => setSegment("managers")}
            className={`min-h-11 rounded-md px-4 text-sm font-medium transition-colors ${
              segment === "managers"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            Encargados ({managers.length})
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {loading ? (
          <div className="mt-5 space-y-3" aria-busy="true">
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-16 animate-pulse rounded-lg bg-surface-muted" />
          </div>
        ) : segment === "branches" ? (
          branches.length === 0 ? (
            <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
              <Store
                className="mx-auto h-7 w-7 text-text-secondary/70"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-text-primary">
                Aún no hay Puntos de Venta registrados
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingBranch(null);
                  setBranchModalOpen(true);
                }}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo PDV
              </button>
            </section>
          ) : (
            <div className="mt-5">
              {/* Tabla escritorio */}
              <div className="hidden overflow-hidden rounded-lg border border-border-subtle bg-surface md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface-muted/60 text-xs uppercase tracking-[0.08em] text-text-secondary">
                      <th className="px-4 py-3 font-medium">Sucursal</th>
                      <th className="px-4 py-3 font-medium">Código</th>
                      <th className="px-4 py-3 font-medium">Contacto</th>
                      <th className="px-4 py-3 font-medium">Estado</th>
                      <th className="px-4 py-3 text-right font-medium">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {branches.map((branch) => (
                      <tr key={branch.id} className="hover:bg-surface-muted/35">
                        <td className="px-4 py-3.5 font-medium text-text-primary">
                          <div>{branch.name}</div>
                          {branch.address && (
                            <div className="text-xs font-normal text-text-secondary">
                              {branch.address}
                            </div>
                          )}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-text-secondary">
                          {branch.code}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-text-secondary">
                          {branch.phone || "—"}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge active={branch.active} />
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBranch(branch);
                                setBranchModalOpen(true);
                              }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={busyId === branch.id}
                              onClick={() => void handleToggleBranch(branch)}
                              className="inline-flex min-h-9 items-center rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                            >
                              {branch.active ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Tarjetas móvil */}
              <div className="space-y-3 md:hidden">
                {branches.map((branch) => (
                  <article
                    key={branch.id}
                    className="rounded-lg border border-border-subtle bg-surface p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="font-medium text-text-primary">
                          {branch.name}
                        </h2>
                        <p className="tabular-nums mt-0.5 text-xs text-text-secondary">
                          {branch.code}
                          {branch.phone ? ` · ${branch.phone}` : ""}
                        </p>
                      </div>
                      <StatusBadge active={branch.active} />
                    </div>
                    {branch.address && (
                      <p className="mt-2 text-xs text-text-secondary">
                        {branch.address}
                      </p>
                    )}
                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBranch(branch);
                          setBranchModalOpen(true);
                        }}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={busyId === branch.id}
                        onClick={() => void handleToggleBranch(branch)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-secondary hover:bg-surface-muted"
                      >
                        {branch.active ? "Desactivar" : "Activar"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )
        ) : managers.length === 0 ? (
          <section className="mt-5 rounded-lg border border-border-subtle bg-surface px-6 py-12 text-center">
            <Users
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Aún no hay encargados asignados
            </p>
            {branches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setEditingManager(null);
                  setManagerModalOpen(true);
                }}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Nuevo encargado
              </button>
            )}
          </section>
        ) : (
          <div className="mt-5">
            {/* Tabla escritorio encargados */}
            <div className="hidden overflow-hidden rounded-lg border border-border-subtle bg-surface md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-surface-muted/60 text-xs uppercase tracking-[0.08em] text-text-secondary">
                    <th className="px-4 py-3 font-medium">Encargado</th>
                    <th className="px-4 py-3 font-medium">Correo</th>
                    <th className="px-4 py-3 font-medium">Sucursal</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {managers.map((manager) => (
                    <tr key={manager.uid} className="hover:bg-surface-muted/35">
                      <td className="px-4 py-3.5 font-medium text-text-primary">
                        {manager.displayName}
                      </td>
                      <td className="px-4 py-3.5 text-text-secondary">
                        {manager.email}
                      </td>
                      <td className="px-4 py-3.5 text-text-primary">
                        {(manager.branchId &&
                          branchNameById.get(manager.branchId)) ||
                          "Sin asignar"}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge active={manager.active} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingManager(manager);
                              setManagerModalOpen(true);
                            }}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busyId === manager.uid}
                            onClick={() => void handleToggleManager(manager)}
                            className="inline-flex min-h-9 items-center rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                          >
                            {manager.active ? "Desactivar" : "Activar"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Tarjetas móvil encargados */}
            <div className="space-y-3 md:hidden">
              {managers.map((manager) => (
                <article
                  key={manager.uid}
                  className="rounded-lg border border-border-subtle bg-surface p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-medium text-text-primary">
                        {manager.displayName}
                      </h2>
                      <p className="truncate text-xs text-text-secondary">
                        {manager.email}
                      </p>
                    </div>
                    <StatusBadge active={manager.active} />
                  </div>
                  <p className="mt-2 text-xs text-text-primary">
                    {(manager.branchId &&
                      branchNameById.get(manager.branchId)) ||
                      "Sin asignar"}
                  </p>
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingManager(manager);
                        setManagerModalOpen(true);
                      }}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={busyId === manager.uid}
                      onClick={() => void handleToggleManager(manager)}
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-secondary hover:bg-surface-muted"
                    >
                      {manager.active ? "Desactivar" : "Activar"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {branchModalOpen && (
          <BranchFormModal
            key={editingBranch?.id ?? "new-branch"}
            branch={editingBranch}
            onClose={() => setBranchModalOpen(false)}
            onSaved={loadData}
          />
        )}

        {managerModalOpen && (
          <BranchManagerModal
            key={editingManager?.uid ?? "new-manager"}
            manager={editingManager}
            branches={branches}
            onClose={() => setManagerModalOpen(false)}
            onSaved={loadData}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
