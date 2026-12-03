import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  findForbiddenFinancialFieldsDeep,
  InvoiceDomainError,
} from "@/lib/invoices/invoice-domain";
import {
  cancelInvoice,
  confirmShipmentReceipt,
  deleteDraftInvoice,
  emitInvoice,
  getAdminInvoiceById,
  listAdminInvoices,
  listBranchMovements,
  listBranchShipments,
  listBranchStock,
  recordBranchOutflowOrCount,
  saveDraftInvoice,
} from "@/services/invoices.service";

let testEnv: RulesTestEnvironment;

function getDbFor(uid: string): Firestore {
  return testEnv.authenticatedContext(uid).firestore() as unknown as Firestore;
}

async function seedTransactionalFixtures() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    // Usuarios RBAC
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

    // Sucursales
    await setDoc(doc(db, "branches", "branch-a"), {
      name: "PDV Norte",
      code: "PDV-A",
      address: "Centro Comercial Norte",
      phone: "3001112233",
      active: true,
    });
    await setDoc(doc(db, "branches", "branch-b"), {
      name: "PDV Sur",
      code: "PDV-B",
      address: "Avenida Sur 45",
      phone: "3004445566",
      active: true,
    });
    await setDoc(doc(db, "branches", "branch-inactive"), {
      name: "PDV Cerrado",
      code: "PDV-X",
      address: "",
      phone: "",
      active: false,
    });

    // Inventario operativo Bodega (sin precios)
    await setDoc(doc(db, "inventory_items", "item-esencia"), {
      ref: "LZ-100",
      refNormalized: "LZ-100",
      nombreIber: "OUD ROYAL IBER",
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
      nombreIber: "",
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
    await setDoc(doc(db, "inventory_items", "item-inactivo"), {
      ref: "LZ-999",
      refNormalized: "LZ-999",
      nombreIber: "DESCONTINUADA",
      nombreReal: "Esencia Inactiva",
      brand: "",
      category: "ESENCIA",
      subCategory: null,
      unitType: "GRAM",
      stockBodega: 500,
      minStockBodega: 0,
      imageUrl: "",
      isPublished: false,
      active: false,
    });

    // Costos segregados (Solo Admin)
    await setDoc(doc(db, "inventory_costs", "item-esencia"), {
      ref: "LZ-100",
      precio1Usd: 34.5,
      unitType: "GRAM",
      currency: "USD",
      updatedByUid: "admin-1",
    });
    await setDoc(doc(db, "inventory_costs", "item-envase"), {
      ref: "BOT-100",
      precio1Usd: 1.25,
      unitType: "UNIT",
      currency: "USD",
      updatedByUid: "admin-1",
    });

    // Existencia preexistente en branch-a para probar incremento preservando minStock
    await setDoc(doc(db, "branches/branch-a/stock", "item-envase"), {
      itemId: "item-envase",
      ref: "BOT-100",
      name: "Botella 100 ml",
      category: "ENVASE",
      unitType: "UNIT",
      quantity: 10,
      minStock: 5,
    });
  });
}

async function expectDomainErrorCode(
  promise: Promise<unknown>,
  expectedCode: string,
): Promise<InvoiceDomainError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(InvoiceDomainError);
    const domainError = error as InvoiceDomainError;
    expect(domainError.code).toBe(expectedCode);
    return domainError;
  }
  throw new Error(
    `Se esperaba InvoiceDomainError(${expectedCode}), pero la operación tuvo éxito.`,
  );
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
  await seedTransactionalFixtures();
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

describe("QA-04 — Integridad ACID de despacho (RN-01, RN-02, RN-03, RN-04)", () => {
  it("guarda y actualiza borradores sin tocar stock, contador ni branch_shipments y permite descartarlos", async () => {
    const adminDb = getDbFor("admin-1");

    const draft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        notes: "Primer borrador",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 0.25,
            inputUnit: "kg",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    expect(draft.status).toBe("BORRADOR");
    expect(draft.consecutivo).toBeNull();
    expect(draft.branchName).toBe("PDV Norte");
    expect(draft.items[0]?.qty).toBe(250);
    expect(draft.items[0]?.lineTotalUsd).toBe(8.63);
    expect(draft.totalUsd).toBe(8.63);

    // Actualizar el mismo borrador agregando una línea de envases
    const updated = await saveDraftInvoice(
      {
        invoiceId: draft.id,
        branchId: "branch-a",
        notes: "Borrador actualizado",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 0.25,
            inputUnit: "kg",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 10,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    expect(updated.id).toBe(draft.id);
    expect(updated.totalUsd).toBe(21.13);

    // Cero efectos sobre Bodega, contador o branch_shipments
    const esenciaSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    const counterSnap = await getDoc(doc(adminDb, "counters", "invoices"));
    const shipmentSnap = await getDoc(doc(adminDb, "branch_shipments", draft.id));
    const bodegaMovsSnap = await getDocs(collection(adminDb, "bodega_movements"));

    expect(esenciaSnap.data()?.stockBodega).toBe(1000);
    expect(envaseSnap.data()?.stockBodega).toBe(50);
    expect(counterSnap.exists()).toBe(false);
    expect(shipmentSnap.exists()).toBe(false);
    expect(bodegaMovsSnap.empty).toBe(true);

    // Descartar borrador permitido
    await deleteDraftInvoice(draft.id, adminDb);
    const deletedSnap = await getDoc(doc(adminDb, "invoices", draft.id));
    expect(deletedSnap.exists()).toBe(false);
  });

  it("emite facturas con consecutivo único FAC-XXXX, descuenta Bodega y proyecta branch_shipments sin dinero", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");
    const mgrBDb = getDbFor("manager-b");

    const draft1 = await saveDraftInvoice(
      {
        branchId: "branch-a",
        notes: "Envío semanal",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 0.25,
            inputUnit: "kg",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 10,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    const emitted1 = await emitInvoice({ invoiceId: draft1.id }, "admin-1", adminDb);
    expect(emitted1.consecutivo).toBe("FAC-0001");
    expect(emitted1.invoice.status).toBe("EMITIDA");
    expect(emitted1.invoice.totalUsd).toBe(21.13);
    expect(emitted1.shipment.status).toBe("ENVIADA");

    // Verificar descuento atómico en Bodega y contador
    const esenciaAfter = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseAfter = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    const counterAfter1 = await getDoc(doc(adminDb, "counters", "invoices"));
    const bodegaMovsAfter1 = await getDocs(
      collection(adminDb, "bodega_movements"),
    );

    expect(esenciaAfter.data()?.stockBodega).toBe(750);
    expect(envaseAfter.data()?.stockBodega).toBe(40);
    expect(counterAfter1.data()?.lastSequence).toBe(1);
    expect(bodegaMovsAfter1.size).toBe(2);
    const movDeltas = bodegaMovsAfter1.docs
      .map((d) => ({
        itemId: d.data().itemId,
        type: d.data().type,
        deltaQty: d.data().deltaQty,
        invoiceId: d.data().invoiceId,
      }))
      .sort((a, b) => String(a.itemId).localeCompare(String(b.itemId)));
    expect(movDeltas).toEqual([
      {
        itemId: "item-envase",
        type: "DISPATCH",
        deltaQty: -10,
        invoiceId: draft1.id,
      },
      {
        itemId: "item-esencia",
        type: "DISPATCH",
        deltaQty: -250,
        invoiceId: draft1.id,
      },
    ]);

    // Verificar RN-01: branch_shipments SIN campos financieros y legible por manager-a
    const rawShipmentSnap = await getDoc(
      doc(mgrADb, "branch_shipments", draft1.id),
    );
    expect(rawShipmentSnap.exists()).toBe(true);
    expect(findForbiddenFinancialFieldsDeep(rawShipmentSnap.data())).toEqual([]);

    const branchAShipments = await listBranchShipments(
      "branch-a",
      "ENVIADA",
      mgrADb,
    );
    expect(branchAShipments).toHaveLength(1);
    expect(branchAShipments[0]?.consecutivo).toBe("FAC-0001");
    expect(findForbiddenFinancialFieldsDeep(branchAShipments[0])).toEqual([]);

    // manager-a jamás accede a invoices; manager-b jamás accede a envíos de branch-a
    await assertFails(getDoc(doc(mgrADb, "invoices", draft1.id)));
    await assertFails(getDoc(doc(mgrBDb, "branch_shipments", draft1.id)));

    // Vista Admin combinada refleja estado efectivo ENVIADA
    const adminList = await listAdminInvoices(adminDb);
    expect(adminList).toHaveLength(1);
    expect(adminList[0]?.effectiveStatus).toBe("ENVIADA");

    // Segunda emisión incrementa consecutivamente a FAC-0002
    const draft2 = await saveDraftInvoice(
      {
        branchId: "branch-b",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 100,
            inputUnit: "g",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
        ],
      },
      "admin-1",
      adminDb,
    );
    const emitted2 = await emitInvoice({ invoiceId: draft2.id }, "admin-1", adminDb);
    expect(emitted2.consecutivo).toBe("FAC-0002");

    const counterAfter2 = await getDoc(doc(adminDb, "counters", "invoices"));
    expect(counterAfter2.data()?.lastSequence).toBe(2);
  });

  it("aborta atómicamente la emisión si cualquier línea supera el stock en Bodega sin alterar ningún documento (RN-03)", async () => {
    const adminDb = getDbFor("admin-1");

    const draft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        items: [
          {
            // Línea 1 SÍ tiene stock suficiente (1000 g disponibles)
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 250,
            inputUnit: "g",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
          {
            // Línea 2 NO tiene stock suficiente (50 Und disponibles, pide 60 Und)
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 60,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    const err = await expectDomainErrorCode(
      emitInvoice({ invoiceId: draft.id }, "admin-1", adminDb),
      "INSUFFICIENT_BODEGA_STOCK",
    );
    expect(err.shortages).toEqual([
      {
        itemId: "item-envase",
        ref: "BOT-100",
        name: "Botella 100 ml",
        unitType: "UNIT",
        availableQty: 50,
        requestedQty: 60,
      },
    ]);

    // NADA debió cambiar en toda la base de datos
    const esenciaSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    const invoiceSnap = await getDoc(doc(adminDb, "invoices", draft.id));
    const shipmentSnap = await getDoc(doc(adminDb, "branch_shipments", draft.id));
    const counterSnap = await getDoc(doc(adminDb, "counters", "invoices"));
    const movsSnap = await getDocs(collection(adminDb, "bodega_movements"));

    expect(esenciaSnap.data()?.stockBodega).toBe(1000);
    expect(envaseSnap.data()?.stockBodega).toBe(50);
    expect(invoiceSnap.data()?.status).toBe("BORRADOR");
    expect(invoiceSnap.data()?.consecutivo).toBeNull();
    expect(shipmentSnap.exists()).toBe(false);
    expect(counterSnap.exists()).toBe(false);
    expect(movsSnap.empty).toBe(true);
  });

  it("rechaza emitir borradores vacíos, productos/sucursales inactivos, re-emisiones y accesos no Admin", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");

    // 1. Borrador vacío rechazado al emitir
    const emptyDraft = await saveDraftInvoice(
      { branchId: "branch-a", items: [] },
      "admin-1",
      adminDb,
    );
    await expectDomainErrorCode(
      emitInvoice({ invoiceId: emptyDraft.id }, "admin-1", adminDb),
      "EMPTY_INVOICE_ITEMS",
    );

    // 2. Sucursal inactiva rechazada
    await expectDomainErrorCode(
      saveDraftInvoice(
        {
          branchId: "branch-inactive",
          items: [
            {
              itemId: "item-esencia",
              ref: "LZ-100",
              name: "Oud Royal",
              category: "ESENCIA",
              inputQty: 100,
              inputUnit: "g",
              unitType: "GRAM",
              unitPriceUsd: 34.5,
            },
          ],
        },
        "admin-1",
        adminDb,
      ),
      "BRANCH_INACTIVE",
    );

    // 3. Producto inactivo rechazado al emitir
    const inactiveItemDraft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        items: [
          {
            itemId: "item-inactivo",
            ref: "LZ-999",
            name: "Esencia Inactiva",
            category: "ESENCIA",
            inputQty: 100,
            inputUnit: "g",
            unitType: "GRAM",
            unitPriceUsd: 20,
          },
        ],
      },
      "admin-1",
      adminDb,
    );
    await expectDomainErrorCode(
      emitInvoice({ invoiceId: inactiveItemDraft.id }, "admin-1", adminDb),
      "ITEM_INACTIVE",
    );

    // 4. Re-emisión o borrado de factura EMITIDA rechazados
    const validDraft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        items: [
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 5,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );
    await emitInvoice({ invoiceId: validDraft.id }, "admin-1", adminDb);

    await expectDomainErrorCode(
      emitInvoice({ invoiceId: validDraft.id }, "admin-1", adminDb),
      "INVALID_STATUS_TRANSITION",
    );
    await expectDomainErrorCode(
      deleteDraftInvoice(validDraft.id, adminDb),
      "INVALID_STATUS_TRANSITION",
    );

    // 5. branch_manager bloqueado por firestore.rules al intentar crear/emitir facturas
    await assertFails(
      saveDraftInvoice(
        {
          branchId: "branch-a",
          items: [
            {
              itemId: "item-envase",
              ref: "BOT-100",
              name: "Botella 100 ml",
              category: "ENVASE",
              inputQty: 1,
              inputUnit: "Und",
              unitType: "UNIT",
              unitPriceUsd: 1.25,
            },
          ],
        },
        "manager-a",
        mgrADb,
      ),
    );
  });
});

describe("QA-05 — Recepción idempotente, anulación con reversión y stock PDV (RN-03, RN-05)", () => {
  async function createAndEmitStandardInvoice() {
    const adminDb = getDbFor("admin-1");
    const draft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        notes: "Despacho QA-05",
        items: [
          {
            itemId: "item-esencia",
            ref: "LZ-100",
            name: "Oud Royal",
            category: "ESENCIA",
            inputQty: 250,
            inputUnit: "g",
            unitType: "GRAM",
            unitPriceUsd: 34.5,
          },
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 10,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );
    return emitInvoice({ invoiceId: draft.id }, "admin-1", adminDb);
  }

  it("permite al encargado PDV confirmar recepción una sola vez sumando stock e impide doble confirmación o acceso cruzado", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");
    const mgrBDb = getDbFor("manager-b");

    const emitted = await createAndEmitStandardInvoice();

    // Encargado de otra sucursal bloqueado por firestore.rules
    await assertFails(
      confirmShipmentReceipt(
        { invoiceId: emitted.invoice.id, receivedNotes: "Intrusión" },
        "manager-b",
        mgrBDb,
      ),
    );

    // Confirmación legítima por manager-a
    const confirmed = await confirmShipmentReceipt(
      {
        invoiceId: emitted.invoice.id,
        receivedNotes: "Recibido completo sin novedades",
      },
      "manager-a",
      mgrADb,
    );
    expect(confirmed.shipment.status).toBe("RECIBIDA");
    expect(confirmed.shipment.receivedByUid).toBe("manager-a");
    expect(confirmed.updatedItemsCount).toBe(2);

    // Stock del PDV actualizado: esencia nueva (250 g), envase sumado (10 + 10 = 20) preservando minStock = 5
    const branchStock = await listBranchStock("branch-a", mgrADb);
    const esenciaStock = branchStock.find((s) => s.itemId === "item-esencia");
    const envaseStock = branchStock.find((s) => s.itemId === "item-envase");

    expect(esenciaStock?.quantity).toBe(250);
    expect(esenciaStock?.minStock).toBe(0);
    expect(envaseStock?.quantity).toBe(20);
    expect(envaseStock?.minStock).toBe(5);
    expect(findForbiddenFinancialFieldsDeep(branchStock)).toEqual([]);

    // Bitácora de sucursal registra exactamente 2 entradas RECEIPT
    const branchMovs = await listBranchMovements("branch-a", 25, mgrADb);
    expect(branchMovs).toHaveLength(2);
    expect(branchMovs.every((m) => m.type === "RECEIPT")).toBe(true);
    expect(branchMovs.every((m) => m.invoiceId === emitted.invoice.id)).toBe(
      true,
    );

    // Panel Admin unificado refleja estado efectivo RECIBIDA y observaciones del PDV
    const adminRecord = await getAdminInvoiceById(emitted.invoice.id, adminDb);
    expect(adminRecord?.effectiveStatus).toBe("RECIBIDA");
    expect(adminRecord?.shipment?.receivedNotes).toBe(
      "Recibido completo sin novedades",
    );

    // IDEMPOTENCIA: segundo intento de confirmación debe rechazarse sin duplicar stock ni movimientos
    await expectDomainErrorCode(
      confirmShipmentReceipt(
        { invoiceId: emitted.invoice.id, receivedNotes: "Segundo clic" },
        "manager-a",
        mgrADb,
      ),
      "SHIPMENT_ALREADY_RECEIVED",
    );

    const stockAfterRetry = await listBranchStock("branch-a", mgrADb);
    const movsAfterRetry = await listBranchMovements("branch-a", 25, mgrADb);
    expect(
      stockAfterRetry.find((s) => s.itemId === "item-esencia")?.quantity,
    ).toBe(250);
    expect(
      stockAfterRetry.find((s) => s.itemId === "item-envase")?.quantity,
    ).toBe(20);
    expect(movsAfterRetry).toHaveLength(2);
  });

  it("anula una factura ENVIADA revirtiendo stock a Bodega, bloqueando recepción futura y preservando consecutivo inmutable", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");

    const emitted = await createAndEmitStandardInvoice();
    expect(emitted.consecutivo).toBe("FAC-0001");

    // Motivo < 5 caracteres rechazado
    await expectDomainErrorCode(
      cancelInvoice(
        { invoiceId: emitted.invoice.id, cancelReason: "Mal" },
        "admin-1",
        adminDb,
      ),
      "VALIDATION_ERROR",
    );

    // Anulación válida de factura ENVIADA
    const cancelled = await cancelInvoice(
      {
        invoiceId: emitted.invoice.id,
        cancelReason: "Error en sucursal seleccionada al despachar",
      },
      "admin-1",
      adminDb,
    );
    expect(cancelled.consecutivo).toBe("FAC-0001");
    expect(cancelled.revertedFromBranch).toBe(false);

    // Bodega restaurada al stock original (1000 g y 50 Und)
    const esenciaSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    expect(esenciaSnap.data()?.stockBodega).toBe(1000);
    expect(envaseSnap.data()?.stockBodega).toBe(50);

    // Bitácora bodega_movements registra 2 DISPATCH + 2 ANULACION_IN
    const bodegaMovsSnap = await getDocs(collection(adminDb, "bodega_movements"));
    const anulacionIn = bodegaMovsSnap.docs.filter(
      (d) => d.data().type === "ANULACION_IN",
    );
    expect(anulacionIn).toHaveLength(2);

    // Ambos documentos marcados como ANULADA y consecutivo intacto
    const adminRecord = await getAdminInvoiceById(emitted.invoice.id, adminDb);
    expect(adminRecord?.effectiveStatus).toBe("ANULADA");
    expect(adminRecord?.invoice.consecutivo).toBe("FAC-0001");
    expect(adminRecord?.shipment?.status).toBe("ANULADA");
    expect(adminRecord?.shipment?.cancelReason).toBe(
      "Error en sucursal seleccionada al despachar",
    );

    // Intento de confirmar recepción sobre envío anulado rechazado
    await expectDomainErrorCode(
      confirmShipmentReceipt(
        { invoiceId: emitted.invoice.id },
        "manager-a",
        mgrADb,
      ),
      "SHIPMENT_CANCELLED",
    );

    // Inmutabilidad RN-05: ni re-anular ni editar directamente en Firestore
    await expectDomainErrorCode(
      cancelInvoice(
        { invoiceId: emitted.invoice.id, cancelReason: "Segundo intento" },
        "admin-1",
        adminDb,
      ),
      "INVALID_STATUS_TRANSITION",
    );
    await assertFails(
      updateDoc(doc(adminDb, "invoices", emitted.invoice.id), {
        notes: "Intento de alterar anulada",
      }),
    );

    // RN-04: nueva emisión obtiene FAC-0002 (nunca reutiliza FAC-0001)
    const secondEmitted = await createAndEmitStandardInvoice();
    expect(secondEmitted.consecutivo).toBe("FAC-0002");
  });

  it("anula una factura RECIBIDA descontando del PDV y devolviendo a Bodega cuando hay saldo suficiente", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");

    const emitted = await createAndEmitStandardInvoice();
    await confirmShipmentReceipt(
      { invoiceId: emitted.invoice.id, receivedNotes: "OK" },
      "manager-a",
      mgrADb,
    );

    const cancelled = await cancelInvoice(
      {
        invoiceId: emitted.invoice.id,
        cancelReason: "Devolución total por lote equivocado",
      },
      "admin-1",
      adminDb,
    );
    expect(cancelled.revertedFromBranch).toBe(true);

    // PDV vuelve a su estado original (esencia 0 g, envase 10 Und)
    const branchStock = await listBranchStock("branch-a", mgrADb);
    expect(
      branchStock.find((s) => s.itemId === "item-esencia")?.quantity,
    ).toBe(0);
    expect(branchStock.find((s) => s.itemId === "item-envase")?.quantity).toBe(
      10,
    );

    // Bitácora PDV contiene ANULACION_OUT (-250 y -10)
    const branchMovs = await listBranchMovements("branch-a", 25, mgrADb);
    const branchCancelMovs = branchMovs.filter(
      (m) => m.type === "ANULACION_OUT",
    );
    expect(branchCancelMovs).toHaveLength(2);
    expect(
      branchCancelMovs.map((m) => m.deltaQty).sort((a, b) => a - b),
    ).toEqual([-250, -10]);

    // Bodega restaurada al stock original (1000 g y 50 Und)
    const esenciaSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseSnap = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    expect(esenciaSnap.data()?.stockBodega).toBe(1000);
    expect(envaseSnap.data()?.stockBodega).toBe(50);
  });

  it("bloquea la anulación de una factura RECIBIDA si el PDV ya consumió parte del stock sin alterar ningún saldo (HU-3.3 CA-2)", async () => {
    const adminDb = getDbFor("admin-1");
    const mgrADb = getDbFor("manager-a");

    const emitted = await createAndEmitStandardInvoice();
    await confirmShipmentReceipt({ invoiceId: emitted.invoice.id }, "manager-a", mgrADb);

    // El PDV vende/consume 100 g de los 250 g recibidos (quedan 150 g)
    await recordBranchOutflowOrCount(
      {
        branchId: "branch-a",
        itemId: "item-esencia",
        mode: "OUTFLOW",
        quantity: 100,
        inputUnit: "g",
        unitType: "GRAM",
        reason: "Venta en mostrador",
      },
      "manager-a",
      mgrADb,
    );

    const err = await expectDomainErrorCode(
      cancelInvoice(
        {
          invoiceId: emitted.invoice.id,
          cancelReason: "Intento de anular tras consumo parcial",
        },
        "admin-1",
        adminDb,
      ),
      "INSUFFICIENT_BRANCH_STOCK_FOR_CANCEL",
    );
    expect(err.shortages).toEqual([
      {
        itemId: "item-esencia",
        ref: "LZ-100",
        name: "Oud Royal",
        unitType: "GRAM",
        availableQty: 150,
        requestedQty: 250,
      },
    ]);

    // Integridad intacta: ni Bodega, ni PDV, ni factura ni envío se alteraron
    const esenciaBodega = await getDoc(
      doc(adminDb, "inventory_items", "item-esencia"),
    );
    const envaseBodega = await getDoc(
      doc(adminDb, "inventory_items", "item-envase"),
    );
    const branchStock = await listBranchStock("branch-a", mgrADb);
    const adminRecord = await getAdminInvoiceById(emitted.invoice.id, adminDb);

    expect(esenciaBodega.data()?.stockBodega).toBe(750);
    expect(envaseBodega.data()?.stockBodega).toBe(40);
    expect(
      branchStock.find((s) => s.itemId === "item-esencia")?.quantity,
    ).toBe(150);
    expect(branchStock.find((s) => s.itemId === "item-envase")?.quantity).toBe(
      20,
    );
    expect(adminRecord?.invoice.status).toBe("EMITIDA");
    expect(adminRecord?.shipment?.status).toBe("RECIBIDA");
  });

  it("rechaza anular un BORRADOR (debe eliminarse, no anularse)", async () => {
    const adminDb = getDbFor("admin-1");

    const draft = await saveDraftInvoice(
      {
        branchId: "branch-a",
        items: [
          {
            itemId: "item-envase",
            ref: "BOT-100",
            name: "Botella 100 ml",
            category: "ENVASE",
            inputQty: 5,
            inputUnit: "Und",
            unitType: "UNIT",
            unitPriceUsd: 1.25,
          },
        ],
      },
      "admin-1",
      adminDb,
    );

    await expectDomainErrorCode(
      cancelInvoice(
        { invoiceId: draft.id, cancelReason: "No se enviará" },
        "admin-1",
        adminDb,
      ),
      "INVALID_STATUS_TRANSITION",
    );
  });

  it("registra salidas rápidas (OUTFLOW) y conteos físicos (COUNT_ADJUST) en PDV impidiendo stock negativo y acceso entre sucursales", async () => {
    const mgrADb = getDbFor("manager-a");
    const mgrBDb = getDbFor("manager-b");

    // 1. Salida rápida en envase existente (10 Und - 3 Und = 7 Und)
    const outflow = await recordBranchOutflowOrCount(
      {
        branchId: "branch-a",
        itemId: "item-envase",
        mode: "OUTFLOW",
        quantity: 3,
        inputUnit: "Und",
        unitType: "UNIT",
        reason: "Venta diaria mostrador",
      },
      "manager-a",
      mgrADb,
    );
    expect(outflow).toEqual({
      branchId: "branch-a",
      itemId: "item-envase",
      previousQty: 10,
      newQty: 7,
      deltaQty: -3,
    });

    // 2. Salida superior al saldo disponible bloqueada (RN-03)
    await expectDomainErrorCode(
      recordBranchOutflowOrCount(
        {
          branchId: "branch-a",
          itemId: "item-envase",
          mode: "OUTFLOW",
          quantity: 8,
          inputUnit: "Und",
          unitType: "UNIT",
          reason: "Intento de sobregiro",
        },
        "manager-a",
        mgrADb,
      ),
      "INSUFFICIENT_BRANCH_STOCK",
    );

    // 3. Conteo físico sobre producto aún no existente en sucursal (lee metadatos de inventory_items sin precios)
    const initialCount = await recordBranchOutflowOrCount(
      {
        branchId: "branch-a",
        itemId: "item-esencia",
        mode: "COUNT_ADJUST",
        quantity: 0.3,
        inputUnit: "kg",
        unitType: "GRAM",
        reason: "Conteo físico inicial de vitrina",
      },
      "manager-a",
      mgrADb,
    );
    expect(initialCount).toEqual({
      branchId: "branch-a",
      itemId: "item-esencia",
      previousQty: 0,
      newQty: 300,
      deltaQty: 300,
    });

    // 4. Conteo físico a la baja y hasta 0
    const downCount = await recordBranchOutflowOrCount(
      {
        branchId: "branch-a",
        itemId: "item-esencia",
        mode: "COUNT_ADJUST",
        quantity: 120,
        inputUnit: "g",
        unitType: "GRAM",
        reason: "Ajuste por conteo semanal",
      },
      "manager-a",
      mgrADb,
    );
    expect(downCount.deltaQty).toBe(-180);

    const zeroCount = await recordBranchOutflowOrCount(
      {
        branchId: "branch-a",
        itemId: "item-esencia",
        mode: "COUNT_ADJUST",
        quantity: 0,
        inputUnit: "g",
        unitType: "GRAM",
        reason: "Agotado confirmado en conteo",
      },
      "manager-a",
      mgrADb,
    );
    expect(zeroCount.newQty).toBe(0);
    expect(zeroCount.deltaQty).toBe(-120);

    // 5. manager-b bloqueado por firestore.rules al intentar operar sobre branch-a
    await assertFails(
      recordBranchOutflowOrCount(
        {
          branchId: "branch-a",
          itemId: "item-envase",
          mode: "OUTFLOW",
          quantity: 1,
          inputUnit: "Und",
          unitType: "UNIT",
          reason: "Intento entre sucursales",
        },
        "manager-b",
        mgrBDb,
      ),
    );
  });
});
