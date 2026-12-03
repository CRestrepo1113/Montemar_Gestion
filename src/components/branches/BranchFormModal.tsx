"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import { branchInputSchema } from "@/lib/validators/branch";
import { createBranch, updateBranch } from "@/services/branches.service";
import type { Branch } from "@/types/branch";

interface BranchFormModalProps {
  branch: Branch | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function BranchFormModal({
  branch,
  onClose,
  onSaved,
}: BranchFormModalProps) {
  const [name, setName] = useState(branch?.name ?? "");
  const [code, setCode] = useState(branch?.code ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [active, setActive] = useState(branch?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

    const parsed = branchInputSchema.safeParse({
      name,
      code,
      address,
      phone,
      active,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
      );
      return;
    }

    setSaving(true);
    try {
      if (branch) {
        await updateBranch(branch.id, parsed.data);
      } else {
        await createBranch(parsed.data);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No fue posible guardar el PDV.",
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
      aria-labelledby="branch-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="branch-modal-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            {branch ? "Editar Punto de Venta" : "Nuevo Punto de Venta"}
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
              htmlFor="branch-name"
              className="block text-sm font-medium text-text-primary"
            >
              Nombre
            </label>
            <input
              id="branch-name"
              type="text"
              required
              disabled={saving}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Sucursal Centro"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="branch-code"
                className="block text-sm font-medium text-text-primary"
              >
                Código
              </label>
              <input
                id="branch-code"
                type="text"
                required
                disabled={saving}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="PDV-01"
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm uppercase text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="branch-phone"
                className="block text-sm font-medium text-text-primary"
              >
                Teléfono
              </label>
              <input
                id="branch-phone"
                type="tel"
                disabled={saving}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Opcional"
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="branch-address"
              className="block text-sm font-medium text-text-primary"
            >
              Dirección
            </label>
            <input
              id="branch-address"
              type="text"
              disabled={saving}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Opcional"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={active}
              disabled={saving}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
            />
            <span>Sucursal activa</span>
          </label>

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
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {branch ? "Guardar cambios" : "Crear PDV"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
