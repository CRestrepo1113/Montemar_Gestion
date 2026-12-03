# Discovery Consolidado (Fase 0) — Montemar Parfums (`Montemar_Gestion`)

* **Cliente:** Montemar Parfums
* **Fecha de cierre de Fase 0:** 2026-12-02
* **Estado:** Aprobado para avanzar a **Fase 1 (Selección de Stack y Suite Documental Canónica)**
* **Propósito:** Consolidar hechos auditados en `Referencias/` y decisiones de negocio acordadas en la entrevista de Discovery para alimentar `ADR-001`, `01_PRD.md`, `02_ARCHITECTURE.md`, `03_DESIGN_SYSTEM.md`, `04_SECURITY_PROTOCOL.md` y `05_TASKS_AND_QA.md`.

---

## 1. Resumen Ejecutivo y Problema de Negocio

**Montemar Parfums** comercializa perfumes de imitación (esencias y envases), réplicas envasadas y perfumes originales a través de una bodega central y múltiples puntos de venta físicos. Actualmente la operación depende de hojas de cálculo manuales (`Inventario.xlsx`) y cinco archivos PDF separados y muy pesados (hasta 50 MB) sin control unificado.

El sistema **Montemar_Gestion** resolverá tres necesidades críticas en una única plataforma intuitiva, elegante y libre de ruido visual:
1. **Control de inventario central y por punto de venta** de las 4 líneas de negocio (`Esencias`, `Envases/Insumos`, `Perfumes Originales` y `Réplicas`), con carga individual y masiva desde Excel.
2. **Emisión ágil de Facturas Internas (Despachos Bodega → Punto de Venta)** con trazabilidad de envío/recepción, control financiero de valores en USD para administración y descarga elegante en **PDF y Excel**.
3. **Catálogo Digital Público compartible** (inspirado en el módulo de catálogo de `KataloG`, sin carrito de compras), acompañado de **Código QR descargable** y un **generador de Catálogo PDF elegante y liviano** filtrable por sección.

---

## 2. Auditoría de Insumos en `Referencias/` (Hechos Concretos)

### 2.1 Identidad Visual (`01_Marca_e_Identidad/` y `02_Referencias_Visuales/`)
* **Paleta oficial extraída del logotipo:**
  * Verde bosque profundo (primario de marca): `#022611`
  * Dorado metálico (acento principal): `#EAC559` (brillo `#FFEB7C`, dorado profundo `#AB9541`)
* **Activos gráficos disponibles:** `Logo_completo.png`, `Logo_Montemar Parfums.png`, `Logotipo_PNG.png` (isotipo arco/palmera/estrella sin fondo), `Logo_nombre_PNG.png` (isotipo + nombre sin fondo) y `Nombre_PNG.png` (wordmark sin fondo).
* **Referencias visuales (`Ref_1.webp`, `Ref_2.webp`, `Ref_3.webp`):** Estética editorial de perfumería de lujo sobre fondos claros/marfil minimalistas, tarjetas limpias con fotografía protagonista, tipografía sobria y ausencia de subtítulos o etiquetas redundantes.

### 2.2 Base de Datos Actual (`03_Datos_y_Plantillas/Inventario.xlsx`)
* **Volumen auditado:** 666 registros en una única hoja (`Hoja1`), con 4 columnas: `REF`, `NOMBRE IBER`, `NOMBRE REAL`, `PRECIO 1`.
* **Encabezado:** *"PRECIO 1 DE TODAS LAS REFERENCIAS (ESENCIAS P1 x KG y FRASCOS, splash x Und)"*.
* **Desglose real:**
  * **313 Esencias** (`REF` numérico, `NOMBRE IBER` = referencia proveedor, `NOMBRE REAL` = aroma comercial): 3 niveles exactos de `PRECIO 1` por kilogramo (`$34.50`, `$45.00`, `$52.00` USD/kg).
  * **353 Envases e Insumos** (`REF` alfanumérico, `NOMBRE REAL` vacío): `BOTELLAS` (210), `SPLASH` (111), `ESTUCHE` (30), `TIRA OLFATIVA` (1) y `GRAFADORA` (1), con precios unitarios en USD.
* **Hallazgos de higiene de datos a contemplar en el importador:**
  * No incluye columna de stock inicial ni incluye aún perfumes originales o réplicas.
  * Existen **3 códigos `REF` duplicados** con precios distintos (`LZ-579`, `LZ-303`, `LZ-565`) y espacios en blanco al final de varios códigos (`'LZ-653 '`). El importador deberá normalizar espacios y alertar duplicados en una vista previa antes de confirmar.

### 2.3 Catálogos PDF Actuales (`03_Datos_y_Plantillas/*.pdf`)
* `PERFUMES ORIGINALES - MONTEMAR.pdf` (12 págs.): Perfumes árabes/diseñador y body sprays (Armaf, Lattafa, Moschino, Valentino, Afnan, Bharara, Al Haramain). Sin precios visibles.
* `Réplica de Envases y Aromas Montemar.pdf` (14 págs., 31 MB): Línea *Perfum Di Roma - Luxury Collection*, solo imágenes.
* `Catálogo de envases Montemar Parfums.pdf` (22 págs., 50 MB): Frascos vacíos agrupados por `30 ml`, `60 ml` y `100 ml`. Peso excesivo por falta de compresión de imágenes.
* `Esencia de Dama Montemar Parfums.pdf` (6 págs.) y `Esencia de Caballero Montemar Parfums.pdf` (7 págs.): Listados de texto por género (presentan algunos errores tipográficos manuales que se corregirán al gestionarlos desde base de datos).

---

## 3. Usuarios, Roles y Segregación Financiera

| Rol | Autenticación | Acceso y Capacidades | Restricción de Datos Sensibles (Aplicada en Backend/BD) |
| :--- | :--- | :--- | :--- |
| **Administrador Central** | Sí (Privado) | Control total: bodega, catálogo maestro, carga masiva Excel, puntos de venta, creación/edición/anulación de facturas internas, reportes financieros USD, configuración y publicación del catálogo digital/PDF/QR. | Ve todos los costos (`PRECIO 1`), totales facturados y valorización global por sucursal. |
| **Encargado de Punto de Venta (PDV)** | Sí (Privado, vinculado a 1 sucursal) | Ve únicamente el inventario de **su** sucursal, consulta envíos entrantes, confirma recepción (con observaciones/discrepancias) y registra salidas rápidas o ajustes de conteo físico de su tienda. | **Cero exposición financiera:** nunca recibe ni visualiza `PRECIO 1`, subtotales, totales USD ni datos de Bodega u otras sucursales. Cualquier comprobante descargable por el PDV omite montos. |
| **Cliente Final** | No (Público) | Accede al enlace del catálogo digital (o vía QR), busca/filtra por sección, amplía imágenes, consulta por WhatsApp y descarga el Catálogo PDF (completo o por sección). | Solo accede a productos marcados como publicados. Nunca accede a `PRECIO 1`, stock interno ni datos de sucursales. `Precio Público` es un campo completamente independiente (oculto por defecto). |

---

## 4. Flujos Operativos Críticos

1. **Gestión e Importación de Inventario (Bodega):**
   * Soporta las **4 líneas**: `Esencia` (precio base `$/kg`, movimientos flexibles en `g` o `kg` con cálculo proporcional automático), `Envase/Insumo` (`Und`), `Perfume Original` (`Und`) y `Réplica` (`Und`).
   * **Carga masiva inteligente:** Acepta directamente archivos con el formato de `Inventario.xlsx` (auto-clasificando esencias vs. envases y limpiando espacios) y también una plantilla extendida opcional (`Categoría`, `Género`, `Capacidad ml`, `Stock inicial Bodega`, `Precio Público`). Muestra siempre **vista previa de validación** indicando altas, actualizaciones por `REF` y alertas de duplicados antes de aplicar.
   * Registro individual de productos y registro de entradas de stock a Bodega.

2. **Facturas Internas (Despachos Bodega → Punto de Venta):**
   * Moneda de gestión: **USD (`$`)** tomando `PRECIO 1` como valor base (editable en línea si aplica).
   * Consecutivo automático (ej. `FAC-0001`).
   * **Ciclo de estados auditable:**
     * `Borrador`: editable libremente, no altera inventario.
     * `Enviada`: descuenta stock de **Bodega** y aparece como envío pendiente al Encargado del PDV destino.
     * `Recibida`: confirmada por el Encargado del PDV (con notas opcionales de faltante/daño); suma automáticamente al **stock del PDV**.
     * `Anulada`: revierte los movimientos de inventario con motivo y marca de auditoría.
   * **Descarga elegante:**
     * **PDF** con identidad Montemar Parfums, consecutivo, fecha, destino, estado, tabla de ítems (`REF`, nombre, cantidad/unidad, valor unitario, subtotal), total USD y bloque de firmas (entrega Bodega / recibe PDV).
     * **Excel (`.xlsx`)** con el mismo desglose limpio (sanitizado contra inyección de fórmulas).
   * **Control y seguimiento:** Historial y resumen de facturas, cantidades y valores totales en USD enviados por punto de venta y rango de fechas.

3. **Actualización de Stock en Punto de Venta:**
   * Sin módulo de POS/caja registradora en v1.
   * El stock de cada PDV crece al confirmar facturas recibidas y se actualiza mediante **registro rápido de salidas / ajuste por conteo físico** (con motivo y fecha).

4. **Catálogo Digital Público, Imágenes `800×800`, QR y PDF Descargable:**
   * **Dirección estética (*Editorial de Lujo Montemar*):** Encabezados y portadas en **verde bosque `#022611` + dorado `#EAC559`**; cuadrículas y fichas de producto sobre **fondo claro/marfil minimalista** (estilo `Ref_1–3`) con política de cero subtexto redundante.
   * **4 secciones limpias:** `Perfumes Originales` (tarjetas con foto), `Réplicas` (tarjetas con foto), `Envases` (tarjetas con foto filtrables por `30 / 60 / 100 ml` u otras capacidades) y `Esencias` (listado elegante filtrable por `Dama / Caballero / Unisex` y buscador instantáneo).
   * **Sin carrito de compras.** `Precio Público` es opcional, independiente de `PRECIO 1` y **oculto por defecto** (activable mediante interruptor global/por ítem). Botón discreto de **consulta por WhatsApp** y visor de imagen ampliada (*lightbox*).
   * **Pipeline de imágenes:** Carga de fotos PNG sin fondo con redimensionamiento y compresión automática en navegador a **`800×800` WebP preservando transparencia** (~50–90 KB por foto) para carga ultrarrápida y PDFs livianos.
   * **Descarga PDF del Catálogo:** Elegante, alineado al estilo editorial y **filtrable por sección** (ej. solo *Originales*, solo *Envases*, solo *Esencias* o completo).
   * **Código QR descargable:** Generación directa desde el panel Admin de un código QR en alta resolución (con branding sutil opcional) apuntando al enlace público del catálogo para imprimir en los puntos de venta.

---

## 5. Alcance Estricto v1 (MoSCoW)

### MUST HAVE (Obligatorio en v1)
* [x] Autenticación y autorización estricta en servidor/BD para **Admin Central**, **Encargado de PDV** (aislado a su sucursal, cero datos monetarios) y **Catálogo Público sin login**.
* [x] Inventario maestro de las **4 líneas** (`Esencia`, `Envase/Insumo`, `Perfume Original`, `Réplica`), entradas a Bodega, edición individual y **carga masiva inteligente compatible con `Inventario.xlsx`** (vista previa + alerta de duplicados).
* [x] Gestión de **Puntos de Venta** y emisión ágil de **Facturas Internas** con consecutivo automático, conversión `g / kg` para esencias, estados `Borrador → Enviada → Recibida` (+ `Anulada` auditable) y registro rápido de salidas/conteo físico en PDV.
* [x] Descarga de Factura Interna en **PDF elegante y Excel (`.xlsx`)** (con montos USD y firmas para Admin; sin montos para PDV) + vista consolidada de cantidades y valores enviados por punto de venta y período.
* [x] **Catálogo Digital Público** compartible por URL (estética *Editorial de Lujo Montemar*, sin carrito, 4 secciones, `Precio Público` opcional oculto por defecto, WhatsApp discreto, búsqueda/filtros y compresión automática PNG → WebP `800×800` transparente).
* [x] **Generador de Catálogo PDF descargable** seleccionable por sección.
* [x] **Generador de Código QR descargable** del catálogo digital para mostradores y material impreso.

### SHOULD HAVE (Alta prioridad en v1 sin comprometer tiempos)
* [ ] Indicador visual de stock bajo configurable por ítem en Bodega y PDV.
* [ ] Registro trazable de devolución de mercancía (`PDV → Bodega`).
* [ ] Exportación a Excel del resumen consolidado de mercancía y valores por sucursal/período.

### COULD HAVE (Planificado para v1.1 / mejoras rápidas)
* [ ] Recorte de fondo con IA en navegador para fotografías que no vengan en PNG transparente.
* [ ] Selector de tema de páginas interiores (`Claro Editorial` vs. `Verde Bosque #022611`) en el generador de PDF del catálogo.

### WON'T HAVE (Explícitamente fuera de alcance en v1)
* Carrito de compras, checkout, pagos en línea o cuentas/login de clientes finales.
* Módulo de Punto de Venta (POS), caja registradora o descuento automático por fórmulas/recetas de preparación (alcohol + esencia por venta).
* Facturación electrónica fiscal (Hacienda/DIAN), contabilidad general o integraciones con ERP externos.
* Escritura/emisión de facturas o movimientos de stock en modo offline.

---

## 6. Restricciones Operativas y Presupuestarias

* **Escala objetivo:** PYME en crecimiento (**2–15 puntos de venta**, hasta **~1,500 referencias** de inventario, **~150–400 fotografías** WebP en catálogo, 1–20 usuarios internos).
* **Dispositivos y experiencia:** Aplicación **Web responsiva / PWA instalable** (*Mobile-First* para clientes del catálogo y encargados de PDV; optimizada para rapidez en escritorio para el Admin).
* **Conectividad:** Operación con conexión a internet normal (Wi-Fi / datos móviles). Caché rápido de lectura en catálogo; sin escritura offline en v1.
* **Presupuesto mensual de infraestructura:** Mínimo (**`$0–$15 USD/mes`** en operación normal + dominio propio opcional ~`$12/año`).
* **Integraciones externas:** Sistema **100% autocontenido en v1** (únicamente enlace de consulta a WhatsApp e importación/exportación Excel y PDF).

---

## 7. Siguiente Paso — Gate 0 → Fase 1

Con este documento aprobado, el proyecto está listo para pasar a **Fase 1**:
1. Ejecutar evaluación de arquitectura y stack con `sdlc-tech-advisor` (**Golden Path A — Web/PWA con Next.js + Firebase/Firestore/Storage** vs. **Golden Path B**), validando el encaje con `$0–$15 USD/mes`, reglas de seguridad a nivel de BD para aislar datos financieros del PDV y afinidad comprobada con `KataloG-v2`.
2. Tras aprobación del stack (`ADR-001`), redactar la suite documental canónica en `docs/` (`01_PRD.md`, `02_ARCHITECTURE.md`, `03_DESIGN_SYSTEM.md`, `04_SECURITY_PROTOCOL.md`, `05_TASKS_AND_QA.md`) y actualizar `AGENTS.md`.
