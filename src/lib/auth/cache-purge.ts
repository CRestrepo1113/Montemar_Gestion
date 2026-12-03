const KNOWN_FIREBASE_IDB_NAMES = [
  "firebaseLocalStorageDb",
  "firebase-installations-database",
  "firebase-heartbeat-database",
];

function deleteIndexedDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Purga completa de cachés locales al cerrar sesión, expirar token o detectar
 * cuenta inactiva (docs/04_SECURITY_PROTOCOL.md §2.4).
 * Impide dejar rastros de costos o inventarios en equipos compartidos.
 */
export async function purgeClientCaches(): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage?.clear();
  } catch {
    // Ignora restricciones de almacenamiento del navegador (modo privado/sandbox)
  }

  try {
    window.sessionStorage?.clear();
  } catch {
    // Ignora restricciones de sessionStorage
  }

  if (typeof window.caches !== "undefined") {
    try {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    } catch {
      // Cache Storage puede no estar disponible fuera de contextos seguros
    }
  }

  if (typeof window.indexedDB !== "undefined") {
    const dbNames = new Set<string>(KNOWN_FIREBASE_IDB_NAMES);

    try {
      if (typeof window.indexedDB.databases === "function") {
        const listed = await window.indexedDB.databases();
        for (const dbInfo of listed) {
          if (dbInfo.name) {
            dbNames.add(dbInfo.name);
          }
        }
      }
    } catch {
      // Fallback a la lista conocida de bases Firebase
    }

    await Promise.all(Array.from(dbNames).map((name) => deleteIndexedDb(name)));
  }
}
