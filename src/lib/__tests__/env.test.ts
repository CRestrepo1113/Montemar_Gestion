import { describe, expect, it } from "vitest";
import {
  EnvConfigurationError,
  parseClientEnv,
  type RawEnvInput,
} from "@/lib/env";

const VALID_LOCAL_ENV: RawEnvInput = {
  NEXT_PUBLIC_APP_ENV: "local",
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-montemar-local.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-montemar-local",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:0000000000000000000000",
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "montemar_dev",
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "montemar_catalog_dev",
  NEXT_PUBLIC_CATALOG_BASE_URL: "http://localhost:3000",
};

describe("parseClientEnv (fail-closed)", () => {
  it("acepta una configuración local válida con emulador habilitado", () => {
    const env = parseClientEnv(VALID_LOCAL_ENV);

    expect(env.appEnv).toBe("local");
    expect(env.useFirebaseEmulator).toBe(true);
    expect(env.firebase.projectId).toBe("demo-montemar-local");
    expect(env.cloudinary.cloudName).toBe("montemar_dev");
    expect(env.catalogBaseUrl).toBe("http://localhost:3000");
  });

  it("falla de forma explícita cuando faltan credenciales de Firebase", () => {
    const incompleteEnv: RawEnvInput = {
      ...VALID_LOCAL_ENV,
      NEXT_PUBLIC_FIREBASE_API_KEY: "",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: undefined,
    };

    expect(() => parseClientEnv(incompleteEnv)).toThrow(EnvConfigurationError);

    try {
      parseClientEnv(incompleteEnv);
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigurationError);
      const envError = error as EnvConfigurationError;
      expect(
        envError.issues.some((msg) =>
          msg.includes("NEXT_PUBLIC_FIREBASE_API_KEY"),
        ),
      ).toBe(true);
      expect(
        envError.issues.some((msg) =>
          msg.includes("NEXT_PUBLIC_FIREBASE_PROJECT_ID"),
        ),
      ).toBe(true);
    }
  });

  it("falla cuando faltan variables de Cloudinary o contienen caracteres inválidos", () => {
    const invalidCloudinaryEnv: RawEnvInput = {
      ...VALID_LOCAL_ENV,
      NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "bad/cloud/name",
      NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: "   ",
    };

    expect(() => parseClientEnv(invalidCloudinaryEnv)).toThrow(
      EnvConfigurationError,
    );
  });

  it("impide habilitar el emulador de Firebase en entorno production", () => {
    const prodWithEmulator: RawEnvInput = {
      ...VALID_LOCAL_ENV,
      NEXT_PUBLIC_APP_ENV: "production",
      NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
      NEXT_PUBLIC_CATALOG_BASE_URL: "https://montemarparfums.com",
    };

    expect(() => parseClientEnv(prodWithEmulator)).toThrow(
      EnvConfigurationError,
    );
  });

  it("rechaza URLs de catálogo sin protocolo http/https", () => {
    const badCatalogUrl: RawEnvInput = {
      ...VALID_LOCAL_ENV,
      NEXT_PUBLIC_CATALOG_BASE_URL: "javascript:alert(1)",
    };

    expect(() => parseClientEnv(badCatalogUrl)).toThrow(EnvConfigurationError);
  });
});
