"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, ExternalLink, Loader2, X } from "lucide-react";
import { buildWhatsappInquiryUrl } from "@/lib/validators/catalog";
import { savePublicBrandSettings } from "@/services/catalog.service";
import type { PublicBrandSettings } from "@/types/catalog";

interface CatalogSettingsModalProps {
  settings: PublicBrandSettings;
  onClose: () => void;
  onSaved: (updated: PublicBrandSettings) => void;
}

export function CatalogSettingsModal({
  settings,
  onClose,
  onSaved,
}: CatalogSettingsModalProps) {
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [whatsappNumber, setWhatsappNumber] = useState(settings.whatsappNumber);
  const [catalogBaseUrl, setCatalogBaseUrl] = useState(settings.catalogBaseUrl);
  const [showPublicPricesGlobal, setShowPublicPricesGlobal] = useState(
    settings.showPublicPricesGlobal,
  );

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const whatsappPreviewUrl = buildWhatsappInquiryUrl(
    whatsappNumber,
    "Hola, me gustaría consultar por el catálogo de Montemar Parfums.",
  );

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
      const saved = await savePublicBrandSettings({
        companyName,
        whatsappNumber,
        catalogBaseUrl,
        showPublicPricesGlobal,
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar la configuración del catálogo.",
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
      aria-labelledby="catalog-settings-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="catalog-settings-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Configuración del catálogo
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
              htmlFor="settings-company-name"
              className="block text-sm font-medium text-text-primary"
            >
              Nombre comercial
            </label>
            <input
              id="settings-company-name"
              type="text"
              required
              disabled={saving}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Montemar Parfums"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="settings-whatsapp"
              className="block text-sm font-medium text-text-primary"
            >
              WhatsApp de consultas
            </label>
            <input
              id="settings-whatsapp"
              type="tel"
              disabled={saving}
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="+506 8888 9999"
              className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
            {whatsappPreviewUrl && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-text-secondary">
                <span className="truncate">
                  wa.me/{whatsappNumber.replace(/[^\d]/g, "")}
                </span>
                <a
                  href={whatsappPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-brand-primary hover:underline"
                >
                  <span>Probar</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="settings-catalog-url"
              className="block text-sm font-medium text-text-primary"
            >
              URL pública del catálogo (para QR)
            </label>
            <input
              id="settings-catalog-url"
              type="url"
              required
              disabled={saving}
              value={catalogBaseUrl}
              onChange={(e) => setCatalogBaseUrl(e.target.value)}
              placeholder="https://montemar-prod.web.app"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border-subtle bg-canvas/70 px-3.5 py-2.5 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={showPublicPricesGlobal}
              disabled={saving}
              onChange={(e) => setShowPublicPricesGlobal(e.target.checked)}
              className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
            />
            <span>Mostrar precios públicos en el catálogo</span>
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
              <span>Guardar</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
