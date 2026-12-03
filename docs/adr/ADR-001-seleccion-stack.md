# ADR-001: Selección de Stack, Almacenamiento y Despliegue (Golden Path A — Spark + Cloudinary)

* **Estado:** Aprobado
* **Fecha:** 2026-12-02
* **Decisores:** Equipo de Ingeniería (Aprobador humano) + Antigravity (Asesoría técnica `sdlc-tech-advisor`)
* **¿Aplica Excepción al Golden Path?:** No *(Golden Path A estándar — variante sin tarjeta de crédito utilizando Firebase Spark + Cloudinary Free para imágenes WebP `800×800`)*

---

## 1. Contexto y Problema

**Montemar Parfums** necesita una plataforma web/PWA unificada para:
1. Gestionar inventario de Bodega y Puntos de Venta (2–15 sucursales, ~666–1,500 ítems) con carga individual y masiva compatible con `Inventario.xlsx`.
2. Emitir facturas internas (despachos Bodega → PDV) en USD con trazabilidad `Borrador → Enviada → Recibida / Anulada`, descarga elegante en PDF/Excel y **aislamiento financiero estricto** (el Encargado de PDV nunca puede acceder a costos ni montos).
3. Publicar un **catálogo digital compartible** sin carrito, con ~150–400 fotos sin fondo optimizadas a `800×800` WebP, descarga de catálogo PDF por sección y código QR descargable.

**Restricciones determinantes:**
* Presupuesto operativo mensual objetivo: **\$0–\$15 USD/mes** (priorizando iniciar completamente gratis **sin vincular tarjeta de crédito**).
* Uso comercial legítimo desde el primer día (descartando planes gratuitos con prohibición comercial como **Vercel Hobby**).
* Sin pausas automáticas por inactividad ni degradación por almacenar imágenes en Base64 dentro de documentos de base de datos.
* Despliegue inicial posible desde las cuentas actuales del desarrollador (Firebase + GitHub), con aislamiento total por proyecto para transferir Producción a Montemar Parfums sin reescribir código.

---

## 2. Opciones Evaluadas

* **Opción 1A — Golden Path A (Blaze 100% Firebase):** Next.js (Static Export) + Firebase Hosting + Auth + Firestore + Cloud Storage (requiere plan Blaze con tarjeta, \$0/mes reales en capa gratuita).
* **Opción 1B — Golden Path A Sin Tarjeta (Elegida):** Next.js (Static Export) + **Firebase Spark** (Hosting + Auth + Firestore, \$0 sin tarjeta) + **Cloudinary Free** (almacenamiento CDN sin tarjeta solo para imágenes WebP `800×800`) + GitHub Actions.
* **Opción 2 — Híbrida PostgreSQL Free:** Firebase Hosting + Supabase Free (PostgreSQL + Auth + Storage 1 GB). *Trade-off crítico:* pausa automática tras 7 días de inactividad, límite de 2 proyectos y salto a \$25/mes en Pro.
* **Opción 3 — Golden Path B Completo:** Next.js (Vercel Pro \$20/mes) + FastAPI/NestJS + PostgreSQL administrado (Render/Cloud Run). Costo fijo estimado \$35–\$60/mes.

### Matriz Ponderada de Decisión (Escala 1 = Muy bajo a 5 = Óptimo)

| Criterio | Peso | Opción 1B (Spark + Cloudinary) | Opción 1A (Firebase Blaze) | Opción 2 (Supabase Free) | Opción 3 (GP-B Postgres) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Adecuación funcional y técnica | 30% | 4.8 | 4.8 | 4.5 | 4.8 |
| Costo total mensual para el cliente | 20% | 5.0 | 4.8 | 4.0 | 2.0 |
| Seguridad e integridad de datos | 20% | 4.7 | 4.8 | 4.8 | 5.0 |
| Mantenibilidad a largo plazo | 15% | 4.7 | 4.8 | 4.0 | 4.2 |
| Facilidad de pruebas y CI/CD | 15% | 4.8 | 4.8 | 4.0 | 4.5 |
| **Puntaje Ponderado Total (máx. 5.0)** | **100%** | **4.81** | **4.80** | **4.31** | **4.15** |

---

## 3. Decisión Elegida

Elegimos la **Opción 1B — Golden Path A (Next.js Static Export + Firebase Spark + Cloudinary Free + GitHub Actions)** porque:
1. Garantiza **\$0.00/mes reales sin necesidad de tarjeta de crédito** y con **uso comercial 100% permitido** en Firebase Hosting, Auth, Firestore y Cloudinary Free (evitando el incumplimiento de términos de Vercel Hobby y las pausas de 7 días de Supabase Free).
2. Elimina el cuello de botella de memoria y ancho de banda de almacenar imágenes en Base64 dentro de Firestore: las fotos PNG sin fondo se comprimen en el navegador a `800×800` WebP (~50–90 KB) y se alojan en CDN externo (Cloudinary), guardando únicamente la URL en Firestore.
3. Permite **aislamiento financiero verificable en BD** mediante colecciones segregadas en `firestore.rules` y consistencia ACID en movimientos de stock y consecutivos mediante transacciones atómicas (`runTransaction`).
4. Aprovecha el ecosistema que el equipo ya domina (`Next.js`, `TypeScript`, `Tailwind`, `Firebase`, `GitHub Actions`) y encapsula el almacenamiento multimedia detrás de un adaptador (`MediaStorageAdapter`) para migrar a Firebase Cloud Storage en 1 solo paso si el cliente decide activar Blaze en el futuro.

---

## 4. Consecuencias y Mitigación de Riesgos

### Positivas
* **Costo cero al lanzar:** Hosting global CDN, Auth (hasta 50k MAU), Firestore (1 GiB, 50k lecturas/día, 20k escrituras/día) y Cloudinary Free (25 créditos/mes) sobran ampliamente para 2–15 puntos de venta.
* **Rendimiento superior:** El catálogo público carga solo metadatos livianos desde Firestore + imágenes WebP `800×800` servidas por CDN, manteniendo el peso del PDF descargable bajo (<5 MB frente a los 50 MB actuales).
* **Cadena de suministro más segura:** Uso exclusivo de `exceljs` tanto para importar `Inventario.xlsx` como para exportar facturas `.xlsx` con formato elegante, evitando la dependencia legacy `xlsx@0.18.5` (CVEs conocidos).
* **Portabilidad entre cuentas:** Staging corre en proyecto Firebase aislado del desarrollador y Producción en un proyecto dedicado `montemar-prod` transferible al cliente solo cambiando variables de entorno.

### Negativas / Trade-offs y Plan de Mitigación
* **Trade-off 1 (Seguridad por documento en Firestore):** Firestore no oculta campos individuales dentro de un mismo documento al otorgar permiso `read`.
  * **Mitigación:** Segregación física obligatoria de colecciones: `inventory_costs` e `invoices` son exclusivos de `admin`; los encargados de PDV solo leen `inventory_items` (sin precios) y la proyección `branch_shipments` (sin campos monetarios). Verificado con pruebas automatizadas `@firebase/rules-unit-testing`.
* **Trade-off 2 (Subida sin servidor a Cloudinary mediante Unsigned Upload Preset):** Al no existir backend propio en Spark, el navegador del Admin sube las imágenes WebP directamente a Cloudinary usando un *Upload Preset* sin secreto en frontend.
  * **Mitigación:** Restringir el preset en Cloudinary exclusivamente a la carpeta `montemar/catalog/`, formatos `webp`/`png`, peso máximo `1 MB`, `overwrite: false`, y validar en `firestore.rules` que únicamente `admin` pueda registrar URLs en `catalog_public` y que toda `imageUrl` pertenezca exactamente al prefijo `https://res.cloudinary.com/<cloud_name>/`. Mantener `MediaStorageAdapter` desacoplado para migración inmediata a Firebase Storage (Blaze) o uploads firmados si se requiere en Fase 2.
* **Trade-off 3 (Límites fijos del plan Spark):** Si algún día la operación supera las cuotas diarias de Spark, los servicios se detienen hasta el día siguiente en lugar de facturar excedentes.
  * **Mitigación:** Cacheo eficiente de catálogo público, consultas paginadas/indexadas y monitoreo mensual; el salto a Blaze es un cambio administrativo sin modificar código.
* **Trade-off 4 (Consultas analíticas complejas en NoSQL):** Firestore no ofrece `JOIN` ni agregaciones SQL complejas.
  * **Mitigación:** Modelo optimizado por consulta con índices compuestos definidos en `firestore.indexes.json` y campos resumen precalculados en cada factura (`totalUsd`, `totalItems`, `branchId`, `createdAt`) para reportes instantáneos por sucursal y fecha.
