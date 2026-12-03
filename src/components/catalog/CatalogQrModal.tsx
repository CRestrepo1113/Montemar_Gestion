"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Settings,
  X,
} from "lucide-react";
import {
  downloadCatalogQrPng,
  downloadCatalogQrSvg,
  generateCatalogQrDataUrl,
  resolveCatalogPublicUrl,
} from "@/lib/catalog/qr-generator";
import type { PublicBrandSettings } from "@/types/catalog";

interface CatalogQrModalProps {
  settings: PublicBrandSettings;
  onClose: () => void;
  onOpenSettings: () => void;
}

interface QrRenderState {
  forUrl: string;
  dataUrl: string | null;
  error: string | null;
}

export function CatalogQrModal({
  settings,
  onClose,
  onOpenSettings,
}: CatalogQrModalProps) {
  const urlResolution = useMemo(() => {
    try {
      const targetUrl = resolveCatalogPublicUrl(
        settings.catalogBaseUrl,
        typeof window !== "undefined" ? window.location.origin : "",
      );
      return { url: targetUrl, error: null as string | null };
    } catch (err) {
      return {
        url: null as string | null,
        error:
          err instanceof Error
            ? err.message
            : "Configura una URL pública válida antes de generar el Código QR.",
      };
    }
  }, [settings.catalogBaseUrl]);

  const resolvedUrl = urlResolution.url;

  const [qrState, setQrState] = useState<QrRenderState>({
    forUrl: "",
    dataUrl: null,
    error: null,
  });
  const [downloading, setDownloading] = useState<"png" | "svg" | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!resolvedUrl) return;
    let cancelled = false;

    generateCatalogQrDataUrl(resolvedUrl, { width: 512, margin: 2 })
      .then((dataUrl) => {
        if (!cancelled) {
          setQrState({ forUrl: resolvedUrl, dataUrl, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setQrState({
            forUrl: resolvedUrl,
            dataUrl: null,
            error:
              err instanceof Error
                ? err.message
                : "No fue posible generar el Código QR.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [resolvedUrl]);

  const loading = resolvedUrl !== null && qrState.forUrl !== resolvedUrl;
  const qrDataUrl =
    resolvedUrl !== null && qrState.forUrl === resolvedUrl
      ? qrState.dataUrl
      : null;
  const error =
    actionError ??
    urlResolution.error ??
    (resolvedUrl !== null && qrState.forUrl === resolvedUrl
      ? qrState.error
      : null);

  const isLocalUrl =
    resolvedUrl !== null &&
    (resolvedUrl.includes("localhost") || resolvedUrl.includes("127.0.0.1"));

  async function handleCopyUrl() {
    if (!resolvedUrl) return;
    setActionError(null);
    try {
      await navigator.clipboard.writeText(resolvedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError("No se pudo copiar el enlace al portapapeles.");
    }
  }

  async function handleDownloadPng() {
    if (!resolvedUrl) return;
    setDownloading("png");
    setActionError(null);
    try {
      await downloadCatalogQrPng(resolvedUrl, "Montemar-Catalogo-QR.png");
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "No fue posible descargar el Código QR en PNG.",
      );
    } finally {
      setDownloading(null);
    }
  }

  async function handleDownloadSvg() {
    if (!resolvedUrl) return;
    setDownloading("svg");
    setActionError(null);
    try {
      await downloadCatalogQrSvg(resolvedUrl, "Montemar-Catalogo-QR.svg");
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "No fue posible descargar el Código QR en SVG.",
      );
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-qr-title"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="catalog-qr-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Código QR del catálogo
          </h2>
          <button
            type="button"
            onClick={onClose}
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

        <div className="mt-5 flex flex-col items-center rounded-xl border border-border-subtle bg-canvas p-6">
          {loading ? (
            <div className="h-56 w-56 animate-pulse rounded-lg bg-surface-muted" />
          ) : qrDataUrl ? (
            <div className="rounded-xl border border-border-subtle bg-white p-4">
              <Image
                src={qrDataUrl}
                alt={`Código QR de ${settings.companyName}`}
                width={224}
                height={224}
                unoptimized
                className="h-56 w-56 object-contain"
              />
            </div>
          ) : null}

          <p className="mt-4 font-display text-base font-semibold text-brand-primary">
            {settings.companyName}
          </p>

          {resolvedUrl && (
            <div className="mt-2 flex w-full items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">
                {resolvedUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                aria-label="Copiar enlace"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-text-primary hover:bg-surface-muted"
              >
                {copied ? (
                  <>
                    <Check
                      className="h-3.5 w-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
              <a
                href={resolvedUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Abrir catálogo público"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          )}

          {isLocalUrl && (
            <div className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <span>URL local detectada. Actualízala para imprimir.</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="inline-flex shrink-0 items-center gap-1 font-medium underline"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cambiar</span>
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={!resolvedUrl || downloading !== null}
            onClick={() => void handleDownloadSvg()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted disabled:opacity-50"
          >
            {downloading === "svg" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
            )}
            <span>SVG</span>
          </button>

          <button
            type="button"
            disabled={!resolvedUrl || downloading !== null}
            onClick={() => void handleDownloadPng()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
          >
            {downloading === "png" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Descargar PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
