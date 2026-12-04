import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findForbiddenFinancialFieldsDeep } from "@/lib/invoices/invoice-domain";
import { ReturnDomainError } from "@/lib/returns/return-domain";
import {
  cancelBranchReturn,
  confirmBranchReturnReceipt,
  createBranchReturn,
  listAdminBranchReturns,
  listBranchReturns,
  recordDirectBranchReturn,
} from "@/services/returns.service";

let testEnv: RulesTestEnvironment;

function getDbFor(uid: string): Firestore {
  return testEnv.authenticatedContext(uid).firestore() as unknown as Firestore;
}

async function seedReturnFixtures() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await setDoc(doc(db, "users", "admin-1"), {
      email: "admin@montemar.com",
      displayName: "Admin Montemar",
      role: "admin",
      branchId: null,
      active: true,
    });
    await setDoc(doc(db, "users", "manager-a"), {
      email: "norte@montemar.com",
      displayName: "Encargado Norte",
      role: "branch_manager",
      branchId: "branch-a",
      active: true,
    });
    await setDoc(doc(db, "users", "manager-b"), {
      email: "sur@montemar.com",
      displayName: "Encargado Sur",
      role: "branch_manager",
      branchId: "branch-b",
      active: true,
    });

    await setDoc(doc(db, "branches", "branch-a"), {
      name: "PDV Norte",
      code: "PDV-A",
      address: "Norte",
      phone: "3001112233",
      active: true,
    });
    await setDoc(doc(db, "branches", "branch-b"), {
      name: "PDV Sur",
      code: "PDV-B",
      address: "Sur",
      phone: "3004445566",
      active: true,
    });

    // Bodega Central
    await setDoc(doc(db, "inventory_items", "item-esencia"), {
      ref: "LZ-100",
      refNormalized: "LZ-100",
      nombreIber: "OUD IBER",
      nombreReal: "Oud Royal",
      brand: "Montemar",
      category: "ESENCIA",
      subCategory: null,
      unitType: "GRAM",
      stockBodega: 1000,
      minStockBodega: 200,
      imageUrl: "",
      isPublished: false,
      active: true,
    });
    await setDoc(doc(db, "inventory_items", "item-envase"), {
      ref: "BOT-100",
      refNormalized: "BOT-100",
      nombreIber: "BOTELLAS",
      nombreReal: "Botella 100 ml",
      brand: "",
      category: "ENVASE",
      subCategory: "BOTELLAS",
      unitType: "UNIT",
      stockBodega: 50,
      minStockBodega: 10,
      imageUrl: "",
      isPublished: false,
      active: true,
    });

    // Stock inicial en PDV Norte (branch-a)
    await setDoc(doc(db, "branches/branch-a/stock", "item-esencia"), {
      itemId: "item-esencia",
      ref: "LZ-100",
      name: "Oud Royal",
      category: "ESENCIA",
      unitType: "GRAM",
      quantity: 500,
      minStock: 100,
    });
    await setDoc(doc(db, "branches/branch-a/stock", "item-envase"), {
      itemId: "item-envase",
      ref: "BOT-100",
      name: "Botella 100 ml",
      category: "ENVASE",
      unitType: "UNIT",
      quantity: 12,
      minStock: 3,
    });
  });
}

beforeAll(async () => {
  const rulesPath = path.resolve(process.cwd(), "firestore.rules");
  testEnv = await initializeTestEnvironment({
    projectId: "demo-montemar-local",
    firestore: {
      rules: readFileSync(rulesPath, "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedReturnFixtures();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe("T5.2 (S2) — Transacciones ACID y Reglas RBAC de Devoluciones PDV → Bodega", () => {
  it("ejecuta flujo trazable en 2 pasos: PDV envía (ENVIADA) y Admin confirma ingreso a Bodega (RECIBIDA)", async () => {
    const managerDb = getDbFor("manager-a");
    const adminDb = getDbFor("admin-1");

    // 1. Encargado PDV crea devolución (0.25 kg = 250 g esencia + 4 Und envase)
    const created = await createBranchReturn(
      {
        branchId: "branch-a",
        reason: "Excedente de tienda",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 0.25,
            inputUnit: "kg",
            unitType: "GRAM",
          },
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 4,
            inputUnit: "Und",
            unitType: "UNIT",
          },
        ],
      },
      "manager-a",
      managerDb,
    );

    expect(created.status).toBe("ENVIADA");
    expect(findForbiddenFinancialFieldsDeep(created)).toEqual([]);

    // Stock PDV descontado atómicamente (500 - 250 = 250 g; 12 - 4 = 8 Und)
    const branchEssenceSnap = await getDoc(
      doc(managerDb, "branches/branch-a/stock", "item-esencia"),
    );
    const branchEnvaseSnap = await getDoc(
      doc(managerDb, "branches/branch-a/stock", "item-envase"),
    );
    expect(branchEssenceSnap.data()?.quantity).toBe(250);
    expect(branchEnvaseSnap.data()?.quantity).toBe(8);

    // Bodega aún intacta hasta confirmación del Admin
    const bodegaBeforeSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    expect(bodegaBeforeSnap.data()?.stockBodega).toBe(1000);

    // Bitácora RETURN_OUT creada en PDV
    const branchMovsSnap = await getDocs(
      collection(managerDb, "branches/branch-a/movements"),
    );
    const returnOutMovs = branchMovsSnap.docs
      .map((d) => d.data())
      .filter((m) => m.type === "RETURN_OUT");
    expect(returnOutMovs).toHaveLength(2);

    // 2. Admin confirma recepción en Bodega (ENVIADA → RECIBIDA)
    const confirmed = await confirmBranchReturnReceipt(
      {
        returnId: created.id,
        receivedNotes: "Verificado completo en Bodega",
      },
      "admin-1",
      adminDb,
    );
    expect(confirmed.branchReturn.status).toBe("RECIBIDA");
    expect(confirmed.updatedItemsCount).toBe(2);

    // Bodega incrementada atómicamente (1000 + 250 = 1250 g; 50 + 4 = 54 Und)
    const bodegaEssenceAfter = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const bodegaEnvaseAfter = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    expect(bodegaEssenceAfter.data()?.stockBodega).toBe(1250);
    expect(bodegaEnvaseAfter.data()?.stockBodega).toBe(54);

    // Bitácora RETURN_IN en Bodega
    const bodegaMovsSnap = await getDocs(collection(adminDb, "bodega_movements"));
    const returnInMovs = bodegaMovsSnap.docs
      .map((d) => d.data())
      .filter((m) => m.type === "RETURN_IN");
    expect(returnInMovs).toHaveLength(2);

    // 3. Doble confirmación rechazada idempotente sin duplicar stock
    await expect(
      confirmBranchReturnReceipt({ returnId: created.id }, "admin-1", adminDb),
    ).rejects.toMatchObject({ code: "RETURN_ALREADY_RECEIVED" });

    const bodegaStill = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    expect(bodegaStill.data()?.stockBodega).toBe(1250);

    // 4. Lecturas segregadas funcionan
    const pdvList = await listBranchReturns("branch-a", managerDb);
    const adminList = await listAdminBranchReturns(adminDb);
    expect(pdvList).toHaveLength(1);
    expect(adminList).toHaveLength(1);
  });

  it("aborta atómicamente si algún producto supera el stock disponible del PDV (RN-03)", async () => {
    const managerDb = getDbFor("manager-a");

    await expect(
      createBranchReturn(
        {
          branchId: "branch-a",
          reason: "Intento sobregiro",
          items: [
            {
              itemId: "item-esencia",
              ref: "LZ-100",
              name: "Oud Royal",
              category: "ESENCIA",
              inputQty: 100,
              inputUnit: "g",
              unitType: "GRAM",
            },
            {
              itemId: "item-envase",
              ref: "BOT-100",
              name: "Botella 100 ml",
              category: "ENVASE",
              inputQty: 99, // excede las 12 Und disponibles
              inputUnit: "Und",
              unitType: "UNIT",
            },
          ],
        },
        "manager-a",
        managerDb,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ReturnDomainError &&
        err.code === "INSUFFICIENT_BRANCH_STOCK",
    );

    // Ningún stock del PDV se modificó (atomicidad completa)
    const essenceSnap = await getDoc(
      doc(managerDb, "branches/branch-a/stock", "item-esencia"),
    );
    expect(essenceSnap.data()?.quantity).toBe(500);
  });

  it("permite cancelar devolución ENVIADA revirtiendo stock al PDV con RETURN_CANCEL_IN", async () => {
    const managerDb = getDbFor("manager-a");
    const adminDb = getDbFor("admin-1");

    const created = await createBranchReturn(
      {
        branchId: "branch-a",
        reason: "Rotación de inventario",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 200,
            inputUnit: "g",
            unitType: "GRAM",
          },
        ],
      },
      "manager-a",
      managerDb,
    );

    expect(
      (
        await getDoc(doc(managerDb, "branches/branch-a/stock", "item-esencia"))
      ).data()?.quantity,
    ).toBe(300);

    const cancelled = await cancelBranchReturn(
      {
        returnId: created.id,
        cancelReason: "Error en registro de la tienda",
      },
      "manager-a",
      managerDb,
    );
    expect(cancelled.branchReturn.status).toBe("ANULADA");

    // Stock restaurado a 500 g
    expect(
      (
        await getDoc(doc(managerDb, "branches/branch-a/stock", "item-esencia"))
      ).data()?.quantity,
    ).toBe(500);

    // Bitácora RETURN_CANCEL_IN registrada
    const movsSnap = await getDocs(
      collection(managerDb, "branches/branch-a/movements"),
    );
    expect(
      movsSnap.docs.some((d) => d.data().type === "RETURN_CANCEL_IN"),
    ).toBe(true);

    // No se puede confirmar una devolución ya anulada
    await expect(
      confirmBranchReturnReceipt({ returnId: created.id }, "admin-1", adminDb),
    ).rejects.toMatchObject({ code: "RETURN_CANCELLED" });
  });

  it("registra devolución directa PDV → Bodega en 1 paso por Admin (recordDirectBranchReturn)", async () => {
    const adminDb = getDbFor("admin-1");

    const recorded = await recordDirectBranchReturn(
      {
        branchId: "branch-a",
        reason: "Entrega directa en Bodega",
        receivedNotes: "Sin novedades",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 0.15,
            inputUnit: "kg",
            unitType: "GRAM",
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    expect(recorded.status).toBe("RECIBIDA");
    expect(
      (
        await getDoc(doc(adminDb, "branches/branch-a/stock", "item-esencia"))
      ).data()?.quantity,
    ).toBe(350);
    expect(
      (await getDoc(doc(adminDb, "inventory_items", "item-esencia"))).data()
        ?.stockBodega,
    ).toBe(1150);
  });

  it("impone aislamiento RBAC estricto y anti-escalamiento en firestore.rules para branch_returns", async () => {
    const unauthDb = testEnv
      .unauthenticatedContext()
      .firestore() as unknown as Firestore;
    const managerADb = getDbFor("manager-a");
    const managerBDb = getDbFor("manager-b");
    const adminDb = getDbFor("admin-1");

    const created = await createBranchReturn(
      {
        branchId: "branch-a",
        reason: "Prueba de permisos",
        items: [
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 2,
            inputUnit: "Und",
            unitType: "UNIT",
          },
        ],
      },
      "manager-a",
      managerADb,
    );

    // Público no lee ni escribe branch_returns
    await assertFails(getDoc(doc(unauthDb, "branch_returns", created.id)));

    // Manager de otra sucursal (branch-b) NO puede leer, crear ni cancelar devoluciones de branch-a
    await assertFails(getDoc(doc(managerBDb, "branch_returns", created.id)));
    await assertFails(
      updateDoc(doc(managerBDb, "branch_returns", created.id), {
        status: "ANULADA",
        cancelledAt: "2026-12-03T18:00:00Z",
        cancelledByUid: "manager-b",
        cancelReason: "Intento cruzado no autorizado",
      }),
    );
    await assertFails(
      setDoc(doc(managerBDb, "branch_returns", "forged-cross"), {
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: created.items,
        reason: "Falsificación",
        createdByUid: "manager-b",
      }),
    );

    // Manager dueño NO puede auto-confirmar ingreso a Bodega (RECIBIDA) ni crear en RECIBIDA
    await assertFails(
      updateDoc(doc(managerADb, "branch_returns", created.id), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T18:00:00Z",
        receivedByUid: "manager-a",
        receivedNotes: null,
      }),
    );
    await assertFails(
      setDoc(doc(managerADb, "branch_returns", "forged-received"), {
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "RECIBIDA",
        items: created.items,
        reason: "Intento escalado",
        createdByUid: "manager-a",
        receivedByUid: "manager-a",
      }),
    );

    // Prohibido inyectar campos financieros en branch_returns (RN-01)
    await assertFails(
      setDoc(doc(adminDb, "branch_returns", "forged-money"), {
        branchId: "branch-a",
        branchName: "PDV Norte",
        status: "ENVIADA",
        items: created.items,
        reason: "Intento financiero",
        createdByUid: "admin-1",
        totalUsd: 50,
      }),
    );

    // Prohibido alterar items al cancelar
    await assertFails(
      updateDoc(doc(managerADb, "branch_returns", created.id), {
        status: "ANULADA",
        cancelledAt: "2026-12-03T18:00:00Z",
        cancelledByUid: "manager-a",
        cancelReason: "Motivo válido",
        items: [],
      }),
    );

    // Prohibido borrar devoluciones incluso como Admin (trazabilidad inmutable)
    await assertFails(deleteDoc(doc(adminDb, "branch_returns", created.id)));
  });
});
