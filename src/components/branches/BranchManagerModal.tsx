"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, X } from "lucide-react";
import {
  createBranchManagerSchema,
  updateBranchManagerSchema,
} from "@/lib/validators/auth";
import {
  createBranchManagerUser,
  updateBranchManagerAccess,
} from "@/services/branches.service";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";

interface BranchManagerModalProps {
  manager: UserProfile | null;
  branches: Branch[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function BranchManagerModal({
  manager,
  branches,
  onClose,
  onSaved,
}: BranchManagerModalProps) {
  const defaultBranchId =
    manager?.branchId ??
    branches.find((b) => b.active)?.id ??
    branches[0]?.id ??
    "";

  const [displayName, setDisplayName] = useState(manager?.displayName ?? "");
  const [email, setEmail] = useState(manager?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [active, setActive] = useState(manager?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isEditing = manager !== null;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    setSaving(true);
    try {
      if (isEditing && manager) {
        const parsed = updateBranchManagerSchema.safeParse({
          displayName,
          branchId,
          active,
        });
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
          );
          setSaving(false);
          return;
        }
        await updateBranchManagerAccess(manager.uid, parsed.data);
      } else {
        const parsed = createBranchManagerSchema.safeParse({
          displayName,
          email,
          password,
          branchId,
        });
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
          );
          setSaving(false);
          return;
        }
        await createBranchManagerUser(parsed.data);
      }

      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el encargado.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manager-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="manager-modal-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            {isEditing ? "Editar encargado" : "Nuevo encargado PDV"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="manager-name"
              className="block text-sm font-medium text-text-primary"
            >
              Nombre completo
            </label>
            <input
              id="manager-name"
              type="text"
              required
              disabled={saving}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Ej. Laura Gómez"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="manager-email"
              className="block text-sm font-medium text-text-primary"
            >
              Correo electrónico
            </label>
            <input
              id="manager-email"
              type="email"
              required
              disabled={saving || isEditing}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sucursal@montemarparfums.com"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none disabled:bg-surface-muted disabled:text-text-secondary"
            />
          </div>

          {!isEditing && (
            <div>
              <label
                htmlFor="manager-password"
                className="block text-sm font-medium text-text-primary"
              >
                Contraseña inicial
              </label>
              <div className="relative mt-1.5">
                <input
                  id="manager-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  disabled={saving}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pl-3.5 pr-11 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                  }
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-text-secondary hover:text-text-primary"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="manager-branch"
              className="block text-sm font-medium text-text-primary"
            >
              Punto de Venta
            </label>
            <select
              id="manager-branch"
              required
              disabled={saving || branches.length === 0}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              {branches.length === 0 ? (
                <option value="">Crea primero una sucursal</option>
              ) : (
                branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                    {branch.active ? "" : " — Inactiva"}
                  </option>
                ))
              )}
            </select>
          </div>

          {isEditing && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={active}
                disabled={saving}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
              />
              <span>Acceso activo</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || branches.length === 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {isEditing ? "Guardar cambios" : "Crear encargado"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
