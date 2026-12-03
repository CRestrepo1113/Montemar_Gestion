import ExcelJS from "exceljs";
import {
  extractCapacityMlFromRef,
  normalizeRef,
  toInventoryDocId,
  toRefKey,
  wasRefNormalized,
} from "@/lib/inventory/ref-normalization";
import {
  getDefaultUnitTypeForCategory,
  kgToGrams,
  roundUnitCostUsd,
  roundUsd,
} from "@/lib/inventory/units-and-money";
import {
  excelDuplicateResolutionSchema,
  inventoryCostInputSchema,
  inventoryItemInputSchema,
  publicPriceUsdSchema,
} from "@/lib/validators/inventory";
import type {
  CatalogProjectionFields,
  ExcelDuplicateGroup,
  ExcelDuplicateOccurrence,
  ExcelDuplicateResolution,
  ExcelImportAction,
  ExcelImportFormat,
  ExcelImportPreview,
  ExcelInvalidRow,
  ExcelParsedRow,
  FragranceIntensity,
  FragranceOccasion,
  InventoryCategory,
  OlfactoryFamily,
  ProductGender,
  ResolvedExcelImportBatch,
  ResolvedExcelImportEntry,
} from "@/types/inventory";

/** Límites de seguridad definidos en docs/04_SECURITY_PROTOCOL.md §5 */
export const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_EXCEL_ROWS = 5000;
const HEADER_SCAN_MAX_ROWS = 10;

export class ExcelImportError extends Error {
  public readonly code:
    | "FILE_EMPTY"
    | "FILE_TOO_LARGE"
    | "INVALID_WORKBOOK"
    | "MISSING_WORKSHEET"
    | "MISSING_HEADERS"
    | "TOO_MANY_ROWS";

  constructor(
    code:
      | "FILE_EMPTY"
      | "FILE_TOO_LARGE"
      | "INVALID_WORKBOOK"
      | "MISSING_WORKSHEET"
      | "MISSING_HEADERS"
      | "TOO_MANY_ROWS",
    message: string,
  ) {
    super(message);
    this.name = "ExcelImportError";
    this.code = code;
  }
}

export interface ExistingInventoryRefEntry {
  id: string;
  ref: string;
}

export interface ExcelImportPreviewOptions {
  fileName?: string;
  fileSizeBytes?: number;
  sheetName?: string;
  existingRefs?:
    | ReadonlySet<string>
    | ReadonlyMap<string, string>
    | ReadonlyArray<ExistingInventoryRefEntry>;
}

export interface ResolveExcelImportOptions {
  /**
   * Por defecto `false`: bloquea `isReady` si el archivo contiene filas inválidas
   * para impedir cargas parciales accidentales (HU-2.1 CA-2). Si el Admin decide
   * explícitamente omitir las filas inválidas en UI, puede activarse en `true`.
   */
  ignoreInvalidRows?: boolean;
}

type CanonicalColumnKey =
  | "ref"
  | "nombreIber"
  | "nombreReal"
  | "precio1"
  | "category"
  | "subCategory"
  | "brand"
  | "gender"
  | "capacityMl"
  | "olfactoryFamily"
  | "aromaDescription"
  | "topNotes"
  | "heartNotes"
  | "baseNotes"
  | "intensity"
  | "occasion"
  | "stockBodega"
  | "stockBodegaG"
  | "stockBodegaKg"
  | "minStockBodega"
  | "publicPriceUsd"
  | "isPublished";

const EXTENDED_COLUMN_KEYS: ReadonlySet<CanonicalColumnKey> = new Set([
  "category",
  "subCategory",
  "brand",
  "gender",
  "capacityMl",
  "olfactoryFamily",
  "aromaDescription",
  "topNotes",
  "heartNotes",
  "baseNotes",
  "intensity",
  "occasion",
  "stockBodega",
  "stockBodegaG",
  "stockBodegaKg",
  "minStockBodega",
  "publicPriceUsd",
  "isPublished",
]);

const HEADER_ALIAS_MAP: Record<string, CanonicalColumnKey> = {
  // 4 columnas base de Inventario.xlsx
  REF: "ref",
  REFERENCIA: "ref",
  CODIGO: "ref",
  "CODIGO REF": "ref",
  "NOMBRE IBER": "nombreIber",
  IBER: "nombreIber",
  "NOMBRE PROVEEDOR": "nombreIber",
  "NOMBRE REAL": "nombreReal",
  NOMBRE: "nombreReal",
  "NOMBRE COMERCIAL": "nombreReal",
  PRODUCTO: "nombreReal",
  AROMA: "nombreReal",
  "PRECIO 1": "precio1",
  PRECIO1: "precio1",
  "PRECIO 1 USD": "precio1",
  "PRECIO BASE": "precio1",
  "PRECIO BASE USD": "precio1",
  PRECIO: "precio1",
  "COSTO USD": "precio1",

  // Columnas de plantilla extendida
  CATEGORIA: "category",
  LINEA: "category",
  "LINEA COMERCIAL": "category",
  SUBCATEGORIA: "subCategory",
  "SUB CATEGORIA": "subCategory",
  "TIPO ENVASE": "subCategory",
  MARCA: "brand",
  BRAND: "brand",
  CASA: "brand",
  GENERO: "gender",
  "CAPACIDAD ML": "capacityMl",
  CAPACIDAD: "capacityMl",
  ML: "capacityMl",
  "FAMILIA OLFATIVA": "olfactoryFamily",
  FAMILIA: "olfactoryFamily",
  "DESCRIPCION AROMA": "aromaDescription",
  "DESCRIPCION DEL AROMA": "aromaDescription",
  DESCRIPCION: "aromaDescription",
  "NOTAS SALIDA": "topNotes",
  "NOTAS DE SALIDA": "topNotes",
  SALIDA: "topNotes",
  "NOTAS CORAZON": "heartNotes",
  "NOTAS DE CORAZON": "heartNotes",
  CORAZON: "heartNotes",
  "NOTAS FONDO": "baseNotes",
  "NOTAS DE FONDO": "baseNotes",
  FONDO: "baseNotes",
  INTENSIDAD: "intensity",
  OCASION: "occasion",
  "STOCK INICIAL": "stockBodega",
  "STOCK BODEGA": "stockBodega",
  "STOCK INICIAL BODEGA": "stockBodega",
  STOCK: "stockBodega",
  "STOCK INICIAL G": "stockBodegaG",
  "STOCK BODEGA G": "stockBodegaG",
  "STOCK G": "stockBodegaG",
  "STOCK INICIAL KG": "stockBodegaKg",
  "STOCK BODEGA KG": "stockBodegaKg",
  "STOCK KG": "stockBodegaKg",
  "STOCK MINIMO": "minStockBodega",
  "STOCK MINIMO BODEGA": "minStockBodega",
  "MIN STOCK": "minStockBodega",
  "PRECIO PUBLICO": "publicPriceUsd",
  "PRECIO PUBLICO USD": "publicPriceUsd",
  PVP: "publicPriceUsd",
  "PVP USD": "publicPriceUsd",
  PUBLICADO: "isPublished",
  "EN CATALOGO": "isPublished",
  "CATALOGO PUBLICO": "isPublished",
};

const CATEGORY_ALIASES: Record<string, InventoryCategory> = {
  ESENCIA: "ESENCIA",
  ESENCIAS: "ESENCIA",
  ENVASE: "ENVASE",
  ENVASES: "ENVASE",
  "ENVASE INSUMO": "ENVASE",
  "ENVASES INSUMOS": "ENVASE",
  INSUMO: "ENVASE",
  INSUMOS: "ENVASE",
  FRASCO: "ENVASE",
  FRASCOS: "ENVASE",
  ORIGINAL: "ORIGINAL",
  ORIGINALES: "ORIGINAL",
  "PERFUME ORIGINAL": "ORIGINAL",
  "PERFUMES ORIGINALES": "ORIGINAL",
  REPLICA: "REPLICA",
  REPLICAS: "REPLICA",
  "PERFUME REPLICA": "REPLICA",
  "PERFUMES REPLICAS": "REPLICA",
};

const GENDER_ALIASES: Record<string, ProductGender> = {
  DAMA: "DAMA",
  FEMENINO: "DAMA",
  FEM: "DAMA",
  MUJER: "DAMA",
  CABALLERO: "CABALLERO",
  MASCULINO: "CABALLERO",
  MASC: "CABALLERO",
  HOMBRE: "CABALLERO",
  MEN: "CABALLERO",
  UNISEX: "UNISEX",
};

const OLFACTORY_FAMILY_ALIASES: Record<string, OlfactoryFamily> = {
  AMADERADA: "AMADERADA",
  AMADERADO: "AMADERADA",
  ORIENTAL_AMBAR: "ORIENTAL_AMBAR",
  "ORIENTAL AMBAR": "ORIENTAL_AMBAR",
  ORIENTAL: "ORIENTAL_AMBAR",
  AMBAR: "ORIENTAL_AMBAR",
  FLORAL: "FLORAL",
  CITRICA: "CITRICA",
  CITRICO: "CITRICA",
  FRESCA_ACUATICA: "FRESCA_ACUATICA",
  "FRESCA ACUATICA": "FRESCA_ACUATICA",
  FRESCA: "FRESCA_ACUATICA",
  ACUATICA: "FRESCA_ACUATICA",
  GOURMAND_DULCE: "GOURMAND_DULCE",
  "GOURMAND DULCE": "GOURMAND_DULCE",
  GOURMAND: "GOURMAND_DULCE",
  DULCE: "GOURMAND_DULCE",
  FRUTAL: "FRUTAL",
  ESPECIADA: "ESPECIADA",
  ESPECIADO: "ESPECIADA",
  AROMATICA_FOUGERE: "AROMATICA_FOUGERE",
  "AROMATICA FOUGERE": "AROMATICA_FOUGERE",
  AROMATICA: "AROMATICA_FOUGERE",
  FOUGERE: "AROMATICA_FOUGERE",
  CHIPRE: "CHIPRE",
};

const INTENSITY_ALIASES: Record<string, FragranceIntensity> = {
  SUAVE: "SUAVE",
  BAJA: "SUAVE",
  LIGERA: "SUAVE",
  MODERADA: "MODERADA",
  MEDIA: "MODERADA",
  INTENSA: "INTENSA",
  ALTA: "INTENSA",
  FUERTE: "INTENSA",
};

const OCCASION_ALIASES: Record<string, FragranceOccasion> = {
  DIA: "DIA",
  DIURNA: "DIA",
  NOCHE: "NOCHE",
  NOCTURNA: "NOCHE",
  VERSATIL: "VERSATIL",
  "TODO USO": "VERSATIL",
  "DIA NOCHE": "VERSATIL",
};

type ExtractedCell =
  | { kind: "empty" }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "error"; message: string };

function normalizeToken(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[_\-/().]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function toArrayBuffer(source: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (source instanceof ArrayBuffer) {
    return source;
  }
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy.buffer;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractCellValue(raw: ExcelJS.CellValue): ExtractedCell {
  if (raw === null || raw === undefined) {
    return { kind: "empty" };
  }

  if (typeof raw === "string") {
    return raw.trim().length === 0
      ? { kind: "empty" }
      : { kind: "string", value: raw };
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return { kind: "error", message: "Valor numérico no finito." };
    }
    return { kind: "number", value: raw };
  }

  if (typeof raw === "boolean") {
    return { kind: "boolean", value: raw };
  }

  if (raw instanceof Date) {
    return { kind: "string", value: raw.toISOString() };
  }

  if (isRecord(raw)) {
    if ("error" in raw && typeof raw.error === "string") {
      return {
        kind: "error",
        message: `Error de fórmula Excel (${raw.error}).`,
      };
    }

    if ("formula" in raw || "sharedFormula" in raw) {
      if ("result" in raw && raw.result !== undefined) {
        return extractCellValue(raw.result as ExcelJS.CellValue);
      }
      return { kind: "empty" };
    }

    if ("richText" in raw && Array.isArray(raw.richText)) {
      const text = raw.richText
        .map((part) =>
          isRecord(part) && typeof part.text === "string" ? part.text : "",
        )
        .join("");
      return text.trim().length === 0
        ? { kind: "empty" }
        : { kind: "string", value: text };
    }

    if ("text" in raw && typeof raw.text === "string") {
      return raw.text.trim().length === 0
        ? { kind: "empty" }
        : { kind: "string", value: raw.text };
    }
  }

  return { kind: "error", message: "Tipo de celda Excel no soportado." };
}

function cellToTrimmedString(cell: ExtractedCell): string {
  switch (cell.kind) {
    case "empty":
    case "error":
      return "";
    case "string":
      return cell.value.trim();
    case "number":
      return String(cell.value);
    case "boolean":
      return cell.value ? "TRUE" : "FALSE";
  }
}

function cellToRawRefString(cell: ExtractedCell): string {
  switch (cell.kind) {
    case "string":
      return cell.value;
    case "number":
      return String(cell.value);
    case "boolean":
      return cell.value ? "TRUE" : "FALSE";
    case "empty":
    case "error":
      return "";
  }
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseNumericCell(
  cell: ExtractedCell,
  fieldLabel: string,
): ParseResult<number> {
  if (cell.kind === "error") {
    return { ok: false, error: `${fieldLabel}: ${cell.message}` };
  }
  if (cell.kind === "empty") {
    return { ok: false, error: `${fieldLabel} es obligatorio.` };
  }
  if (cell.kind === "boolean") {
    return { ok: false, error: `${fieldLabel} debe ser numérico.` };
  }
  if (cell.kind === "number") {
    return { ok: true, value: cell.value };
  }

  // Limpia moneda/espacios comunes (ej. "$34.50", "USD 45.00", "34,50")
  let cleaned = cell.value
    .replace(/\u00A0/g, " ")
    .replace(/^\s*(?:US\$|\$|USD)\s*/i, "")
    .replace(/\s*(?:USD)\s*$/i, "")
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, error: `${fieldLabel} es obligatorio.` };
  }

  if (/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, "");
  } else if (/^-?\d+,\d+$/.test(cleaned)) {
    cleaned = cleaned.replace(",", ".");
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return {
      ok: false,
      error: `${fieldLabel} no es un número válido ('${cell.value.trim()}').`,
    };
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `${fieldLabel} debe ser un número finito.` };
  }

  return { ok: true, value: parsed };
}

function parseCapacityMlCell(cell: ExtractedCell): ParseResult<number | null> {
  if (cell.kind === "empty") {
    return { ok: true, value: null };
  }
  if (cell.kind === "error") {
    return { ok: false, error: `CAPACIDAD ML: ${cell.message}` };
  }
  if (cell.kind === "boolean") {
    return { ok: false, error: "CAPACIDAD ML debe ser un entero positivo." };
  }

  let candidate: number;
  if (cell.kind === "number") {
    candidate = cell.value;
  } else {
    const cleaned = cell.value
      .trim()
      .replace(/\s*ml$/i, "")
      .trim();
    if (!/^\d+$/.test(cleaned)) {
      return {
        ok: false,
        error: `CAPACIDAD ML inválida ('${cell.value.trim()}').`,
      };
    }
    candidate = Number.parseInt(cleaned, 10);
  }

  if (!Number.isInteger(candidate) || candidate <= 0 || candidate > 5000) {
    return {
      ok: false,
      error: `CAPACIDAD ML debe ser un entero entre 1 y 5000 (recibido: ${candidate}).`,
    };
  }

  return { ok: true, value: candidate };
}

function parseBooleanCell(cell: ExtractedCell): ParseResult<boolean> {
  if (cell.kind === "empty") {
    return { ok: true, value: false };
  }
  if (cell.kind === "boolean") {
    return { ok: true, value: cell.value };
  }
  if (cell.kind === "number") {
    if (cell.value === 1) return { ok: true, value: true };
    if (cell.value === 0) return { ok: true, value: false };
    return { ok: false, error: `PUBLICADO inválido (${cell.value}).` };
  }
  if (cell.kind === "error") {
    return { ok: false, error: `PUBLICADO: ${cell.message}` };
  }

  const token = normalizeToken(cell.value);
  if (token === "SI" || token === "S" || token === "YES" || token === "TRUE" || token === "1") {
    return { ok: true, value: true };
  }
  if (token === "NO" || token === "N" || token === "FALSE" || token === "0") {
    return { ok: true, value: false };
  }

  return {
    ok: false,
    error: `Valor inválido en PUBLICADO ('${cell.value.trim()}'). Usa Sí o No.`,
  };
}

function normalizeExistingRefsMap(
  existingRefs?: ExcelImportPreviewOptions["existingRefs"],
): Map<string, string | null> {
  const result = new Map<string, string | null>();
  if (!existingRefs) {
    return result;
  }

  if (Array.isArray(existingRefs)) {
    for (const entry of existingRefs) {
      const key = toRefKey(entry.ref);
      if (key.length > 0) {
        result.set(key, entry.id);
      }
    }
    return result;
  }

  if (existingRefs instanceof Map) {
    for (const [ref, id] of existingRefs.entries()) {
      const key = toRefKey(ref);
      if (key.length > 0) {
        result.set(key, id);
      }
    }
    return result;
  }

  for (const ref of existingRefs as ReadonlySet<string>) {
    const key = toRefKey(ref);
    if (key.length > 0) {
      result.set(key, null);
    }
  }
  return result;
}

interface DetectedHeaderLayout {
  headerRowNumber: number;
  columnByKey: Map<CanonicalColumnKey, number>;
  recognizedHeaders: string[];
  detectedFormat: ExcelImportFormat;
}

function detectHeaderRow(worksheet: ExcelJS.Worksheet): DetectedHeaderLayout {
  const maxRow = Math.min(HEADER_SCAN_MAX_ROWS, worksheet.rowCount);

  for (let rowIdx = 1; rowIdx <= maxRow; rowIdx++) {
    const row = worksheet.getRow(rowIdx);
    const columnByKey = new Map<CanonicalColumnKey, number>();
    const recognizedHeaders: string[] = [];

    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const extracted = extractCellValue(cell.value);
      const text = cellToTrimmedString(extracted);
      if (text.length === 0) {
        return;
      }

      const normalized = normalizeToken(text);
      const canonical = HEADER_ALIAS_MAP[normalized];
      if (canonical && !columnByKey.has(canonical)) {
        columnByKey.set(canonical, colNumber);
        recognizedHeaders.push(text);
      }
    });

    const hasRef = columnByKey.has("ref");
    const hasPrice = columnByKey.has("precio1");
    const hasName =
      columnByKey.has("nombreIber") || columnByKey.has("nombreReal");

    if (hasRef && hasPrice && hasName) {
      const isExtended = Array.from(columnByKey.keys()).some((key) =>
        EXTENDED_COLUMN_KEYS.has(key),
      );
      return {
        headerRowNumber: rowIdx,
        columnByKey,
        recognizedHeaders,
        detectedFormat: isExtended ? "PLANTILLA_EXTENDIDA" : "INVENTARIO_BASE",
      };
    }
  }

  throw new ExcelImportError(
    "MISSING_HEADERS",
    "No se encontraron encabezados válidos (se requieren al menos REF, NOMBRE IBER o NOMBRE REAL, y PRECIO 1).",
  );
}

function createEmptyCategoryCounter(): Record<InventoryCategory, number> {
  return {
    ESENCIA: 0,
    ENVASE: 0,
    ORIGINAL: 0,
    REPLICA: 0,
  };
}

/**
 * Lee y valida un archivo `.xlsx` en memoria mediante `exceljs` (sin `xlsx@0.18.5`).
 * Compatible directamente con `Inventario.xlsx` (4 columnas) y con la plantilla
 * extendida de 4 líneas comerciales + perfil olfativo.
 */
export async function previewExcelImport(
  source: ArrayBuffer | Uint8Array,
  options: ExcelImportPreviewOptions = {},
): Promise<ExcelImportPreview> {
  const fileName = options.fileName ?? "archivo.xlsx";
  const byteLength = options.fileSizeBytes ?? source.byteLength;

  if (source.byteLength === 0 || byteLength === 0) {
    throw new ExcelImportError("FILE_EMPTY", "El archivo Excel está vacío.");
  }

  if (byteLength > MAX_EXCEL_FILE_BYTES) {
    throw new ExcelImportError(
      "FILE_TOO_LARGE",
      `El archivo supera el límite máximo permitido de ${MAX_EXCEL_FILE_BYTES / (1024 * 1024)} MB.`,
    );
  }

  const workbook = new ExcelJS.Workbook();
  try {
    const arrayBuffer = toArrayBuffer(source);
    await workbook.xlsx.load(arrayBuffer);
  } catch {
    throw new ExcelImportError(
      "INVALID_WORKBOOK",
      "No se pudo leer el archivo .xlsx. Verifica que sea un libro Excel válido y no esté dañado.",
    );
  }

  const worksheet = options.sheetName
    ? workbook.getWorksheet(options.sheetName)
    : workbook.worksheets.find((sheet) => sheet.rowCount > 0);

  if (!worksheet) {
    throw new ExcelImportError(
      "MISSING_WORKSHEET",
      "El archivo Excel no contiene ninguna hoja con datos.",
    );
  }

  const headerLayout = detectHeaderRow(worksheet);
  const existingRefsMap = normalizeExistingRefsMap(options.existingRefs);

  const parsedRows: ExcelParsedRow[] = [];
  const invalidRows: ExcelInvalidRow[] = [];
  let totalDataRows = 0;
  let trimmedRefsCount = 0;

  const getCell = (
    row: ExcelJS.Row,
    key: CanonicalColumnKey,
  ): ExtractedCell => {
    const col = headerLayout.columnByKey.get(key);
    if (!col) {
      return { kind: "empty" };
    }
    return extractCellValue(row.getCell(col).value);
  };

  for (
    let rowNumber = headerLayout.headerRowNumber + 1;
    rowNumber <= worksheet.rowCount;
    rowNumber++
  ) {
    const row = worksheet.getRow(rowNumber);

    // Verifica si toda la fila en columnas reconocidas está vacía
    let rowHasContent = false;
    const rawValues: Record<string, string> = {};
    for (const [key] of headerLayout.columnByKey.entries()) {
      const extracted = getCell(row, key);
      if (extracted.kind !== "empty") {
        rowHasContent = true;
      }
      rawValues[key] =
        key === "ref"
          ? cellToRawRefString(extracted)
          : cellToTrimmedString(extracted);
    }

    if (!rowHasContent) {
      continue;
    }

    totalDataRows++;
    if (totalDataRows > MAX_EXCEL_ROWS) {
      throw new ExcelImportError(
        "TOO_MANY_ROWS",
        `El archivo supera el límite máximo permitido de ${MAX_EXCEL_ROWS} filas.`,
      );
    }

    const rowErrors: string[] = [];

    const refCell = getCell(row, "ref");
    const rawRef = cellToRawRefString(refCell);
    const ref = normalizeRef(rawRef);
    const refKey = toRefKey(ref);
    const trimmed = wasRefNormalized(rawRef, ref);

    if (refCell.kind === "error") {
      rowErrors.push(`REF: ${refCell.message}`);
    } else if (ref.length === 0) {
      rowErrors.push("REF vacío o faltante.");
    }

    const nombreIberCell = getCell(row, "nombreIber");
    const nombreRealCell = getCell(row, "nombreReal");
    if (nombreIberCell.kind === "error") {
      rowErrors.push(`NOMBRE IBER: ${nombreIberCell.message}`);
    }
    if (nombreRealCell.kind === "error") {
      rowErrors.push(`NOMBRE REAL: ${nombreRealCell.message}`);
    }

    const nombreIber = cellToTrimmedString(nombreIberCell);
    const nombreReal = cellToTrimmedString(nombreRealCell);

    const priceCell = getCell(row, "precio1");
    const priceParsed = parseNumericCell(priceCell, "PRECIO 1");
    let precio1Usd = 0;
    if (!priceParsed.ok) {
      rowErrors.push(priceParsed.error);
    } else if (priceParsed.value < 0) {
      rowErrors.push("PRECIO 1 no puede ser negativo.");
    } else {
      precio1Usd = roundUnitCostUsd(priceParsed.value);
    }

    // Determinación de categoría (explícita o auto-clasificación Inventario.xlsx)
    const categoryCell = getCell(row, "category");
    let category: InventoryCategory = "ENVASE";
    if (categoryCell.kind === "error") {
      rowErrors.push(`CATEGORÍA: ${categoryCell.message}`);
    } else if (categoryCell.kind !== "empty") {
      const catToken = normalizeToken(cellToTrimmedString(categoryCell));
      const mappedCategory = CATEGORY_ALIASES[catToken];
      if (!mappedCategory) {
        rowErrors.push(
          `CATEGORÍA no reconocida ('${cellToTrimmedString(categoryCell)}').`,
        );
      } else {
        category = mappedCategory;
      }
    } else {
      // Regla de auto-clasificación Inventario.xlsx (4 columnas):
      // Esencia si trae NOMBRE REAL comercial; Envase/Insumo si NOMBRE REAL viene vacío.
      category = nombreReal.length > 0 ? "ESENCIA" : "ENVASE";
    }

    const unitType = getDefaultUnitTypeForCategory(category);

    // Subcategoría
    const subCatCell = getCell(row, "subCategory");
    let subCategory: string | null = null;
    if (subCatCell.kind === "error") {
      rowErrors.push(`SUBCATEGORÍA: ${subCatCell.message}`);
    } else if (subCatCell.kind !== "empty") {
      subCategory = cellToTrimmedString(subCatCell);
    } else if (category === "ENVASE" && nombreIber.length > 0) {
      subCategory = nombreIber;
    }

    // Marca
    const brandCell = getCell(row, "brand");
    if (brandCell.kind === "error") {
      rowErrors.push(`MARCA: ${brandCell.message}`);
    }
    const brand = cellToTrimmedString(brandCell);

    // Género
    const genderCell = getCell(row, "gender");
    let gender: ProductGender | null = null;
    if (genderCell.kind === "error") {
      rowErrors.push(`GÉNERO: ${genderCell.message}`);
    } else if (genderCell.kind !== "empty") {
      const token = normalizeToken(cellToTrimmedString(genderCell));
      const mapped = GENDER_ALIASES[token];
      if (!mapped) {
        rowErrors.push(
          `GÉNERO inválido ('${cellToTrimmedString(genderCell)}'). Usa Dama, Caballero o Unisex.`,
        );
      } else {
        gender = mapped;
      }
    }

    // Capacidad ml (explícita o inferida del REF para envases)
    const capacityCell = getCell(row, "capacityMl");
    let capacityMl: number | null = null;
    if (capacityCell.kind !== "empty") {
      const capParsed = parseCapacityMlCell(capacityCell);
      if (!capParsed.ok) {
        rowErrors.push(capParsed.error);
      } else {
        capacityMl = capParsed.value;
      }
    } else if (category === "ENVASE" && ref.length > 0) {
      capacityMl = extractCapacityMlFromRef(ref);
    }

    // Perfil olfativo (opcional)
    const familyCell = getCell(row, "olfactoryFamily");
    let olfactoryFamily: OlfactoryFamily | null = null;
    if (familyCell.kind === "error") {
      rowErrors.push(`FAMILIA OLFATIVA: ${familyCell.message}`);
    } else if (familyCell.kind !== "empty") {
      const token = normalizeToken(cellToTrimmedString(familyCell));
      const mapped =
        OLFACTORY_FAMILY_ALIASES[token] ??
        OLFACTORY_FAMILY_ALIASES[token.replace(/\s+/g, "_")];
      if (!mapped) {
        rowErrors.push(
          `FAMILIA OLFATIVA no reconocida ('${cellToTrimmedString(familyCell)}').`,
        );
      } else {
        olfactoryFamily = mapped;
      }
    }

    const aromaDescriptionCell = getCell(row, "aromaDescription");
    const topNotesCell = getCell(row, "topNotes");
    const heartNotesCell = getCell(row, "heartNotes");
    const baseNotesCell = getCell(row, "baseNotes");

    if (aromaDescriptionCell.kind === "error") {
      rowErrors.push(`DESCRIPCIÓN AROMA: ${aromaDescriptionCell.message}`);
    }
    if (topNotesCell.kind === "error") {
      rowErrors.push(`NOTAS SALIDA: ${topNotesCell.message}`);
    }
    if (heartNotesCell.kind === "error") {
      rowErrors.push(`NOTAS CORAZÓN: ${heartNotesCell.message}`);
    }
    if (baseNotesCell.kind === "error") {
      rowErrors.push(`NOTAS FONDO: ${baseNotesCell.message}`);
    }

    const intensityCell = getCell(row, "intensity");
    let intensity: FragranceIntensity | null = null;
    if (intensityCell.kind === "error") {
      rowErrors.push(`INTENSIDAD: ${intensityCell.message}`);
    } else if (intensityCell.kind !== "empty") {
      const mapped = INTENSITY_ALIASES[normalizeToken(cellToTrimmedString(intensityCell))];
      if (!mapped) {
        rowErrors.push(
          `INTENSIDAD inválida ('${cellToTrimmedString(intensityCell)}').`,
        );
      } else {
        intensity = mapped;
      }
    }

    const occasionCell = getCell(row, "occasion");
    let occasion: FragranceOccasion | null = null;
    if (occasionCell.kind === "error") {
      rowErrors.push(`OCASIÓN: ${occasionCell.message}`);
    } else if (occasionCell.kind !== "empty") {
      const mapped = OCCASION_ALIASES[normalizeToken(cellToTrimmedString(occasionCell))];
      if (!mapped) {
        rowErrors.push(
          `OCASIÓN inválida ('${cellToTrimmedString(occasionCell)}').`,
        );
      } else {
        occasion = mapped;
      }
    }

    // Stock inicial opcional (g, kg o unidad base)
    let stockBodega = 0;
    let hasExplicitStock = false;

    const stockKgCell = getCell(row, "stockBodegaKg");
    const stockGCell = getCell(row, "stockBodegaG");
    const stockBaseCell = getCell(row, "stockBodega");

    if (stockKgCell.kind !== "empty") {
      hasExplicitStock = true;
      if (unitType !== "GRAM") {
        rowErrors.push(
          "STOCK INICIAL KG solo aplica a productos de categoría ESENCIA.",
        );
      } else {
        const parsedKg = parseNumericCell(stockKgCell, "STOCK INICIAL KG");
        if (!parsedKg.ok) {
          rowErrors.push(parsedKg.error);
        } else {
          try {
            stockBodega = kgToGrams(parsedKg.value);
          } catch (error) {
            rowErrors.push(
              error instanceof Error
                ? error.message
                : "STOCK INICIAL KG inválido.",
            );
          }
        }
      }
    } else if (stockGCell.kind !== "empty") {
      hasExplicitStock = true;
      if (unitType !== "GRAM") {
        rowErrors.push(
          "STOCK INICIAL G solo aplica a productos de categoría ESENCIA.",
        );
      } else {
        const parsedG = parseNumericCell(stockGCell, "STOCK INICIAL G");
        if (!parsedG.ok) {
          rowErrors.push(parsedG.error);
        } else if (parsedG.value < 0 || !Number.isInteger(parsedG.value)) {
          rowErrors.push("STOCK INICIAL G debe ser un entero >= 0.");
        } else {
          stockBodega = parsedG.value;
        }
      }
    } else if (stockBaseCell.kind !== "empty") {
      hasExplicitStock = true;
      const parsedStock = parseNumericCell(stockBaseCell, "STOCK INICIAL");
      if (!parsedStock.ok) {
        rowErrors.push(parsedStock.error);
      } else if (parsedStock.value < 0 || !Number.isInteger(parsedStock.value)) {
        rowErrors.push(
          unitType === "GRAM"
            ? "STOCK INICIAL debe ser un entero en gramos >= 0 (o usa la columna STOCK INICIAL KG)."
            : "STOCK INICIAL debe ser un número entero de unidades >= 0.",
        );
      } else {
        stockBodega = parsedStock.value;
      }
    }

    // Stock mínimo opcional
    let minStockBodega = 0;
    const minStockCell = getCell(row, "minStockBodega");
    if (minStockCell.kind !== "empty") {
      const parsedMin = parseNumericCell(minStockCell, "STOCK MÍNIMO");
      if (!parsedMin.ok) {
        rowErrors.push(parsedMin.error);
      } else if (parsedMin.value < 0 || !Number.isInteger(parsedMin.value)) {
        rowErrors.push("STOCK MÍNIMO debe ser un número entero >= 0.");
      } else {
        minStockBodega = parsedMin.value;
      }
    }

    // Precio público opcional (desacoplado de PRECIO 1, RN-06)
    let publicPriceUsd: number | null = null;
    const publicPriceCell = getCell(row, "publicPriceUsd");
    if (publicPriceCell.kind !== "empty") {
      const parsedPub = parseNumericCell(publicPriceCell, "PRECIO PÚBLICO");
      if (!parsedPub.ok) {
        rowErrors.push(parsedPub.error);
      } else {
        const validatedPub = publicPriceUsdSchema.safeParse(parsedPub.value);
        if (!validatedPub.success) {
          rowErrors.push(
            validatedPub.error.issues[0]?.message ?? "PRECIO PÚBLICO inválido.",
          );
        } else {
          publicPriceUsd = roundUsd(validatedPub.data);
        }
      }
    }

    // Publicación opcional
    const publishedCell = getCell(row, "isPublished");
    let isPublished = false;
    const parsedPublished = parseBooleanCell(publishedCell);
    if (!parsedPublished.ok) {
      rowErrors.push(parsedPublished.error);
    } else {
      isPublished = parsedPublished.value;
    }

    // Validación final con esquemas Zod segregados
    if (rowErrors.length === 0) {
      const itemValidation = inventoryItemInputSchema.safeParse({
        ref,
        nombreIber,
        nombreReal,
        brand,
        category,
        subCategory,
        unitType,
        stockBodega,
        minStockBodega,
        gender,
        capacityMl,
        olfactoryFamily,
        aromaDescription: cellToTrimmedString(aromaDescriptionCell),
        topNotes: cellToTrimmedString(topNotesCell),
        heartNotes: cellToTrimmedString(heartNotesCell),
        baseNotes: cellToTrimmedString(baseNotesCell),
        intensity,
        occasion,
        imageUrl: "",
        isPublished,
        active: true,
      });

      const costValidation = inventoryCostInputSchema.safeParse({
        ref,
        precio1Usd,
        unitType,
        currency: "USD",
      });

      if (!itemValidation.success) {
        for (const issue of itemValidation.error.issues) {
          rowErrors.push(issue.message);
        }
      }
      if (!costValidation.success) {
        for (const issue of costValidation.error.issues) {
          rowErrors.push(issue.message);
        }
      }

      if (itemValidation.success && costValidation.success) {
        if (trimmed) {
          trimmedRefsCount++;
        }

        const isExisting = existingRefsMap.has(refKey);
        const action: ExcelImportAction = isExisting ? "UPDATE" : "CREATE";
        const existingItemId = existingRefsMap.get(refKey) ?? null;

        const displayName =
          itemValidation.data.nombreReal.length > 0
            ? itemValidation.data.nombreReal
            : itemValidation.data.subCategory
              ? `${itemValidation.data.subCategory} ${itemValidation.data.ref}`
              : itemValidation.data.nombreIber || itemValidation.data.ref;

        const catalogFields: CatalogProjectionFields = {
          displayName,
          brand: itemValidation.data.brand,
          publicPriceUsd,
          // RN-06: precio público oculto por defecto
          showPublicPrice: false,
          isPublished: itemValidation.data.isPublished,
        };

        parsedRows.push({
          rowNumber,
          rawRef,
          ref: itemValidation.data.ref,
          refKey: itemValidation.data.refNormalized,
          wasRefTrimmed: trimmed,
          action,
          existingItemId,
          hasDuplicateConflict: false,
          hasExplicitStock,
          itemPayload: itemValidation.data,
          costPayload: costValidation.data,
          catalogFields,
        });
        continue;
      }
    }

    invalidRows.push({
      rowNumber,
      rawRef,
      rawValues,
      errors: rowErrors,
    });
  }

  // Detección de códigos REF duplicados tras normalización (RN-07)
  const groupedByRefKey = new Map<string, ExcelParsedRow[]>();
  for (const parsed of parsedRows) {
    const existingGroup = groupedByRefKey.get(parsed.refKey);
    if (existingGroup) {
      existingGroup.push(parsed);
    } else {
      groupedByRefKey.set(parsed.refKey, [parsed]);
    }
  }

  const duplicates: ExcelDuplicateGroup[] = [];
  let duplicateRowsCount = 0;

  for (const [refKey, groupRows] of groupedByRefKey.entries()) {
    if (groupRows.length <= 1) {
      continue;
    }

    duplicateRowsCount += groupRows.length;
    const distinctPrices = new Set<number>();
    const occurrences: ExcelDuplicateOccurrence[] = [];

    for (const item of groupRows) {
      item.hasDuplicateConflict = true;
      distinctPrices.add(item.costPayload.precio1Usd);
      occurrences.push({
        rowNumber: item.rowNumber,
        rawRef: item.rawRef,
        ref: item.ref,
        nombreIber: item.itemPayload.nombreIber,
        nombreReal: item.itemPayload.nombreReal,
        category: item.itemPayload.category,
        subCategory: item.itemPayload.subCategory,
        unitType: item.itemPayload.unitType,
        precio1Usd: item.costPayload.precio1Usd,
      });
    }

    duplicates.push({
      refKey,
      ref: groupRows[0]?.ref ?? refKey,
      hasPriceConflict: distinctPrices.size > 1,
      occurrences,
    });
  }

  const byCategory = createEmptyCategoryCounter();
  let createsCount = 0;
  let updatesCount = 0;

  for (const row of parsedRows) {
    byCategory[row.itemPayload.category]++;
    if (row.action === "CREATE") {
      createsCount++;
    } else {
      updatesCount++;
    }
  }

  const hasBlockingDuplicates = duplicates.length > 0;
  const hasInvalidRows = invalidRows.length > 0;

  return {
    fileName,
    sheetName: worksheet.name,
    headerRowNumber: headerLayout.headerRowNumber,
    detectedFormat: headerLayout.detectedFormat,
    recognizedHeaders: headerLayout.recognizedHeaders,
    summary: {
      totalRows: totalDataRows,
      validRows: parsedRows.length,
      invalidRows: invalidRows.length,
      trimmedRefsCount,
      duplicateGroupsCount: duplicates.length,
      duplicateRowsCount,
      createsCount,
      updatesCount,
      byCategory,
    },
    rows: parsedRows,
    invalidRows,
    duplicates,
    hasBlockingDuplicates,
    hasInvalidRows,
    canCommit:
      parsedRows.length > 0 && !hasBlockingDuplicates && !hasInvalidRows,
  };
}

/**
 * Aplica las decisiones explícitas del Administrador para resolver todos los
 * grupos de `REF` duplicados detectados en la vista previa (RN-07) y genera un
 * lote listo y segregado (`itemPayload` sin dinero + `costPayload` financiero).
 */
export function resolveExcelImportDuplicates(
  preview: ExcelImportPreview,
  resolutions: Record<string, ExcelDuplicateResolution>,
  options: ResolveExcelImportOptions = {},
): ResolvedExcelImportBatch {
  const normalizedResolutions = new Map<string, ExcelDuplicateResolution>();
  for (const [key, decision] of Object.entries(resolutions)) {
    const normalizedKey = toRefKey(key);
    if (normalizedKey.length > 0) {
      normalizedResolutions.set(normalizedKey, decision);
    }
  }

  const rowsByRefKey = new Map<string, ExcelParsedRow[]>();
  for (const row of preview.rows) {
    const bucket = rowsByRefKey.get(row.refKey);
    if (bucket) {
      bucket.push(row);
    } else {
      rowsByRefKey.set(row.refKey, [row]);
    }
  }

  const duplicateKeys = new Set(preview.duplicates.map((d) => d.refKey));
  const unresolvedDuplicateRefs: string[] = [];
  const invalidResolutionRefs: string[] = [];
  const selectedRowByDuplicateKey = new Map<string, ExcelParsedRow | null>();
  let skippedDuplicatesCount = 0;

  for (const duplicate of preview.duplicates) {
    const rawDecision = normalizedResolutions.get(duplicate.refKey);
    if (!rawDecision) {
      unresolvedDuplicateRefs.push(duplicate.ref);
      continue;
    }

    const validatedDecision =
      excelDuplicateResolutionSchema.safeParse(rawDecision);
    if (!validatedDecision.success) {
      invalidResolutionRefs.push(duplicate.ref);
      continue;
    }

    const candidates = rowsByRefKey.get(duplicate.refKey) ?? [];
    const decision = validatedDecision.data;

    if (decision.strategy === "SKIP") {
      selectedRowByDuplicateKey.set(duplicate.refKey, null);
      skippedDuplicatesCount++;
      continue;
    }

    if (decision.strategy === "KEEP_FIRST") {
      selectedRowByDuplicateKey.set(duplicate.refKey, candidates[0] ?? null);
      continue;
    }

    if (decision.strategy === "KEEP_LAST") {
      selectedRowByDuplicateKey.set(
        duplicate.refKey,
        candidates[candidates.length - 1] ?? null,
      );
      continue;
    }

    const matchedRow = candidates.find(
      (candidate) => candidate.rowNumber === decision.rowNumber,
    );
    if (!matchedRow) {
      invalidResolutionRefs.push(duplicate.ref);
      continue;
    }

    selectedRowByDuplicateKey.set(duplicate.refKey, matchedRow);
  }

  const entries: ResolvedExcelImportEntry[] = [];
  const emittedRefKeys = new Set<string>();
  let createsCount = 0;
  let updatesCount = 0;

  for (const row of preview.rows) {
    if (emittedRefKeys.has(row.refKey)) {
      continue;
    }

    let chosen: ExcelParsedRow | null = row;
    if (duplicateKeys.has(row.refKey)) {
      if (!selectedRowByDuplicateKey.has(row.refKey)) {
        // Duplicado pendiente o con resolución inválida: no se emite aún
        emittedRefKeys.add(row.refKey);
        continue;
      }
      chosen = selectedRowByDuplicateKey.get(row.refKey) ?? null;
    }

    emittedRefKeys.add(row.refKey);
    if (!chosen) {
      continue;
    }

    if (chosen.action === "CREATE") {
      createsCount++;
    } else {
      updatesCount++;
    }

    entries.push({
      docId: chosen.existingItemId ?? toInventoryDocId(chosen.ref),
      rowNumber: chosen.rowNumber,
      ref: chosen.ref,
      refKey: chosen.refKey,
      action: chosen.action,
      hasExplicitStock: chosen.hasExplicitStock,
      itemPayload: chosen.itemPayload,
      costPayload: chosen.costPayload,
      catalogFields: chosen.catalogFields,
    });
  }

  const invalidRowsBlocked =
    preview.hasInvalidRows && options.ignoreInvalidRows !== true;
  const isReady =
    unresolvedDuplicateRefs.length === 0 &&
    invalidResolutionRefs.length === 0 &&
    !invalidRowsBlocked &&
    entries.length > 0;

  return {
    isReady,
    unresolvedDuplicateRefs,
    invalidResolutionRefs,
    entries,
    readyCount: entries.length,
    createsCount,
    updatesCount,
    skippedDuplicatesCount,
  };
}

/**
 * Genera en memoria una plantilla `.xlsx` extendida con las 4 líneas comerciales
 * y campos olfativos oficiales de Montemar Parfums (reutilizable en T2.3 y tests).
 */
export async function buildExtendedTemplateWorkbook(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Plantilla_Montemar");

  sheet.addRow([
    "REF",
    "NOMBRE IBER",
    "NOMBRE REAL",
    "PRECIO 1",
    "CATEGORIA",
    "SUBCATEGORIA",
    "MARCA",
    "GENERO",
    "CAPACIDAD ML",
    "FAMILIA OLFATIVA",
    "DESCRIPCION AROMA",
    "NOTAS SALIDA",
    "NOTAS CORAZON",
    "NOTAS FONDO",
    "INTENSIDAD",
    "OCASION",
    "STOCK INICIAL KG",
    "STOCK INICIAL",
    "STOCK MINIMO",
    "PRECIO PUBLICO",
    "PUBLICADO",
  ]);

  sheet.addRow([
    "2006666",
    "ADRIANA",
    "212 CH",
    34.5,
    "Esencia",
    "",
    "Carolina Herrera",
    "Dama",
    "",
    "Floral",
    "Fragancia floral luminosa con fondo limpio y elegante.",
    "Flor de azahar, mandarina, bergamota",
    "Camelia, gardenia, lirio",
    "Sándalo, almizcle blanco",
    "Moderada",
    "Día",
    2.5,
    "",
    500,
    "",
    "Sí",
  ]);

  sheet.addRow([
    "LZ-698-100ML",
    "BOTELLAS",
    "",
    1.4,
    "Envase",
    "BOTELLAS",
    "",
    "",
    100,
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    120,
    20,
    3.5,
    "Sí",
  ]);

  sheet.addRow([
    "ORIG-LAT-001",
    "LATTAFA KHAMRAH",
    "Khamrah Eau de Parfum",
    32.0,
    "Perfume Original",
    "",
    "Lattafa",
    "Unisex",
    100,
    "Oriental / Ámbar",
    "Aroma cálido especiado con acordes dulces de praliné y vainilla.",
    "Canela, nuez moscada, bergamota",
    "Dátiles, praliné, nardos",
    "Vainilla, haba tonka, madera de ámbar",
    "Intensa",
    "Noche",
    "",
    15,
    3,
    55.0,
    "Sí",
  ]);

  sheet.addRow([
    "REP-PDR-001",
    "PERFUM DI ROMA",
    "Sauvage Luxury Collection",
    9.5,
    "Réplica",
    "",
    "Perfum Di Roma",
    "Caballero",
    100,
    "Aromática / Fougère",
    "Estela fresca y amaderada con salida cítrica vibrante.",
    "Bergamota de Calabria, pimienta",
    "Lavanda, pimienta rosa, vetiver",
    "Ambroxan, cedro, ládano",
    "Moderada",
    "Versátil",
    "",
    24,
    5,
    18.0,
    "No",
  ]);

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return toArrayBuffer(new Uint8Array(rawBuffer));
}
