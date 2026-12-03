import { describe, expect, it } from "vitest";
import {
  computeFinancialDispatchSummary,
  getPresetDateRange,
  isIsoDateWithinRange,
} from "@/lib/invoices/financial-summary";
import type { Branch } from "@/types/branch";
import type { AdminInvoiceRecord } from "@/types/invoice";

const BRANCHES: Branch[] = [
  {
    id: "branch-a",
    name: "PDV Norte",
    code: "PDV-A",
    address: "",
    phone: "",
    active: true,
    createdAt: null,
  },
  {
    id: "branch-b",
    name: "PDV Sur",
    code: "PDV-B",
    address: "",
    phone: "",
    active: true,
    createdAt: null,
  },
];

function makeRecord(params: {
  id: string;
  consecutivo: string | null;
  branchId: string;
  branchName: string;
  effectiveStatus: AdminInvoiceRecord["effectiveStatus"];
  sentAt: string | null;
  items: AdminInvoiceRecord["invoice"]["items"];
  totalUsd: number;
}): AdminInvoiceRecord {
  const invoiceStatus =
    params.effectiveStatus === "BORRADOR"
      ? "BORRADOR"
      : params.effectiveStatus === "ANULADA"
        ? "ANULADA"
        : "EMITIDA";

  return {
    invoice: {
      id: params.id,
      consecutivo: params.consecutivo,
      branchId: params.branchId,
      branchName: params.branchName,
      status: invoiceStatus,
      items: params.items,
      totalUsd: params.totalUsd,
      notes: "",
      cancelReason:
        params.effectiveStatus === "ANULADA" ? "Anulada en prueba" : null,
      createdByUid: "admin-1",
      createdAt: params.sentAt ?? "2026-12-01T12:00:00Z",
      updatedAt: null,
      sentAt: params.sentAt,
      cancelledAt: null,
    },
    shipment:
      params.effectiveStatus === "BORRADOR"
        ? null
        : {
            id: params.id,
            consecutivo: params.consecutivo ?? "",
            branchId: params.branchId,
            branchName: params.branchName,
            status:
              params.effectiveStatus === "RECIBIDA"
                ? "RECIBIDA"
                : params.effectiveStatus === "ANULADA"
                  ? "ANULADA"
                  : "ENVIADA",
            items: [],
            sentAt: params.sentAt,
            receivedAt:
              params.effectiveStatus === "RECIBIDA"
                ? "2026-12-03T18:00:00Z"
                : null,
            receivedByUid:
              params.effectiveStatus === "RECIBIDA" ? "manager-a" : null,
            receivedNotes: null,
            cancelledAt: null,
            cancelReason: null,
          },
    effectiveStatus: params.effectiveStatus,
  };
}

describe("T3.5 — Resumen financiero y de cantidades por PDV y rango de fechas", () => {
  const sampleRecords: AdminInvoiceRecord[] = [
    // Debe EXCLUIRSE (BORRADOR)
    makeRecord({
      id: "inv-draft",
      consecutivo: null,
      branchId: "branch-a",
      branchName: "PDV Norte",
      effectiveStatus: "BORRADOR",
      sentAt: null,
      totalUsd: 999.99,
      items: [
        {
          itemId: "i1",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          qty: 5000,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
          lineTotalUsd: 172.5,
        },
      ],
    }),
    // Debe EXCLUIRSE (ANULADA)
    makeRecord({
      id: "inv-cancelled",
      consecutivo: "FAC-0001",
      branchId: "branch-a",
      branchName: "PDV Norte",
      effectiveStatus: "ANULADA",
      sentAt: "2026-12-02T14:00:00Z",
      totalUsd: 50,
      items: [
        {
          itemId: "i1",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          qty: 1000,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 50,
          lineTotalUsd: 50,
        },
      ],
    }),
    // INCLUIDA — RECIBIDA en branch-a (diciembre)
    makeRecord({
      id: "inv-2",
      consecutivo: "FAC-0002",
      branchId: "branch-a",
      branchName: "PDV Norte",
      effectiveStatus: "RECIBIDA",
      sentAt: "2026-12-02T15:00:00Z",
      totalUsd: 21.13,
      items: [
        {
          itemId: "i1",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          qty: 250,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
          lineTotalUsd: 8.63,
        },
        {
          itemId: "i2",
          ref: "BOT-100",
          name: "Botella 100 ml",
          category: "ENVASE",
          qty: 10,
          inputUnit: "Und",
          unitType: "UNIT",
          unitPriceUsd: 1.25,
          lineTotalUsd: 12.5,
        },
      ],
    }),
    // INCLUIDA — ENVIADA (en tránsito) en branch-b (diciembre)
    makeRecord({
      id: "inv-3",
      consecutivo: "FAC-0003",
      branchId: "branch-b",
      branchName: "PDV Sur",
      effectiveStatus: "ENVIADA",
      sentAt: "2026-12-03T16:00:00Z",
      totalUsd: 11.49,
      items: [
        {
          itemId: "i1",
          ref: "LZ-100",
          name: "Oud Royal",
          category: "ESENCIA",
          qty: 333,
          inputUnit: "g",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
          lineTotalUsd: 11.49,
        },
      ],
    }),
    // INCLUIDA en noviembre (branch-a)
    makeRecord({
      id: "inv-4",
      consecutivo: "FAC-0004",
      branchId: "branch-a",
      branchName: "PDV Norte",
      effectiveStatus: "RECIBIDA",
      sentAt: "2026-11-15T15:00:00Z",
      totalUsd: 45,
      items: [
        {
          itemId: "i3",
          ref: "ORIG-01",
          name: "Sauvage EDP",
          category: "ORIGINAL",
          qty: 1,
          inputUnit: "Und",
          unitType: "UNIT",
          unitPriceUsd: 45,
          lineTotalUsd: 45,
        },
      ],
    }),
  ];

  it("excluye BORRADOR y ANULADA, suma en centavos exactos y separa gramos de unidades", () => {
    const report = computeFinancialDispatchSummary(sampleRecords, BRANCHES, {
      fromDate: "",
      toDate: "",
      branchId: "ALL",
      statusScope: "ALL_DISPATCHED",
    });

    expect(report.isInvalidDateRange).toBe(false);
    expect(report.totals).toEqual({
      invoicesCount: 3,
      receivedCount: 2,
      inTransitCount: 1,
      totalEssenceGrams: 583, // 250 + 333
      totalUnits: 11, // 10 envases + 1 original
      totalUsd: 77.62, // 21.13 + 11.49 + 45.00
      receivedUsd: 66.13,
      inTransitUsd: 11.49,
      branchesWithDispatches: 2,
    });

    // Ordenado por totalUsd descendente: PDV Norte ($66.13) antes que PDV Sur ($11.49)
    expect(report.byBranch.map((b) => b.branchId)).toEqual([
      "branch-a",
      "branch-b",
    ]);
    expect(report.byBranch[0]?.totalUsd).toBe(66.13);
    expect(report.byBranch[0]?.sharePercent).toBe(85.2);
    expect(report.byBranch[1]?.totalUsd).toBe(11.49);
    expect(report.byBranch[1]?.sharePercent).toBe(14.8);

    // Desglose por categoría
    const esenciaCat = report.byCategory.find((c) => c.category === "ESENCIA");
    const originalCat = report.byCategory.find(
      (c) => c.category === "ORIGINAL",
    );
    expect(esenciaCat).toEqual({
      category: "ESENCIA",
      unitType: "GRAM",
      totalQty: 583,
      totalUsd: 20.12, // 8.63 + 11.49
      lineCount: 2,
    });
    expect(originalCat?.totalUsd).toBe(45);

    // Top productos ordenado por valor USD
    expect(report.topProducts.map((p) => p.ref)).toEqual([
      "ORIG-01",
      "LZ-100",
      "BOT-100",
    ]);
    expect(report.topProducts[1]?.totalQty).toBe(583);
  });

  it("filtra por rango de fechas inclusivo, sucursal y estado de despacho", () => {
    const decReport = computeFinancialDispatchSummary(sampleRecords, BRANCHES, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
      branchId: "ALL",
      statusScope: "ALL_DISPATCHED",
    });
    expect(decReport.totals.invoicesCount).toBe(2);
    expect(decReport.totals.totalUsd).toBe(32.62); // 21.13 + 11.49

    // Solo en tránsito en diciembre
    const transitOnly = computeFinancialDispatchSummary(
      sampleRecords,
      BRANCHES,
      {
        fromDate: "2026-12-01",
        toDate: "2026-12-31",
        branchId: "ALL",
        statusScope: "ENVIADA",
      },
    );
    expect(transitOnly.totals.invoicesCount).toBe(1);
    expect(transitOnly.totals.totalUsd).toBe(11.49);

    // Solo PDV Norte en noviembre
    const novBranchA = computeFinancialDispatchSummary(
      sampleRecords,
      BRANCHES,
      {
        fromDate: "2026-11-01",
        toDate: "2026-11-30",
        branchId: "branch-a",
        statusScope: "ALL_DISPATCHED",
      },
    );
    expect(novBranchA.totals.invoicesCount).toBe(1);
    expect(novBranchA.totals.totalUsd).toBe(45);

    // Rango de fechas invertido se detecta limpiamente
    const invalidRange = computeFinancialDispatchSummary(
      sampleRecords,
      BRANCHES,
      {
        fromDate: "2026-12-10",
        toDate: "2026-12-01",
        branchId: "ALL",
        statusScope: "ALL_DISPATCHED",
      },
    );
    expect(invalidRange.isInvalidDateRange).toBe(true);
    expect(invalidRange.totals.invoicesCount).toBe(0);
  });

  it("genera presets de fechas deterministas y valida inclusividad de bordes", () => {
    const refDate = new Date(2026, 11, 15, 10, 0, 0); // 15 dic 2026

    expect(getPresetDateRange("ALL", refDate)).toEqual({
      fromDate: "",
      toDate: "",
    });
    expect(getPresetDateRange("THIS_MONTH", refDate)).toEqual({
      fromDate: "2026-12-01",
      toDate: "2026-12-15",
    });
    expect(getPresetDateRange("PREVIOUS_MONTH", refDate)).toEqual({
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
    });
    expect(getPresetDateRange("LAST_30_DAYS", refDate)).toEqual({
      fromDate: "2026-11-16",
      toDate: "2026-12-15",
    });

    const localMidday = new Date(2026, 11, 15, 12, 0, 0).toISOString();
    expect(isIsoDateWithinRange(localMidday, "2026-12-15", "2026-12-15")).toBe(
      true,
    );
    expect(isIsoDateWithinRange(localMidday, "2026-12-16", "2026-12-20")).toBe(
      false,
    );
  });
});
