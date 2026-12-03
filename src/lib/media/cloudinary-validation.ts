import { z } from "zod";
import {
  MediaConfigurationError,
  MediaUploadError,
  type CloudinaryConfig,
} from "@/types/media";

const CLOUD_NAME_REGEX = /^[a-zA-Z0-9_-]+$/;
const UPLOAD_PRESET_REGEX = /^[^\r\n\t]+$/;
const FIRESTORE_CLOUDINARY_URL_REGEX =
  /^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\/[^\s]+$/;

const cloudinaryEnvSchema = z.object({
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: z
    .string({ error: "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME es obligatoria." })
    .trim()
    .min(1, "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME no puede estar vacía.")
    .regex(
      CLOUD_NAME_REGEX,
      "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME contiene caracteres no permitidos.",
    ),
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: z
    .string({ error: "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET es obligatoria." })
    .trim()
    .min(1, "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET no puede estar vacía.")
    .regex(
      UPLOAD_PRESET_REGEX,
      "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET contiene caracteres de control no permitidos.",
    ),
});

export interface RawCloudinaryEnv {
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?: string;
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET?: string;
}

/**
 * Valida la configuración pública de Cloudinary en modo fail-closed.
 * Regla de seguridad (docs/04_SECURITY_PROTOCOL.md §3):
 * Jamás utiliza ni acepta CLOUDINARY_API_SECRET en cliente.
 */
export function parseCloudinaryConfig(
  rawEnv: RawCloudinaryEnv,
): CloudinaryConfig {
  const result = cloudinaryEnvSchema.safeParse({
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: rawEnv.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET:
      rawEnv.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
  });

  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const key = issue.path.join(".") || "CLOUDINARY_ENV";
      return `${key}: ${issue.message}`;
    });
    throw new MediaConfigurationError(issues);
  }

  return {
    cloudName: result.data.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    uploadPreset: result.data.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
  };
}

/**
 * Obtiene la configuración de Cloudinary desde las variables públicas NEXT_PUBLIC_*.
 * Falla de forma segura si falta alguna variable requerida.
 */
export function getCloudinaryConfig(): CloudinaryConfig {
  return parseCloudinaryConfig({
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET:
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
  });
}

/**
 * Valida estrictamente que una URL devuelta por Cloudinary cumpla con la lista blanca:
 * `https://res.cloudinary.com/<expectedCloudName>/image/upload/<recurso>`
 * sin espacios, sin path traversal (`..`), sin credenciales embebidas y alineada
 * con `isValidCloudinaryUrl` en `firestore.rules`.
 */
export function isValidCloudinaryUploadUrl(
  url: string,
  expectedCloudName: string,
): boolean {
  if (
    typeof url !== "string" ||
    typeof expectedCloudName !== "string" ||
    !CLOUD_NAME_REGEX.test(expectedCloudName)
  ) {
    return false;
  }

  if (url.length === 0 || /\s/.test(url) || url.includes("..")) {
    return false;
  }

  if (!FIRESTORE_CLOUDINARY_URL_REGEX.test(url)) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "res.cloudinary.com" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    return false;
  }

  // Decodifica hasta 2 pasadas para neutralizar doble codificación (%252e%252e).
  let decodedPath = parsed.pathname;
  for (let pass = 0; pass < 2; pass++) {
    let nextDecoded: string;
    try {
      nextDecoded = decodeURIComponent(decodedPath);
    } catch {
      return false;
    }
    if (nextDecoded.includes("..") || nextDecoded.includes("\\")) {
      return false;
    }
    if (nextDecoded === decodedPath) {
      break;
    }
    decodedPath = nextDecoded;
  }

  const expectedPrefix = `/${expectedCloudName}/image/upload/`;
  if (
    !parsed.pathname.startsWith(expectedPrefix) ||
    !decodedPath.startsWith(expectedPrefix)
  ) {
    return false;
  }

  const resourcePath = parsed.pathname.slice(expectedPrefix.length);
  if (resourcePath.length === 0 || resourcePath.endsWith("/")) {
    return false;
  }

  const segments = resourcePath.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    return false;
  }

  return true;
}

export function assertValidCloudinaryUploadUrl(
  url: string,
  expectedCloudName: string,
): string {
  if (!isValidCloudinaryUploadUrl(url, expectedCloudName)) {
    throw new MediaUploadError(
      `La URL devuelta por el almacenamiento multimedia no cumple la lista blanca autorizada para '${expectedCloudName}'.`,
    );
  }

  return url;
}
