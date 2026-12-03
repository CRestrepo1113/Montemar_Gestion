const CONTROL_AND_NBSP_REGEX = /[\u0000-\u001F\u007F-\u009F\u00A0]+/g;
const MULTIPLE_SPACES_REGEX = /\s{2,}/g;
const CAPACITY_ML_FROM_REF_REGEX = /(?:^|[^0-9])(\d{1,4})\s*ML(?=$|[^A-Z0-9])/i;

/**
 * Normaliza un código REF eliminando espacios externos, caracteres de control y
 * espacios consecutivos redundantes, preservando letras, dígitos, guiones y puntos
 * presentes en referencias reales de Montemar (ej. `A629-100ML.`, `T.PT338C-100ML-02`).
 */
export function normalizeRef(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return "";
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return "";
    }
    return String(raw).trim();
  }

  if (typeof raw !== "string") {
    return "";
  }

  return raw
    .replace(CONTROL_AND_NBSP_REGEX, " ")
    .replace(MULTIPLE_SPACES_REGEX, " ")
    .trim();
}

/**
 * Clave canónica en mayúsculas para unicidad lógica (`refNormalized`) y detección
 * insensible a mayúsculas/minúsculas de duplicados.
 */
export function toRefKey(raw: unknown): string {
  return normalizeRef(raw).toUpperCase();
}

/**
 * Verifica si el valor original tenía espacios o caracteres de control que fueron
 * limpiados al normalizar el REF.
 */
export function wasRefNormalized(raw: unknown, normalized: string): boolean {
  if (typeof raw !== "string") {
    return false;
  }
  return raw !== normalized;
}

/**
 * Genera un ID de documento determinista, biyectivo (libre de colisiones) y 100%
 * seguro para Firestore a partir de un `REF`.
 *
 * - Caracteres `[A-Z0-9-]` se preservan legibles (ej. `LZ-579` → `ref-LZ-579`).
 * - Cualquier otro carácter (incluyendo `_`, `.`, `/`, espacios o acentos) se
 *   codifica en bytes UTF-8 hex `_XX`. Como `_` se codifica como `_5F`, ningún par
 *   de claves distintas puede colisionar ni generar rutas ilegales (`.`, `..`, `/`, `__*__`).
 */
export function toInventoryDocId(raw: unknown): string {
  const key = toRefKey(raw);
  if (key.length === 0) {
    throw new Error("No se puede generar un ID de inventario para un REF vacío.");
  }

  const encoder = new TextEncoder();
  const bytes = encoder.encode(key);
  let encoded = "ref-";

  for (const byte of bytes) {
    const isUpperAlpha = byte >= 0x41 && byte <= 0x5a; // A-Z
    const isDigit = byte >= 0x30 && byte <= 0x39; // 0-9
    const isHyphen = byte === 0x2d; // -

    if (isUpperAlpha || isDigit || isHyphen) {
      encoded += String.fromCharCode(byte);
    } else {
      encoded += `_${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return encoded;
}

/**
 * Extrae la capacidad en mililitros (`ml`) cuando está explícita en el código `REF`
 * de un envase (ej. `LZ-698-100ML` → `100`, `BALA50ML-1137` → `50`, `3ML-MOSTRADOR` → `3`).
 * Devuelve `null` si el `REF` no declara capacidad.
 */
export function extractCapacityMlFromRef(ref: string): number | null {
  const normalized = normalizeRef(ref);
  if (normalized.length === 0) {
    return null;
  }

  const match = CAPACITY_ML_FROM_REF_REGEX.exec(normalized);
  if (!match || !match[1]) {
    return null;
  }

  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 5000) {
    return null;
  }

  return parsed;
}
