# 06 — Runbook Operativo y Entrega al Cliente (Handoff): Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Arquitectura:** Golden Path A — Next.js Static PWA (`output: 'export'`) + Firebase Spark (Auth, Firestore, Hosting) + Cloudinary Free (`MediaStorageAdapter`)
* **Versión objetivo:** `v1.0.0`
* **Última actualización:** 2026-12-03

---

## 1. Inventario de Servicios y Entornos Aislados

| Entorno | Componente | Proveedor | Proyecto / Destino | Cuenta Propietaria |
| :--- | :--- | :--- | :--- | :--- |
| **Código** | Repositorio + CI/CD | GitHub | `https://github.com/CRestrepo1113/Montemar_Gestion` | Desarrollador / Transferible |
| **Staging (UAT)** | Hosting + Auth + Firestore | Firebase (Spark, \$0/mes) | `montemar-staging` (`https://montemar-staging.web.app`) *(Activo — desplegado 2026-12-03)* | Desarrollador (100% aislado) |
| **Staging (UAT)** | Multimedia CDN | Cloudinary Free | Nube `chqu7cai` · preset `montemar_staging_unsigned` → carpeta `montemar/staging` (`webp,png`, `overwrite: false`, `disallow_public_id: true`) | Desarrollador (aislado) |
| **Producción** | Hosting + Auth + Firestore | Firebase (Spark, \$0/mes) | `montemar-prod` (`https://montemar-prod.web.app` o dominio propio) | **Montemar Parfums** (aislado) |
| **Producción** | Multimedia CDN | Cloudinary Free | Carpeta fija `montemar/prod/` (Unsigned Upload Preset restringido) | **Montemar Parfums** (aislado) |

> **Reglas Innegociables:**
> * Nunca escribir contraseñas, API secrets ni tokens en este archivo ni en Git.
> * Jamás reutilizar proyectos Firebase de otros clientes para Staging o Producción.
> * `CLOUDINARY_API_SECRET` nunca se configura en el frontend ni en `.env`.

---

## 2. Provisionamiento de Staging (`montemar-staging`) para UAT (Fase 6)

> **Estado actual (2026-12-03):** Proyecto `montemar-staging` provisionado en plan Spark (`nam5`), Authentication Email/Password activo, Cloudinary `montemar_staging_unsigned` configurado, `firestore.rules` + `firestore.indexes.json` + Hosting desplegados en `https://montemar-staging.web.app`, y cabeceras HTTP + smoke test visual verificados en vivo (`0` errores de consola/CSP/red). Solo resta crear el primer usuario Admin (y opcionalmente un PDV demo) en Authentication + `users/{uid}` antes de enviar los accesos de UAT al cliente.

### 2.1 Creación de Proyecto Firebase (Plan Spark — \$0/mes)
1. En [Firebase Console](https://console.firebase.google.com/), crear un proyecto nuevo llamado **`montemar-staging`** (sin facturación requerida).
2. Activar **Authentication → Sign-in method → Email/Password** (deshabilitar auto-registro público desde la app; solo Admin crea usuarios).
3. Activar **Cloud Firestore** en modo producción (región cercana a LATAM, p. ej. `us-central1` o `southamerica-east1`).
4. Activar **Firebase Hosting** y registrar una **Web App** para obtener las variables públicas `NEXT_PUBLIC_FIREBASE_*`.
5. Crear el primer usuario administrador en **Authentication** y crear manualmente su documento `users/{uid}` en Firestore:
   ```json
   {
     "email": "admin@montemar.com",
     "displayName": "Administrador Montemar",
     "role": "admin",
     "branchId": null,
     "active": true
   }
   ```

### 2.2 Endurecimiento de Cloudinary Free (`montemar/staging/`)
1. En Cloudinary Console → *Settings → Upload → Upload presets*, crear un preset **Unsigned** dedicado para Staging:
   * **Folder:** `montemar/staging`
   * **Allowed formats:** `webp,png`
   * **Max file size:** `1048576` bytes (`1 MB`)
   * **Overwrite:** `false`
   * **Use filename / Unique filename:** `false` / `true` (nombres aleatorios no predecibles)

### 2.3 Variables de Entorno de Staging y Despliegue
1. Configurar las variables de compilación para Staging (`NEXT_PUBLIC_APP_ENV=staging`, `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=false`, `NEXT_PUBLIC_FIREBASE_*` de `montemar-staging`, `NEXT_PUBLIC_CLOUDINARY_*`, `NEXT_PUBLIC_CATALOG_BASE_URL=https://montemar-staging.web.app`).
2. Ejecutar verificación completa y desplegar reglas, índices y hosting contra `montemar-staging`:
   ```powershell
   npx next typegen
   npx tsc --noEmit
   npm run lint
   npm test
   npm run test:rules
   npm run build
   firebase deploy --project montemar-staging --only firestore:rules,firestore:indexes,hosting
   ```
3. Verificar cabeceras HTTP en vivo contra `https://montemar-staging.web.app` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` con `https://res.cloudinary.com` en `img-src` y `connect-src`).
4. Opcional: descomentar el job `firebase-preview` en `.github/workflows/ci-web.yml` tras añadir `FIREBASE_SERVICE_ACCOUNT_STAGING` en GitHub Secrets.

---

## 3. Checklist Pre-Despliegue a Producción (Fase 7)

* [ ] UAT aprobado explícitamente por Montemar Parfums en `montemar-staging` (`docs/05_TASKS_AND_QA.md` §3).
* [ ] Pull Request hacia `main` con CI 100% en verde (`secret-scan` Gitleaks, `typecheck`, `lint`, `tests`, `build`, `npm audit`, `firestore-rules`).
* [ ] Proyecto dedicado `montemar-prod` creado bajo cuenta del cliente (plan Spark, 100% aislado de Staging).
* [ ] Preset de Cloudinary de Producción (`montemar/prod/`) endurecido (`webp`/`png`, `<= 1 MB`, `overwrite: false`).
* [ ] Variables `PROD_*` configuradas con `NEXT_PUBLIC_APP_ENV=production` y `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=false`.
* [ ] `firestore.rules` y `firestore.indexes.json` desplegados en `montemar-prod` antes de abrir tráfico.
* [ ] Confirmación humana explícita antes de ejecutar `firebase deploy --project montemar-prod`.
* [ ] Tag semántico creado tras confirmar Smoke Test: `git tag -a v1.0.0 -m "Release v1.0.0"`.

---

## 4. Procedimiento de Despliegue y Rollback (Producción)

### Despliegue Estándar (Solo con confirmación explícita)
1. Confirmar `main` limpio y sincronizado con CI en verde.
2. Compilar con variables de entorno de `montemar-prod` (`npm run build`).
3. Desplegar reglas, índices y sitio estático:
   ```powershell
   firebase deploy --project montemar-prod --only firestore:rules,firestore:indexes,hosting
   ```
4. Ejecutar el **Smoke Test Post-Despliegue** (Sección 5).

### Procedimiento de Rollback
1. **Frontend (Firebase Hosting):** En *Firebase Console → Hosting → Release History*, pulsar **Rollback** sobre la versión estable anterior (efecto en < 1 minuto), o hacer checkout del tag previo (`git checkout v1.0.x`) y re-desplegar.
2. **Reglas de Firestore:** En *Firebase Console → Firestore → Rules → Version History*, restaurar la revisión anterior validada.
3. **Datos / Respaldos:** En plan Spark, exportar mensualmente el inventario y el resumen financiero en `.xlsx` desde el panel Admin (`/admin` → `Exportar Excel`, `/admin/inventario`). Si el cliente activa plan Blaze en el futuro, habilitar *Scheduled Backups* automáticos en Cloud Firestore con alerta de presupuesto al 50%, 80% y 100% de \$15 USD/mes.

---

## 5. Smoke Test Post-Despliegue

* [ ] **Catálogo Público (`/`):** Carga en < 3s en móvil sin errores de consola/red, muestra 4 secciones, ficha olfativa, WhatsApp, descarga de Catálogo PDF y **cero** enlaces de login/admin.
* [ ] **Cabeceras de seguridad:** Confirmadas en respuesta HTTP de `/` (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`).
* [ ] **Acceso Admin (`/login` → `/admin`):** Inicio de sesión exitoso, consulta de Resumen financiero, alertas de Bodega, inventario y generación de Código QR.
* [ ] **Aislamiento PDV (`/login` → `/pdv`):** Inicio de sesión con cuenta de encargado de prueba confirmando visibilidad exclusiva de su sucursal, recepción de envíos, alertas de stock bajo, devoluciones a Bodega y **cero** datos monetarios en pantalla o red.
* [ ] **Cierre de sesión:** Limpieza inmediata de sesión y cachés locales (`localStorage`/`sessionStorage`/`IndexedDB`).

---

## 6. Manual Rápido de Operación Diaria (Montemar Parfums)

### Administrador Central (`/login` → `/admin`)
1. **Inventario (`/admin/inventario`):** Importar `Inventario.xlsx` (con vista previa y resolución de duplicados), crear/editar referencias de las 4 líneas, registrar entradas a Bodega y configurar el umbral de stock mínimo (`g`/`kg` en esencias, `Und` en resto). Usar el filtro rápido `Alertas` para revisar reposiciones.
2. **Facturas y Devoluciones (`/admin/facturas`):** Crear borradores, emitir despachos con consecutivo `FAC-XXXX` (descuenta Bodega automáticamente), descargar Factura Interna en **PDF** o **Excel** sanitizado, anular con motivo auditable y confirmar/registrar devoluciones en la pestaña **Devoluciones**.
3. **Resumen Financiero (`/admin`):** Filtrar por período, sucursal y estado para ver acumulados USD y cantidades; pulsar **Exportar Excel** para descargar el consolidado multi-hoja (`.xlsx`).
4. **Catálogo & QR (`/admin/catalogo`):** Publicar/ocultar productos, cargar perfil olfativo y fotos PNG (compresión automática a `800×800` WebP), configurar WhatsApp y descargar el **Código QR** de alta resolución para imprimir en tienda.

### Encargado de Punto de Venta (`/login` → `/pdv`)
1. **Envíos:** Confirmar la recepción física de envíos pendientes (con observaciones opcionales) para sumar automáticamente al inventario de la tienda, y descargar el comprobante sin precios si se requiere.
2. **Inventario:** Registrar salidas rápidas (`Salida`), ajustes de conteo físico (`Conteo`), configurar alertas locales (`Mínimo`) y usar el botón `Alertas` para identificar productos agotados o bajos.
3. **Devoluciones:** Pulsar `Devolver` (o desde la pestaña `Devoluciones` en `Envíos`) para enviar mercancía de regreso a Bodega con trazabilidad completa hasta su confirmación en Bodega.

### Cliente Final (`/` o Código QR)
* Explora las 4 secciones (`Originales`, `Réplicas`, `Envases`, `Esencias`), filtra por género/capacidad/familia olfativa, abre la ficha editorial del aroma, consulta por WhatsApp o descarga el **Catálogo PDF** filtrando las secciones deseadas.
