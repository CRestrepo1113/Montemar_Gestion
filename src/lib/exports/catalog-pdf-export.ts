import { jsPDF } from "jspdf";
import {
  PUBLIC_CATALOG_SECTIONS,
  shouldDisplayPublicPrice,
} from "@/lib/catalog/public-catalog-helpers";
import {
  loadBrandLogoDataUrl,
  MONTEMAR_PDF_COLORS,
  triggerBlobDownload,
} from "@/lib/exports/pdf-brand-helpers";
import { sanitizeExportFilename } from "@/lib/exports/spreadsheet-sanitizer";
import { formatUsd } from "@/lib/inventory/units-and-money";
import type { CatalogPublicItem, PublicBrandSettings } from "@/types/catalog";
import {
  FRAGRANCE_INTENSITY_LABELS,
  FRAGRANCE_OCCASION_LABELS,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDER_LABELS,
  type InventoryCategory,
} from "@/types/inventory";

/** Límite máximo de peso del catálogo PDF descargable (`docs/01_PRD.md §1`, `QA-08`). */
export const CATALOG_PDF_MAX_BYTES = 5 * 1024 * 1024;

const PHOTO_CARD_CANVAS_HEX = "#FAF9F6";
const IMAGE_FETCH_TIMEOUT_MS = 10_000;
const IMAGE_LOAD_CONCURRENCY = 4;
const IMAGE_CACHE_MAX_ENTRIES = 300;
const PAGE_MARGIN_X = 14;
const HEADER_BOTTOM_Y = 23;
const FOOTER_TOP_Y = 264;

export type CatalogPdfProgressStage =
  | "preparing"
  | "loading_images"
  | "rendering"
  | "finalizing"
  | "done";

export interface CatalogPdfProgress {
  stage: CatalogPdfProgressStage;
  completed: number;
  total: number;
  percent: number;
  message: string;
}

export interface CatalogPdfImageAsset {
  dataUrl: string;
  format: "JPEG" | "PNG";
  width: number;
  height: number;
  alias?: string;
}

export interface CatalogPdfImageLoadOptions {
  maxDimensionPx: number;
  quality: number;
  backgroundHex: string;
  signal?: AbortSignal;
}

export type CatalogPdfImageLoader = (
  imageUrl: string,
  options: CatalogPdfImageLoadOptions,
) => Promise<CatalogPdfImageAsset | null>;

export interface CatalogPdfSectionGroup {
  section: InventoryCategory;
  label: string;
  fullLabel: string;
  items: CatalogPublicItem[];
}

export interface CatalogPdfImageProfile {
  maxDimensionPx: number;
  quality: number;
}

export interface CatalogPdfBuildOptions {
  items: ReadonlyArray<CatalogPublicItem>;
  settings: PublicBrandSettings;
  sections: ReadonlyArray<InventoryCategory>;
  generatedAt?: Date;
  logoDataUrl?: string | null;
  imageLoader?: CatalogPdfImageLoader;
  onProgress?: (progress: CatalogPdfProgress) => void;
  signal?: AbortSignal;
  compress?: boolean;
}

export interface CatalogPdfBuildResult {
  doc: jsPDF;
  bytes: Uint8Array;
  sizeBytes: number;
  fileName: string;
  pageCount: number;
  includedSections: InventoryCategory[];
  includedItemCount: number;
  embeddedImageCount: number;
  skippedImageCount: number;
}

export class CatalogPdfAbortError extends Error {
  constructor(message = "La generación del catálogo PDF fue cancelada.") {
    super(message);
    this.name = "CatalogPdfAbortError";
  }
}

const browserImageCache = new Map<string, CatalogPdfImageAsset | null>();

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CatalogPdfAbortError();
  }
}

async function yieldToMainThread(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Normaliza cadenas para fuentes estándar PDF (WinAnsi / Latin-1) evitando
 * glifos corruptos si alguna ficha contiene caracteres no imprimibles o emojis.
 */
export function sanitizePdfText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  return value
    .replace(/\r\n|\r|\n/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[^\u0020-\u007E\u00A1-\u00FF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isSafePublicImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function choosePdfImageCompressionProfile(
  photoItemCount: number,
  compactFallback = false,
): CatalogPdfImageProfile {
  if (compactFallback) {
    if (photoItemCount <= 30) {
      return { maxDimensionPx: 260, quality: 0.62 };
    }
    if (photoItemCount <= 80) {
      return { maxDimensionPx: 220, quality: 0.54 };
    }
    return { maxDimensionPx: 180, quality: 0.46 };
  }

  if (photoItemCount <= 24) {
    return { maxDimensionPx: 420, quality: 0.8 };
  }
  if (photoItemCount <= 60) {
    return { maxDimensionPx: 360, quality: 0.74 };
  }
  if (photoItemCount <= 120) {
    return { maxDimensionPx: 300, quality: 0.66 };
  }
  return { maxDimensionPx: 250, quality: 0.58 };
}

/**
 * Agrupa los ítems publicados en el orden editorial Montemar respetando
 * estrictamente las secciones solicitadas.
 */
export function selectCatalogPdfItemsBySection(
  items: ReadonlyArray<CatalogPublicItem>,
  requestedSections: ReadonlyArray<InventoryCategory>,
): CatalogPdfSectionGroup[] {
  const selectedSet = new Set<InventoryCategory>(requestedSections);
  const groups: CatalogPdfSectionGroup[] = [];

  for (const meta of PUBLIC_CATALOG_SECTIONS) {
    if (!selectedSet.has(meta.key)) {
      continue;
    }

    const sectionItems = items.filter(
      (item) => item.isPublished && item.category === meta.key,
    );

    if (sectionItems.length === 0) {
      continue;
    }

    const sorted =
      meta.key === "ESENCIA"
        ? [...sectionItems].sort((a, b) =>
            a.displayName.localeCompare(b.displayName, "es"),
          )
        : [...sectionItems].sort((a, b) => {
            if (a.sortOrder !== b.sortOrder) {
              return a.sortOrder - b.sortOrder;
            }
            return a.displayName.localeCompare(b.displayName, "es");
          });

    groups.push({
      section: meta.key,
      label: meta.label,
      fullLabel: meta.fullLabel,
      items: sorted,
    });
  }

  return groups;
}

export function buildCatalogPdfFilename(
  includedSections: ReadonlyArray<InventoryCategory>,
  companyName: string = "Montemar Parfums",
): string {
  const brandSlug = sanitizeExportFilename(companyName.split(" ")[0] ?? "Montemar");

  if (includedSections.length === 1) {
    const singleMeta = PUBLIC_CATALOG_SECTIONS.find(
      (sec) => sec.key === includedSections[0],
    );
    const sectionLabel = singleMeta?.fullLabel ?? includedSections[0] ?? "Seccion";
    return `${sanitizeExportFilename(`${brandSlug}_Catalogo_${sectionLabel}`)}.pdf`;
  }

  if (includedSections.length >= PUBLIC_CATALOG_SECTIONS.length) {
    return `${sanitizeExportFilename(`${brandSlug}_Catalogo_Completo`)}.pdf`;
  }

  const labels = includedSections
    .map(
      (key) =>
        PUBLIC_CATALOG_SECTIONS.find((sec) => sec.key === key)?.label ?? key,
    )
    .join("_");
  return `${sanitizeExportFilename(`${brandSlug}_Catalogo_${labels}`)}.pdf`;
}

export function formatCatalogPdfFileSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return "0 KB";
  }
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatEditorialDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  return `${day}/${month}/${year}`;
}

function formatWhatsappDisplay(whatsappNumber: string): string {
  const digits = whatsappNumber.replace(/\D/g, "");
  return digits.length >= 8 ? `+${digits}` : "";
}

function clampLines(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = sanitizePdfText(text);
  if (clean.length === 0 || maxLines <= 0) {
    return [];
  }

  const lines = doc.splitTextToSize(clean, maxWidth) as string[];
  if (lines.length <= maxLines) {
    return lines;
  }

  const sliced = lines.slice(0, maxLines);
  const lastIndex = sliced.length - 1;
  const lastLine = sliced[lastIndex] ?? "";
  let truncated = lastLine;
  while (
    truncated.length > 1 &&
    doc.getTextWidth(`${truncated}...`) > maxWidth
  ) {
    truncated = truncated.slice(0, -1).trimEnd();
  }
  sliced[lastIndex] = `${truncated}...`;
  return sliced;
}

function setBrowserImageCacheEntry(
  key: string,
  value: CatalogPdfImageAsset | null,
): void {
  if (browserImageCache.size >= IMAGE_CACHE_MAX_ENTRIES) {
    const oldestKey = browserImageCache.keys().next().value;
    if (typeof oldestKey === "string") {
      browserImageCache.delete(oldestKey);
    }
  }
  browserImageCache.set(key, value);
}

async function decodeBlobToCanvasAsset(
  blob: Blob,
  options: CatalogPdfImageLoadOptions,
): Promise<CatalogPdfImageAsset | null> {
  if (typeof document === "undefined") {
    return null;
  }

  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    let source: CanvasImageSource;
    let naturalWidth = 0;
    let naturalHeight = 0;

    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(blob);
        source = bitmap;
        naturalWidth = bitmap.width;
        naturalHeight = bitmap.height;
      } catch {
        bitmap = null;
        source = await loadBlobViaHtmlImage(blob, (url) => {
          objectUrl = url;
        });
        const htmlImg = source as HTMLImageElement;
        naturalWidth = htmlImg.naturalWidth;
        naturalHeight = htmlImg.naturalHeight;
      }
    } else {
      source = await loadBlobViaHtmlImage(blob, (url) => {
        objectUrl = url;
      });
      const htmlImg = source as HTMLImageElement;
      naturalWidth = htmlImg.naturalWidth;
      naturalHeight = htmlImg.naturalHeight;
    }

    if (naturalWidth <= 0 || naturalHeight <= 0) {
      return null;
    }

    const scale = Math.min(
      1,
      options.maxDimensionPx / Math.max(naturalWidth, naturalHeight),
    );
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return null;
    }

    // Relleno marfil suave coincidente con el marco de la tarjeta en PDF para fundir transparencia WebP
    ctx.fillStyle = options.backgroundHex;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    const dataUrl = canvas.toDataURL("image/jpeg", options.quality);
    if (!dataUrl.startsWith("data:image/jpeg")) {
      return null;
    }

    return {
      dataUrl,
      format: "JPEG",
      width: targetWidth,
      height: targetHeight,
    };
  } catch {
    return null;
  } finally {
    if (bitmap) {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function loadBlobViaHtmlImage(
  blob: Blob,
  registerObjectUrl: (url: string) => void,
): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  registerObjectUrl(url);

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo decodificar la imagen."));
    img.src = url;
  });
}

/**
 * Cargador predeterminado en navegador: descarga imágenes WebP/PNG remotas
 * permitidas, las adapta a JPEG ligero sobre `#FAF9F6` y cachea por sesión.
 */
export async function browserCatalogImageLoader(
  imageUrl: string,
  options: CatalogPdfImageLoadOptions,
): Promise<CatalogPdfImageAsset | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  if (!isSafePublicImageUrl(imageUrl)) {
    return null;
  }

  const cacheKey = `${imageUrl}|${options.maxDimensionPx}|${options.quality}|${options.backgroundHex}`;
  if (browserImageCache.has(cacheKey)) {
    return browserImageCache.get(cacheKey) ?? null;
  }

  throwIfAborted(options.signal);

  const timeoutController = new AbortController();
  const timerId = window.setTimeout(() => {
    timeoutController.abort();
  }, IMAGE_FETCH_TIMEOUT_MS);

  const onParentAbort = () => timeoutController.abort();
  options.signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    const fetchFn = globalThis.fetch.bind(globalThis);
    const response = await fetchFn(imageUrl, {
      mode: "cors",
      credentials: "omit",
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      setBrowserImageCacheEntry(cacheKey, null);
      return null;
    }

    const blob = await response.blob();
    throwIfAborted(options.signal);

    const asset = await decodeBlobToCanvasAsset(blob, options);
    setBrowserImageCacheEntry(cacheKey, asset);
    return asset;
  } catch (err) {
    if (options.signal?.aborted) {
      throw new CatalogPdfAbortError();
    }
    void err;
    setBrowserImageCacheEntry(cacheKey, null);
    return null;
  } finally {
    window.clearTimeout(timerId);
    options.signal?.removeEventListener("abort", onParentAbort);
  }
}

async function loadImagesForPhotoGroups(
  groups: ReadonlyArray<CatalogPdfSectionGroup>,
  profile: CatalogPdfImageProfile,
  imageLoader: CatalogPdfImageLoader,
  onProgress?: (progress: CatalogPdfProgress) => void,
  signal?: AbortSignal,
): Promise<{
  imageMap: Map<string, CatalogPdfImageAsset>;
  embeddedImageCount: number;
  skippedImageCount: number;
}> {
  const uniqueUrls: string[] = [];
  const seen = new Set<string>();

  for (const group of groups) {
    if (group.section === "ESENCIA") {
      continue;
    }
    for (const item of group.items) {
      const trimmed = item.imageUrl.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        uniqueUrls.push(trimmed);
      }
    }
  }

  const imageMap = new Map<string, CatalogPdfImageAsset>();
  let skippedImageCount = 0;

  if (uniqueUrls.length === 0) {
    return { imageMap, embeddedImageCount: 0, skippedImageCount: 0 };
  }

  let completed = 0;
  let nextIndex = 0;

  onProgress?.({
    stage: "loading_images",
    completed: 0,
    total: uniqueUrls.length,
    percent: 8,
    message: `Optimizando imágenes (0 de ${uniqueUrls.length})`,
  });

  const workerCount = Math.min(IMAGE_LOAD_CONCURRENCY, uniqueUrls.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < uniqueUrls.length) {
      throwIfAborted(signal);
      const currentUrl = uniqueUrls[nextIndex];
      nextIndex++;
      if (!currentUrl) {
        continue;
      }

      const asset = await imageLoader(currentUrl, {
        maxDimensionPx: profile.maxDimensionPx,
        quality: profile.quality,
        backgroundHex: PHOTO_CARD_CANVAS_HEX,
        signal,
      });

      if (asset) {
        imageMap.set(currentUrl, {
          ...asset,
          alias: asset.alias ?? `catalog_img_${imageMap.size + 1}`,
        });
      } else {
        skippedImageCount++;
      }

      completed++;
      const percent = 8 + Math.round((completed / uniqueUrls.length) * 57);
      onProgress?.({
        stage: "loading_images",
        completed,
        total: uniqueUrls.length,
        percent,
        message: `Optimizando imágenes (${completed} de ${uniqueUrls.length})`,
      });

      if (completed % 4 === 0) {
        await yieldToMainThread();
      }
    }
  });

  await Promise.all(workers);

  return {
    imageMap,
    embeddedImageCount: imageMap.size,
    skippedImageCount,
  };
}

function drawCoverPage(
  doc: jsPDF,
  params: {
    settings: PublicBrandSettings;
    groups: ReadonlyArray<CatalogPdfSectionGroup>;
    logoDataUrl: string | null;
    generatedAt: Date;
  },
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const centerX = pageWidth / 2;

  // Fondo sólido Verde Bosque Profundo (#022611)
  doc.setFillColor(...MONTEMAR_PDF_COLORS.brandPrimary);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  // Marco editorial fino en dorado (#EAC559)
  doc.setDrawColor(...MONTEMAR_PDF_COLORS.brandAccent);
  doc.setLineWidth(0.45);
  doc.rect(11, 11, pageWidth - 22, pageHeight - 22, "S");

  doc.setLineWidth(0.18);
  doc.rect(13.5, 13.5, pageWidth - 27, pageHeight - 27, "S");

  // Logotipo centrado o wordmark editorial dorado
  let cursorY = 76;
  if (params.logoDataUrl) {
    // Aspect ratio oficial de logo-nombre.png: 4777x3117 (~1.5326:1)
    const logoWidth = 88;
    const logoHeight = Number((logoWidth / 1.5326).toFixed(2));
    doc.addImage(
      params.logoDataUrl,
      "PNG",
      centerX - logoWidth / 2,
      46,
      logoWidth,
      logoHeight,
    );
    cursorY = 46 + logoHeight + 20;
  } else {
    doc.setFont("times", "bold");
    doc.setFontSize(26);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccent);
    doc.text(
      sanitizePdfText(params.settings.companyName).toUpperCase(),
      centerX,
      88,
      { align: "center" },
    );
    cursorY = 104;
  }

  // Filete dorado horizontal
  doc.setFillColor(...MONTEMAR_PDF_COLORS.brandAccent);
  doc.rect(centerX - 24, cursorY, 48, 0.7, "F");

  // Título editorial de la edición
  cursorY += 18;
  doc.setFont("times", "bold");
  doc.setFontSize(24);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.surfaceWhite);
  const coverTitle =
    params.groups.length === 1
      ? sanitizePdfText(params.groups[0]?.fullLabel ?? "Catálogo Digital")
      : "Catálogo de Colección";
  doc.text(coverTitle, centerX, cursorY, { align: "center" });

  // Subtítulo limpio de secciones incluidas
  cursorY += 12;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccent);
  const sectionsLine =
    params.groups.length === 1
      ? `CATÁLOGO OFICIAL · ${params.groups[0]?.items.length ?? 0} REFERENCIAS`
      : params.groups
          .map((group) => sanitizePdfText(group.fullLabel).toUpperCase())
          .join("  ·  ");
  const wrappedSections = clampLines(doc, sectionsLine, pageWidth - 52, 2);
  doc.text(wrappedSections, centerX, cursorY, { align: "center" });

  // Sumario sobrio de secciones si hay más de una
  if (params.groups.length > 1) {
    let summaryY = cursorY + 24;
    const boxWidth = 112;
    const startX = centerX - boxWidth / 2;

    doc.setDrawColor(...MONTEMAR_PDF_COLORS.brandAccent);
    doc.setLineWidth(0.2);

    for (const group of params.groups) {
      doc.setFont("times", "normal");
      doc.setFontSize(11);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.canvasSoft);
      doc.text(sanitizePdfText(group.fullLabel), startX, summaryY);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccent);
      doc.text(`${group.items.length}`, startX + boxWidth, summaryY, {
        align: "right",
      });

      doc.line(startX, summaryY + 3, startX + boxWidth, summaryY + 3);
      summaryY += 11;
    }
  }

  // Pie de portada: fecha, WhatsApp y URL pública
  const footerLines: string[] = [
    `Edición ${formatEditorialDate(params.generatedAt)}`,
  ];
  const whatsappDisplay = formatWhatsappDisplay(params.settings.whatsappNumber);
  if (whatsappDisplay) {
    footerLines.push(`WhatsApp: ${whatsappDisplay}`);
  }
  const publicUrl = sanitizePdfText(params.settings.catalogBaseUrl);
  if (publicUrl) {
    footerLines.push(publicUrl);
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(223, 229, 224);
  const baseFooterY = pageHeight - 24 - (footerLines.length - 1) * 5.2;
  footerLines.forEach((line, idx) => {
    doc.text(line, centerX, baseFooterY + idx * 5.2, { align: "center" });
  });
}

function drawInteriorPageHeader(
  doc: jsPDF,
  sectionTitle: string,
  companyName: string,
): void {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Fondo blanco limpio editorial
  doc.setFillColor(...MONTEMAR_PDF_COLORS.surfaceWhite);
  doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), "F");

  // Título de sección izquierda en Verde Bosque Profundo (#022611)
  doc.setFont("times", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.brandPrimary);
  doc.text(sanitizePdfText(sectionTitle), PAGE_MARGIN_X, 16.5);

  // Marca discreta derecha en dorado bronce accesible (#8C6B14)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccentText);
  doc.text(
    sanitizePdfText(companyName).toUpperCase(),
    pageWidth - PAGE_MARGIN_X,
    16,
    { align: "right" },
  );

  // Línea sutil + acento dorado corto
  doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
  doc.setLineWidth(0.3);
  doc.line(PAGE_MARGIN_X, 20.5, pageWidth - PAGE_MARGIN_X, 20.5);

  doc.setFillColor(...MONTEMAR_PDF_COLORS.brandAccent);
  doc.rect(PAGE_MARGIN_X, 20.1, 22, 0.8, "F");
}

function drawPhotoProductCard(
  doc: jsPDF,
  params: {
    item: CatalogPublicItem;
    settings: PublicBrandSettings;
    asset: CatalogPdfImageAsset | null;
    x: number;
    y: number;
    width: number;
    height: number;
  },
): void {
  const { item, settings, asset, x, y, width, height } = params;
  const imageAreaHeight = 60;
  const innerPadX = 4.2;

  // Contenedor limpio blanco con borde fino #E7E4DC
  doc.setFillColor(...MONTEMAR_PDF_COLORS.surfaceWhite);
  doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, width, height, 2, 2, "FD");

  // Lienzo superior marfil suave (#FAF9F6) para la fotografía silueteada
  doc.setFillColor(...MONTEMAR_PDF_COLORS.canvasSoft);
  doc.rect(x + 0.3, y + 0.3, width - 0.6, imageAreaHeight, "F");

  doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
  doc.setLineWidth(0.2);
  doc.line(x, y + imageAreaHeight, x + width, y + imageAreaHeight);

  if (asset) {
    const maxBoxW = width - 16;
    const maxBoxH = imageAreaHeight - 10;
    const ratio = asset.width / Math.max(1, asset.height);
    let drawW = maxBoxW;
    let drawH = drawW / ratio;
    if (drawH > maxBoxH) {
      drawH = maxBoxH;
      drawW = drawH * ratio;
    }
    const imgX = x + (width - drawW) / 2;
    const imgY = y + (imageAreaHeight - drawH) / 2;
    doc.addImage(
      asset.dataUrl,
      asset.format,
      imgX,
      imgY,
      drawW,
      drawH,
      asset.alias,
      "FAST",
    );
  } else {
    // Marcador editorial minimalista sin texto técnico
    const centerX = x + width / 2;
    const centerY = y + imageAreaHeight / 2;
    doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
    doc.setLineWidth(0.35);
    doc.circle(centerX, centerY, 9, "S");
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccentText);
    doc.text("M", centerX, centerY + 1.7, { align: "center" });
  }

  // Bloque editorial de texto debajo de la fotografía
  const textWidth = width - innerPadX * 2;
  let textY = y + imageAreaHeight + 5.2;
  const maxTextY = y + height - 3.2;

  // Línea superior de metadatos: Marca (izquierda) + Género / Capacidad (derecha)
  const leftMeta =
    item.category === "ENVASE"
      ? sanitizePdfText(item.ref).toUpperCase()
      : sanitizePdfText(item.brand || item.ref).toUpperCase();

  const rightMetaParts: string[] = [];
  if (item.category !== "ENVASE" && item.gender) {
    rightMetaParts.push(PRODUCT_GENDER_LABELS[item.gender]);
  }
  if (item.capacityMl !== null) {
    rightMetaParts.push(`${item.capacityMl} ml`);
  }
  const rightMeta = sanitizePdfText(rightMetaParts.join(" · "));

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);

  if (leftMeta) {
    const clippedLeft = clampLines(
      doc,
      leftMeta,
      rightMeta ? textWidth * 0.62 : textWidth,
      1,
    );
    if (clippedLeft[0]) {
      doc.text(clippedLeft[0], x + innerPadX, textY);
    }
  }
  if (rightMeta) {
    doc.text(rightMeta, x + width - innerPadX, textY, { align: "right" });
  }

  // Nombre del producto + Precio Público opcional (RN-06)
  textY += 4.6;
  const showPrice = shouldDisplayPublicPrice(item, settings);
  const priceLabel =
    showPrice && item.publicPriceUsd !== null
      ? formatUsd(item.publicPriceUsd)
      : "";

  const nameMaxWidth = priceLabel ? textWidth - 20 : textWidth;
  doc.setFont("times", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textPrimary);
  const nameLines = clampLines(doc, item.displayName, nameMaxWidth, 2);
  if (nameLines.length > 0) {
    doc.text(nameLines, x + innerPadX, textY);
  }

  if (priceLabel) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.brandPrimary);
    doc.text(priceLabel, x + width - innerPadX, textY, { align: "right" });
  }

  textY += Math.max(1, nameLines.length) * 4.2 + 1.2;

  // Perfil olfativo (solo en fragancias: ORIGINAL / REPLICA)
  if (item.category !== "ENVASE") {
    const olfactoryBadges: string[] = [];
    if (item.olfactoryFamily) {
      olfactoryBadges.push(OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]);
    }
    if (item.intensity) {
      olfactoryBadges.push(FRAGRANCE_INTENSITY_LABELS[item.intensity]);
    }
    if (item.occasion) {
      olfactoryBadges.push(FRAGRANCE_OCCASION_LABELS[item.occasion]);
    }

    if (olfactoryBadges.length > 0 && textY <= maxTextY) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccentText);
      const badgeLine = clampLines(
        doc,
        olfactoryBadges.join(" · "),
        textWidth,
        1,
      );
      if (badgeLine[0]) {
        doc.text(badgeLine[0], x + innerPadX, textY);
      }
      textY += 3.8;
    }

    if (item.aromaDescription.trim().length > 0 && textY + 2 <= maxTextY) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.3);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
      const descLines = clampLines(doc, item.aromaDescription, textWidth, 2);
      if (descLines.length > 0) {
        doc.text(descLines, x + innerPadX, textY);
        textY += descLines.length * 3.3 + 1.2;
      }
    }

    const rawNoteEntries: Array<[string, string]> = [
      ["Salida", item.topNotes],
      ["Corazón", item.heartNotes],
      ["Fondo", item.baseNotes],
    ];
    const noteEntries = rawNoteEntries.filter(
      ([, val]) => val.trim().length > 0,
    );

    for (const [label, noteValue] of noteEntries) {
      if (textY > maxTextY) {
        break;
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.9);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
      const formattedNote = `${label}: ${sanitizePdfText(noteValue)}`;
      const noteLine = clampLines(doc, formattedNote, textWidth, 1);
      if (noteLine[0]) {
        doc.text(noteLine[0], x + innerPadX, textY);
        textY += 3.2;
      }
    }
  } else {
    // En Envases: referencia discreta y presentación sin perfil olfativo
    if (item.capacityMl !== null && textY <= maxTextY) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
      doc.text(`Presentación ${item.capacityMl} ml`, x + innerPadX, textY);
    }
  }
}

async function renderPhotoSectionPages(
  doc: jsPDF,
  params: {
    group: CatalogPdfSectionGroup;
    settings: PublicBrandSettings;
    imageMap: Map<string, CatalogPdfImageAsset>;
    signal?: AbortSignal;
  },
): Promise<void> {
  const { group, settings, imageMap, signal } = params;
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN_X * 2;
  const colGap = 7;
  const rowGap = 7;
  const cardWidth = (contentWidth - colGap) / 2;
  const usableHeight = FOOTER_TOP_Y - HEADER_BOTTOM_Y - 4;
  const cardHeight = (usableHeight - rowGap) / 2;
  const itemsPerPage = 4;

  for (let startIdx = 0; startIdx < group.items.length; startIdx += itemsPerPage) {
    throwIfAborted(signal);
    doc.addPage();
    drawInteriorPageHeader(doc, group.fullLabel, settings.companyName);

    const slice = group.items.slice(startIdx, startIdx + itemsPerPage);
    slice.forEach((item, localIndex) => {
      const col = localIndex % 2;
      const row = Math.floor(localIndex / 2);
      const x = PAGE_MARGIN_X + col * (cardWidth + colGap);
      const y = HEADER_BOTTOM_Y + 2 + row * (cardHeight + rowGap);
      const trimmedUrl = item.imageUrl.trim();
      const asset = trimmedUrl ? (imageMap.get(trimmedUrl) ?? null) : null;

      drawPhotoProductCard(doc, {
        item,
        settings,
        asset,
        x,
        y,
        width: cardWidth,
        height: cardHeight,
      });
    });

    if (startIdx > 0 && startIdx % 16 === 0) {
      await yieldToMainThread();
    }
  }
}

interface PreparedEssenceLayout {
  nameLines: string[];
  rightTag: string;
  metaLine: string;
  descLines: string[];
  notesLines: string[];
  blockHeight: number;
}

function measureEssenceItem(
  doc: jsPDF,
  item: CatalogPublicItem,
  settings: PublicBrandSettings,
  colWidth: number,
): PreparedEssenceLayout {
  const rightParts: string[] = [];
  if (item.gender) {
    rightParts.push(PRODUCT_GENDER_LABELS[item.gender]);
  }
  if (shouldDisplayPublicPrice(item, settings) && item.publicPriceUsd !== null) {
    rightParts.push(formatUsd(item.publicPriceUsd));
  }
  const rightTag = sanitizePdfText(rightParts.join(" · "));

  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  const nameMaxWidth = rightTag ? colWidth - 26 : colWidth;
  const nameLines = clampLines(doc, item.displayName, nameMaxWidth, 2);

  const metaParts: string[] = [];
  if (item.olfactoryFamily) {
    metaParts.push(OLFACTORY_FAMILY_LABELS[item.olfactoryFamily]);
  }
  if (item.intensity) {
    metaParts.push(FRAGRANCE_INTENSITY_LABELS[item.intensity]);
  }
  if (item.occasion) {
    metaParts.push(FRAGRANCE_OCCASION_LABELS[item.occasion]);
  }
  if (item.ref.trim().length > 0) {
    metaParts.push(`Ref. ${sanitizePdfText(item.ref)}`);
  }
  const metaLine = sanitizePdfText(metaParts.join(" · "));

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.3);
  const descLines =
    item.aromaDescription.trim().length > 0
      ? clampLines(doc, item.aromaDescription, colWidth, 2)
      : [];

  const noteParts: string[] = [];
  if (item.topNotes.trim().length > 0) {
    noteParts.push(`Salida: ${sanitizePdfText(item.topNotes)}`);
  }
  if (item.heartNotes.trim().length > 0) {
    noteParts.push(`Corazón: ${sanitizePdfText(item.heartNotes)}`);
  }
  if (item.baseNotes.trim().length > 0) {
    noteParts.push(`Fondo: ${sanitizePdfText(item.baseNotes)}`);
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.9);
  const notesLines =
    noteParts.length > 0
      ? clampLines(doc, noteParts.join(" · "), colWidth, 2)
      : [];

  let blockHeight = Math.max(1, nameLines.length) * 3.8 + 1.4;
  if (metaLine) {
    blockHeight += 3.4;
  }
  if (descLines.length > 0) {
    blockHeight += descLines.length * 3.2 + 0.6;
  }
  if (notesLines.length > 0) {
    blockHeight += notesLines.length * 3.0 + 0.6;
  }
  blockHeight += 3.4; // Espacio inferior + divisor

  return {
    nameLines,
    rightTag,
    metaLine,
    descLines,
    notesLines,
    blockHeight,
  };
}

async function renderEssencesTwoColumnPages(
  doc: jsPDF,
  params: {
    group: CatalogPdfSectionGroup;
    settings: PublicBrandSettings;
    signal?: AbortSignal;
  },
): Promise<void> {
  const { group, settings, signal } = params;
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN_X * 2;
  const colGap = 9;
  const colWidth = (contentWidth - colGap) / 2;
  const startY = HEADER_BOTTOM_Y + 4;
  const maxY = FOOTER_TOP_Y - 2;

  let colIndex = 0;
  let cursorY = startY;
  let pageInitialized = false;

  const openNewPage = () => {
    doc.addPage();
    drawInteriorPageHeader(doc, group.fullLabel, settings.companyName);
    // Divisor vertical sutil entre las dos columnas editoriales
    doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
    doc.setLineWidth(0.2);
    doc.line(pageWidth / 2, startY - 1, pageWidth / 2, maxY);
    colIndex = 0;
    cursorY = startY;
    pageInitialized = true;
  };

  for (let i = 0; i < group.items.length; i++) {
    throwIfAborted(signal);
    const item = group.items[i];
    if (!item) {
      continue;
    }

    if (!pageInitialized) {
      openNewPage();
    }

    const layout = measureEssenceItem(doc, item, settings, colWidth);

    if (cursorY + layout.blockHeight > maxY) {
      if (colIndex === 0) {
        colIndex = 1;
        cursorY = startY;
      } else {
        openNewPage();
      }
    }

    const x = PAGE_MARGIN_X + colIndex * (colWidth + colGap);
    let y = cursorY + 3.2;

    // Nombre de la esencia
    doc.setFont("times", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.textPrimary);
    doc.text(layout.nameLines, x, y);

    // Género / Precio público opcional alineado a la derecha
    if (layout.rightTag) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.4);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.brandPrimary);
      doc.text(layout.rightTag, x + colWidth, y, { align: "right" });
    }

    y += Math.max(1, layout.nameLines.length) * 3.8;

    // Familia olfativa / referencia
    if (layout.metaLine) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccentText);
      const clippedMeta = clampLines(doc, layout.metaLine, colWidth, 1);
      if (clippedMeta[0]) {
        doc.text(clippedMeta[0], x, y);
      }
      y += 3.4;
    }

    // Descripción breve del aroma
    if (layout.descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.3);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
      doc.text(layout.descLines, x, y);
      y += layout.descLines.length * 3.2 + 0.6;
    }

    // Pirámide / notas olfativas compactas
    if (layout.notesLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.9);
      doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
      doc.text(layout.notesLines, x, y);
    }

    // Línea separadora fina debajo de la entrada
    const dividerY = cursorY + layout.blockHeight - 1.4;
    doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
    doc.setLineWidth(0.18);
    doc.line(x, dividerY, x + colWidth, dividerY);

    cursorY += layout.blockHeight;

    if (i > 0 && i % 40 === 0) {
      await yieldToMainThread();
    }
  }
}

function drawCatalogFooters(doc: jsPDF, settings: PublicBrandSettings): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const whatsappDisplay = formatWhatsappDisplay(settings.whatsappNumber);
  const leftLabel = sanitizePdfText(
    whatsappDisplay
      ? `${settings.companyName} · WhatsApp ${whatsappDisplay}`
      : `${settings.companyName} · Catálogo Digital`,
  );

  // La página 1 es la portada en #022611; numeramos a partir de la página 2
  for (let page = 2; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
    doc.setLineWidth(0.25);
    doc.line(
      PAGE_MARGIN_X,
      pageHeight - 12,
      pageWidth - PAGE_MARGIN_X,
      pageHeight - 12,
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
    doc.text(leftLabel, PAGE_MARGIN_X, pageHeight - 7.5);
    doc.text(
      `Página ${page - 1} de ${totalPages - 1}`,
      pageWidth - PAGE_MARGIN_X,
      pageHeight - 7.5,
      { align: "right" },
    );
  }
}

async function renderCatalogPdfDocument(params: {
  groups: ReadonlyArray<CatalogPdfSectionGroup>;
  settings: PublicBrandSettings;
  generatedAt: Date;
  logoDataUrl: string | null;
  imageMap: Map<string, CatalogPdfImageAsset>;
  compress: boolean;
  onProgress?: (progress: CatalogPdfProgress) => void;
  signal?: AbortSignal;
}): Promise<{ doc: jsPDF; bytes: Uint8Array }> {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "letter",
    compress: params.compress,
  });

  drawCoverPage(doc, {
    settings: params.settings,
    groups: params.groups,
    logoDataUrl: params.logoDataUrl,
    generatedAt: params.generatedAt,
  });

  for (let idx = 0; idx < params.groups.length; idx++) {
    throwIfAborted(params.signal);
    const group = params.groups[idx];
    if (!group) {
      continue;
    }

    const percent =
      68 + Math.round(((idx + 1) / Math.max(1, params.groups.length)) * 24);
    params.onProgress?.({
      stage: "rendering",
      completed: idx + 1,
      total: params.groups.length,
      percent,
      message: `Maquetando ${group.fullLabel}`,
    });

    if (group.section === "ESENCIA") {
      await renderEssencesTwoColumnPages(doc, {
        group,
        settings: params.settings,
        signal: params.signal,
      });
    } else {
      await renderPhotoSectionPages(doc, {
        group,
        settings: params.settings,
        imageMap: params.imageMap,
        signal: params.signal,
      });
    }
  }

  throwIfAborted(params.signal);
  drawCatalogFooters(doc, params.settings);

  params.onProgress?.({
    stage: "finalizing",
    completed: 1,
    total: 1,
    percent: 96,
    message: "Finalizando archivo PDF",
  });

  const arrayBuffer = doc.output("arraybuffer");
  return {
    doc,
    bytes: new Uint8Array(arrayBuffer),
  };
}

/**
 * Construye el Catálogo PDF editorial filtrable por sección (`HU-5.2 CA-3`, `QA-08`):
 * - Portada sólida `#022611` con logo/título dorado `#EAC559`.
 * - Grilla editorial 2×2 para `Originales`, `Réplicas` y `Envases`.
 * - Listado editorial en 2 columnas ordenado alfabéticamente para `Esencias`.
 * - Respeta `RN-01` (cero costos internos/stock) y `RN-06` (`Precio Público` opcional).
 * - Optimización adaptativa de imágenes con segundo pase automático para garantizar `< 5 MB`.
 */
export async function buildCatalogPdfDocument(
  options: CatalogPdfBuildOptions,
): Promise<CatalogPdfBuildResult> {
  const {
    items,
    settings,
    sections,
    generatedAt = new Date(),
    imageLoader = browserCatalogImageLoader,
    onProgress,
    signal,
    compress = true,
  } = options;

  throwIfAborted(signal);

  const groups = selectCatalogPdfItemsBySection(items, sections);
  if (groups.length === 0) {
    throw new Error("Selecciona al menos una sección con productos publicados.");
  }

  onProgress?.({
    stage: "preparing",
    completed: 0,
    total: 1,
    percent: 4,
    message: "Preparando portada editorial",
  });

  const logoDataUrl =
    options.logoDataUrl !== undefined
      ? options.logoDataUrl
      : await loadBrandLogoDataUrl();

  throwIfAborted(signal);

  const photoItemCount = groups
    .filter((group) => group.section !== "ESENCIA")
    .reduce((acc, group) => acc + group.items.length, 0);

  let profile = choosePdfImageCompressionProfile(photoItemCount, false);
  let loadedImages = await loadImagesForPhotoGroups(
    groups,
    profile,
    imageLoader,
    onProgress,
    signal,
  );

  let rendered = await renderCatalogPdfDocument({
    groups,
    settings,
    generatedAt,
    logoDataUrl,
    imageMap: loadedImages.imageMap,
    compress,
    onProgress,
    signal,
  });

  // Salvavidas de peso (< 5 MB): si excede el umbral y hay fotos, recompilamos con perfil más liviano
  if (
    rendered.bytes.byteLength > CATALOG_PDF_MAX_BYTES &&
    loadedImages.embeddedImageCount > 0
  ) {
    throwIfAborted(signal);
    profile = choosePdfImageCompressionProfile(photoItemCount, true);
    loadedImages = await loadImagesForPhotoGroups(
      groups,
      profile,
      imageLoader,
      onProgress,
      signal,
    );
    rendered = await renderCatalogPdfDocument({
      groups,
      settings,
      generatedAt,
      logoDataUrl,
      imageMap: loadedImages.imageMap,
      compress: true,
      onProgress,
      signal,
    });
  }

  const includedSections = groups.map((group) => group.section);
  const includedItemCount = groups.reduce(
    (acc, group) => acc + group.items.length,
    0,
  );
  const fileName = buildCatalogPdfFilename(
    includedSections,
    settings.companyName,
  );

  onProgress?.({
    stage: "done",
    completed: 1,
    total: 1,
    percent: 100,
    message: "Catálogo PDF listo",
  });

  return {
    doc: rendered.doc,
    bytes: rendered.bytes,
    sizeBytes: rendered.bytes.byteLength,
    fileName,
    pageCount: rendered.doc.getNumberOfPages(),
    includedSections,
    includedItemCount,
    embeddedImageCount: loadedImages.embeddedImageCount,
    skippedImageCount: loadedImages.skippedImageCount,
  };
}

/**
 * Genera y dispara la descarga directa del Catálogo PDF en el navegador.
 */
export async function downloadCatalogPdf(
  options: CatalogPdfBuildOptions,
): Promise<CatalogPdfBuildResult> {
  const result = await buildCatalogPdfDocument(options);
  const blob = new Blob([result.bytes.buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  triggerBlobDownload(blob, result.fileName);
  return result;
}
