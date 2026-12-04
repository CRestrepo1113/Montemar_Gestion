# 05 — Backlog de Tareas Atómicas, Plan de QA y UAT: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Objetivo:** Ejecutar el desarrollo en tareas atómicas de **15 a 45 minutos**, verificables de forma independiente en local y CI, respetando estrictamente el alcance MoSCoW de `docs/01_PRD.md`.

---

## 1. Backlog de Ejecución por Hitos

> **Convención:** `[ ]` Pendiente · `[/]` En progreso · `[x]` Completada y verificada en local/CI

### Hito 0 — Setup, Emulador y CI/CD (Fase 3)
* [x] `T0.1` Inicializar aplicación Next.js (`output: 'export'`, TypeScript `strict: true`, Tailwind CSS), instalar dependencias verificadas (`firebase`, `zod`, `exceljs`, `jspdf`, `jspdf-autotable`, `qrcode`, `lucide-react`, `vitest`, `@firebase/rules-unit-testing`) y configurar linter/tests.
* [x] `T0.2` Configurar `firebase.json` (Hosting, cabeceras de seguridad y Firebase Emulator Suite), `firestore.indexes.json`, `.env.example` (Firebase + Cloudinary) y validación *fail-closed* de variables requeridas.
* [x] `T0.3` Configurar `.github/workflows/ci-web.yml` (typecheck, lint, Vitest, build estático, Gitleaks y `npm audit`) y validar primer PR en verde.

### Hito 1 — Seguridad BD, Autenticación y Sucursales
* [x] `T1.1` Implementar `firestore.rules` con segregación física de colecciones financieras (`inventory_costs`, `invoices`), aislamiento de sucursales (`branch_shipments`, `branches/{id}/stock`), reglas anti-escalamiento y lista blanca de URLs de Cloudinary.
* [x] `T1.2` Escribir y ejecutar pruebas automatizadas `@firebase/rules-unit-testing` contra Emulador cubriendo denegación financiera para PDV/público y anti-escalamiento (`QA-01`).
* [x] `T1.3` Implementar `AuthContext`, pantalla de acceso sobria, guardia de rutas por rol (`admin` / `branch_manager`) y purga completa de cachés locales al cerrar sesión.
* [x] `T1.4` Implementar gestión de Puntos de Venta (`branches`) y creación de usuarios `branch_manager` mediante instancia secundaria aislada de Firebase Auth.

### Hito 2 — Inventario Maestro de Bodega e Importador `Inventario.xlsx`
* [x] `T2.1` Implementar esquemas `Zod`, helpers puros de conversión `g / kg`, redondeo determinista USD (2 decimales) y normalización de `REF` + pruebas unitarias (`QA-02`).
* [x] `T2.2` Implementar importador `exceljs` compatible directo con `Inventario.xlsx` (4 columnas) y plantilla extendida (género, capacidad `ml`, familia olfativa, descripción de aroma y notas olfativas), con vista previa de validación y detección/resolución de `REF` duplicados (`LZ-579`, `LZ-303`, `LZ-565`) + pruebas unitarias (`QA-03`).
* [x] `T2.3` Construir módulo Admin de Inventario Bodega (4 líneas, buscador/filtros, alta/edición individual, entradas de stock a Bodega y modal de carga masiva con vista previa).

### Hito 3 — Facturas Internas (Despachos), Recepción en PDV y Exportaciones
* [x] `T3.1` Implementar servicios transaccionales ACID (`saveDraftInvoice`, `emitInvoice` con consecutivo `FAC-XXXX`, `confirmShipmentReceipt`, `cancelInvoice` con reversión y `recordBranchOutflowOrCount`) + pruebas unitarias/emulador (`QA-04`, `QA-05`).
* [x] `T3.2` Construir generador ágil de Factura Interna para Admin (selector PDV, buscador de ítems, entrada flexible `g / kg` o `Und`, cálculo en vivo de subtotales/total USD) e historial con estado efectivo unificado.
* [x] `T3.3` Construir panel del `branch_manager` (inventario propio, envíos pendientes con botón **Confirmar recepción** + observaciones, y registro rápido de salidas/conteo físico — cero campos monetarios).
* [x] `T3.4` Implementar descarga de Factura Interna en **PDF elegante** (`jsPDF` con logo Montemar y firmas) y **Excel (`.xlsx`) sanitizado** (`exceljs` + `sanitizeSpreadsheetCell`) para Admin, más comprobante **sin precios** para PDV + pruebas anti-Formula Injection (`QA-06`).
* [x] `T3.5` Construir vista Admin de control y resumen de cantidades y valores USD enviados por Punto de Venta y rango de fechas.

### Hito 4 — Catálogo Digital Público, Imágenes `800×800`, PDF y Código QR
* [x] `T4.1` Implementar `MediaStorageAdapter` (Cloudinary Free con preset restringido) y compresor en navegador PNG → WebP `800×800` con canal alfa preservado + pruebas de validación de formato/dimensiones (`QA-07`).
* [x] `T4.2` Construir gestión del Catálogo en panel Admin (publicar/ocultar ítems, perfil olfativo —familia olfativa, descripción del aroma, notas de salida/corazón/fondo, intensidad y ocasión—, subida de fotos optimizadas, `Precio Público` independiente y oculto por defecto, configuración WhatsApp y **generador/descarga de Código QR** en alta resolución).
* [x] `T4.3` Construir Catálogo Digital Público sin login ni accesos a Admin siguiendo `docs/03_DESIGN_SYSTEM.md` (4 secciones: `Perfumes Originales`, `Réplicas`, `Envases` por `ml`, `Esencias` por género; búsqueda instantánea, filtro por familia olfativa, ficha editorial de fragancia estilo `Ref_1.webp` con descripción y notas olfativas y botón discreto de WhatsApp; sin carrito).
* [x] `T4.4` Construir modal y generador de **Catálogo PDF descargable** elegante filtrable por sección (incluyendo familia olfativa/notas cuando existan) con control de progreso y peso `< 5 MB` (`QA-08`).

### Hito 5 — Alcance SHOULD y Cierre Pre-Staging (Gate 5)
* [x] `T5.1` *(SHOULD — `S1`)* Indicadores visuales limpios de stock bajo en Bodega y PDV.
* [x] `T5.2` *(SHOULD — `S2`)* Flujo trazable de devolución de mercancía (`PDV → Bodega`).
* [x] `T5.3` *(SHOULD — `S3`)* Exportación a Excel sanitizada del resumen financiero por sucursal y período.
* [/] `T5.4` Ejecutar auditoría completa de `docs/04_SECURITY_PROTOCOL.md` (Gate 5), pruebas E2E visuales en escritorio y móvil (`QA-09`) y despliegue a Staging (`montemar-staging`) para UAT. *(Auditoría Gate 5 y `QA-09` completadas en verde; pendiente crear/asociar proyecto aislado `montemar-staging` para ejecutar el despliegue a Staging).*

---

## 2. Plan de Pruebas Obligatorias (Lógica Crítica y Seguridad)

| ID | Módulo / Regla | Escenario de Prueba (Entrada → Proceso) | Resultado Esperado | Tipo | Estado |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `QA-01` | Seguridad RBAC (`RN-01`) | `branch_manager` y `public` intentan leer `inventory_costs`, `invoices`, otra sucursal o auto-editar su `role` | `PERMISSION_DENIED` en Firestore Emulator; cero datos financieros expuestos | Reglas BD | `[x]` |
| `QA-02` | Conversión Esencias (`RN-02`) | Esencia a `\$34.50/kg` despachada en `250 g` (`0.25 kg`) y `333 g` | Subtotales deterministas `\$8.63` y `\$11.49`; stock almacenado exactamente en gramos enteros | Unit (Vitest) | `[x]` |
| `QA-03` | Importador `Inventario.xlsx` (`RN-07`) | Subida del Excel real (666 filas) con espacios finales y 3 `REF` duplicados (`LZ-579`, `LZ-303`, `LZ-565`) | Clasifica 313 esencias y 353 envases/insumos, recorta espacios, alerta los 3 duplicados y rechaza precios inválidos | Unit (Vitest) | `[x]` |
| `QA-04` | Integridad de Despacho (`RN-03`, `RN-04`) | Emisión de factura (`Borrador → Enviada`) con stock suficiente y con stock insuficiente en Bodega | Con stock: consecutivo `FAC-XXXX` único, descuenta Bodega y crea `branch_shipments` sin precios. Sin stock: aborta sin alterar BD | Emulador / Unit | `[x]` |
| `QA-05` | Recepción y Anulación (`RN-05`) | PDV confirma `Enviada → Recibida` (e intenta doble confirmación); Admin anula `Enviada` y `Recibida` | Recepción suma una sola vez; doble confirmación rechazada; anulación revierte stock y deja consecutivo inmutable | Emulador / Unit | `[x]` |
| `QA-06` | Sanitización Excel (`RN-09`) | Nombre de producto o nota inicia con `=CMD\|'calc'`, `+1+1`, `-2`, `@SUM(A1)` | `sanitizeSpreadsheetCell` antepone `'` en todas las celdas de texto del `.xlsx` generado | Unit (Vitest) | `[x]` |
| `QA-07` | Optimización Media (`RN-08`) | Carga de PNG sin fondo de `2400×2400` y archivo no imagen (`.exe`/`.svg`) | PNG se convierte a WebP `<= 800×800` preservando transparencia; archivos no permitidos se rechazan | Unit / Integración | `[x]` |
| `QA-08` | Catálogo PDF y QR (`M7`, `M8`) | Exportación PDF de una sola sección vs. catálogo completo + generación de QR | PDF respeta filtro, mantiene diseño editorial y pesa `< 5 MB`; QR resuelve a URL pública del catálogo | Integración | `[x]` |
| `QA-09` | Flujo E2E Visual (`RN-10`) | Recorrido completo en escritorio (`1440px`) y móvil (`390px`) en Admin, PDV y Catálogo Público | Sin errores de consola ni red, cero subtextos innecesarios, fidelidad total a `03_DESIGN_SYSTEM.md` | E2E Visual | `[x]` |

---

## 3. Checklist de Pruebas de Aceptación del Cliente (UAT en Staging — Fase 6)

* **URL Staging:** `<!-- https://montemar-staging.web.app -->`
* **Fecha de envío al cliente:** `<!-- YYYY-MM-DD -->`

| # | Flujo a Validar por Montemar Parfums | Resultado | Observaciones (Bug vs. Mejora v1.1) |
| :-: | :--- | :---: | :--- |
| 1 | Inicio de sesión Admin vs. Encargado de PDV (confirmando que PDV no ve precios ni otras tiendas) | `[ ]` | |
| 2 | Importación real de `Inventario.xlsx` y alta individual de Originales/Réplicas | `[ ]` | |
| 3 | Emisión de Factura Interna con esencias (`g/kg`) y envases, descarga PDF/Excel y confirmación de recepción en PDV | `[ ]` | |
| 4 | Consulta de totales de mercancía y valores USD acumulados por Punto de Venta | `[ ]` | |
| 5 | Catálogo Digital público en celular (4 secciones, búsqueda, WhatsApp, sin carrito) | `[ ]` | |
| 6 | Descarga de Catálogo PDF por sección (estética y peso liviano) y escaneo del Código QR | `[ ]` | |

* **Aprobación UAT del cliente:** _____________________ · **Fecha:** _____________________
