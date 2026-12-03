/**
 * Neutraliza posibles inyecciones de fórmulas (CSV / Excel Formula Injection — RN-09 / QA-06).
 *
 * Toda celda textual exportada a `.xlsx` que comience con `=`, `+`, `-`, `@`, `\t` o `\r`
 * (o con espacios/saltos iniciales seguidos de `=`, `+`, `-`, `@`) recibe un prefijo `'`
 * para impedir su evaluación como fórmula en Excel, LibreOffice o Google Sheets.
 */
const LEADING_FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;
const WHITESPACE_THEN_FORMULA_REGEX = /^\s+[=+\-@]/;

export function sanitizeSpreadsheetCell(
  value: string | null | undefined,
): string {
  if (value === null || value === undefined) {
    return "";
  }

  const text = String(value);
  if (text.length === 0) {
    return "";
  }

  if (
    LEADING_FORMULA_TRIGGER_REGEX.test(text) ||
    WHITESPACE_THEN_FORMULA_REGEX.test(text)
  ) {
    return `'${text}`;
  }

  return text;
}

/**
 * Sanitiza un nombre de archivo de exportación eliminando caracteres no permitidos
 * en sistemas de archivos Windows/macOS/Linux y espacios repetidos.
 */
export function sanitizeExportFilename(rawName: string): string {
  const cleaned = rawName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  return cleaned.length > 0 ? cleaned : "Montemar_Documento";
}
