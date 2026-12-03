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
import { gramsToKg } from "@/lib/inventory/units-and-money";
import { formatInvoiceItemQuantity } from "@/lib/invoices/invoice-domain";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import { INVENTORY_CATEGORY_LABELS } from "@/types/inventory";
import {
  SHIPMENT_STATUS_LABELS,
  type BranchShipment,
  type BranchShipmentItem,
} from "@/types/invoice";

const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function getNumericShipmentQty(item: BranchShipmentItem): number {
  if (item.unitType === "GRAM" && item.inputUnit === "kg") {
    return gramsToKg(item.qty);
  }
  return item.qty;
}

function buildPdvReceiptFilename(
  shipment: BranchShipment,
  extension: "pdf" | "xlsx",
): string {
  const code = shipment.consecutivo || "Envio";
  const branch = shipment.branchName || "PDV";
  return `${sanitizeExportFilename(`Comprobante_${code}_${branch}`)}.${extension}`;
}

/**
 * Construye el Comprobante de Entrega en PDF para el Encargado de PDV (HU-4.1 CA-3).
 *
 * Regla RN-01: Incluye exclusivamente referencias, nombres, líneas, cantidades y firmas.
 * CERO columnas de precio, costo o total monetario.
 */
export function buildPdvDeliveryReceiptPdfDocument(
  shipment: BranchShipment,
  logoDataUrl: string | null = null,
): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "letter",
  });

  const statusLabel = SHIPMENT_STATUS_LABELS[shipment.status];

  let cursorY = drawEditorialPdfHeader(doc, {
    documentTitle: "Comprobante de entrega",
    consecutivo: shipment.consecutivo,
    statusLabel,
    logoDataUrl,
  });

  cursorY = drawPdfMetadataGrid(
    doc,
    [
      { label: "Punto de Venta", value: shipment.branchName || "Sucursal" },
      { label: "Enviado", value: formatInvoiceDate(shipment.sentAt, false) },
      {
        label: shipment.status === "ANULADA" ? "Anulado" : "Recibido",
        value:
          shipment.status === "ANULADA"
            ? formatInvoiceDate(shipment.cancelledAt, false)
            : formatInvoiceDate(shipment.receivedAt, false),
      },
      { label: "Ítems", value: String(shipment.items.length) },
    ],
    cursorY,
  );

  autoTable(doc, {
    startY: cursorY,
    margin: { left: PDF_MARGIN_X, right: PDF_MARGIN_X },
    theme: "plain",
    head: [["REF", "Producto", "Línea", "Cantidad"]],
    body: shipment.items.map((item) => [
      item.ref,
      item.name,
      INVENTORY_CATEGORY_LABELS[item.category],
      formatInvoiceItemQuantity(item),
    ]),
    styles: {
      font: "helvetica",
      fontSize: 9,
      textColor: MONTEMAR_PDF_COLORS.textPrimary,
      cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
      lineColor: MONTEMAR_PDF_COLORS.borderSubtle,
      lineWidth: { bottom: 0.25 },
      valign: "middle",
    },
    headStyles: {
      fillColor: MONTEMAR_PDF_COLORS.brandPrimary,
      textColor: MONTEMAR_PDF_COLORS.surfaceWhite,
      fontStyle: "bold",
      fontSize: 8.5,
      lineWidth: 0,
    },
    columnStyles: {
      0: { cellWidth: 28, textColor: MONTEMAR_PDF_COLORS.textSecondary },
      1: { cellWidth: "auto" },
      2: { cellWidth: 34, textColor: MONTEMAR_PDF_COLORS.textSecondary },
      3: { cellWidth: 30, halign: "right", fontStyle: "bold" },
    },
  });

  let afterTableY = getLastAutoTableFinalY(doc, cursorY + 24) + 6;

  if (shipment.receivedNotes && shipment.receivedNotes.trim().length > 0) {
    afterTableY = drawPdfNoteBlock(
      doc,
      "Observaciones de recepción",
      shipment.receivedNotes,
      afterTableY,
    );
  }

  if (
    shipment.status === "ANULADA" &&
    shipment.cancelReason &&
    shipment.cancelReason.trim().length > 0
  ) {
    afterTableY = drawPdfNoteBlock(
      doc,
      "Motivo de anulación",
      shipment.cancelReason,
      afterTableY,
    );
  }

  drawPdfSignatureBlock(doc, afterTableY);
  drawPdfFooters(
    doc,
    `Montemar Parfums · Comprobante de entrega ${shipment.consecutivo}`,
  );

  return doc;
}

/**
 * Descarga en navegador el Comprobante de Entrega PDF sin precios para PDV.
 */
export async function downloadPdvDeliveryReceiptPdf(
  shipment: BranchShipment,
): Promise<void> {
  const logoDataUrl = await loadBrandLogoDataUrl();
  const doc = buildPdvDeliveryReceiptPdfDocument(shipment, logoDataUrl);
  const blob = doc.output("blob");
  triggerBlobDownload(blob, buildPdvReceiptFilename(shipment, "pdf"));
}

/**
 * Construye el Comprobante de Entrega `.xlsx` sin precios para PDV,
 * sanitizando todas las celdas textuales contra Formula Injection (`RN-01`, `RN-09`).
 */
export function buildPdvDeliveryReceiptExcelWorkbook(
  shipment: BranchShipment,
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Montemar Parfums";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Comprobante de Entrega", {
    views: [{ showGridLines: true }],
  });

  sheet.columns = [
    { key: "ref", width: 16 },
    { key: "name", width: 40 },
    { key: "category", width: 18 },
    { key: "qty", width: 14 },
    { key: "unit", width: 10 },
  ];

  const statusLabel = SHIPMENT_STATUS_LABELS[shipment.status];

  sheet.mergeCells("A1:E1");
  const titleCell = sheet.getCell("A1");
  titleCell.value = sanitizeSpreadsheetCell(
    `MONTEMAR PARFUMS — COMPROBANTE DE ENTREGA (${shipment.consecutivo})`,
  );
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF022611" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 28;

  const metaRows: Array<[string, string, string, string]> = [
    [
      "Consecutivo",
      sanitizeSpreadsheetCell(shipment.consecutivo),
      "Enviado",
      sanitizeSpreadsheetCell(formatInvoiceDate(shipment.sentAt, false)),
    ],
    [
      "Punto de Venta",
      sanitizeSpreadsheetCell(shipment.branchName || "Sucursal"),
      "Estado",
      sanitizeSpreadsheetCell(statusLabel),
    ],
    [
      "Ítems",
      String(shipment.items.length),
      shipment.status === "ANULADA" ? "Anulado" : "Recibido",
      sanitizeSpreadsheetCell(
        shipment.status === "ANULADA"
          ? formatInvoiceDate(shipment.cancelledAt, false)
          : formatInvoiceDate(shipment.receivedAt, false),
      ),
    ],
  ];

  metaRows.forEach(([labelA, valA, labelB, valB], idx) => {
    const row = sheet.getRow(2 + idx);
    row.getCell(1).value = labelA;
    row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
    row.getCell(2).value = valA;
    row.getCell(2).font = { bold: idx === 0, color: { argb: "FF111814" } };
    row.getCell(4).value = labelB;
    row.getCell(4).font = { bold: true, color: { argb: "FF5B645E" } };
    row.getCell(5).value = valB;
    row.getCell(5).font = { bold: true, color: { argb: "FF111814" } };
    row.height = 20;
  });

  const headerRowIndex = 6;
  const headerRow = sheet.getRow(headerRowIndex);
  const headers = ["REF", "Producto", "Línea", "Cantidad", "Unidad"];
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

  let currentRow = headerRowIndex + 1;
  for (const item of shipment.items) {
    const row = sheet.getRow(currentRow);
    row.getCell(1).value = sanitizeSpreadsheetCell(item.ref);
    row.getCell(2).value = sanitizeSpreadsheetCell(item.name);
    row.getCell(3).value = sanitizeSpreadsheetCell(
      INVENTORY_CATEGORY_LABELS[item.category],
    );
    row.getCell(4).value = getNumericShipmentQty(item);
    row.getCell(4).numFmt = item.inputUnit === "kg" ? "0.###" : "#,##0";
    row.getCell(5).value = sanitizeSpreadsheetCell(item.inputUnit);

    for (let col = 1; col <= 5; col++) {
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

  currentRow += 1;
  if (shipment.receivedNotes && shipment.receivedNotes.trim().length > 0) {
    const row = sheet.getRow(currentRow);
    row.getCell(1).value = "Observaciones";
    row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
    sheet.mergeCells(currentRow, 2, currentRow, 5);
    row.getCell(2).value = sanitizeSpreadsheetCell(shipment.receivedNotes);
    currentRow++;
  }

  if (
    shipment.status === "ANULADA" &&
    shipment.cancelReason &&
    shipment.cancelReason.trim().length > 0
  ) {
    const row = sheet.getRow(currentRow);
    row.getCell(1).value = "Motivo de anulación";
    row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
    sheet.mergeCells(currentRow, 2, currentRow, 5);
    row.getCell(2).value = sanitizeSpreadsheetCell(shipment.cancelReason);
    currentRow++;
  }

  currentRow += 2;
  const sigRow = sheet.getRow(currentRow);
  sigRow.getCell(1).value = "Entrega Bodega:";
  sigRow.getCell(1).font = { bold: true };
  sigRow.getCell(2).value = "____________________________";
  sigRow.getCell(4).value = "Recibe PDV:";
  sigRow.getCell(4).font = { bold: true };
  sigRow.getCell(5).value = "____________________________";

  return workbook;
}

export async function buildPdvDeliveryReceiptExcelBuffer(
  shipment: BranchShipment,
): Promise<Uint8Array> {
  const workbook = buildPdvDeliveryReceiptExcelWorkbook(shipment);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(rawBuffer);
}

export async function downloadPdvDeliveryReceiptExcel(
  shipment: BranchShipment,
): Promise<void> {
  const bytes = await buildPdvDeliveryReceiptExcelBuffer(shipment);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: XLSX_MIME_TYPE,
  });
  triggerBlobDownload(blob, buildPdvReceiptFilename(shipment, "xlsx"));
}
