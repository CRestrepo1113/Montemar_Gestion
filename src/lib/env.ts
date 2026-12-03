import { z } from "zod";

const nonEmptyTrimmedString = (fieldName: string) =>
  z
    .string({ error: `${fieldName} es obligatoria.` })
    .trim()
    .min(1, `${fieldName} no puede estar vacía.`);

const optionalTrimmedString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const httpUrlString = (fieldName: string) =>
  nonEmptyTrimmedString(fieldName).refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, `${fieldName} debe ser una URL válida con protocolo http o https.`);

const rawClientEnvSchema = z
  .object({
    NEXT_PUBLIC_APP_ENV: z.enum(["local", "staging", "production"], {
      error: "NEXT_PUBLIC_APP_ENV debe ser 'local', 'staging' o 'production'.",
    }),
    NEXT_PUBLIC_USE_FIREBASE_EMULATOR: z
      .enum(["true", "false"])
      .optional()
      .default("false"),
    NEXT_PUBLIC_FIREBASE_API_KEY: nonEmptyTrimmedString(
      "NEXT_PUBLIC_FIREBASE_API_KEY",
    ),
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: nonEmptyTrimmedString(
      "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    ),
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: nonEmptyTrimmedString(
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    ),
    NEXT_PUBLIC_FIREBASE_APP_ID: nonEmptyTrimmedString(
      "NEXT_PUBLIC_FIREBASE_APP_ID",
    ),
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: optionalTrimmedString,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: optionalTrimmedString,
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: nonEmptyTrimmedString(
      "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME",
    ).regex(
      /^[a-zA-Z0-9_-]+$/,
      "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME contiene caracteres no permitidos.",
    ),
    NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: nonEmptyTrimmedString(
      "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET",
    ),
    NEXT_PUBLIC_CATALOG_BASE_URL: httpUrlString("NEXT_PUBLIC_CATALOG_BASE_URL"),
  })
  .superRefine((data, ctx) => {
    if (
      data.NEXT_PUBLIC_APP_ENV === "production" &&
      data.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_USE_FIREBASE_EMULATOR"],
        message:
          "El emulador de Firebase no puede habilitarse cuando NEXT_PUBLIC_APP_ENV es 'production'.",
      });
    }
  });

export interface ClientEnv {
  appEnv: "local" | "staging" | "production";
  useFirebaseEmulator: boolean;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId: string;
    storageBucket?: string;
    messagingSenderId?: string;
  };
  cloudinary: {
    cloudName: string;
    uploadPreset: string;
  };
  catalogBaseUrl: string;
}

export class EnvConfigurationError extends Error {
  public readonly issues: ReadonlyArray<string>;

  constructor(issues: ReadonlyArray<string>) {
    super(
      `Configuración de entorno inválida o incompleta (fail-closed): ${issues.join(" | ")}`,
    );
    this.name = "EnvConfigurationError";
    this.issues = issues;
  }
}

export type RawEnvInput = Record<string, string | undefined>;

export function parseClientEnv(rawEnv: RawEnvInput): ClientEnv {
  const result = rawClientEnvSchema.safeParse(rawEnv);

  if (!result.success) {
    const formattedIssues = result.error.issues.map((issue) => {
      const key = issue.path.join(".") || "ENV";
      return `${key}: ${issue.message}`;
    });
    throw new EnvConfigurationError(formattedIssues);
  }

  const parsed = result.data;

  return {
    appEnv: parsed.NEXT_PUBLIC_APP_ENV,
    useFirebaseEmulator: parsed.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true",
    firebase: {
      apiKey: parsed.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: parsed.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: parsed.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      appId: parsed.NEXT_PUBLIC_FIREBASE_APP_ID,
      storageBucket: parsed.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: parsed.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    },
    cloudinary: {
      cloudName: parsed.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
      uploadPreset: parsed.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
    },
    catalogBaseUrl: parsed.NEXT_PUBLIC_CATALOG_BASE_URL,
  };
}

let cachedClientEnv: ClientEnv | null = null;

export function getClientEnv(): ClientEnv {
  if (cachedClientEnv) {
    return cachedClientEnv;
  }

  cachedClientEnv = parseClientEnv({
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
    NEXT_PUBLIC_USE_FIREBASE_EMULATOR:
      process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID:
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET:
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
    NEXT_PUBLIC_CATALOG_BASE_URL: process.env.NEXT_PUBLIC_CATALOG_BASE_URL,
  });

  return cachedClientEnv;
}

export function resetClientEnvCache(): void {
  cachedClientEnv = null;
}
