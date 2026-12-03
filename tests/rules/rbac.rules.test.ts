import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let testEnv: RulesTestEnvironment;

const VALID_CLOUDINARY_URL =
  "https://res.cloudinary.com/montemar-test/image/upload/v1733200000/montemar/dev/oud.webp";

async function seedFixtureData() {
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
    await setDoc(doc(db, "users", "admin-inactive"), {
      email: "oldadmin@montemar.com",
      displayName: "Admin Inactivo",
      role: "admin",
      branchId: null,
      active: false,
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
    await setDoc(doc(db, "users", "manager-inactive"), {
      email: "inactivo@montemar.com",
      displayName: "Encargado Inactivo",
      role: "branch_manager",
      branchId: "branch-a",
      active: false,
    });

    // Colecciones públicas
    await setDoc(doc(db, "settings_public", "brand"), {
      companyName: "Montemar Parfums",
      whatsappNumber: "573001112233",
      showPublicPricesGlobal: false,
      catalogBaseUrl: "https://montemar-staging.web.app/catalogo",
    });
    await setDoc(doc(db, "catalog_public", "item-pub"), {
      ref: "LZ-100",
      displayName: "Oud Royal",
      category: "ESENCIA",
      imageUrl: VALID_CLOUDINARY_URL,
      publicPriceUsd: null,
      showPublicPrice: false,
      isPublished: true,
      sortOrder: 1,
    });
    await setDoc(doc(db, "catalog_public", "item-hidden"), {
      ref: "LZ-101",
      displayName: "Borrador Secreto",
      category: "ORIGINAL",
      imageUrl: "",
      publicPriceUsd: null,
      showPublicPrice: false,
      isPublished: false,
      sortOrder: 2,
    });

    // Sucursales y subcolecciones aisladas
    await setDoc(doc(db, "branches", "branch-a"), {
      name: "PDV Norte",
      code: "PDV-A",
      active: true,
    });
    await setDoc(doc(db, "branches", "branch-b"), {
      name: "PDV Sur",
      code: "PDV-B",
      active: true,
    });
    await setDoc(doc(db, "branches/branch-a/stock", "item-1"), {
      itemId: "item-1",
      ref: "LZ-100",
      quantity: 500,
      minStock: 100,
    });
    await setDoc(doc(db, "branches/branch-b/stock", "item-1"), {
      itemId: "item-1",
      ref: "LZ-100",
      quantity: 300,
      minStock: 50,
    });
    await setDoc(doc(db, "branches/branch-a/movements", "bmov-1"), {
      itemId: "item-1",
      ref: "LZ-100",
      type: "RECEIPT",
      deltaQty: 500,
      createdByUid: "manager-a",
    });

    // Inventario operativo (sin precios)
    await setDoc(doc(db, "inventory_items", "item-1"), {
      ref: "LZ-100",
      nombreReal: "Oud Royal",
      category: "ESENCIA",
      unitType: "GRAM",
      stockBodega: 1000,
      minStockBodega: 200,
      imageUrl: VALID_CLOUDINARY_URL,
      isPublished: true,
      active: true,
    });

    // Colecciones financieras y auditoría interna (Solo Admin)
    await setDoc(doc(db, "inventory_costs", "item-1"), {
      ref: "LZ-100",
      precio1Usd: 34.5,
      unitType: "GRAM",
      currency: "USD",
      updatedByUid: "admin-1",
    });
    await setDoc(doc(db, "bodega_movements", "mov-1"), {
      itemId: "item-1",
      ref: "LZ-100",
      type: "ENTRY",
      deltaQty: 1000,
      unitType: "GRAM",
      createdByUid: "admin-1",
    });
    await setDoc(doc(db, "invoices", "inv-draft"), {
      consecutivo: null,
      branchId: "branch-a",
      status: "BORRADOR",
      items: [
        {
          itemId: "item-1",
          ref: "LZ-100",
          qty: 250,
          unitPriceUsd: 34.5,
          lineTotalUsd: 8.63,
        },
      ],
      totalUsd: 8.63,
      createdByUid: "admin-1",
      createdAt: "2026-12-03T00:00:00Z",
    });
    await setDoc(doc(db, "invoices", "inv-emitted"), {
      consecutivo: "FAC-0001",
      branchId: "branch-a",
      status: "EMITIDA",
      items: [
        {
          itemId: "item-1",
          ref: "LZ-100",
          qty: 250,
          unitPriceUsd: 34.5,
          lineTotalUsd: 8.63,
        },
      ],
      totalUsd: 8.63,
      createdByUid: "admin-1",
      createdAt: "2026-12-03T00:00:00Z",
      sentAt: "2026-12-03T00:05:00Z",
    });
    await setDoc(doc(db, "invoices", "inv-cancelled"), {
      consecutivo: "FAC-0002",
      branchId: "branch-a",
      status: "ANULADA",
      items: [
        {
          itemId: "item-1",
          ref: "LZ-100",
          qty: 100,
          unitPriceUsd: 34.5,
          lineTotalUsd: 3.45,
        },
      ],
      totalUsd: 3.45,
      cancelReason: "Error en despacho original",
      createdByUid: "admin-1",
      createdAt: "2026-12-03T00:00:00Z",
      sentAt: "2026-12-03T00:05:00Z",
    });

    // Envíos a sucursales (sin precios)
    await setDoc(doc(db, "branch_shipments", "inv-emitted"), {
      consecutivo: "FAC-0001",
      branchId: "branch-a",
      status: "ENVIADA",
      items: [{ itemId: "item-1", ref: "LZ-100", qty: 250, unitType: "GRAM" }],
      sentAt: "2026-12-03T00:05:00Z",
    });
    await setDoc(doc(db, "branch_shipments", "ship-received"), {
      consecutivo: "FAC-0003",
      branchId: "branch-a",
      status: "RECIBIDA",
      items: [{ itemId: "item-1", ref: "LZ-100", qty: 100, unitType: "GRAM" }],
      sentAt: "2026-12-03T00:05:00Z",
      receivedAt: "2026-12-03T00:10:00Z",
      receivedByUid: "manager-a",
    });
    await setDoc(doc(db, "branch_shipments", "ship-branch-b"), {
      consecutivo: "FAC-0004",
      branchId: "branch-b",
      status: "ENVIADA",
      items: [{ itemId: "item-1", ref: "LZ-100", qty: 200, unitType: "GRAM" }],
      sentAt: "2026-12-03T00:05:00Z",
    });

    // Contador monotónico de facturas
    await setDoc(doc(db, "counters", "invoices"), {
      lastSequence: 4,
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
  await seedFixtureData();
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

describe("QA-01 — Colecciones públicas y lista blanca Cloudinary", () => {
  it("permite al público leer settings_public y solo ítems publicados de catalog_public", async () => {
    const pubDb = testEnv.unauthenticatedContext().firestore();

    await assertSucceeds(getDoc(doc(pubDb, "settings_public", "brand")));
    await assertSucceeds(getDoc(doc(pubDb, "catalog_public", "item-pub")));
    await assertSucceeds(
      getDocs(
        query(
          collection(pubDb, "catalog_public"),
          where("isPublished", "==", true),
        ),
      ),
    );

    // Ítem oculto y listado sin filtro deben fallar
    await assertFails(getDoc(doc(pubDb, "catalog_public", "item-hidden")));
    await assertFails(getDocs(collection(pubDb, "catalog_public")));

    // Escrituras públicas prohibidas
    await assertFails(
      updateDoc(doc(pubDb, "settings_public", "brand"), {
        companyName: "Hack",
      }),
    );
    await assertFails(
      setDoc(doc(pubDb, "catalog_public", "item-new"), {
        ref: "X-1",
        isPublished: true,
        imageUrl: "",
      }),
    );
  });

  it("permite a branch_manager leer catalog_public pero le deniega escritura", async () => {
    const mgrDb = testEnv.authenticatedContext("manager-a").firestore();

    await assertSucceeds(getDoc(doc(mgrDb, "catalog_public", "item-hidden")));
    await assertFails(
      updateDoc(doc(mgrDb, "catalog_public", "item-pub"), {
        isPublished: false,
      }),
    );
  });

  it("exige en catalog_public URL de Cloudinary válida y prohíbe campos financieros o stockBodega", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertSucceeds(
      setDoc(doc(adminDb, "catalog_public", "item-ok"), {
        ref: "LZ-200",
        displayName: "Válido",
        isPublished: true,
        imageUrl: VALID_CLOUDINARY_URL,
        publicPriceUsd: 45,
      }),
    );

    await assertSucceeds(
      setDoc(doc(adminDb, "catalog_public", "item-empty-img"), {
        ref: "LZ-201",
        displayName: "Sin foto",
        isPublished: false,
        imageUrl: "",
      }),
    );

    // URLs externas / XSS / path traversal rechazadas
    await assertFails(
      setDoc(doc(adminDb, "catalog_public", "item-evil-url"), {
        ref: "LZ-202",
        isPublished: true,
        imageUrl: "https://evil.example.com/tracker.png",
      }),
    );
    await assertFails(
      setDoc(doc(adminDb, "catalog_public", "item-xss-url"), {
        ref: "LZ-203",
        isPublished: true,
        imageUrl: "javascript:alert(1)",
      }),
    );
    await assertFails(
      setDoc(doc(adminDb, "catalog_public", "item-traversal"), {
        ref: "LZ-204",
        isPublished: true,
        imageUrl:
          "https://res.cloudinary.com/montemar/image/upload/../../secret.png",
      }),
    );

    // Prohibido filtrar PRECIO 1 o stockBodega en catálogo público
    await assertFails(
      setDoc(doc(adminDb, "catalog_public", "item-leak-cost"), {
        ref: "LZ-205",
        isPublished: true,
        imageUrl: "",
        precio1Usd: 34.5,
      }),
    );
    await assertFails(
      setDoc(doc(adminDb, "catalog_public", "item-leak-stock"), {
        ref: "LZ-206",
        isPublished: true,
        imageUrl: "",
        stockBodega: 1000,
      }),
    );
  });
});

describe("QA-01 — Aislamiento financiero estricto (Solo Admin)", () => {
  it("deniega al público y a branch_manager cualquier lectura o escritura en colecciones financieras", async () => {
    const actors = [
      testEnv.unauthenticatedContext().firestore(),
      testEnv.authenticatedContext("manager-a").firestore(),
      testEnv.authenticatedContext("orphan-uid").firestore(),
      testEnv.authenticatedContext("manager-inactive").firestore(),
      testEnv.authenticatedContext("admin-inactive").firestore(),
    ];

    for (const db of actors) {
      await assertFails(getDoc(doc(db, "inventory_costs", "item-1")));
      await assertFails(getDocs(collection(db, "inventory_costs")));
      await assertFails(
        setDoc(doc(db, "inventory_costs", "item-2"), {
          precio1Usd: 10,
          currency: "USD",
          unitType: "UNIT",
          updatedByUid: "manager-a",
        }),
      );

      await assertFails(getDoc(doc(db, "invoices", "inv-emitted")));
      await assertFails(getDocs(collection(db, "invoices")));
      await assertFails(
        setDoc(doc(db, "invoices", "inv-fake"), {
          status: "BORRADOR",
          totalUsd: 0,
          createdByUid: "manager-a",
        }),
      );

      await assertFails(getDoc(doc(db, "bodega_movements", "mov-1")));
      await assertFails(getDocs(collection(db, "bodega_movements")));
      await assertFails(
        setDoc(doc(db, "bodega_movements", "mov-fake"), {
          type: "ENTRY",
          deltaQty: 10,
          createdByUid: "manager-a",
        }),
      );

      await assertFails(getDoc(doc(db, "counters", "invoices")));
      await assertFails(
        updateDoc(doc(db, "counters", "invoices"), { lastSequence: 5 }),
      );
    }
  });

  it("permite a admin operar inventory_costs y bodega_movements append-only", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertSucceeds(getDoc(doc(adminDb, "inventory_costs", "item-1")));
    await assertSucceeds(
      updateDoc(doc(adminDb, "inventory_costs", "item-1"), {
        precio1Usd: 36.25,
        updatedByUid: "admin-1",
      }),
    );
    // Precio negativo o moneda distinta rechazados
    await assertFails(
      updateDoc(doc(adminDb, "inventory_costs", "item-1"), {
        precio1Usd: -1,
        updatedByUid: "admin-1",
      }),
    );

    // Bitácora bodega_movements: create sí, update/delete NO
    await assertSucceeds(
      setDoc(doc(adminDb, "bodega_movements", "mov-2"), {
        itemId: "item-1",
        ref: "LZ-100",
        type: "DISPATCH",
        deltaQty: -250,
        unitType: "GRAM",
        createdByUid: "admin-1",
      }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "bodega_movements", "mov-1"), { deltaQty: 9999 }),
    );
    await assertFails(deleteDoc(doc(adminDb, "bodega_movements", "mov-1")));
  });

  it("hace inmutables las facturas ANULADA y controla el ciclo de vida en invoices", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    // Emitir borrador con consecutivo válido
    await assertSucceeds(
      updateDoc(doc(adminDb, "invoices", "inv-draft"), {
        status: "EMITIDA",
        consecutivo: "FAC-0005",
        sentAt: "2026-12-03T01:00:00Z",
      }),
    );

    // Anular factura emitida preservando campos e indicando motivo >= 5 chars
    await assertSucceeds(
      updateDoc(doc(adminDb, "invoices", "inv-emitted"), {
        status: "ANULADA",
        cancelReason: "Cliente solicitó corrección de envío",
        cancelledAt: "2026-12-03T01:10:00Z",
      }),
    );

    // Prohibido editar o eliminar factura ANULADA
    await assertFails(
      updateDoc(doc(adminDb, "invoices", "inv-cancelled"), {
        notes: "Intento de alterar factura anulada",
      }),
    );
    await assertFails(deleteDoc(doc(adminDb, "invoices", "inv-cancelled")));

    // Prohibido eliminar factura EMITIDA (solo BORRADOR se puede borrar)
    await assertFails(deleteDoc(doc(adminDb, "invoices", "inv-draft")));
    await assertSucceeds(
      setDoc(doc(adminDb, "invoices", "inv-temp-draft"), {
        consecutivo: null,
        branchId: "branch-a",
        status: "BORRADOR",
        items: [],
        totalUsd: 0,
        createdByUid: "admin-1",
      }),
    );
    await assertSucceeds(deleteDoc(doc(adminDb, "invoices", "inv-temp-draft")));
  });

  it("impide decrementar, reiniciar o saltar el contador monotónico counters/invoices", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertSucceeds(
      updateDoc(doc(adminDb, "counters", "invoices"), { lastSequence: 5 }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "counters", "invoices"), { lastSequence: 4 }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "counters", "invoices"), { lastSequence: 7 }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "counters", "invoices"), { lastSequence: 0 }),
    );
    await assertFails(deleteDoc(doc(adminDb, "counters", "invoices")));
  });
});

describe("QA-01 — Anti-escalamiento de privilegios y cuentas inactivas", () => {
  it("impide a branch_manager auto-editar su role/branchId/active o leer otros usuarios", async () => {
    const mgrDb = testEnv.authenticatedContext("manager-a").firestore();

    await assertSucceeds(getDoc(doc(mgrDb, "users", "manager-a")));
    await assertFails(getDoc(doc(mgrDb, "users", "manager-b")));
    await assertFails(getDoc(doc(mgrDb, "users", "admin-1")));
    await assertFails(getDocs(collection(mgrDb, "users")));

    // Intentos de auto-escalamiento
    await assertFails(
      updateDoc(doc(mgrDb, "users", "manager-a"), { role: "admin" }),
    );
    await assertFails(
      updateDoc(doc(mgrDb, "users", "manager-a"), { branchId: "branch-b" }),
    );
    await assertFails(
      setDoc(doc(mgrDb, "users", "manager-a"), {
        email: "norte@montemar.com",
        role: "admin",
        branchId: null,
        active: true,
      }),
    );
    await assertFails(deleteDoc(doc(mgrDb, "users", "manager-a")));
  });

  it("bloquea el 100% del acceso interno a cuentas huérfanas o con active == false", async () => {
    const blockedActors = [
      testEnv.authenticatedContext("orphan-uid").firestore(),
      testEnv.authenticatedContext("manager-inactive").firestore(),
      testEnv.authenticatedContext("admin-inactive").firestore(),
    ];

    for (const db of blockedActors) {
      await assertFails(getDoc(doc(db, "users", "manager-inactive")));
      await assertFails(getDoc(doc(db, "branches", "branch-a")));
      await assertFails(getDoc(doc(db, "inventory_items", "item-1")));
      await assertFails(getDoc(doc(db, "branch_shipments", "inv-emitted")));
      await assertFails(getDoc(doc(db, "branches/branch-a/stock", "item-1")));
    }
  });

  it("impide que un admin se auto-desactive, se auto-degrade o se auto-elimine", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertFails(
      updateDoc(doc(adminDb, "users", "admin-1"), { active: false }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "users", "admin-1"), {
        role: "branch_manager",
        branchId: "branch-a",
      }),
    );
    await assertFails(deleteDoc(doc(adminDb, "users", "admin-1")));

    // Sí puede crear y desactivar a otro usuario
    await assertSucceeds(
      setDoc(doc(adminDb, "users", "manager-c"), {
        email: "centro@montemar.com",
        displayName: "Encargado Centro",
        role: "branch_manager",
        branchId: "branch-a",
        active: true,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, "users", "manager-c"), { active: false }),
    );
  });
});

describe("QA-01 — Aislamiento por sucursal e integridad de branch_shipments", () => {
  it("aísla lectura y escritura de branches, stock y movements por branchId", async () => {
    const mgrADb = testEnv.authenticatedContext("manager-a").firestore();

    // Propia sucursal permitida
    await assertSucceeds(getDoc(doc(mgrADb, "branches", "branch-a")));
    await assertSucceeds(
      getDoc(doc(mgrADb, "branches/branch-a/stock", "item-1")),
    );
    await assertSucceeds(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: 450,
      }),
    );
    await assertSucceeds(
      setDoc(doc(mgrADb, "branches/branch-a/movements", "bmov-2"), {
        itemId: "item-1",
        ref: "LZ-100",
        type: "OUTFLOW",
        deltaQty: -50,
        createdByUid: "manager-a",
      }),
    );

    // Otra sucursal estrictamente denegada
    await assertFails(getDoc(doc(mgrADb, "branches", "branch-b")));
    await assertFails(getDocs(collection(mgrADb, "branches")));
    await assertFails(
      getDoc(doc(mgrADb, "branches/branch-b/stock", "item-1")),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-b/stock", "item-1"), {
        quantity: 0,
      }),
    );
    await assertFails(
      setDoc(doc(mgrADb, "branches/branch-b/movements", "bmov-evil"), {
        itemId: "item-1",
        ref: "LZ-100",
        type: "OUTFLOW",
        deltaQty: -10,
        createdByUid: "manager-a",
      }),
    );
  });

  it("rechaza cantidades negativas, NaN, Infinity, precios infiltrados y borrado en stock/movements", async () => {
    const mgrADb = testEnv.authenticatedContext("manager-a").firestore();

    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: -1,
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: Number.NaN,
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: Number.POSITIVE_INFINITY,
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: Number.NEGATIVE_INFINITY,
      }),
    );
    // Verifica que floats finitos válidos (>= 0) sí se aceptan
    await assertSucceeds(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: 250.5,
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/stock", "item-1"), {
        quantity: 500,
        precio1Usd: 34.5,
      }),
    );
    await assertFails(
      deleteDoc(doc(mgrADb, "branches/branch-a/stock", "item-1")),
    );

    // Bitácora movements append-only y sin suplantación de UID
    await assertFails(
      setDoc(doc(mgrADb, "branches/branch-a/movements", "bmov-spoof"), {
        itemId: "item-1",
        ref: "LZ-100",
        type: "OUTFLOW",
        deltaQty: -10,
        createdByUid: "admin-1",
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branches/branch-a/movements", "bmov-1"), {
        deltaQty: 0,
      }),
    );
    await assertFails(
      deleteDoc(doc(mgrADb, "branches/branch-a/movements", "bmov-1")),
    );
  });

  it("permite a branch_manager confirmar solo ENVIADA -> RECIBIDA en su sucursal sin alterar ítems ni doble confirmación", async () => {
    const mgrADb = testEnv.authenticatedContext("manager-a").firestore();

    // No puede leer ni confirmar envío de otra sucursal
    await assertFails(getDoc(doc(mgrADb, "branch_shipments", "ship-branch-b")));
    await assertFails(
      updateDoc(doc(mgrADb, "branch_shipments", "ship-branch-b"), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T02:00:00Z",
        receivedByUid: "manager-a",
      }),
    );

    // Prohibido alterar items o consecutivo al confirmar
    await assertFails(
      updateDoc(doc(mgrADb, "branch_shipments", "inv-emitted"), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T02:00:00Z",
        receivedByUid: "manager-a",
        items: [{ itemId: "item-1", ref: "LZ-100", qty: 9999, unitType: "GRAM" }],
      }),
    );

    // Prohibido anular como branch_manager o inyectar dinero
    await assertFails(
      updateDoc(doc(mgrADb, "branch_shipments", "inv-emitted"), {
        status: "ANULADA",
      }),
    );
    await assertFails(
      updateDoc(doc(mgrADb, "branch_shipments", "inv-emitted"), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T02:00:00Z",
        receivedByUid: "manager-a",
        totalUsd: 100,
      }),
    );

    // Confirmación legítima ENVIADA -> RECIBIDA
    await assertSucceeds(
      updateDoc(doc(mgrADb, "branch_shipments", "inv-emitted"), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T02:00:00Z",
        receivedByUid: "manager-a",
        receivedNotes: "Recibido completo sin novedades",
      }),
    );

    // Doble confirmación sobre un envío ya RECIBIDA debe fallar
    await assertFails(
      updateDoc(doc(mgrADb, "branch_shipments", "ship-received"), {
        status: "RECIBIDA",
        receivedAt: "2026-12-03T02:05:00Z",
        receivedByUid: "manager-a",
      }),
    );
  });

  it("impide almacenar campos monetarios o borrar documentos en branch_shipments", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    // Camino feliz de admin: crear envío sin precios y anular envío existente
    await assertSucceeds(
      setDoc(doc(adminDb, "branch_shipments", "ship-valid"), {
        consecutivo: "FAC-0006",
        branchId: "branch-a",
        status: "ENVIADA",
        items: [{ itemId: "item-1", ref: "LZ-100", qty: 50, unitType: "GRAM" }],
        sentAt: "2026-12-03T02:00:00Z",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, "branch_shipments", "ship-valid"), {
        status: "ANULADA",
        cancelledAt: "2026-12-03T02:05:00Z",
        cancelReason: "Despacho duplicado por error",
      }),
    );

    await assertFails(
      setDoc(doc(adminDb, "branch_shipments", "ship-leak"), {
        consecutivo: "FAC-0007",
        branchId: "branch-a",
        status: "ENVIADA",
        items: [],
        sentAt: "2026-12-03T02:00:00Z",
        totalUsd: 50,
      }),
    );
    await assertFails(
      deleteDoc(doc(adminDb, "branch_shipments", "inv-emitted")),
    );
  });
});

describe("QA-01 — Inventario operativo y fallback fail-closed", () => {
  it("permite a branch_manager solo lectura en inventory_items y valida integridad para admin", async () => {
    const mgrADb = testEnv.authenticatedContext("manager-a").firestore();
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertSucceeds(getDoc(doc(mgrADb, "inventory_items", "item-1")));
    await assertFails(
      updateDoc(doc(mgrADb, "inventory_items", "item-1"), {
        stockBodega: 9999,
      }),
    );

    // Admin puede actualizar stockBodega válido e imageUrl de Cloudinary
    await assertSucceeds(
      updateDoc(doc(adminDb, "inventory_items", "item-1"), {
        stockBodega: 1250,
        imageUrl: VALID_CLOUDINARY_URL,
      }),
    );

    // Admin no puede guardar stock negativo, precio interno ni URL externa
    await assertFails(
      updateDoc(doc(adminDb, "inventory_items", "item-1"), {
        stockBodega: -5,
      }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "inventory_items", "item-1"), {
        precio1Usd: 25,
      }),
    );
    await assertFails(
      updateDoc(doc(adminDb, "inventory_items", "item-1"), {
        imageUrl: "https://example.com/bad.png",
      }),
    );
  });

  it("deniega acceso a colecciones desconocidas incluso para admin (fail-closed)", async () => {
    const adminDb = testEnv.authenticatedContext("admin-1").firestore();

    await assertFails(getDoc(doc(adminDb, "coleccion_desconocida", "doc-1")));
    await assertFails(
      setDoc(doc(adminDb, "coleccion_desconocida", "doc-1"), { foo: "bar" }),
    );
  });
});
