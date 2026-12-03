import { afterEach, describe, expect, it, vi } from "vitest";
import { purgeClientCaches } from "@/lib/auth/cache-purge";

const originalWindow = globalThis.window;

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
});

describe("purgeClientCaches (T1.3)", () => {
  it("limpia localStorage, sessionStorage, Cache Storage e IndexedDB", async () => {
    const localClear = vi.fn();
    const sessionClear = vi.fn();
    const deletedCaches: string[] = [];
    const deletedDbs: string[] = [];

    const mockWindow = {
      localStorage: { clear: localClear },
      sessionStorage: { clear: sessionClear },
      caches: {
        keys: vi.fn(async () => ["montemar-v1", "workbox-runtime"]),
        delete: vi.fn(async (key: string) => {
          deletedCaches.push(key);
          return true;
        }),
      },
      indexedDB: {
        databases: vi.fn(async () => [
          { name: "firestore/[DEFAULT]/montemar/main" },
          { name: "firebaseLocalStorageDb" },
        ]),
        deleteDatabase: vi.fn((name: string) => {
          deletedDbs.push(name);
          const req: { onsuccess?: () => void } = {};
          queueMicrotask(() => req.onsuccess?.());
          return req;
        }),
      },
    };

    Object.defineProperty(globalThis, "window", {
      value: mockWindow,
      configurable: true,
      writable: true,
    });

    await purgeClientCaches();

    expect(localClear).toHaveBeenCalledTimes(1);
    expect(sessionClear).toHaveBeenCalledTimes(1);
    expect(deletedCaches).toEqual(["montemar-v1", "workbox-runtime"]);
    expect(deletedDbs).toContain("firebaseLocalStorageDb");
    expect(deletedDbs).toContain("firestore/[DEFAULT]/montemar/main");
  });

  it("no lanza error en SSR (cuando window no existe)", async () => {
    Object.defineProperty(globalThis, "window", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    await expect(purgeClientCaches()).resolves.toBeUndefined();
  });
});
