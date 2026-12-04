import ExcelJS from "exceljs";
import { triggerBlobDownload } from "@/lib/exports/pdf-brand-helpers";
import {
  sanitizeExportFilename,
  sanitizeSpreadsheetCell,
} from "@/lib/exports/spreadsheet-sanitizer";
import {
  gramsToKg,
  roundDecimalHalfUp,
  roundUsd,
} from "@/lib/inventory/units-and-money";
import type {
  DispatchStatusScope,
  FinancialDispatchReport,
} from "@/lib/invoices/financial-summary";
import { formatInvoiceDate } from "@/lib/invoices/invoice-ui-helpers";
import { INVENTORY_CATEGORY_LABELS } from "@/types/inventory";
import { EFFECTIVE_INVOICE_STATUS_LABELS } from "@/types/invoice";

const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const STATUS_SCOPE_LABELS: Record<DispatchStatusScope, string> = {
  ALL_DISPATCHED: "Todos los envíos (Recibidos y En tránsito)",
  RECIBIDA: "Solo recibidos",
  ENVIADA: "Solo en tránsito",
};

export interface FinancialSummaryExcelInput {
  report: FinancialDispatchReport;
  fromDate: string;
  toDate: string;
  branchLabel: string;
  statusScope: DispatchStatusScope;
  generatedAtIso?: string;
}

function formatPeriodLabel(fromDate: string, toDate: string): string {
  const from = fromDate.trim();
  const to = toDate.trim();
  if (from && to) return `${from} a ${to}`;
  if (from) return `Desde ${from}`;
  if (to) return `Hasta ${to}`;
  return "Todo el historial";
}

/**
 * Genera el nombre de archivo `.xlsx` sanitizado según sucursal y período filtrado.
 */
export function buildFinancialSummaryFilename(
  input: Pick<FinancialSummaryExcelInput, "fromDate" | "toDate" | "branchLabel">,
): string {
  const branchPart = input.branchLabel.trim() || "Todos_PDV";
  const from = input.fromDate.trim();
  const to = input.toDate.trim();
  const periodPart =
    from && to
      ? `${from}_a_${to}`
      : from
        ? `desde_${from}`
        : to
          ? `hasta_${to}`
          : "Historial_Completo";

  return `${sanitizeExportFilename(`Resumen_Financiero_${branchPart}_${periodPart}`)}.xlsx`;
}

function applyBannerRow(
  sheet: ExcelJS.Worksheet,
  colCount: number,
  title: string,
) {
  sheet.mergeCells(1, 1, 1, colCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = sanitizeSpreadsheetCell(title);
  titleCell.font = {
    name: "Calibri",
    size: 13,
    bold: true,
    color: { argb: "FFFFFFFF" },
  };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF022611" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 28;
}

function applyTableHeaderRow(
  sheet: ExcelJS.Worksheet,
  rowIndex: number,
  headers: ReadonlyArray<{ label: string; align?: "left" | "right" }>,
) {
  const row = sheet.getRow(rowIndex);
  headers.forEach((header, idx) => {
    const cell = row.getCell(idx + 1);
    cell.value = header.label;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF022611" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: header.align ?? "left",
    };
  });
  row.height = 22;
}

function applyRowBottomBorder(row: ExcelJS.Row, colCount: number) {
  for (let col = 1; col <= colCount; col++) {
    row.getCell(col).border = {
      bottom: { style: "thin", color: { argb: "FFE7E4DC" } },
    };
  }
}

function applyTotalRowStyle(row: ExcelJS.Row, colCount: number) {
  for (let col = 1; col <= colCount; col++) {
    row.getCell(col).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFAF9F6" },
    };
    row.getCell(col).border = {
      top: { style: "medium", color: { argb: "FFEAC559" } },
      bottom: { style: "thin", color: { argb: "FFE7E4DC" } },
    };
  }
  row.height = 24;
}

/**
 * Construye el libro `.xlsx` consolidado del resumen financiero por sucursal y período
 * (SOLO ADMIN — `RN-01`, `RN-02`, `RN-09`).
 *
 * Incluye 4 hojas:
 * 1. `Resumen por PDV`: metadatos, KPIs y tabla consolidada por Punto de Venta.
 * 2. `Por Línea Comercial`: totales de cantidad y USD por las 4 líneas.
 * 3. `Productos Despachados`: desglose completo de productos enviados en el período.
 * 4. `Detalle Facturas`: listado completo de facturas efectivas del período.
 */
export function buildFinancialSummaryExcelWorkbook(
  input: FinancialSummaryExcelInput,
): ExcelJS.Workbook {
  const { report, fromDate, toDate, branchLabel, statusScope } = input;
  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const periodLabel = formatPeriodLabel(fromDate, toDate);
  const safeBranchLabel = branchLabel.trim() || "Todos los PDV";
  const statusLabel = STATUS_SCOPE_LABELS[statusScope];

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Montemar Parfums";
  workbook.created = new Date(generatedAtIso);

  // ===========================================================================
  // HOJA 1: Resumen por PDV
  // ===========================================================================
  const summarySheet = workbook.addWorksheet("Resumen por PDV", {
    views: [{ showGridLines: true }],
  });

  summarySheet.columns = [
    { key: "branchName", width: 28 },
    { key: "branchCode", width: 12 },
    { key: "invoicesCount", width: 11 },
    { key: "receivedCount", width: 11 },
    { key: "inTransitCount", width: 12 },
    { key: "essenceGrams", width: 15 },
    { key: "essenceKg", width: 15 },
    { key: "totalUnits", width: 13 },
    { key: "receivedUsd", width: 16 },
    { key: "inTransitUsd", width: 16 },
    { key: "totalUsd", width: 17 },
    { key: "sharePercent", width: 15 },
  ];

  applyBannerRow(
    summarySheet,
    12,
    "MONTEMAR PARFUMS — RESUMEN FINANCIERO DE DESPACHOS",
  );

  // Metadatos del reporte (filas 2-5)
  const metaRows: Array<[string, string, string, string | number]> = [
    [
      "Período",
      sanitizeSpreadsheetCell(periodLabel),
      "Valor enviado USD",
      roundUsd(report.totals.totalUsd),
    ],
    [
      "Punto de Venta",
      sanitizeSpreadsheetCell(safeBranchLabel),
      "Valor recibido USD",
      roundUsd(report.totals.receivedUsd),
    ],
    [
      "Estado de envío",
      sanitizeSpreadsheetCell(statusLabel),
      "Valor en tránsito USD",
      roundUsd(report.totals.inTransitUsd),
    ],
    [
      "Generado",
      sanitizeSpreadsheetCell(formatInvoiceDate(generatedAtIso, true)),
      "Facturas del período",
      report.totals.invoicesCount,
    ],
  ];

  metaRows.forEach(([labelA, valA, labelB, valB], idx) => {
    const row = summarySheet.getRow(2 + idx);
    row.getCell(1).value = labelA;
    row.getCell(1).font = { bold: true, color: { argb: "FF5B645E" } };
    summarySheet.mergeCells(2 + idx, 2, 2 + idx, 7);
    row.getCell(2).value = valA;
    row.getCell(2).font = { bold: idx === 0, color: { argb: "FF111814" } };

    summarySheet.mergeCells(2 + idx, 9, 2 + idx, 10);
    row.getCell(9).value = labelB;
    row.getCell(9).font = { bold: true, color: { argb: "FF5B645E" } };
    row.getCell(9).alignment = { horizontal: "right" };

    row.getCell(11).value = valB;
    row.getCell(11).font = {
      bold: true,
      color: { argb: idx === 0 ? "FF022611" : "FF111814" },
    };
    row.getCell(11).alignment = { horizontal: "right" };
    if (typeof valB === "number") {
      row.getCell(11).numFmt = idx < 3 ? "$#,##0.00" : "#,##0";
    }
    row.height = 20;
  });

  // Tabla principal por PDV (encabezado fila 7)
  const branchHeaderRow = 7;
  applyTableHeaderRow(summarySheet, branchHeaderRow, [
    { label: "Punto de Venta", align: "left" },
    { label: "Código", align: "left" },
    { label: "Envíos", align: "right" },
    { label: "Recibidos", align: "right" },
    { label: "En tránsito", align: "right" },
    { label: "Esencias (g)", align: "right" },
    { label: "Esencias (kg)", align: "right" },
    { label: "Unidades", align: "right" },
    { label: "Recibido USD", align: "right" },
    { label: "Tránsito USD", align: "right" },
    { label: "Valor Total USD", align: "right" },
    { label: "Participación", align: "right" },
  ]);

  let currentRow = branchHeaderRow + 1;
  for (const branch of report.byBranch) {
    const row = summarySheet.getRow(currentRow);
    row.getCell(1).value = sanitizeSpreadsheetCell(branch.branchName);
    row.getCell(2).value = sanitizeSpreadsheetCell(branch.branchCode || "—");
    row.getCell(3).value = branch.invoicesCount;
    row.getCell(3).numFmt = "#,##0";
    row.getCell(4).value = branch.receivedCount;
    row.getCell(4).numFmt = "#,##0";
    row.getCell(5).value = branch.inTransitCount;
    row.getCell(5).numFmt = "#,##0";
    row.getCell(6).value = branch.totalEssenceGrams;
    row.getCell(6).numFmt = "#,##0";
    row.getCell(7).value = gramsToKg(branch.totalEssenceGrams);
    row.getCell(7).numFmt = "0.###";
    row.getCell(8).value = branch.totalUnits;
    row.getCell(8).numFmt = "#,##0";
    row.getCell(9).value = roundUsd(branch.receivedUsd);
    row.getCell(9).numFmt = "$#,##0.00";
    row.getCell(10).value = roundUsd(branch.inTransitUsd);
    row.getCell(10).numFmt = "$#,##0.00";
    row.getCell(11).value = roundUsd(branch.totalUsd);
    row.getCell(11).numFmt = "$#,##0.00";
    row.getCell(11).font = { bold: true, color: { argb: "FF111814" } };
    row.getCell(12).value = roundDecimalHalfUp(branch.sharePercent, 1);
    row.getCell(12).numFmt = '0.0"%"';

    for (let col = 3; col <= 12; col++) {
      row.getCell(col).alignment = { horizontal: "right" };
    }
    applyRowBottomBorder(row, 12);
    row.height = 20;
    currentRow++;
  }

  // Fila de totales consolidados por PDV
  const branchTotalRow = summarySheet.getRow(currentRow);
  branchTotalRow.getCell(1).value = "TOTAL CONSOLIDADO";
  branchTotalRow.getCell(1).font = { bold: true, color: { argb: "FF022611" } };
  branchTotalRow.getCell(3).value = report.totals.invoicesCount;
  branchTotalRow.getCell(3).numFmt = "#,##0";
  branchTotalRow.getCell(4).value = report.totals.receivedCount;
  branchTotalRow.getCell(4).numFmt = "#,##0";
  branchTotalRow.getCell(5).value = report.totals.inTransitCount;
  branchTotalRow.getCell(5).numFmt = "#,##0";
  branchTotalRow.getCell(6).value = report.totals.totalEssenceGrams;
  branchTotalRow.getCell(6).numFmt = "#,##0";
  branchTotalRow.getCell(7).value = gramsToKg(report.totals.totalEssenceGrams);
  branchTotalRow.getCell(7).numFmt = "0.###";
  branchTotalRow.getCell(8).value = report.totals.totalUnits;
  branchTotalRow.getCell(8).numFmt = "#,##0";
  branchTotalRow.getCell(9).value = roundUsd(report.totals.receivedUsd);
  branchTotalRow.getCell(9).numFmt = "$#,##0.00";
  branchTotalRow.getCell(10).value = roundUsd(report.totals.inTransitUsd);
  branchTotalRow.getCell(10).numFmt = "$#,##0.00";
  branchTotalRow.getCell(11).value = roundUsd(report.totals.totalUsd);
  branchTotalRow.getCell(11).numFmt = "$#,##0.00";
  branchTotalRow.getCell(12).value = report.totals.totalUsd > 0 ? 100 : 0;
  branchTotalRow.getCell(12).numFmt = '0.0"%"';

  for (let col = 3; col <= 12; col++) {
    branchTotalRow.getCell(col).font = {
      bold: true,
      color: { argb: "FF022611" },
    };
    branchTotalRow.getCell(col).alignment = { horizontal: "right" };
  }
  applyTotalRowStyle(branchTotalRow, 12);

  // ===========================================================================
  // HOJA 2: Por Línea Comercial
  // ===========================================================================
  const categorySheet = workbook.addWorksheet("Por Línea Comercial", {
    views: [{ showGridLines: true }],
  });

  categorySheet.columns = [
    { key: "category", width: 24 },
    { key: "qty", width: 16 },
    { key: "unit", width: 12 },
    { key: "lineCount", width: 18 },
    { key: "totalUsd", width: 18 },
    { key: "sharePercent", width: 16 },
  ];

  applyBannerRow(
    categorySheet,
    6,
    `MONTEMAR PARFUMS — DESGLOSE POR LÍNEA COMERCIAL (${periodLabel})`,
  );

  applyTableHeaderRow(categorySheet, 3, [
    { label: "Línea comercial", align: "left" },
    { label: "Cantidad", align: "right" },
    { label: "Unidad", align: "left" },
    { label: "Líneas despachadas", align: "right" },
    { label: "Valor Total USD", align: "right" },
    { label: "Participación", align: "right" },
  ]);

  let catRowIndex = 4;
  for (const cat of report.byCategory) {
    const row = categorySheet.getRow(catRowIndex);
    const share =
      report.totals.totalUsd > 0
        ? roundDecimalHalfUp((cat.totalUsd / report.totals.totalUsd) * 100, 1)
        : 0;
    const isGram = cat.unitType === "GRAM";

    row.getCell(1).value = sanitizeSpreadsheetCell(
      INVENTORY_CATEGORY_LABELS[cat.category],
    );
    row.getCell(2).value = isGram ? gramsToKg(cat.totalQty) : cat.totalQty;
    row.getCell(2).numFmt = isGram ? "0.###" : "#,##0";
    row.getCell(2).alignment = { horizontal: "right" };
    row.getCell(3).value = sanitizeSpreadsheetCell(isGram ? "kg" : "Und");
    row.getCell(4).value = cat.lineCount;
    row.getCell(4).numFmt = "#,##0";
    row.getCell(4).alignment = { horizontal: "right" };
    row.getCell(5).value = roundUsd(cat.totalUsd);
    row.getCell(5).numFmt = "$#,##0.00";
    row.getCell(5).alignment = { horizontal: "right" };
    row.getCell(5).font = { bold: true, color: { argb: "FF111814" } };
    row.getCell(6).value = share;
    row.getCell(6).numFmt = '0.0"%"';
    row.getCell(6).alignment = { horizontal: "right" };

    applyRowBottomBorder(row, 6);
    row.height = 20;
    catRowIndex++;
  }

  const catTotalRow = categorySheet.getRow(catRowIndex);
  catTotalRow.getCell(1).value = "TOTAL USD";
  catTotalRow.getCell(1).font = { bold: true, color: { argb: "FF022611" } };
  catTotalRow.getCell(4).value = report.byCategory.reduce(
    (sum, c) => sum + c.lineCount,
    0,
  );
  catTotalRow.getCell(4).numFmt = "#,##0";
  catTotalRow.getCell(4).alignment = { horizontal: "right" };
  catTotalRow.getCell(4).font = { bold: true, color: { argb: "FF022611" } };
  catTotalRow.getCell(5).value = roundUsd(report.totals.totalUsd);
  catTotalRow.getCell(5).numFmt = "$#,##0.00";
  catTotalRow.getCell(5).alignment = { horizontal: "right" };
  catTotalRow.getCell(5).font = { bold: true, color: { argb: "FF022611" } };
  catTotalRow.getCell(6).value = report.totals.totalUsd > 0 ? 100 : 0;
  catTotalRow.getCell(6).numFmt = '0.0"%"';
  catTotalRow.getCell(6).alignment = { horizontal: "right" };
  catTotalRow.getCell(6).font = { bold: true, color: { argb: "FF022611" } };
  applyTotalRowStyle(catTotalRow, 6);

  // ===========================================================================
  // HOJA 3: Productos Despachados
  // ===========================================================================
  const productsSheet = workbook.addWorksheet("Productos Despachados", {
    views: [{ showGridLines: true }],
  });

  productsSheet.columns = [
    { key: "ref", width: 16 },
    { key: "name", width: 36 },
    { key: "category", width: 20 },
    { key: "qty", width: 15 },
    { key: "unit", width: 10 },
    { key: "dispatchCount", width: 14 },
    { key: "totalUsd", width: 18 },
  ];

  applyBannerRow(
    productsSheet,
    7,
    `MONTEMAR PARFUMS — PRODUCTOS DESPACHADOS (${periodLabel})`,
  );

  applyTableHeaderRow(productsSheet, 3, [
    { label: "REF", align: "left" },
    { label: "Producto", align: "left" },
    { label: "Línea", align: "left" },
    { label: "Cantidad", align: "right" },
    { label: "Unidad", align: "left" },
    { label: "Despachos", align: "right" },
    { label: "Valor Total USD", align: "right" },
  ]);

  let prodRowIndex = 4;
  for (const prod of report.topProducts) {
    const row = productsSheet.getRow(prodRowIndex);
    const isGram = prod.unitType === "GRAM";

    row.getCell(1).value = sanitizeSpreadsheetCell(prod.ref);
    row.getCell(2).value = sanitizeSpreadsheetCell(prod.name);
    row.getCell(3).value = sanitizeSpreadsheetCell(
      INVENTORY_CATEGORY_LABELS[prod.category],
    );
    row.getCell(4).value = isGram ? gramsToKg(prod.totalQty) : prod.totalQty;
    row.getCell(4).numFmt = isGram ? "0.###" : "#,##0";
    row.getCell(4).alignment = { horizontal: "right" };
    row.getCell(5).value = sanitizeSpreadsheetCell(isGram ? "kg" : "Und");
    row.getCell(6).value = prod.dispatchCount;
    row.getCell(6).numFmt = "#,##0";
    row.getCell(6).alignment = { horizontal: "right" };
    row.getCell(7).value = roundUsd(prod.totalUsd);
    row.getCell(7).numFmt = "$#,##0.00";
    row.getCell(7).alignment = { horizontal: "right" };
    row.getCell(7).font = { bold: true, color: { argb: "FF111814" } };

    applyRowBottomBorder(row, 7);
    row.height = 20;
    prodRowIndex++;
  }

  const prodTotalRow = productsSheet.getRow(prodRowIndex);
  prodTotalRow.getCell(6).value = "TOTAL USD";
  prodTotalRow.getCell(6).alignment = { horizontal: "right" };
  prodTotalRow.getCell(6).font = { bold: true, color: { argb: "FF022611" } };
  prodTotalRow.getCell(7).value = roundUsd(report.totals.totalUsd);
  prodTotalRow.getCell(7).numFmt = "$#,##0.00";
  prodTotalRow.getCell(7).alignment = { horizontal: "right" };
  prodTotalRow.getCell(7).font = { bold: true, color: { argb: "FF022611" } };
  applyTotalRowStyle(prodTotalRow, 7);

  // ===========================================================================
  // HOJA 4: Detalle Facturas
  // ===========================================================================
  const invoicesSheet = workbook.addWorksheet("Detalle Facturas", {
    views: [{ showGridLines: true }],
  });

  invoicesSheet.columns = [
    { key: "consecutivo", width: 15 },
    { key: "date", width: 14 },
    { key: "branchName", width: 26 },
    { key: "status", width: 13 },
    { key: "itemsCount", width: 10 },
    { key: "totalUsd", width: 16 },
    { key: "notes", width: 30 },
    { key: "receivedNotes", width: 30 },
  ];

  applyBannerRow(
    invoicesSheet,
    8,
    `MONTEMAR PARFUMS — DETALLE DE FACTURAS (${periodLabel})`,
  );

  applyTableHeaderRow(invoicesSheet, 3, [
    { label: "Consecutivo", align: "left" },
    { label: "Fecha", align: "left" },
    { label: "Punto de Venta", align: "left" },
    { label: "Estado", align: "left" },
    { label: "Ítems", align: "right" },
    { label: "Total USD", align: "right" },
    { label: "Observaciones despacho", align: "left" },
    { label: "Observaciones PDV", align: "left" },
  ]);

  let invRowIndex = 4;
  for (const record of report.filteredInvoices) {
    const { invoice, shipment, effectiveStatus } = record;
    const row = invoicesSheet.getRow(invRowIndex);
    const dispatchDate = invoice.sentAt ?? invoice.createdAt;

    row.getCell(1).value = sanitizeSpreadsheetCell(
      invoice.consecutivo ?? "Sin asignar",
    );
    row.getCell(2).value = sanitizeSpreadsheetCell(
      formatInvoiceDate(dispatchDate, false),
    );
    row.getCell(3).value = sanitizeSpreadsheetCell(invoice.branchName || "—");
    row.getCell(4).value = sanitizeSpreadsheetCell(
      EFFECTIVE_INVOICE_STATUS_LABELS[effectiveStatus],
    );
    row.getCell(5).value = invoice.items.length;
    row.getCell(5).numFmt = "#,##0";
    row.getCell(5).alignment = { horizontal: "right" };
    row.getCell(6).value = roundUsd(invoice.totalUsd);
    row.getCell(6).numFmt = "$#,##0.00";
    row.getCell(6).alignment = { horizontal: "right" };
    row.getCell(6).font = { bold: true, color: { argb: "FF111814" } };
    row.getCell(7).value = sanitizeSpreadsheetCell(invoice.notes || "");
    row.getCell(8).value = sanitizeSpreadsheetCell(
      shipment?.receivedNotes || "",
    );

    applyRowBottomBorder(row, 8);
    row.height = 20;
    invRowIndex++;
  }

  const invTotalRow = invoicesSheet.getRow(invRowIndex);
  invTotalRow.getCell(5).value = "TOTAL USD";
  invTotalRow.getCell(5).alignment = { horizontal: "right" };
  invTotalRow.getCell(5).font = { bold: true, color: { argb: "FF022611" } };
  invTotalRow.getCell(6).value = roundUsd(report.totals.totalUsd);
  invTotalRow.getCell(6).numFmt = "$#,##0.00";
  invTotalRow.getCell(6).alignment = { horizontal: "right" };
  invTotalRow.getCell(6).font = { bold: true, color: { argb: "FF022611" } };
  applyTotalRowStyle(invTotalRow, 8);

  return workbook;
}

/**
 * Serializa el libro Excel de resumen financiero a `Uint8Array` (para descarga y pruebas).
 */
export async function buildFinancialSummaryExcelBuffer(
  input: FinancialSummaryExcelInput,
): Promise<Uint8Array> {
  const workbook = buildFinancialSummaryExcelWorkbook(input);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(rawBuffer);
}

/**
 * Genera y descarga el `.xlsx` sanitizado del resumen financiero en navegador (SOLO ADMIN).
 */
export async function downloadFinancialSummaryExcel(
  input: FinancialSummaryExcelInput,
): Promise<void> {
  const bytes = await buildFinancialSummaryExcelBuffer(input);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: XLSX_MIME_TYPE,
  });
  triggerBlobDownload(blob, buildFinancialSummaryFilename(input));
}
