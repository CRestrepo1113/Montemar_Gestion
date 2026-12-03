import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import {
  drawEditorialPdfHeader,
  drawPdfFooters,
  drawPdfMetadataGrid,
  drawPdfNoteBlock,
  drawPdfSignatureBlock,
  getLastAutoTableFinalY,
  loadBrandLogoDataUrl,
  MONTEMAR_PDF_COLORS,
  PDF_MARGIN_X,
  triggerBlobDownload,
} from "@/lib/exports/pdf-brand-helpers";
import {
  sanitizeExportFilename,
  sanitizeSpreadsheetCell,
} from "@/lib/exports/spreadsheet-sanitizer";
import { formatUnitCostUsd } from "@/lib/inventory/inventory-helpers";
import {
  formatUsd,
  gramsToKg,
  roundUnitCostUsd,
  roundUsd,
} from "@/lib/inventory/units-and-money";
import { formatInvoiceItemQuantity } from "@/lib/invoices/invoice-domain";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import { INVENTORY_CATEGORY_LABELS } from "@/types/inventory";
import {
  EFFECTIVE_INVOICE_STATUS_LABELS,
  type AdminInvoiceRecord,
  type EffectiveInvoiceStatus,
  type InvoiceItem,
} from "@/types/invoice";

const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface AdminInvoiceExportInput {
  consecutivo: string | null;
  branchName: string;
  effectiveStatus: EffectiveInvoiceStatus;
  dateIso: string | null;
  receivedAtIso?: string | null;
  items: ReadonlyArray<InvoiceItem>;
  totalUsd: number;
  notes?: string;
  receivedNotes?: string | null;
  cancelReason?: string | null;
}

export function toAdminInvoiceExportInput(
  record: AdminInvoiceRecord,
): AdminInvoiceExportInput {
  const { invoice, shipment, effectiveStatus } = record;
  return {
    consecutivo: invoice.consecutivo,
    branchName: invoice.branchName,
    effectiveStatus,
    dateIso:
      effectiveStatus === "BORRADOR"
        ? invoice.createdAt
        : (invoice.sentAt ?? invoice.createdAt),
    receivedAtIso: shipment?.receivedAt ?? null,
    items: invoice.items,
    totalUsd: invoice.totalUsd,
    notes: invoice.notes,
    receivedNotes: shipment?.receivedNotes ?? null,
    cancelReason: invoice.cancelReason,
  };
}

function getNumericDisplayQty(item: InvoiceItem): number {
  if (item.unitType === "GRAM" && item.inputUnit === "kg") {
    return gramsToKg(item.qty);
  }
  return item.qty;
}

function getExcelUnitPriceFormat(unitPriceUsd: number): string {
  const normalized = roundUnitCostUsd(unitPriceUsd);
  const rounded2 = Math.round(normalized * 100) / 100;
  return Math.abs(normalized - rounded2) < 1e-9 ? "$#,##0.00" : "$#,##0.0000";
}

function buildAdminInvoiceFilename(
  input: AdminInvoiceExportInput,
  extension: "pdf" | "xlsx",
): string {
  const code = input.consecutivo ?? "Borrador";
  const branch = input.branchName || "PDV";
  return `${sanitizeExportFilename(`Factura_${code}_${branch}`)}.${extension}`;
}

/**
 * Construye el PDF editorial de Factura Interna para Admin (HU-4.1 CA-1):
 * logo Montemar, metadatos, tabla minimalista con precios/subtotales USD,
 * total general USD destacado, observaciones y bloque formal de firmas.
 */
export function buildAdminInvoicePdfDocument(
  input: AdminInvoiceExportInput,
  logoDataUrl: string | null = null,
): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "letter",
  });

  const consecutivoLabel = input.consecutivo ?? "BORRADOR";
  const statusLabel = EFFECTIVE_INVOICE_STATUS_LABELS[input.effectiveStatus];

  let cursorY = drawEditorialPdfHeader(doc, {
    documentTitle: "Factura interna",
    consecutivo: consecutivoLabel,
    statusLabel,
    logoDataUrl,
  });

  cursorY = drawPdfMetadataGrid(
    doc,
    [
      { label: "Punto de Venta", value: input.branchName || "Sin destino" },
      { label: "Fecha", value: formatInvoiceDate(input.dateIso, false) },
      { label: "Ítems", value: String(input.items.length) },
      { label: "Total USD", value: formatUsd(input.totalUsd) },
    ],
    cursorY,
  );

  autoTable(doc, {
    startY: cursorY,
    margin: { left: PDF_MARGIN_X, right: PDF_MARGIN_X },
    theme: "plain",
    head: [["REF", "Producto", "Cantidad", "Precio Unit. USD", "Subtotal USD"]],
    body: input.items.map((line) => [
      line.ref,
      line.name,
      formatInvoiceItemQuantity(line),
      formatUnitCostUsd(line.unitPriceUsd, line.unitType),
      formatUsd(line.lineTotalUsd),
    ]),
    foot: [["", "", "", "TOTAL USD", formatUsd(input.totalUsd)]],
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: MONTEMAR_PDF_COLORS.textPrimary,
      cellPadding: { top: 2.8, right: 3, bottom: 2.8, left: 3 },
      lineColor: MONTEMAR_PDF_COLORS.borderSubtle,
      lineWidth: { bottom: 0.25 },
      valign: "middle",
    },
    headStyles: {
      fillColor: MONTEMAR_PDF_COLORS.brandPrimary,
      textColor: MONTEMAR_PDF_COLORS.surfaceWhite,
      fontStyle: "bold",
      fontSize: 8,
      lineWidth: 0,
    },
    footStyles: {
      fillColor: MONTEMAR_PDF_COLORS.canvasSoft,
      textColor: MONTEMAR_PDF_COLORS.brandPrimary,
      fontStyle: "bold",
      fontSize: 9.5,
      lineColor: MONTEMAR_PDF_COLORS.brandAccent,
      lineWidth: { top: 0.5 },
    },
    columnStyles: {
      0: { cellWidth: 26, textColor: MONTEMAR_PDF_COLORS.textSecondary },
      1: { cellWidth: "auto" },
      2: { cellWidth: 25, halign: "right" },
      3: { cellWidth: 34, halign: "right" },
      4: { cellWidth: 28, halign: "right", fontStyle: "bold" },
    },
  });

  let afterTableY = getLastAutoTableFinalY(doc, cursorY + 24) + 6;

  if (input.notes && input.notes.trim().length > 0) {
    afterTableY = drawPdfNoteBlock(
      doc,
      "Observaciones de despacho",
      input.notes,
      afterTableY,
    );
  }

  if (input.receivedNotes && input.receivedNotes.trim().length > 0) {
    afterTableY = drawPdfNoteBlock(
      doc,
      "Observaciones de recepción (PDV)",
      input.receivedNotes,
      afterTableY,
    );
  }

  if (
    input.effectiveStatus === "ANULADA" &&
    input.cancelReason &&
    input.cancelReason.trim().length > 0
  ) {
    afterTableY = drawPdfNoteBlock(
      doc,
      "Motivo de anulación",
      input.cancelReason,
      afterTableY,
    );
  }

  drawPdfSignatureBlock(doc, afterTableY);
  drawPdfFooters(
    doc,
    `Montemar Parfums · Factura interna ${consecutivoLabel}`,
  );

  return doc;
}

/**
 * Genera y descarga el PDF de Factura Interna en navegador (SOLO ADMIN).
 */
export async function downloadAdminInvoicePdf(
  input: AdminInvoiceExportInput,
): Promise<void> {
  const logoDataUrl = await loadBrandLogoDataUrl();
  const doc = buildAdminInvoicePdfDocument(input, logoDataUrl);
  const blob = doc.output("blob");
  triggerBlobDownload(blob, buildAdminInvoiceFilename(input, "pdf"));
}

/**
 * Construye el libro `.xlsx` de Factura Interna para Admin con `exceljs`,
 * aplicando `sanitizeSpreadsheetCell` en todas las celdas de texto (`RN-09` / `QA-06`).
 */
export function buildAdminInvoiceExcelWorkbook(
  input: AdminInvoiceExportInput,
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Montemar Parfums";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Factura Interna", {
    views: [{ showGridLines: true }],
  });

  sheet.columns = [
    { key: "ref", width: 16 },
    { key: "name", width: 38 },
    { key: "category", width: 18 },
    { key: "qty", width: 14 },
    { key: "unit", width: 10 },
    { key: "unitPrice", width: 18 },
    { key: "subtotal", width: 18 },
  ];

  const consecutivoLabel = input.consecutivo ?? "BORRADOR";
  const statusLabel = EFFECTIVE_INVOICE_STATUS_LABELS[input.effectiveStatus];

  // Fila 1: Banner editorial Montemar
  sheet.mergeCells("A1:G1");
  const titleCell = sheet.getCell("A1");
  titleCell.value = sanitizeSpreadsheetCell(
    `MONTEMAR PARFUMS — FACTURA INTERNA (${consecutivoLabel})`,
  );
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF022611" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 28;

  // Filas 2-5: Metadatos sanitizados
  const metaRows: Array<[string, string, string, string | number]> = [
    [
      "Consecutivo",
      sanitizeSpreadsheetCell(consecutivoLabel),
      "Fecha",
      sanitizeSpreadsheetCell(formatInvoiceDate(input.dateIso, false)),
    ],
    [
      "Punto de Venta",
      sanitizeSpreadsheetCell(input.branchName || "Sin destino"),
      "Estado",
      sanitizeSpreadsheetCell(statusLabel),
    ],
    [
      "Ítems",
      String(input.items.length),
      "Total USD",
      roundUsd(input.totalUsd),
    ],
  ];

  metaRows.forEach(([labelA, valA, labelB, valB], idx) => {
    const rowNum = 2 + idx;
    const row = sheet.getRow(rowNum);
    row.getCell(1).value = labelA;
    row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
    row.getCell(2).value = valA;
    row.getCell(2).font = { bold: idx === 0, color: { argb: "FF111814" } };
    row.getCell(5).value = labelB;
    row.getCell(5).font = { bold: true, color: { argb: "FF5B645E" } };
    row.getCell(6).value = valB;
    row.getCell(6).font = { bold: true, color: { argb: "FF111814" } };
    if (typeof valB === "number") {
      row.getCell(6).numFmt = "$#,##0.00";
    }
    row.height = 20;
  });

  // Fila 6: Encabezado de tabla
  const headerRowIndex = 6;
  const headerRow = sheet.getRow(headerRowIndex);
  const headers = [
    "REF",
    "Producto",
    "Línea",
    "Cantidad",
    "Unidad",
    "Precio Unit. USD",
    "Subtotal USD",
  ];
  headers.forEach((header, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF022611" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: idx >= 3 ? "right" : "left",
    };
  });
  headerRow.height = 22;

  // Filas de productos (toda celda textual sanitizada — RN-09)
  let currentRow = headerRowIndex + 1;
  for (const line of input.items) {
    const row = sheet.getRow(currentRow);
    const displayQty = getNumericDisplayQty(line);
    const normalizedUnitPrice = roundUnitCostUsd(line.unitPriceUsd);
    const normalizedSubtotal = roundUsd(line.lineTotalUsd);

    row.getCell(1).value = sanitizeSpreadsheetCell(line.ref);
    row.getCell(2).value = sanitizeSpreadsheetCell(line.name);
    row.getCell(3).value = sanitizeSpreadsheetCell(
      INVENTORY_CATEGORY_LABELS[line.category],
    );
    row.getCell(4).value = displayQty;
    row.getCell(4).numFmt = line.inputUnit === "kg" ? "0.###" : "#,##0";
    row.getCell(5).value = sanitizeSpreadsheetCell(line.inputUnit);
    row.getCell(6).value = normalizedUnitPrice;
    row.getCell(6).numFmt = getExcelUnitPriceFormat(normalizedUnitPrice);
    row.getCell(7).value = normalizedSubtotal;
    row.getCell(7).numFmt = "$#,##0.00";

    for (let col = 1; col <= 7; col++) {
      row.getCell(col).border = {
        bottom: { style: "thin", color: { argb: "FFE7E4DC" } },
      };
      if (col >= 4) {
        row.getCell(col).alignment = { horizontal: "right" };
      }
    }
    row.height = 20;
    currentRow++;
  }

  // Fila de Total USD
  const totalRow = sheet.getRow(currentRow);
  totalRow.getCell(6).value = "TOTAL USD";
  totalRow.getCell(6).font = { bold: true, color: { argb: "FF022611" } };
  totalRow.getCell(6).alignment = { horizontal: "right" };
  totalRow.getCell(7).value = roundUsd(input.totalUsd);
  totalRow.getCell(7).numFmt = "$#,##0.00";
  totalRow.getCell(7).font = { bold: true, color: { argb: "FF022611" }, size: 11 };
  totalRow.getCell(7).alignment = { horizontal: "right" };
  for (let col = 1; col <= 7; col++) {
    totalRow.getCell(col).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFAF9F6" },
    };
    totalRow.getCell(col).border = {
      top: { style: "medium", color: { argb: "FFEAC559" } },
      bottom: { style: "thin", color: { argb: "FFE7E4DC" } },
    };
  }
  totalRow.height = 24;
  currentRow += 2;

  // Observaciones sanitizadas (RN-09)
  const noteSections: Array<[string, string | null | undefined]> = [
    ["Observaciones de despacho", input.notes],
    ["Observaciones de recepción (PDV)", input.receivedNotes],
    [
      "Motivo de anulación",
      input.effectiveStatus === "ANULADA" ? input.cancelReason : null,
    ],
  ];

  for (const [label, text] of noteSections) {
    if (text && text.trim().length > 0) {
      const row = sheet.getRow(currentRow);
      row.getCell(1).value = label;
      row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
      sheet.mergeCells(currentRow, 2, currentRow, 7);
      row.getCell(2).value = sanitizeSpreadsheetCell(text);
      row.height = 20;
      currentRow++;
    }
  }

  // Espacio de firmas
  currentRow += 2;
  const sigRow = sheet.getRow(currentRow);
  sigRow.getCell(1).value = "Entrega Bodega:";
  sigRow.getCell(1).font = { bold: true };
  sigRow.getCell(2).value = "____________________________";
  sigRow.getCell(5).value = "Recibe PDV:";
  sigRow.getCell(5).font = { bold: true };
  sigRow.getCell(6).value = "____________________________";

  return workbook;
}

/**
 * Serializa el libro Excel de Factura Interna a Uint8Array (útil para descarga y QA-06).
 */
export async function buildAdminInvoiceExcelBuffer(
  input: AdminInvoiceExportInput,
): Promise<Uint8Array> {
  const workbook = buildAdminInvoiceExcelWorkbook(input);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(rawBuffer);
}

/**
 * Genera y descarga el `.xlsx` sanitizado de Factura Interna en navegador (SOLO ADMIN).
 */
export async function downloadAdminInvoiceExcel(
  input: AdminInvoiceExportInput,
): Promise<void> {
  const bytes = await buildAdminInvoiceExcelBuffer(input);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: XLSX_MIME_TYPE,
  });
  triggerBlobDownload(blob, buildAdminInvoiceFilename(input, "xlsx"));
}
