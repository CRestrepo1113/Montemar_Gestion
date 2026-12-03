import type { jsPDF } from "jspdf";

export const MONTEMAR_PDF_COLORS = {
  brandPrimary: [2, 38, 17] as [number, number, number],
  brandAccent: [234, 197, 89] as [number, number, number],
  brandAccentText: [140, 107, 20] as [number, number, number],
  canvasSoft: [250, 249, 246] as [number, number, number],
  surfaceWhite: [255, 255, 255] as [number, number, number],
  surfaceMuted: [243, 241, 236] as [number, number, number],
  borderSubtle: [231, 228, 220] as [number, number, number],
  textPrimary: [17, 24, 20] as [number, number, number],
  textSecondary: [91, 100, 94] as [number, number, number],
};

export const PDF_MARGIN_X = 16;

let cachedLogoDataUrl: string | null | undefined = undefined;

/**
 * Carga y optimiza en memoria el logotipo oficial de Montemar Parfums para PDF.
 * En entornos sin DOM (pruebas unitarias Node) retorna `null` y el encabezado usa
 * tipografía editorial en dorado `#EAC559`.
 */
export async function loadBrandLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) {
    return cachedLogoDataUrl;
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new window.Image();
      element.crossOrigin = "anonymous";
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error("No se pudo cargar el logotipo de marca."));
      element.src = "/brand/logo-nombre.png";
    });

    const maxWidth = 320;
    const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      cachedLogoDataUrl = null;
      return null;
    }

    ctx.drawImage(img, 0, 0, width, height);
    cachedLogoDataUrl = canvas.toDataURL("image/png");
    return cachedLogoDataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

export function getLastAutoTableFinalY(doc: jsPDF, fallbackY: number): number {
  const internal = doc as unknown as {
    lastAutoTable?: { finalY?: number };
  };
  return typeof internal.lastAutoTable?.finalY === "number"
    ? internal.lastAutoTable.finalY
    : fallbackY;
}

/**
 * Dibuja la cabecera editorial Montemar Parfums (`#022611` + filete dorado `#EAC559`).
 * Retorna la coordenada `Y` lista para iniciar el bloque de metadatos.
 */
export function drawEditorialPdfHeader(
  doc: jsPDF,
  params: {
    documentTitle: string;
    consecutivo: string;
    statusLabel: string;
    logoDataUrl: string | null;
  },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const headerHeight = 32;

  // Banda verde bosque profundo (#022611)
  doc.setFillColor(...MONTEMAR_PDF_COLORS.brandPrimary);
  doc.rect(0, 0, pageWidth, headerHeight, "F");

  // Filete fino dorado (#EAC559)
  doc.setFillColor(...MONTEMAR_PDF_COLORS.brandAccent);
  doc.rect(0, headerHeight, pageWidth, 1.1, "F");

  // Izquierda: Logotipo oficial o wordmark editorial
  if (params.logoDataUrl) {
    // Aspect ratio real de logo-nombre.png: 4777x3117 (~1.5326:1)
    const logoHeight = 22;
    const logoWidth = Number((logoHeight * 1.5326).toFixed(2));
    doc.addImage(
      params.logoDataUrl,
      "PNG",
      PDF_MARGIN_X,
      5,
      logoWidth,
      logoHeight,
    );
  } else {
    doc.setFont("times", "bold");
    doc.setFontSize(15);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccent);
    doc.text("MONTEMAR PARFUMS", PDF_MARGIN_X, 17.5);
  }

  // Derecha: Título del documento, consecutivo y estado
  const rightX = pageWidth - PDF_MARGIN_X;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.brandAccent);
  doc.text(params.documentTitle.toUpperCase(), rightX, 11.5, {
    align: "right",
  });

  doc.setFont("times", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.surfaceWhite);
  doc.text(params.consecutivo, rightX, 20, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(225, 232, 227);
  doc.text(`Estado: ${params.statusLabel}`, rightX, 26.5, { align: "right" });

  return headerHeight + 8;
}

export interface PdfMetadataItem {
  label: string;
  value: string;
}

/**
 * Dibuja la franja limpia de metadatos (`Destino`, `Fecha`, `Estado`, etc.).
 */
export function drawPdfMetadataGrid(
  doc: jsPDF,
  items: ReadonlyArray<PdfMetadataItem>,
  startY: number,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PDF_MARGIN_X * 2;
  const boxHeight = 18;

  doc.setFillColor(...MONTEMAR_PDF_COLORS.canvasSoft);
  doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
  doc.setLineWidth(0.3);
  doc.roundedRect(PDF_MARGIN_X, startY, contentWidth, boxHeight, 1.5, 1.5, "FD");

  const colCount = Math.max(1, items.length);
  const colWidth = contentWidth / colCount;

  items.forEach((entry, index) => {
    const x = PDF_MARGIN_X + index * colWidth + 4;
    if (index > 0) {
      doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
      doc.line(
        PDF_MARGIN_X + index * colWidth,
        startY + 3,
        PDF_MARGIN_X + index * colWidth,
        startY + boxHeight - 3,
      );
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
    doc.text(entry.label.toUpperCase(), x, startY + 6.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.textPrimary);
    const maxTextWidth = colWidth - 8;
    const clipped = doc.splitTextToSize(entry.value || "—", maxTextWidth)[0] ?? "—";
    doc.text(clipped, x, startY + 13);
  });

  return startY + boxHeight + 7;
}

/**
 * Dibuja un bloque de observaciones editoriales con salto de página seguro.
 */
export function drawPdfNoteBlock(
  doc: jsPDF,
  title: string,
  text: string,
  startY: number,
): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return startY;
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - PDF_MARGIN_X * 2;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const lines = doc.splitTextToSize(trimmed, contentWidth - 8) as string[];
  const blockHeight = 10 + lines.length * 4.2;

  let y = startY;
  if (y + blockHeight > pageHeight - 24) {
    doc.addPage();
    y = 18;
  }

  doc.setFillColor(...MONTEMAR_PDF_COLORS.canvasSoft);
  doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
  doc.setLineWidth(0.25);
  doc.roundedRect(PDF_MARGIN_X, y, contentWidth, blockHeight, 1.5, 1.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
  doc.text(title.toUpperCase(), PDF_MARGIN_X + 4, y + 5.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textPrimary);
  doc.text(lines, PDF_MARGIN_X + 4, y + 10.5);

  return y + blockHeight + 6;
}

/**
 * Dibuja el bloque formal de firmas al pie: Entrega Bodega / Recibe PDV.
 */
export function drawPdfSignatureBlock(doc: jsPDF, startY: number): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - PDF_MARGIN_X * 2;
  const requiredHeight = 32;

  let y = Math.max(startY + 8, pageHeight - 48);
  if (startY + requiredHeight > pageHeight - 20) {
    doc.addPage();
    y = 26;
  }

  const gap = 18;
  const sigWidth = (contentWidth - gap) / 2;
  const leftX = PDF_MARGIN_X;
  const rightX = PDF_MARGIN_X + sigWidth + gap;

  doc.setDrawColor(...MONTEMAR_PDF_COLORS.textSecondary);
  doc.setLineWidth(0.35);
  doc.line(leftX, y + 14, leftX + sigWidth, y + 14);
  doc.line(rightX, y + 14, rightX + sigWidth, y + 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textPrimary);
  doc.text("Entrega Bodega", leftX + sigWidth / 2, y + 19.5, {
    align: "center",
  });
  doc.text("Recibe PDV", rightX + sigWidth / 2, y + 19.5, {
    align: "center",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
  doc.text("Nombre, firma y fecha", leftX + sigWidth / 2, y + 24, {
    align: "center",
  });
  doc.text("Nombre, firma y fecha", rightX + sigWidth / 2, y + 24, {
    align: "center",
  });

  return y + requiredHeight;
}

/**
 * Añade pie de página limpio en todas las páginas del PDF generado.
 */
export function drawPdfFooters(doc: jsPDF, leftLabel: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...MONTEMAR_PDF_COLORS.borderSubtle);
    doc.setLineWidth(0.25);
    doc.line(
      PDF_MARGIN_X,
      pageHeight - 14,
      pageWidth - PDF_MARGIN_X,
      pageHeight - 14,
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MONTEMAR_PDF_COLORS.textSecondary);
    doc.text(leftLabel, PDF_MARGIN_X, pageHeight - 9);
    doc.text(
      `Página ${page} de ${totalPages}`,
      pageWidth - PDF_MARGIN_X,
      pageHeight - 9,
      { align: "right" },
    );
  }
}

/**
 * Dispara la descarga de un Blob en navegador liberando el ObjectURL automáticamente.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1500);
}
