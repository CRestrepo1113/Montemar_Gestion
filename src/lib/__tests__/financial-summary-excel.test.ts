import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildFinancialSummaryExcelBuffer,
  buildFinancialSummaryExcelWorkbook,
  buildFinancialSummaryFilename,
} from "@/lib/exports/financial-summary-excel";
import { computeFinancialDispatchSummary } from "@/lib/invoices/financial-summary";
import type { Branch } from "@/types/branch";
import type { AdminInvoiceRecord } from "@/types/invoice";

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

describe("T5.3 (S3) — Exportación Excel sanitizada del resumen financiero por sucursal y período (RN-01, RN-02, RN-09)", () => {
  const branches: Branch[] = [
    {
      id: "branch-a",
      name: "-PDV Norte",
      code: "+PDV-A",
      address: "Norte",
      phone: "3001112233",
      active: true,
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "branch-b",
      name: "PDV Sur",
      code: "PDV-B",
      address: "Sur",
      phone: "3004445566",
      active: true,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ];

  const records: AdminInvoiceRecord[] = [
    {
      invoice: {
        id: "inv-1",
        consecutivo: "FAC-0001",
        branchId: "branch-a",
        branchName: "-PDV Norte",
        status: "EMITIDA",
        items: [
          {
            itemId: "item-es",
            ref: "+2006666",
            name: "=CMD|'calc'!A0",
            category: "ESENCIA",
            qty: 250,
            inputUnit: "g",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
            lineTotalUsd: 8.63,
          },
          {
            itemId: "item-env",
            ref: "-BOT-100",
            name: "@SUM(A1:A10)",
            category: "ENVASE",
            qty: 10,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
            lineTotalUsd: 12.5,
          },
        ],
        totalUsd: 21.13,
        notes: "\t=1+1",
        cancelReason: null,
        createdByUid: "admin-1",
        createdAt: "2026-12-01T10:00:00Z",
        updatedAt: "2026-12-01T10:00:00Z",
        sentAt: "2026-12-01T10:05:00Z",
        cancelledAt: null,
      },
      shipment: {
        id: "inv-1",
        consecutivo: "FAC-0001",
        branchId: "branch-a",
        branchName: "-PDV Norte",
        status: "RECIBIDA",
        items: [],
        sentAt: "2026-12-01T10:05:00Z",
        receivedAt: "2026-12-01T12:00:00Z",
        receivedByUid: "manager-a",
        receivedNotes: "\r+2+2",
        cancelledAt: null,
        cancelReason: null,
      },
      effectiveStatus: "RECIBIDA",
    },
    {
      invoice: {
        id: "inv-2",
        consecutivo: "FAC-0002",
        branchId: "branch-b",
        branchName: "PDV Sur",
        status: "EMITIDA",
        items: [
          {
            itemId: "item-orig",
            ref: "ORIG-01",
            name: "Khamrah 100ml",
            category: "ORIGINAL",
            qty: 2,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 30,
            lineTotalUsd: 60,
          },
        ],
        totalUsd: 60,
        notes: "Envío prioritario",
        cancelReason: null,
        createdByUid: "admin-1",
        createdAt: "2026-12-02T14:00:00Z",
        updatedAt: "2026-12-02T14:00:00Z",
        sentAt: "2026-12-02T14:05:00Z",
        cancelledAt: null,
      },
      shipment: {
        id: "inv-2",
        consecutivo: "FAC-0002",
        branchId: "branch-b",
        branchName: "PDV Sur",
        status: "ENVIADA",
        items: [],
        sentAt: "2026-12-02T14:05:00Z",
        receivedAt: null,
        receivedByUid: null,
        receivedNotes: null,
        cancelledAt: null,
        cancelReason: null,
      },
      effectiveStatus: "ENVIADA",
    },
    // Borrador y Anulada deben quedar excluidas del reporte y del Excel
    {
      invoice: {
        id: "inv-draft",
        consecutivo: null,
        branchId: "branch-b",
        branchName: "PDV Sur",
        status: "BORRADOR",
        items: [],
        totalUsd: 999,
        notes: "",
        cancelReason: null,
        createdByUid: "admin-1",
        createdAt: "2026-12-02T15:00:00Z",
        updatedAt: "2026-12-02T15:00:00Z",
        sentAt: null,
        cancelledAt: null,
      },
      shipment: null,
      effectiveStatus: "BORRADOR",
    },
    {
      invoice: {
        id: "inv-cancelled",
        consecutivo: "FAC-0003",
        branchId: "branch-a",
        branchName: "-PDV Norte",
        status: "ANULADA",
        items: [],
        totalUsd: 500,
        notes: "",
        cancelReason: "Error",
        createdByUid: "admin-1",
        createdAt: "2026-12-02T16:00:00Z",
        updatedAt: "2026-12-02T16:00:00Z",
        sentAt: "2026-12-02T16:05:00Z",
        cancelledAt: "2026-12-02T17:00:00Z",
      },
      shipment: null,
      effectiveStatus: "ANULADA",
    },
  ];

  it("construye libro multi-hoja .xlsx con totales USD exactos y neutraliza toda fórmula peligrosa (RN-09)", async () => {
    const report = computeFinancialDispatchSummary(records, branches, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
      branchId: "ALL",
      statusScope: "ALL_DISPATCHED",
    });

    const exportInput = {
      report,
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
      branchLabel: "Todos los PDV",
      statusScope: "ALL_DISPATCHED" as const,
      generatedAtIso: "2026-12-03T18:00:00Z",
    };

    // Verifica preservación de \r antes de serializar
    const inMemory = buildFinancialSummaryExcelWorkbook(exportInput);
    expect(collectAllWorksheetStringValues(inMemory)).toContain("'\r+2+2");

    // Serializa y re-carga libro .xlsx real con exceljs
    const buffer = await buildFinancialSummaryExcelBuffer(exportInput);
    expect(buffer.byteLength).toBeGreaterThan(2000);

    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer.buffer as ArrayBuffer);

    expect(reloaded.worksheets.map((ws) => ws.name)).toEqual([
      "Resumen por PDV",
      "Por Línea Comercial",
      "Productos Despachados",
      "Detalle Facturas",
    ]);

    const allStrings = collectAllWorksheetStringValues(reloaded);

    // Vectores maliciosos neutralizados con prefijo '
    expect(allStrings).toContain("'-PDV Norte");
    expect(allStrings).toContain("'+PDV-A");
    expect(allStrings).toContain("'+2006666");
    expect(allStrings).toContain("'=CMD|'calc'!A0");
    expect(allStrings).toContain("'-BOT-100");
    expect(allStrings).toContain("'@SUM(A1:A10)");
    expect(allStrings).toContain("'\t=1+1");
    expect(allStrings).toContain("'\n+2+2");

    // Cero celdas textuales iniciando con disparador de fórmula
    expect(allStrings.filter((text) => /^[=+\-@\t\r]/.test(text))).toEqual([]);

    // Excluye facturas BORRADOR y ANULADA
    expect(allStrings).not.toContain("FAC-0003");

    // Verifica totales numéricos consolidados en Hoja 1 (Resumen por PDV)
    const summarySheet = reloaded.getWorksheet("Resumen por PDV");
    expect(summarySheet).toBeDefined();
    // KPI encabezado: K2 = Valor enviado USD ($81.13), K3 = Recibido ($21.13), K4 = Tránsito ($60.00)
    expect(summarySheet?.getCell("K2").value).toBe(81.13);
    expect(summarySheet?.getCell("K3").value).toBe(21.13);
    expect(summarySheet?.getCell("K4").value).toBe(60);
    expect(summarySheet?.getCell("K5").value).toBe(2);

    // Fila de total consolidado (fila 10: 2 sucursales en filas 8 y 9)
    expect(summarySheet?.getCell("F10").value).toBe(250); // 250 g esencias
    expect(summarySheet?.getCell("G10").value).toBe(0.25); // 0.25 kg esencias
    expect(summarySheet?.getCell("H10").value).toBe(12); // 10 envases + 2 originales
    expect(summarySheet?.getCell("K10").value).toBe(81.13);

    // Verifica hoja Detalle Facturas (2 facturas en filas 4-5, total en fila 6)
    const invoicesSheet = reloaded.getWorksheet("Detalle Facturas");
    expect(invoicesSheet?.getCell("F6").value).toBe(81.13);
  });

  it("construye nombres de archivo sanitizados según filtro de sucursal y rango", () => {
    expect(
      buildFinancialSummaryFilename({
        fromDate: "2026-12-01",
        toDate: "2026-12-31",
        branchLabel: "PDV Norte / Centro #1",
      }),
    ).toBe("Resumen_Financiero_PDV_Norte_Centro_1_2026-12-01_a_2026-12-31.xlsx");

    expect(
      buildFinancialSummaryFilename({
        fromDate: "",
        toDate: "",
        branchLabel: "Todos los PDV",
      }),
    ).toBe("Resumen_Financiero_Todos_los_PDV_Historial_Completo.xlsx");

    expect(
      buildFinancialSummaryFilename({
        fromDate: "2026-12-01",
        toDate: "",
        branchLabel: "PDV Sur",
      }),
    ).toBe("Resumen_Financiero_PDV_Sur_desde_2026-12-01.xlsx");
  });
});
