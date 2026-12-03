import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildExtendedTemplateWorkbook,
  ExcelImportError,
  MAX_EXCEL_FILE_BYTES,
  MAX_EXCEL_ROWS,
  previewExcelImport,
  resolveExcelImportDuplicates,
} from "@/lib/inventory/excel-importer";
import { FORBIDDEN_FINANCIAL_FIELDS } from "@/types/inventory";

const REAL_INVENTARIO_PATH = path.resolve(
  process.cwd(),
  "Referencias/03_Datos_y_Plantillas/Inventario.xlsx",
);

async function workbookToArrayBuffer(
  workbook: ExcelJS.Workbook,
): Promise<ArrayBuffer> {
  const raw = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(raw);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function createSyntheticInventarioWorkbook(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Hoja1");

  // Fila 1: Banner combinado real de Inventario.xlsx
  ws.mergeCells("A1:D1");
  ws.getCell("A1").value =
    "PRECIO 1 DE TODAS LAS REFERENCIAS (ESENCIAS P1 x KG y FRASCOS, splash x Und)";

  // Fila 2: Encabezados exactos de 4 columnas
  ws.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);

  // Esencias (REF numérico y string, 3 niveles de precio)
  ws.addRow([2006666, "ADRIANA", "212 CH", 34.5]);
  ws.addRow(["2006228", "VICARO", "212 VIP MEN", 45]);
  ws.addRow([2005742, "WILDA", "212 VIP WILD PARTY FEM", 52]);

  // Envases / Insumos con espacios finales, puntos y sub-centavo
  ws.addRow(["LZ-653 ", "BOTELLAS", null, 0.9356409]);
  ws.addRow(["LZ-698-100ML", "BOTELLAS", null, 1.39795758]);
  ws.addRow(["A629-100ML.", "BOTELLAS", null, 0.85]);
  ws.addRow(["TIRA", "TIRA OLFATIVA", null, 0.0027396544000000004]);
  ws.addRow(["GRAFADORA-2", "GRAFADORA", null, 42]);
  ws.addRow(["VL9056-338", "SPLASH", null, 1.8]);
  ws.addRow(["VL9059-114", "ESTUCHE", null, 2]);

  // Los 3 REF duplicados reales con espacio final en la primera ocurrencia y precios distintos
  ws.addRow(["LZ-579 ", "BOTELLAS", null, 0.61091847]);
  ws.addRow(["LZ-303 ", "BOTELLAS", null, 0.54303864]);
  ws.addRow(["LZ-565 ", "BOTELLAS", null, 0.35224128]);
  ws.addRow(["LZ-303", "BOTELLAS", null, 0.49]);
  ws.addRow(["LZ-565", "BOTELLAS", null, 0.33]);
  ws.addRow(["LZ-579", "BOTELLAS", null, 0.64]);

  return workbookToArrayBuffer(wb);
}

describe("QA-03: importador exceljs — formato Inventario.xlsx, duplicados y validaciones (T2.2)", () => {
  it("parsea estructura de 4 columnas, recorta espacios, auto-clasifica y bloquea duplicados LZ-579/LZ-303/LZ-565", async () => {
    const buffer = await createSyntheticInventarioWorkbook();
    const preview = await previewExcelImport(buffer, {
      fileName: "Inventario.xlsx",
      existingRefs: new Map([["2006666", "existing-doc-2006666"]]),
    });

    expect(preview.detectedFormat).toBe("INVENTARIO_BASE");
    expect(preview.headerRowNumber).toBe(2);
    expect(preview.summary.totalRows).toBe(16);
    expect(preview.summary.validRows).toBe(16);
    expect(preview.summary.invalidRows).toBe(0);
    expect(preview.summary.byCategory.ESENCIA).toBe(3);
    expect(preview.summary.byCategory.ENVASE).toBe(13);
    expect(preview.summary.trimmedRefsCount).toBe(4);
    expect(preview.summary.updatesCount).toBe(1);
    expect(preview.summary.createsCount).toBe(15);

    // Bloqueo obligatorio RN-07 mientras existan duplicados sin resolver
    expect(preview.hasBlockingDuplicates).toBe(true);
    expect(preview.canCommit).toBe(false);
    expect(preview.duplicates).toHaveLength(3);

    const dupRefs = preview.duplicates.map((d) => d.ref).sort();
    expect(dupRefs).toEqual(["LZ-303", "LZ-565", "LZ-579"]);

    const lz579 = preview.duplicates.find((d) => d.ref === "LZ-579");
    expect(lz579?.hasPriceConflict).toBe(true);
    expect(lz579?.occurrences.map((o) => o.precio1Usd)).toEqual([0.6109, 0.64]);

    // Precisión sub-centavo preservada en TIRA y capacityMl extraído en LZ-698-100ML
    const tira = preview.rows.find((r) => r.ref === "TIRA");
    expect(tira?.costPayload.precio1Usd).toBe(0.0027);
    expect(tira?.itemPayload.subCategory).toBe("TIRA OLFATIVA");

    const bottle100 = preview.rows.find((r) => r.ref === "LZ-698-100ML");
    expect(bottle100?.itemPayload.capacityMl).toBe(100);
    expect(bottle100?.hasExplicitStock).toBe(false);

    // Segregación financiera RN-01: itemPayload jamás incluye campos monetarios
    for (const row of preview.rows) {
      for (const forbidden of FORBIDDEN_FINANCIAL_FIELDS) {
        expect(forbidden in row.itemPayload).toBe(false);
      }
    }
  });

  it("resuelve duplicados explícitamente (KEEP_ROW, KEEP_LAST, SKIP) y bloquea resoluciones incompletas", async () => {
    const buffer = await createSyntheticInventarioWorkbook();
    const preview = await previewExcelImport(buffer, {
      fileName: "Inventario.xlsx",
      existingRefs: new Map([["2006666", "existing-doc-2006666"]]),
    });

    // Resolución incompleta: falta LZ-565
    const partial = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_LAST" },
      "LZ-303": { strategy: "KEEP_FIRST" },
    });
    expect(partial.isReady).toBe(false);
    expect(partial.unresolvedDuplicateRefs).toEqual(["LZ-565"]);

    // Resolución con rowNumber inexistente para LZ-579
    const invalidRowChoice = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_ROW", rowNumber: 999 },
      "LZ-303": { strategy: "KEEP_FIRST" },
      "LZ-565": { strategy: "SKIP" },
    });
    expect(invalidRowChoice.isReady).toBe(false);
    expect(invalidRowChoice.invalidResolutionRefs).toEqual(["LZ-579"]);

    // Resolución completa y válida
    const lz579Group = preview.duplicates.find((d) => d.ref === "LZ-579");
    const secondOccurrenceRow = lz579Group?.occurrences[1]?.rowNumber ?? 0;

    const resolved = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_ROW", rowNumber: secondOccurrenceRow },
      "LZ-303": { strategy: "KEEP_FIRST" },
      "LZ-565": { strategy: "SKIP" },
    });

    expect(resolved.isReady).toBe(true);
    expect(resolved.unresolvedDuplicateRefs).toEqual([]);
    expect(resolved.invalidResolutionRefs).toEqual([]);
    expect(resolved.skippedDuplicatesCount).toBe(1);
    // 16 filas originales - 3 duplicadas (2 conservadas de 4, 1 omitida de 2) = 12 únicas
    expect(resolved.readyCount).toBe(12);
    expect(resolved.updatesCount).toBe(1);
    expect(resolved.createsCount).toBe(11);

    const resolved579 = resolved.entries.find((e) => e.ref === "LZ-579");
    expect(resolved579?.costPayload.precio1Usd).toBe(0.64);

    const resolved303 = resolved.entries.find((e) => e.ref === "LZ-303");
    expect(resolved303?.costPayload.precio1Usd).toBe(0.543);

    expect(resolved.entries.find((e) => e.ref === "LZ-565")).toBeUndefined();

    // Preserva docId existente en UPDATE y genera docId determinista en CREATE
    const updatedEsencia = resolved.entries.find((e) => e.ref === "2006666");
    expect(updatedEsencia?.docId).toBe("existing-doc-2006666");
    expect(updatedEsencia?.action).toBe("UPDATE");
  });

  it("soporta plantilla extendida con las 4 líneas comerciales y perfil olfativo completo", async () => {
    const templateBuffer = await buildExtendedTemplateWorkbook();
    const preview = await previewExcelImport(templateBuffer, {
      fileName: "Plantilla_Montemar.xlsx",
    });

    expect(preview.detectedFormat).toBe("PLANTILLA_EXTENDIDA");
    expect(preview.canCommit).toBe(true);
    expect(preview.summary.validRows).toBe(4);
    expect(preview.summary.invalidRows).toBe(0);
    expect(preview.summary.byCategory).toEqual({
      ESENCIA: 1,
      ENVASE: 1,
      ORIGINAL: 1,
      REPLICA: 1,
    });

    const esencia = preview.rows.find((r) => r.ref === "2006666");
    expect(esencia?.itemPayload.unitType).toBe("GRAM");
    expect(esencia?.itemPayload.stockBodega).toBe(2500);
    expect(esencia?.itemPayload.olfactoryFamily).toBe("FLORAL");
    expect(esencia?.itemPayload.gender).toBe("DAMA");
    expect(esencia?.itemPayload.intensity).toBe("MODERADA");
    expect(esencia?.itemPayload.occasion).toBe("DIA");
    expect(esencia?.hasExplicitStock).toBe(true);

    const original = preview.rows.find((r) => r.ref === "ORIG-LAT-001");
    expect(original?.itemPayload.brand).toBe("Lattafa");
    expect(original?.itemPayload.capacityMl).toBe(100);
    expect(original?.itemPayload.olfactoryFamily).toBe("ORIENTAL_AMBAR");
    expect(original?.itemPayload.topNotes).toContain("Canela");
    expect(original?.catalogFields.publicPriceUsd).toBe(55);
    expect(original?.catalogFields.showPublicPrice).toBe(false);
    expect(original?.catalogFields.isPublished).toBe(true);

    const replica = preview.rows.find((r) => r.ref === "REP-PDR-001");
    expect(replica?.itemPayload.olfactoryFamily).toBe("AROMATICA_FOUGERE");
    expect(replica?.catalogFields.isPublished).toBe(false);
  });

  it("marca filas inválidas (REF vacío, precio negativo, texto no numérico, error fórmula) y lee RichText/fórmulas válidas", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Validacion");
    ws.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);

    // Válida con RichText y fórmula evaluada
    ws.addRow([
      { richText: [{ text: "200" }, { text: "9999 " }] },
      "IBER OK",
      "AROMA FORMULA",
      { formula: "30+4.5", result: 34.5 },
    ]);
    // Inválida: REF vacío
    ws.addRow(["   ", "BOTELLAS", null, 1.2]);
    // Inválida: precio negativo
    ws.addRow(["BAD-NEG", "BOTELLAS", null, -5]);
    // Inválida: precio no numérico
    ws.addRow(["BAD-TXT", "BOTELLAS", null, "gratis"]);
    // Inválida: error de fórmula Excel
    ws.addRow(["BAD-ERR", "BOTELLAS", null, { error: "#VALUE!" }]);

    const buffer = await workbookToArrayBuffer(wb);
    const preview = await previewExcelImport(buffer, {
      fileName: "errores.xlsx",
    });

    expect(preview.summary.totalRows).toBe(5);
    expect(preview.summary.validRows).toBe(1);
    expect(preview.summary.invalidRows).toBe(4);
    expect(preview.hasInvalidRows).toBe(true);
    expect(preview.canCommit).toBe(false);

    expect(preview.rows[0]?.ref).toBe("2009999");
    expect(preview.rows[0]?.costPayload.precio1Usd).toBe(34.5);

    const invalidRefs = preview.invalidRows.map((r) => r.rawRef.trim());
    expect(invalidRefs).toEqual(["", "BAD-NEG", "BAD-TXT", "BAD-ERR"]);

    // Por defecto bloquea guardado si existen filas inválidas (HU-2.1 CA-2)
    const strictResolved = resolveExcelImportDuplicates(preview, {});
    expect(strictResolved.isReady).toBe(false);

    // Con confirmación explícita de omitir inválidas, entrega solo la fila válida
    const partialResolved = resolveExcelImportDuplicates(
      preview,
      {},
      { ignoreInvalidRows: true },
    );
    expect(partialResolved.isReady).toBe(true);
    expect(partialResolved.readyCount).toBe(1);
  });

  it("aplica límites de seguridad (archivo vacío, >10 MB, >5000 filas, libro corrupto, encabezados faltantes)", async () => {
    await expect(
      previewExcelImport(new ArrayBuffer(0)),
    ).rejects.toMatchObject({ code: "FILE_EMPTY" });

    const validSmall = await buildExtendedTemplateWorkbook();
    await expect(
      previewExcelImport(validSmall, {
        fileSizeBytes: MAX_EXCEL_FILE_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });

    const corrupted = new TextEncoder().encode("esto no es un archivo xlsx");
    await expect(previewExcelImport(corrupted)).rejects.toThrow(
      ExcelImportError,
    );

    const noHeadersWb = new ExcelJS.Workbook();
    const s1 = noHeadersWb.addWorksheet("SinEncabezados");
    s1.addRow(["COL_A", "COL_B"]);
    s1.addRow(["X", "Y"]);
    await expect(
      previewExcelImport(await workbookToArrayBuffer(noHeadersWb)),
    ).rejects.toMatchObject({ code: "MISSING_HEADERS" });

    const tooManyRowsWb = new ExcelJS.Workbook();
    const s2 = tooManyRowsWb.addWorksheet("Masivo");
    s2.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);
    for (let i = 1; i <= MAX_EXCEL_ROWS + 1; i++) {
      s2.addRow([`R-${i}`, "BOTELLAS", null, 1]);
    }
    await expect(
      previewExcelImport(await workbookToArrayBuffer(tooManyRowsWb)),
    ).rejects.toMatchObject({ code: "TOO_MANY_ROWS" });
  });

  it.skipIf(!fs.existsSync(REAL_INVENTARIO_PATH))(
    "QA-03 integración local: valida el archivo real Inventario.xlsx (666 filas, 313 esencias, 353 envases, 3 duplicados)",
    async () => {
      const startedAt = Date.now();
      const rawFile = fs.readFileSync(REAL_INVENTARIO_PATH);
      const preview = await previewExcelImport(rawFile, {
        fileName: "Inventario.xlsx",
      });
      const elapsedMs = Date.now() - startedAt;

      expect(preview.detectedFormat).toBe("INVENTARIO_BASE");
      expect(preview.headerRowNumber).toBe(2);
      expect(preview.summary.totalRows).toBe(666);
      expect(preview.summary.validRows).toBe(666);
      expect(preview.summary.invalidRows).toBe(0);
      expect(preview.summary.byCategory.ESENCIA).toBe(313);
      expect(preview.summary.byCategory.ENVASE).toBe(353);
      expect(preview.summary.trimmedRefsCount).toBe(23);

      // Desglose exacto de subcategorías auditadas en Discovery
      const subCatCounts: Record<string, number> = {};
      for (const row of preview.rows) {
        if (row.itemPayload.category === "ENVASE") {
          const key = row.itemPayload.subCategory ?? "SIN_SUBCAT";
          subCatCounts[key] = (subCatCounts[key] ?? 0) + 1;
        }
      }
      expect(subCatCounts).toEqual({
        BOTELLAS: 210,
        SPLASH: 111,
        ESTUCHE: 30,
        "TIRA OLFATIVA": 1,
        GRAFADORA: 1,
      });

      // Exactamente los 3 códigos REF duplicados documentados
      expect(preview.hasBlockingDuplicates).toBe(true);
      expect(preview.canCommit).toBe(false);
      expect(preview.duplicates.map((d) => d.ref).sort()).toEqual([
        "LZ-303",
        "LZ-565",
        "LZ-579",
      ]);

      // Resolución completa produce exactamente 663 referencias únicas listas
      const resolved = resolveExcelImportDuplicates(preview, {
        "LZ-579": { strategy: "KEEP_LAST" },
        "LZ-303": { strategy: "KEEP_LAST" },
        "LZ-565": { strategy: "KEEP_LAST" },
      });
      expect(resolved.isReady).toBe(true);
      expect(resolved.readyCount).toBe(663);

      // Cumple sobradamente el KPI del PRD (< 30 segundos)
      expect(elapsedMs).toBeLessThan(10_000);
    },
  );
});
