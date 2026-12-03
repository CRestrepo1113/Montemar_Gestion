import QRCode from "qrcode";
import { normalizePublicHttpUrl } from "@/lib/validators/catalog";

export const DEFAULT_QR_PNG_SIZE_PX = 1024;
export const QR_BRAND_DARK_COLOR = "#022611";
export const QR_BRAND_LIGHT_COLOR = "#FFFFFF";

export interface CatalogQrOptions {
  width?: number;
  margin?: number;
}

/**
 * Resuelve y valida la URL pública destino del Código QR priorizando la URL
 * configurada en `settings_public/brand` y usando la variable de entorno pública
 * como respaldo seguro.
 */
export function resolveCatalogPublicUrl(
  configuredUrl?: string | null,
  fallbackEnvUrl?: string | null,
): string {
  const primary = configuredUrl?.trim() ?? "";
  if (primary.length > 0) {
    return normalizePublicHttpUrl(primary);
  }

  const fallback = fallbackEnvUrl?.trim() ?? "";
  if (fallback.length > 0) {
    return normalizePublicHttpUrl(fallback);
  }

  throw new Error(
    "Configura la URL pública del catálogo antes de generar el Código QR.",
  );
}

/**
 * Genera el Código QR en formato PNG de alta resolución (1024×1024 por defecto)
 * con corrección de errores nivel `H` y alto contraste `#022611` sobre `#FFFFFF`
 * para impresión en puntos de venta (HU-5.3).
 */
export async function generateCatalogQrDataUrl(
  catalogUrl: string,
  options: CatalogQrOptions = {},
): Promise<string> {
  const verifiedUrl = normalizePublicHttpUrl(catalogUrl);
  const width = options.width ?? DEFAULT_QR_PNG_SIZE_PX;
  const margin = options.margin ?? 2;

  return QRCode.toDataURL(verifiedUrl, {
    type: "image/png",
    width,
    margin,
    errorCorrectionLevel: "H",
    color: {
      dark: QR_BRAND_DARK_COLOR,
      light: QR_BRAND_LIGHT_COLOR,
    },
  });
}

/**
 * Genera el Código QR en formato SVG vectorial (ideal para imprenta o previsualización nítida).
 */
export async function generateCatalogQrSvg(
  catalogUrl: string,
  options: Pick<CatalogQrOptions, "margin"> = {},
): Promise<string> {
  const verifiedUrl = normalizePublicHttpUrl(catalogUrl);
  const margin = options.margin ?? 2;

  return QRCode.toString(verifiedUrl, {
    type: "svg",
    margin,
    errorCorrectionLevel: "H",
    color: {
      dark: QR_BRAND_DARK_COLOR,
      light: QR_BRAND_LIGHT_COLOR,
    },
  });
}

function triggerBrowserDownload(href: string, fileName: string): void {
  if (typeof document === "undefined") {
    throw new Error("La descarga de archivos requiere un navegador activo.");
  }

  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener noreferrer";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function downloadCatalogQrPng(
  catalogUrl: string,
  fileName: string = "Montemar-Catalogo-QR.png",
): Promise<string> {
  const dataUrl = await generateCatalogQrDataUrl(catalogUrl, {
    width: DEFAULT_QR_PNG_SIZE_PX,
    margin: 2,
  });
  triggerBrowserDownload(dataUrl, fileName);
  return dataUrl;
}

export async function downloadCatalogQrSvg(
  catalogUrl: string,
  fileName: string = "Montemar-Catalogo-QR.svg",
): Promise<string> {
  const svgMarkup = await generateCatalogQrSvg(catalogUrl, { margin: 2 });
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  try {
    triggerBrowserDownload(objectUrl, fileName);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  return svgMarkup;
}
