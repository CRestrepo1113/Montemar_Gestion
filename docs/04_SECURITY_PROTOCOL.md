# 04 — Protocolo de Seguridad y Privacidad: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Estándar Base:** OWASP ASVS (Nivel 1 general / Nivel 2 para segregación financiera y autorización) + NIST SSDF (SP 800-218 / 218A)
* **Última actualización:** 2026-12-02

> **Principio Rector:** Toda regla de autorización y aislamiento financiero se aplica en **`firestore.rules`** a nivel de base de datos. Ocultar precios o botones en la interfaz gráfica **NO** es seguridad.

---

## 1. Matriz de Permisos y Protección de Datos (RBAC en `firestore.rules`)

| Colección Firestore | Público (Sin login) | `branch_manager` (Activo, `branchId = X`) | `admin` (Activo) | Reglas Críticas y Datos Sensibles |
| :--- | :---: | :---: | :---: | :--- |
| `settings_public` | Lectura | Lectura | CRUD | Configuración pública de marca/WhatsApp. Cero datos internos. |
| `catalog_public` | Lectura (solo `isPublished == true`) | Lectura | CRUD | **PROHIBIDO** almacenar `precio1Usd` o stock. `imageUrl` validada contra dominio Cloudinary autorizado. |
| `users/{uid}` | ❌ | Lectura solo de su propio doc (`uid == auth.uid`) | CRUD | **PROHIBIDO** crear o editar `role`, `branchId` o `active` por el propio usuario. |
| `branches/{branchId}` | ❌ | Lectura solo de su propia sucursal (`branchId == X`) | CRUD | Aislamiento entre puntos de venta. |
| `inventory_items` | ❌ | Lectura | CRUD | Datos maestros operativos (`REF`, nombre, categoría, unidad). **Sin precios**. |
| `inventory_costs` | ❌ | **❌ DENEGADO** | CRUD | **Financiera crítica (`PRECIO 1` USD).** Jamás accesible por PDV ni público. |
| `bodega_movements` | ❌ | **❌ DENEGADO** | Lectura + Creación | Bitácora inmutable de Bodega (sin borrado ni edición). |
| `invoices` | ❌ | **❌ DENEGADO** | CRUD controlado | **Financiera crítica (precios unitarios, subtotales y totales USD).** Facturas `ANULADA` inmutables. |
| `branch_shipments/{id}` | ❌ | Lectura solo si `branchId == X` · Update solo `ENVIADA → RECIBIDA` | CRUD controlado | **Sin campos monetarios.** En update de PDV, `items`, `branchId`, `consecutivo` y `sentAt` deben permanecer inalterados. |
| `branch_returns/{id}` | ❌ | Lectura + Creación (`ENVIADA`) + Cancelación (`ENVIADA → ANULADA`) solo si `branchId == X` | Lectura + Creación (`ENVIADA`/`RECIBIDA`) + Confirmación (`ENVIADA → RECIBIDA`) + Cancelación (`ENVIADA → ANULADA`) | **Sin campos monetarios ni borrado (`delete: false`).** Solo `admin` puede confirmar ingreso a Bodega (`RECIBIDA`). `items`, `branchId`, `reason` y `createdByUid` son inmutables. |
| `branches/{X}/stock` | ❌ | Lectura + Write solo en su `branchId == X` (validando `quantity >= 0`) | CRUD | Aislamiento total por sucursal; prohíbe cantidades negativas o `NaN`. |
| `branches/{X}/movements` | ❌ | Lectura + Creación solo en su `branchId == X` | Lectura + Creación | Bitácora de auditoría append-only (no se permite borrar ni editar movimientos). |
| `counters/invoices` | ❌ | **❌ DENEGADO** | Lectura + Update (`+1` monotónico) | Impide decrementar o reiniciar consecutivos `FAC-XXXX`. |

---

## 2. Reglas Anti-Escalamiento de Privilegios

1. **Sin auto-registro privilegiado:** No existe pantalla de registro público. Todas las cuentas `branch_manager` son creadas exclusivamente por un `admin` autenticado. Si una cuenta de Auth existe sin documento activo en `users/{uid}` (`active == true`), las reglas deniegan el 100% del acceso interno.
2. **Inmutabilidad de rol y sucursal:** Ningún usuario (incluido un `branch_manager`) puede ejecutar `create`, `update` o `delete` sobre su propio documento en `users/{uid}`. La gestión de `role`, `branchId` y `active` corresponde exclusivamente a `admin`, y un `admin` no puede desactivarse ni eliminarse a sí mismo accidentalmente si es el último administrador activo.
3. **Integridad de confirmación en `branch_shipments`:** Las reglas de Firestore verifican explícitamente que al confirmar recepción un `branch_manager`:
   * `resource.data.branchId == userBranchId()`
   * `resource.data.status == 'ENVIADA'` y `request.resource.data.status == 'RECIBIDA'`
   * Los campos `consecutivo`, `branchId`, `items`, `sentAt` son estrictamente idénticos (`diff().affectedKeys().hasOnly(['status', 'receivedAt', 'receivedByUid', 'receivedNotes'])`).
4. **Higiene de caché local:** Al cerrar sesión, expirar el token o detectar `active == false`, la aplicación purga inmediatamente memoria en React, `localStorage`, `sessionStorage` e `IndexedDB` para impedir que queden rastros de costos o inventarios en equipos compartidos.

---

## 3. Seguridad de Almacenamiento Multimedia (Cloudinary Free)

Dado que el despliegue inicial utiliza **Cloudinary Free** sin servidor backend (`Unsigned Upload Preset`), se aplican 4 capas de defensa obligatorias:

1. **Cero secretos en frontend:** Jamás incluir `CLOUDINARY_API_SECRET` en código ni en `.env`. El cliente usa únicamente `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` y `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET`.
2. **Endurecimiento del Upload Preset en consola de Cloudinary:**
   * Carpeta destino fija y separada por entorno (`montemar/staging/` y `montemar/prod/`).
   * Formatos permitidos restringidos únicamente a `webp` y `png`.
   * Tamaño máximo de archivo: **`1 MB`** (las imágenes llegan ya comprimidas a `800×800` WebP de `~50–90 KB`).
   * `Overwrite`: **`false`** (impide sobrescribir fotos existentes de producción).
   * Nombres aleatorios únicos (no predecibles).
3. **Lista blanca de URLs en `firestore.rules`:** Al escribir `imageUrl` en `catalog_public` o `inventory_items`, las reglas verifican que `imageUrl == ''` o que cumpla el patrón exacto `^https://res\.cloudinary\.com/<cloud_name>/image/upload/.*`. Esto impide inyección de URLs arbitrarias, `javascript:` o trackers externos.
4. **Rotación y portabilidad:** El preset puede rotarse en segundos desde Cloudinary sin redeploy mayor; `MediaStorageAdapter` permite migrar a Firebase Cloud Storage o uploads firmados sin cambios en UI.

---

## 4. Secretos, Entornos y Cadena de Suministro

* **Cero secretos en Git:** `.env.local` y `.env*.local` ignorados en `.gitignore`. Solo `.env.example` (con placeholders vacíos) se versiona. Si falta una variable requerida de Firebase o Cloudinary, la app falla de forma segura y clara — **nunca** utiliza credenciales de respaldo ni proyectos de otros clientes.
* **Validación de dependencias (Anti-Slopsquatting):**
  * Se reemplaza `xlsx@0.18.5` (vulnerabilidades CVE conocidas de Prototype Pollution y ReDoS) por **`exceljs`** para toda lectura y escritura Excel.
  * Antes de instalar cualquier paquete nuevo, confirmar existencia oficial en npm, descargas reales y licencia compatible. Ejecutar `npm audit` en CI.
* **Escaneo de secretos:** Gitleaks habilitado en GitHub Actions (`.github/workflows/ci-web.yml`) y verificación pre-commit.

---

## 5. Validación de Entradas, Sanitización y Cabeceras HTTP

* **Validación con `Zod` en cada límite:**
  * Cantidades: números finitos `> 0` (para entradas/despachos) o `>= 0` (para conteos físicos); rechazar `NaN`, `Infinity` y negativos.
  * Montos USD: números finitos `>= 0`, redondeo determinista a 2 decimales (`Math.round(val * 100) / 100`).
  * Importación Excel: límite de archivo `10 MB`, máximo `5,000` filas, `trim()` en `REF`, rechazo de celdas malformadas.
* **Prevención XSS:** Cero uso de `dangerouslySetInnerHTML`. Los nombres de productos, observaciones y enlaces de WhatsApp se renderizan como texto escapado por React y parámetros codificados con `encodeURIComponent`.
* **Exportaciones Excel seguras (Anti-Formula Injection):** Toda celda textual exportada a `.xlsx` que comience por `=`, `+`, `-`, `@`, `\t` o `\r` se antepone automáticamente con `'` mediante helper centralizado y probado unitariamente (`sanitizeSpreadsheetCell`).
* **Cabeceras de seguridad en `firebase.json` (Hosting):**
  * `X-Content-Type-Options: nosniff`
  * `X-Frame-Options: DENY`
  * `Referrer-Policy: strict-origin-when-cross-origin`
  * `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  * `Content-Security-Policy` restringiendo `img-src` a `'self'`, `data:`, `blob:` y `https://res.cloudinary.com`, `connect-src` a Firebase + `https://api.cloudinary.com` + `https://res.cloudinary.com` (requerido para incrustar fotos WebP en el Catálogo PDF), `object-src 'none'` y `frame-ancestors 'none'`.

---

## 6. Checklist de Auditoría Pre-Staging (Gate 5)

*Última auditoría ejecutada: 2026-12-03 — Veredicto: **APROBADO (8/8) — Staging `montemar-staging` desplegado y verificado en vivo (`https://montemar-staging.web.app`)**.*

* [x] Ninguna regla abierta (`allow read, write: if true`) en `firestore.rules` (solo lectura pública en `settings_public`).
* [x] Suite `@firebase/rules-unit-testing` en verde (`3` suites / `31` pruebas en Emulador) demostrando `PERMISSION_DENIED` cuando `branch_manager` o `public` intentan leer `inventory_costs`, `invoices`, `bodega_movements`, `counters`, `branch_returns` u otra sucursal, o cuando intentan auto-promoverse a `admin`.
* [x] Verificado en código y en E2E visual (`QA-09`) que el panel PDV y el catálogo público contienen **cero** referencias a `precio1Usd`, `unitPriceUsd`, `totalUsd` o símbolos monetarios internos.
* [x] Sin credenciales hardcodeadas ni archivos `.env` secretos rastreados por Git (`git ls-files` contiene únicamente `.env.example`; `0` hallazgos de `dangerouslySetInnerHTML`/`eval`/`CLOUDINARY_API_SECRET`).
* [x] Preset de Cloudinary de Staging (`montemar_staging_unsigned` en nube `chqu7cai`) verificado en consola con carpeta `montemar/staging`, modo `Unsigned`, `Allowed formats: webp,png`, `Overwrite: false`, `Disallow public id: true`, `Unique filename: true` y validación cliente estricta `<= 1 MB` / `800×800` WebP. *(Replicar exactamente en `montemar_prod_unsigned` / `montemar/prod` antes de Fase 7).*
* [x] `npm audit --audit-level=high` sin vulnerabilidades Críticas ni Altas (`0` Críticas / `0` Altas; únicamente 2 moderadas transitivas en `uuid < 11.1.1` vía `exceljs`, no explotables en este uso); ausencia total de `xlsx@0.18.5`.
* [x] Pruebas unitarias confirman sanitización de fórmulas (`=CMD|...`, `+1+1`, `-2`, `@SUM`, `\t`, `\r`) en exportaciones `.xlsx` de Factura Interna, Comprobante PDV y Resumen Financiero (`QA-06`, `T5.3`).
* [x] Cabeceras de seguridad activas en `firebase.json` y verificadas por respuesta HTTP en vivo en `https://montemar-staging.web.app` (`/`, `/login`, `/admin` — `HTTP 200`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy` (con `https://res.cloudinary.com` en `img-src`/`connect-src` y `object-src 'none'`) y `Strict-Transport-Security`.
