import { describe, expect, it } from "vitest";
import { findForbiddenFinancialFieldsDeep } from "@/lib/invoices/invoice-domain";
import {
  canTransitionReturnStatus,
  countReturnsByStatus,
  evaluateReturnLineQty,
  filterBranchReturns,
  formatReturnCode,
} from "@/lib/returns/return-domain";
import {
  cancelBranchReturnInputSchema,
  confirmBranchReturnReceiptInputSchema,
  createBranchReturnInputSchema,
  recordDirectBranchReturnInputSchema,
} from "@/lib/validators/return";
import type { BranchReturn } from "@/types/return";

describe("T5.2 (S2) — Dominio y validadores de devoluciones PDV → Bodega", () => {
  it("aplica la máquina de estados estricta de devoluciones (ENVIADA → RECIBIDA | ANULADA)", () => {
    expect(canTransitionReturnStatus("ENVIADA", "RECIBIDA")).toBe(true);
    expect(canTransitionReturnStatus("ENVIADA", "ANULADA")).toBe(true);
    expect(canTransitionReturnStatus("ENVIADA", "ENVIADA")).toBe(false);

    // RECIBIDA y ANULADA son inmutables
    expect(canTransitionReturnStatus("RECIBIDA", "ANULADA")).toBe(false);
    expect(canTransitionReturnStatus("RECIBIDA", "ENVIADA")).toBe(false);
    expect(canTransitionReturnStatus("ANULADA", "RECIBIDA")).toBe(false);
    expect(canTransitionReturnStatus("ANULADA", "ENVIADA")).toBe(false);
  });

  it("evalúa cantidades en vivo con g/kg para esencias y bloqueo de sobregiro (RN-02 / RN-03)", () => {
    // 0.25 kg (250 g) sobre 500 g disponibles → válido, quedan 250 g
    expect(
      evaluateReturnLineQty({
        availableQty: 500,
        inputQtyStr: "0.25",
        inputUnit: "kg",
        unitType: "GRAM",
      }),
    ).toEqual({
      isValid: true,
      error: null,
      storageQty: 250,
      remainingQty: 250,
      exceedsStock: false,
    });

    // Devolución exacta del total disponible → quedan 0
    expect(
      evaluateReturnLineQty({
        availableQty: 10,
        inputQtyStr: "10",
        inputUnit: "Und",
        unitType: "UNIT",
      }),
    ).toEqual({
      isValid: true,
      error: null,
      storageQty: 10,
      remainingQty: 0,
      exceedsStock: false,
    });

    // Sobregiro bloqueado
    const overflow = evaluateReturnLineQty({
      availableQty: 200,
      inputQtyStr: "0.3",
      inputUnit: "kg",
      unitType: "GRAM",
    });
    expect(overflow.isValid).toBe(false);
    expect(overflow.exceedsStock).toBe(true);
    expect(overflow.remainingQty).toBeNull();

    // Cantidad <= 0 o decimales inválidos rechazados
    expect(
      evaluateReturnLineQty({
        availableQty: 100,
        inputQtyStr: "0",
        inputUnit: "g",
        unitType: "GRAM",
      }).isValid,
    ).toBe(false);
    expect(
      evaluateReturnLineQty({
        availableQty: 10,
        inputQtyStr: "2.5",
        inputUnit: "Und",
        unitType: "UNIT",
      }).isValid,
    ).toBe(false);
  });

  it("cuenta, formatea código y filtra devoluciones por estado, sucursal y texto sin tildes", () => {
    const sample: BranchReturn[] = [
      {
        id: "abc123def",
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: [
          {
            itemId: "i1",
            ref: "LZ-100",
            name: "Ámbar Real",
            category: "ESENCIA",
            qty: 250,
            inputUnit: "g",
            unitType: "GRAM",
          },
        ],
        reason: "Rotación de aroma",
        createdByUid: "manager-a",
        createdAt: "2026-12-03T10:00:00Z",
        receivedAt: null,
        receivedByUid: null,
        receivedNotes: null,
        cancelledAt: null,
        cancelledByUid: null,
        cancelReason: null,
      },
      {
        id: "xyz789uvw",
        branchId: "branch-b",
        branchName: "PDV Sur",
        status: "RECIBIDA",
        items: [
          {
            itemId: "i2",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            qty: 12,
            inputUnit: "Und",
            unitType: "UNIT",
          },
        ],
        reason: "Excedente de tienda",
        createdByUid: "admin-1",
        createdAt: "2026-12-03T14:00:00Z",
        receivedAt: "2026-12-03T14:00:00Z",
        receivedByUid: "admin-1",
        receivedNotes: "Ingresado conforme",
        cancelledAt: null,
        cancelledByUid: null,
        cancelReason: null,
      },
    ];

    expect(formatReturnCode("abc123def")).toBe("DEV-ABC123");
    expect(countReturnsByStatus(sample)).toEqual({
      ALL: 2,
      ENVIADA: 1,
      RECIBIDA: 1,
      ANULADA: 0,
    });

    // Orden más recientes primero
    expect(
      filterBranchReturns(sample, { status: "ALL" }).map((r) => r.id),
    ).toEqual(["xyz789uvw", "abc123def"]);

    // Búsqueda sin tildes ("ambar" encuentra "Ámbar Real")
    expect(
      filterBranchReturns(sample, {
        status: "ENVIADA",
        branchId: "branch-a",
        search: "ambar",
      }).map((r) => r.id),
    ).toEqual(["abc123def"]);

    // Búsqueda por código corto DEV-XYZ789
    expect(
      filterBranchReturns(sample, {
        status: "ALL",
        search: "dev-xyz789",
      }).map((r) => r.id),
    ).toEqual(["xyz789uvw"]);
  });

  it("valida esquemas Zod de creación, confirmación, cancelación y registro directo sin campos financieros (RN-01)", () => {
    const createOk = createBranchReturnInputSchema.safeParse({
      branchId: "branch-a",
      reason: "Excedente de temporada",
      items: [
        {
          itemId: "i1",
          ref: " 2006666 ",
          name: "Oud Royal",
          category: "ESENCIA",
          inputQty: 0.25,
          inputUnit: "kg",
          unitType: "GRAM",
        },
        {
          itemId: "i2",
          ref: "BOT-100",
          name: "Botella 100 ml",
          category: "ENVASE",
          inputQty: 5,
          inputUnit: "Und",
          unitType: "UNIT",
        },
      ],
    });
    expect(createOk.success).toBe(true);
    if (createOk.success) {
      expect(createOk.data.items[0]?.ref).toBe("2006666");
      expect(createOk.data.items[0]?.qty).toBe(250);
      expect(createOk.data.items[1]?.qty).toBe(5);
      expect(findForbiddenFinancialFieldsDeep(createOk.data)).toEqual([]);
    }

    // Rechaza líneas vacías y productos duplicados
    expect(
      createBranchReturnInputSchema.safeParse({
        branchId: "branch-a",
        reason: "Motivo válido",
        items: [],
      }).success,
    ).toBe(false);

    expect(
      createBranchReturnInputSchema.safeParse({
        branchId: "branch-a",
        reason: "Motivo válido",
        items: [
          {
            itemId: "i1",
            ref: "LZ-100",
            name: "Oud",
            category: "ESENCIA",
            inputQty: 100,
            inputUnit: "g",
            unitType: "GRAM",
          },
          {
            itemId: "i1",
            ref: "LZ-100",
            name: "Oud",
            category: "ESENCIA",
            inputQty: 50,
            inputUnit: "g",
            unitType: "GRAM",
          },
        ],
      }).success,
    ).toBe(false);

    // Rechaza unidad incompatible y motivo demasiado corto
    expect(
      createBranchReturnInputSchema.safeParse({
        branchId: "branch-a",
        reason: "OK",
        items: [
          {
            itemId: "i1",
            ref: "LZ-100",
            name: "Oud",
            category: "ESENCIA",
            inputQty: 100,
            inputUnit: "Und",
            unitType: "GRAM",
          },
        ],
      }).success,
    ).toBe(false);

    // Confirmación y cancelación
    const confirmOk = confirmBranchReturnReceiptInputSchema.safeParse({
      returnId: "ret-1",
      receivedNotes: "  ",
    });
    expect(confirmOk.success).toBe(true);
    if (confirmOk.success) {
      expect(confirmOk.data.receivedNotes).toBeNull();
    }

    expect(
      cancelBranchReturnInputSchema.safeParse({
        returnId: "ret-1",
        cancelReason: "abc",
      }).success,
    ).toBe(false);

    expect(
      cancelBranchReturnInputSchema.safeParse({
        returnId: "ret-1",
        cancelReason: "Error en captura de cantidad",
      }).success,
    ).toBe(true);

    // Directa Admin
    const directOk = recordDirectBranchReturnInputSchema.safeParse({
      branchId: "branch-a",
      reason: "Entrega directa en Bodega",
      receivedNotes: "Completo",
      items: [
        {
          itemId: "i2",
          ref: "BOT-100",
          name: "Botella 100 ml",
          category: "ENVASE",
          inputQty: 3,
          inputUnit: "Und",
          unitType: "UNIT",
        },
      ],
    });
    expect(directOk.success).toBe(true);
    if (directOk.success) {
      expect(findForbiddenFinancialFieldsDeep(directOk.data)).toEqual([]);
    }
  });
});
