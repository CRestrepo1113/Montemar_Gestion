import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildAdminInvoiceExcelBuffer,
  buildAdminInvoiceExcelWorkbook,
  buildAdminInvoicePdfDocument,
  type AdminInvoiceExportInput,
} from "@/lib/exports/admin-invoice-exports";
import {
  buildPdvDeliveryReceiptExcelBuffer,
  buildPdvDeliveryReceiptPdfDocument,
} from "@/lib/exports/pdv-receipt-exports";
import {
  sanitizeExportFilename,
  sanitizeSpreadsheetCell,
} from "@/lib/exports/spreadsheet-sanitizer";
import type { BranchShipment } from "@/types/invoice";

function collectAllWorksheetStringValues(workbook: ExcelJS.Workbook): string[] {
  const values: string[] = [];
  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === "string") {
          values.push(cell.value);
        }
      });
    });
  });
  return values;
}

describe("QA-06 — Sanitización Excel anti-Formula Injection y exportaciones PDF/XLSX (RN-01, RN-09)", () => {
  it("antepone apóstrofo a toda cadena que inicie con =, +, -, @, \\t, \\r o espacios + fórmula", () => {
    expect(sanitizeSpreadsheetCell("=CMD|'calc'")).toBe("'=CMD|'calc'");
    expect(sanitizeSpreadsheetCell("+1+1")).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell("-2")).toBe("'-2");
    expect(sanitizeSpreadsheetCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell("\t=1+1")).toBe("'\t=1+1");
    expect(sanitizeSpreadsheetCell("\r+2+2")).toBe("'\r+2+2");
    expect(sanitizeSpreadsheetCell("  =HYPERLINK(\"http://evil\")")).toBe(
      "'  =HYPERLINK(\"http://evil\")",
    );

    // Texto normal e inofensivo se preserva sin alterar
    expect(sanitizeSpreadsheetCell("Oud Royal")).toBe("Oud Royal");
    expect(sanitizeSpreadsheetCell("LZ-100")).toBe("LZ-100");
    expect(sanitizeSpreadsheetCell("")).toBe("");
    expect(sanitizeSpreadsheetCell(null)).toBe("");
    expect(sanitizeSpreadsheetCell(undefined)).toBe("");

    // Sanitización de nombres de archivo
    expect(sanitizeExportFilename("Factura FAC-0001 / PDV Norte: #1")).toBe(
      "Factura_FAC-0001_PDV_Norte_1",
    );
  });

  it("neutraliza fórmulas en todas las celdas de texto del archivo .xlsx real de Factura Interna Admin", async () => {
    const maliciousInvoice: AdminInvoiceExportInput = {
      consecutivo: "FAC-0007",
      branchName: "-PDV Norte",
      effectiveStatus: "ANULADA",
      dateIso: "2026-12-03T15:00:00Z",
      items: [
        {
          itemId: "item-1",
          ref: "+LZ-100",
          name: "=CMD|'calc'!A0",
          category: "ESENCIA",
          qty: 250,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
          lineTotalUsd: 8.63,
        },
        {
          itemId: "item-2",
          ref: "-BOT-100",
          name: "@SUM(A1:A10)",
          category: "ENVASE",
          qty: 1000,
          inputUnit: "Und",
          unitType: "UNIT",
          unitPriceUsd: 0.0027,
          lineTotalUsd: 2.7,
        },
      ],
      totalUsd: 11.33,
      notes: "\t=1+1",
      receivedNotes: "\r+2+2",
      cancelReason: "=HYPERLINK(\"https://evil.example\")",
    };

    // Verifica antes de serializar que el workbook preserva el prefijo exacto para \r
    const inMemoryWorkbook = buildAdminInvoiceExcelWorkbook(maliciousInvoice);
    const inMemoryTexts = collectAllWorksheetStringValues(inMemoryWorkbook);
    expect(inMemoryTexts).toContain("'\r+2+2");

    const buffer = await buildAdminInvoiceExcelBuffer(maliciousInvoice);
    expect(buffer.byteLength).toBeGreaterThan(1000);

    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer.buffer as ArrayBuffer);

    const textCells = collectAllWorksheetStringValues(reloaded);

    // Verifica que los vectores peligrosos quedaron neutralizados con prefijo '
    // (OpenXML normaliza CR \r -> LF \n al re-parsear, conservando el prefijo ')
    expect(textCells).toContain("'-PDV Norte");
    expect(textCells).toContain("'+LZ-100");
    expect(textCells).toContain("'=CMD|'calc'!A0");
    expect(textCells).toContain("'-BOT-100");
    expect(textCells).toContain("'@SUM(A1:A10)");
    expect(textCells).toContain("'\t=1+1");
    expect(textCells).toContain("'\n+2+2");
    expect(textCells).toContain("'=HYPERLINK(\"https://evil.example\")");

    // Ninguna celda de texto del archivo exportado puede iniciar con disparador de fórmula
    const dangerousCells = textCells.filter((text) =>
      /^[=+\-@\t\r]/.test(text),
    );
    expect(dangerousCells).toEqual([]);

    // Verifica integridad de valores numéricos y bloque de firmas
    const sheet = reloaded.getWorksheet("Factura Interna");
    expect(sheet).toBeDefined();
    expect(sheet?.getCell("G7").value).toBe(8.63);
    expect(sheet?.getCell("G8").value).toBe(2.7);
    expect(sheet?.getCell("G9").value).toBe(11.33);
    expect(textCells).toContain("Entrega Bodega:");
    expect(textCells).toContain("Recibe PDV:");
  });

  it("genera Comprobante de Entrega .xlsx para PDV sanitizado y con CERO campos monetarios (RN-01, RN-09)", async () => {
    const shipment: BranchShipment = {
      id: "inv-pdv-1",
      consecutivo: "FAC-0012",
      branchId: "branch-a",
      branchName: "PDV Norte",
      status: "RECIBIDA",
      items: [
        {
          itemId: "item-1",
          ref: "LZ-100",
          name: "=CMD|'calc'",
          category: "ESENCIA",
          qty: 250,
          inputUnit: "kg",
          unitType: "GRAM",
        },
        {
          itemId: "item-2",
          ref: "BOT-100",
          name: "Botella 100 ml",
          category: "ENVASE",
          qty: 12,
          inputUnit: "Und",
          unitType: "UNIT",
        },
      ],
      sentAt: "2026-12-03T10:00:00Z",
      receivedAt: "2026-12-03T12:30:00Z",
      receivedByUid: "manager-a",
      receivedNotes: "+Recibido completo",
      cancelledAt: null,
      cancelReason: null,
    };

    const buffer = await buildPdvDeliveryReceiptExcelBuffer(shipment);
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer.buffer as ArrayBuffer);

    const textCells = collectAllWorksheetStringValues(reloaded);
    expect(textCells).toContain("'=CMD|'calc'");
    expect(textCells).toContain("'+Recibido completo");
    expect(textCells.filter((text) => /^[=+\-@\t\r]/.test(text))).toEqual([]);

    // RN-01: Cero referencias monetarias en el comprobante PDV
    const joined = textCells.join(" ");
    expect(joined).not.toMatch(/USD|\$|Precio|Subtotal|Total/i);
    expect(textCells).toContain("Entrega Bodega:");
    expect(textCells).toContain("Recibe PDV:");
  });

  it("genera PDF editorial completo para Admin y Comprobante PDF sin precios para PDV (HU-4.1)", () => {
    const adminPdf = buildAdminInvoicePdfDocument(
      {
        consecutivo: "FAC-0042",
        branchName: "PDV Norte",
        effectiveStatus: "ENVIADA",
        dateIso: "2026-12-03T10:00:00Z",
        items: [
          {
            itemId: "item-1",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            qty: 250,
            inputUnit: "kg",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
            lineTotalUsd: 8.63,
          },
        ],
        totalUsd: 8.63,
        notes: "Entregar antes de las 5 pm",
      },
      null,
    );

    const adminRaw = adminPdf.output();
    expect(adminRaw.startsWith("%PDF-")).toBe(true);
    expect(adminRaw).toContain("FAC-0042");
    expect(adminRaw).toContain("TOTAL USD");
    expect(adminRaw).toContain("$8.63");
    expect(adminRaw).toContain("Entrega Bodega");
    expect(adminRaw).toContain("Recibe PDV");

    const pdvPdf = buildPdvDeliveryReceiptPdfDocument(
      {
        id: "inv-42",
        consecutivo: "FAC-0042",
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: [
          {
            itemId: "item-1",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            qty: 250,
            inputUnit: "kg",
            unitType: "GRAM",
          },
        ],
        sentAt: "2026-12-03T10:00:00Z",
        receivedAt: null,
        receivedByUid: null,
        receivedNotes: null,
        cancelledAt: null,
        cancelReason: null,
      },
      null,
    );

    const pdvRaw = pdvPdf.output();
    expect(pdvRaw.startsWith("%PDF-")).toBe(true);
    expect(pdvRaw).toContain("FAC-0042");
    expect(pdvRaw).toContain("Comprobante de entrega");
    expect(pdvRaw).toContain("Entrega Bodega");
    expect(pdvRaw).toContain("Recibe PDV");
    // RN-01: Cero precios ni montos USD en el comprobante PDV
    expect(pdvRaw).not.toContain("TOTAL USD");
    expect(pdvRaw).not.toContain("Subtotal USD");
    expect(pdvRaw).not.toContain("Precio Unit");
    expect(pdvRaw).not.toContain("$8.63");
  });
});
