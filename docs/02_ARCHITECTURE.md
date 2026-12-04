# 02 — Arquitectura Técnica y Entornos: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Arquetipo elegido:** Golden Path A — Web/PWA Serverless (variante sin tarjeta: Firebase Spark + Cloudinary Free, documentado en [`ADR-001`](./adr/ADR-001-seleccion-stack.md))
* **Última actualización:** 2026-12-02

---

## 1. Resumen del Stack Tecnológico

| Capa | Tecnología Elegida | Versión / Estándar | Justificación Breve |
| :--- | :--- | :--- | :--- |
| **Frontend / PWA** | Next.js (App Router, `output: 'export'`) + React + Tailwind CSS | Next.js 16 / React 19 / TypeScript `strict: true` | Exportación estática ultrarrápida, PWA instalable, reutiliza expertise del equipo (`KataloG-v2`). |
| **Validación y Documentos** | `zod` + `exceljs` + `jspdf` + `jspdf-autotable` + `qrcode` + Canvas API | Versiones estables verificadas en npm | Validación estricta, lectura/escritura `.xlsx` segura (sin `xlsx@0.18.5`), PDFs editoriales, QR y compresión `800×800` WebP en cliente. |
| **Base de Datos y Reglas** | Cloud Firestore (Firebase Spark) | Reglas v2 + Transacciones ACID (`runTransaction`) | \$0/mes sin tarjeta, uso comercial permitido, cero pausas por inactividad, segregación financiera por colecciones. |
| **Autenticación** | Firebase Authentication (Email/Password) | Hasta 50k MAU gratis | Gestión de sesiones seguras para `admin` y `branch_manager` sin servidor propio. |
| **Almacenamiento Multimedia** | Cloudinary Free detrás de interfaz `MediaStorageAdapter` | WebP `800×800` transparente (`~50–90 KB`) | \$0/mes sin tarjeta con CDN global; evita almacenar Base64 en Firestore y permite migrar a Firebase Storage (Blaze) sin tocar la UI. |
| **Testing** | `Vitest` + `@firebase/rules-unit-testing` + Firebase Emulator Suite | Unit + Reglas BD + E2E Visual | Verifica cálculos `g/kg`, importador Excel, sanitización y denegación real en Firestore Rules. |
| **Hosting / CI-CD** | Firebase Hosting (Spark) + GitHub Actions | Preview Channels en PR + Prod aislado | Uso comercial legítimo a \$0/mes (a diferencia de Vercel Hobby), despliegue automatizado. |

> **Decisiones Arquitectónicas (ADRs):** Consultar [`docs/adr/ADR-001-seleccion-stack.md`](./adr/ADR-001-seleccion-stack.md) para la matriz ponderada completa y mitigaciones.

---

## 2. Diagrama de Arquitectura

```mermaid
flowchart LR
    PUB["Cliente Final (Móvil / QR)"] --> HOST["Firebase Hosting (Next.js Static PWA)"]
    ADM["Admin Central (PC / Móvil)"] --> HOST
    PDV["Encargado PDV (Móvil / PC)"] --> HOST

    HOST --> AUTH["Firebase Auth (Email/Password)"]
    HOST --> RULES{"Firestore Security Rules"}

    RULES --> CP[("catalog_public + settings_public")]
    RULES --> INV[("inventory_items + branches + branch_shipments")]
    RULES --> FIN[("inventory_costs + invoices [Solo Admin]")]

    ADM --> IMG["Canvas API (PNG a WebP 800x800)"]
    IMG --> CLD["Cloudinary Free CDN (MediaStorageAdapter)"]
    CLD --> PUB
```

---

## 3. Modelo de Datos (Cloud Firestore — Colecciones Segregadas)

Para garantizar **cero exposición financiera a nivel de base de datos** (reglas de documento en Firestore), los campos monetarios internos viven en colecciones físicamente separadas de los datos operativos y del catálogo público.

* **Convención de unidades:**
  * `Esencia` (`unitType: 'GRAM'`): el stock y movimientos se almacenan como números en **gramos (`g`)**; el precio interno en `inventory_costs` se almacena como `precio1UsdPerKg` (ej. `34.50`).
  * `Envase/Insumo`, `Perfume Original` y `Réplica` (`unitType: 'UNIT'`): el stock y movimientos se almacenan en **unidades enteras (`Und`)**; el precio interno es `precio1UsdPerUnit`.

| Colección | ID de Documento | Campos Clave | Relaciones / Índices | Sensibilidad |
| :--- | :--- | :--- | :--- | :--- |
| `settings_public` | `brand` | `companyName`, `whatsappNumber`, `showPublicPricesGlobal`, `catalogBaseUrl`, `updatedAt` | Singleton | Pública |
| `catalog_public` | `{itemId}` | `ref`, `displayName`, `brand`, `category` (`ORIGINAL`\|`REPLICA`\|`ENVASE`\|`ESENCIA`), `gender` (`DAMA`\|`CABALLERO`\|`UNISEX`\|`null`), `capacityMl`, `olfactoryFamily` (`AMADERADA`\|`ORIENTAL_AMBAR`\|`FLORAL`\|`CITRICA`\|`FRESCA_ACUATICA`\|`GOURMAND_DULCE`\|`FRUTAL`\|`ESPECIADA`\|`AROMATICA_FOUGERE`\|`CHIPRE`\|`null`), `aromaDescription`, `topNotes`, `heartNotes`, `baseNotes`, `intensity` (`SUAVE`\|`MODERADA`\|`INTENSA`\|`null`), `occasion` (`DIA`\|`NOCHE`\|`VERSATIL`\|`null`), `imageUrl`, `publicPriceUsd`, `showPublicPrice`, `isPublished`, `sortOrder`, `updatedAt` | Índice compuesto: `(isPublished, category, sortOrder)` (filtrado por `olfactoryFamily` y texto en cliente) | Pública (sin `PRECIO 1` ni stock) |
| `users` | `{uid}` | `email`, `displayName`, `role` (`admin`\|`branch_manager`), `branchId` (`string`\|`null`), `active`, `createdAt` | `branchId` referencia `branches/{branchId}` | Privada (PII) |
| `branches` | `{branchId}` | `name`, `code`, `address`, `phone`, `active`, `createdAt` | Índice en `(active, name)` | Operativa Interna |
| `inventory_items` | `{itemId}` | `ref` (normalizado `trim`), `nombreIber`, `nombreReal`, `category`, `subCategory` (`BOTELLAS`\|`SPLASH`\|`ESTUCHE`\|...), `unitType` (`GRAM`\|`UNIT`), `stockBodega`, `minStockBodega`, `gender`, `capacityMl`, `olfactoryFamily`, `aromaDescription`, `topNotes`, `heartNotes`, `baseNotes`, `intensity`, `occasion`, `imageUrl`, `isPublished`, `active`, `updatedAt` | Índice único lógico por `ref` (docId determinista o campo `refNormalized` + índice) | Operativa Interna (**sin precios**) |
| `inventory_costs` | `{itemId}` | `ref`, `precio1Usd` (`$/kg` o `$/Und`), `unitType`, `currency: 'USD'`, `updatedAt`, `updatedByUid` | 1:1 con `inventory_items/{itemId}` | **Financiera (Solo Admin)** |
| `bodega_movements` | `{movId}` | `itemId`, `ref`, `type` (`ENTRY`\|`DISPATCH`\|`ANULACION_IN`\|`RETURN_IN`\|`ADJUST`), `deltaQty`, `unitType`, `invoiceId`, `reason`, `createdByUid`, `createdAt` | Índice compuesto: `(itemId, createdAt desc)` | Operativa (Solo Admin) |
| `invoices` | `{invoiceId}` | `consecutivo` (`FAC-0001`), `branchId`, `branchName`, `status` (`BORRADOR`\|`EMITIDA`\|`ANULADA`), `items[{itemId, ref, name, category, qty, inputUnit, unitType, unitPriceUsd, lineTotalUsd}]`, `totalUsd`, `notes`, `cancelReason`, `createdByUid`, `createdAt`, `sentAt`, `cancelledAt` | Índices: `(branchId, createdAt desc)`, `(status, createdAt desc)` | **Financiera (Solo Admin)** |
| `branch_shipments` | `{invoiceId}` | `consecutivo`, `branchId`, `branchName`, `status` (`ENVIADA`\|`RECIBIDA`\|`ANULADA`), `items[{itemId, ref, name, category, qty, inputUnit, unitType}]`, `sentAt`, `receivedAt`, `receivedByUid`, `receivedNotes`, `cancelledAt` | 1:1 con `invoices/{invoiceId}` (creado al emitir). Índice: `(branchId, status, sentAt desc)` | Operativa por Sucursal (**cero dinero**) |
| `branch_returns` | `{returnId}` | `branchId`, `branchName`, `status` (`ENVIADA`\|`RECIBIDA`\|`ANULADA`), `items[{itemId, ref, name, category, qty, inputUnit, unitType}]`, `reason`, `createdByUid`, `createdAt`, `receivedAt`, `receivedByUid`, `receivedNotes`, `cancelledAt`, `cancelledByUid`, `cancelReason` | Índice: `(branchId, createdAt desc)` | Operativa por Sucursal (**cero dinero**) |
| `branches/{branchId}/stock` | `{itemId}` | `itemId`, `ref`, `name`, `category`, `unitType`, `quantity`, `minStock`, `updatedAt` | Subcolección aislada por `branchId` | Operativa por Sucursal |
| `branches/{branchId}/movements` | `{movId}` | `itemId`, `ref`, `type` (`RECEIPT`\|`OUTFLOW`\|`COUNT_ADJUST`\|`RETURN_OUT`\|`RETURN_CANCEL_IN`\|`ANULACION_OUT`), `deltaQty`, `unitType`, `invoiceId`, `reason`, `createdByUid`, `createdAt` | Índice: `(createdAt desc)` | Operativa por Sucursal |
| `counters` | `invoices` | `lastSequence` (entero monotónico) | Singleton atómico | Privada (Solo Admin) |

> **Sincronización sin Cloud Functions (Patrón Dual `invoices` + `branch_shipments`):**
> * El `branch_manager` **nunca** lee ni escribe `invoices/{invoiceId}`. Al confirmar recepción, actualiza atómicamente `branch_shipments/{invoiceId}` (`ENVIADA → RECIBIDA`) y suma a `branches/{branchId}/stock/{itemId}`.
> * El panel `admin` combina `invoices/{invoiceId}` con `branch_shipments/{invoiceId}` (mismo ID) para mostrar el estado efectivo unificado (`Borrador`, `Enviada`, `Recibida` o `Anulada`) y las observaciones de recepción del encargado.

---

## 4. Contratos de Operaciones Críticas (Servicios de Dominio)

Todas las escrituras pasan por servicios TypeScript en `src/services/` validados previamente con `Zod`:

| Operación / Servicio | Roles Permitidos | Validación de Entrada (`Zod`) | Efecto Atómico / Comportamiento |
| :--- | :--- | :--- | :--- |
| `createBranchManagerUser` | `admin` | `email`, `password` (`>= 8`), `displayName`, `branchId` | Usa una **instancia secundaria temporal** de Firebase Auth en memoria (`initializeApp(cfg, 'user-creator')`) para crear la cuenta sin cerrar la sesión del Admin, escribe `users/{uid}` y destruye la instancia secundaria. |
| `previewExcelImport` + `commitExcelImport` | `admin` | Archivo `.xlsx` (`<= 10 MB`), esquema `Inventario.xlsx` o extendido | Parsea con `exceljs`, hace `trim()` a `REF`, detecta duplicados y filas inválidas en memoria; al confirmar escribe por lotes (`writeBatch` <= 450 ops) en `inventory_items`, `inventory_costs` y opcionalmente `catalog_public`. |
| `recordBodegaEntry` | `admin` | `itemId`, `qty > 0`, `inputUnit` (`g`\|`kg`\|`Und`), `reason` | `runTransaction`: suma a `inventory_items.stockBodega` y registra `bodega_movements`. |
| `saveDraftInvoice` | `admin` | `branchId`, `items[]` (`qty > 0`, `unitPriceUsd >= 0`), `notes` | Crea/actualiza `invoices/{id}` en estado `BORRADOR`. No toca stock ni `branch_shipments`. |
| `emitInvoice` (`Borrador → Enviada`) | `admin` | `invoiceId` (debe estar en `BORRADOR` y tener `>= 1` ítem) | `runTransaction`: incrementa `counters/invoices` (`FAC-XXXX`), verifica `stockBodega >= qty` para cada línea, descuenta `inventory_items.stockBodega`, registra `bodega_movements`, actualiza `invoices/{id}` a `EMITIDA` y crea `branch_shipments/{id}` (sin precios) en estado `ENVIADA`. |
| `confirmShipmentReceipt` (`Enviada → Recibida`) | `branch_manager` (de su `branchId`) o `admin` | `invoiceId`, `receivedNotes` (opcional) | `runTransaction`: valida `branch_shipments/{id}.status == 'ENVIADA'`, cambia a `RECIBIDA`, suma cada ítem a `branches/{branchId}/stock/{itemId}` y escribe `branches/{branchId}/movements`. |
| `cancelInvoice` (`Enviada/Recibida → Anulada`) | `admin` | `invoiceId`, `cancelReason` (obligatorio, `>= 5` chars) | `runTransaction`: si estaba `RECIBIDA`, verifica stock suficiente en el PDV y lo descuenta; devuelve cantidades a `inventory_items.stockBodega`, registra movimientos de reversión y marca tanto `invoices/{id}` como `branch_shipments/{id}` como `ANULADA`. |
| `recordBranchOutflowOrCount` | `branch_manager` (su `branchId`) o `admin` | `branchId`, `itemId`, `mode` (`OUTFLOW`\|`COUNT_ADJUST`), `qty >= 0`, `reason` | `runTransaction`: valida stock resultante `>= 0`, actualiza `branches/{branchId}/stock/{itemId}` y registra movimiento. |
| `updateBranchMinStock` | `branch_manager` (su `branchId`) o `admin` | `branchId`, `itemId`, `minStock >= 0` (finito), `inputUnit` (`g`\|`kg`\|`Und`), `unitType` | `runTransaction`: verifica existencia del stock en la sucursal y coincidencia de `unitType`, convierte `g`/`kg` a gramos enteros (o `Und` enteros) y actualiza únicamente `branches/{branchId}/stock/{itemId}.minStock` + `updatedAt` sin modificar `quantity` ni exponer campos financieros. |
| `createBranchReturn` (`PDV → Bodega`, `ENVIADA`) | `branch_manager` (su `branchId`) o `admin` | `branchId`, `items[]` (`>= 1`, `qty > 0`, sin duplicados), `reason` (`>= 3`) | `runTransaction`: verifica sucursal activa y stock disponible en `branches/{branchId}/stock`, descuenta atómicamente del PDV, escribe bitácora `RETURN_OUT` y crea `branch_returns/{id}` en estado `ENVIADA` (cero dinero). |
| `confirmBranchReturnReceipt` (`ENVIADA → RECIBIDA`) | `admin` | `returnId`, `receivedNotes` (opcional) | `runTransaction`: valida `status == 'ENVIADA'`, suma atómicamente las cantidades a `inventory_items.stockBodega`, escribe bitácora `RETURN_IN` en `bodega_movements` y marca `branch_returns/{id}` como `RECIBIDA`. |
| `cancelBranchReturn` (`ENVIADA → ANULADA`) | `branch_manager` (su `branchId`) o `admin` | `returnId`, `cancelReason` (`>= 5`) | `runTransaction`: valida `status == 'ENVIADA'`, revierte cantidades a `branches/{branchId}/stock`, escribe bitácora `RETURN_CANCEL_IN` y marca `branch_returns/{id}` como `ANULADA` (inmutable). |
| `recordDirectBranchReturn` (`PDV → Bodega`, 1 paso) | `admin` | `branchId`, `items[]` (`>= 1`, `qty > 0`, sin duplicados), `reason` (`>= 3`), `receivedNotes` (opcional) | `runTransaction`: descuenta atómicamente de `branches/{branchId}/stock` (`RETURN_OUT`), suma a `inventory_items.stockBodega` (`RETURN_IN`) y crea `branch_returns/{id}` en estado `RECIBIDA`. |
| `uploadCatalogImage` (`MediaStorageAdapter`) | `admin` | Archivo PNG/WebP (`<= 10 MB` entrada) | Canvas redimensiona/comprime a `<= 800×800` `image/webp` con canal alfa (`<= 1 MB`) → sube a Cloudinary (preset restringido) → devuelve URL verificada `https://res.cloudinary.com/...`. |
| `exportInvoicePdf` / `exportInvoiceExcel` | `admin` (completo) / `branch_manager` (sin precios) | `invoice` / `shipment` | Genera PDF (`jsPDF`) o `.xlsx` (`exceljs`) en cliente aplicando sanitización anti-fórmulas en toda celda de texto. |
| `exportFinancialSummaryExcel` | `admin` | `report` (`FinancialDispatchReport`) + filtros activos (`fromDate`, `toDate`, `branchId`, `statusScope`) | Genera `.xlsx` multi-hoja (`exceljs`) con resumen consolidado por PDV, línea comercial, productos despachados y facturas del período aplicando `sanitizeSpreadsheetCell` en todas las celdas de texto (`RN-09`). |
| `exportCatalogPdf` / `downloadCatalogQr` | `public` (PDF) / `admin` (PDF + QR) | `selectedCategories[]`, `catalogUrl` | Descarga imágenes WebP con caché, compone PDF editorial `< 5 MB` con portada Montemar; genera PNG QR alta resolución (`qrcode`). |

---

## 5. Estrategia de 3 Entornos (Aislamiento Total)

| Entorno | Proyecto / URL / Destino | Base de Datos y Media | Variables de Entorno | Despliegue |
| :--- | :--- | :--- | :--- | :--- |
| **Local (Dev)** | `http://localhost:3000` | `Firebase Emulator Suite` (Auth `:9099`, Firestore `:8080`) + carpeta Cloudinary `montemar/dev/` | `.env.local` (ignorado en Git) | Manual local |
| **Staging / Preview** | `montemar-staging.web.app` + Preview Channels en PR | Proyecto Firebase Spark `montemar-staging` + carpeta Cloudinary `montemar/staging/` | GitHub Secrets (`STAGING_*`) | Automático vía GitHub Actions en PR / rama `staging` |
| **Producción** | `montemar-prod.web.app` (o dominio propio de Montemar Parfums) | Proyecto Firebase Spark aislado `montemar-prod` + carpeta Cloudinary `montemar/prod/` | GitHub Secrets (`PROD_*`) | Desde `main` con CI verde + aprobación humana explícita |

> **Portabilidad de Producción:** Staging puede operar bajo la cuenta Firebase/GitHub del desarrollador. Producción vivirá en un proyecto Firebase dedicado exclusivamente a Montemar Parfums (transferible a la cuenta Google del cliente sin modificar código).

---

## 6. Estimación de Costos Operativos para el Cliente

* **Nivel inicial y operación PYME (2–15 PDV, ~1,500 ítems, ~400 fotos WebP):** **\$0.00 USD/mes reales** (sin tarjeta de crédito requerida).
  * **Firebase Spark:** Hosting (10 GB / 360 MB transferencia diaria), Auth (50k MAU), Firestore (1 GiB / 50k lecturas diarias / 20k escrituras diarias).
  * **Cloudinary Free:** 25 créditos mensuales (~25 GB almacenamiento o transferencia combinada; 400 fotos `800×800` WebP ocupan **~26 MB** = <0.2% de cuota).
  * **Dominio personalizado (opcional):** ~**\$12 USD/año** (`montemarparfums.com` o similar) conectado gratis a Firebase Hosting con SSL automático.
* **Estrategia de backups:** Exportación JSON/Excel descargable desde el panel Admin con recordatorio mensual en el Runbook (`docs/06_RUNBOOK_HANDOFF.md`).
* **Ruta de escalamiento sin reescritura:** Si el tráfico público supera las cuotas gratuitas de Spark en el futuro, activar Blaze (manteniendo alerta de presupuesto al 50%, 80% y 100% de \$15 USD/mes) o cambiar el adaptador `MediaStorageAdapter` a Firebase Cloud Storage / Cloudflare R2 sin tocar pantallas ni lógica de negocio.
