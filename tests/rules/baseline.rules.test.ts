import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";

let testEnv: RulesTestEnvironment;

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

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

describe("firestore.rules — línea base fail-closed (Hito 0)", () => {
  it("deniega lectura y escritura a usuarios no autenticados", async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(getDoc(doc(unauthDb, "inventory_costs", "item-1")));
    await assertFails(
      setDoc(doc(unauthDb, "catalog_public", "item-1"), { ref: "TEST-1" }),
    );
  });

  it("deniega lectura y escritura a usuarios autenticados hasta definir RBAC en T1.1", async () => {
    const authDb = testEnv.authenticatedContext("user-test-1").firestore();

    await assertFails(getDoc(doc(authDb, "invoices", "FAC-0001")));
    await assertFails(
      setDoc(doc(authDb, "inventory_costs", "item-1"), { precio1Usd: 34.5 }),
    );
  });
});
