# 01 — Documento de Requisitos de Producto (PRD): Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Versión del PRD:** v1.0 (Aprobado — Gate 1)
* **Fecha:** 2026-12-02
* **Estado:** Fase 1 Aprobada → Fase 2 en curso
* **Insumo Base:** [00_DISCOVERY_MONTEMAR_PARFUMS.md](../Referencias/04_Brief_y_Reuniones/00_DISCOVERY_MONTEMAR_PARFUMS.md)

---

## 1. Problema de Negocio y Objetivo

* **Situación actual (Dolor):** Montemar Parfums opera múltiples puntos de venta físicos gestionando sus 666+ referencias de esencias y envases en una hoja de Excel manual (`Inventario.xlsx`), sin control trazable de lo enviado desde Bodega a cada punto de venta ni del valor acumulado de esa mercancía. Para los clientes, comparten 5 PDFs separados y no optimizados (de hasta 50 MB), lentos de abrir en celular y difíciles de actualizar.
* **Solución propuesta:** Una aplicación Web/PWA elegante, intuitiva y libre de subtexto innecesario que centraliza: (1) el inventario de Bodega y Puntos de Venta de las 4 líneas comerciales (`Esencias`, `Envases/Insumos`, `Perfumes Originales` y `Réplicas`) con carga masiva desde Excel; (2) la generación ágil de Facturas Internas (despachos) con trazabilidad `Borrador → Enviada → Recibida`, descarga en PDF y Excel, y control financiero exclusivo para administración; y (3) un Catálogo Digital Público compartible (sin carrito), con imágenes `800×800` WebP, Código QR descargable y PDF editorial seleccionable por sección.
* **Métricas de éxito (KPIs):**
  * Armar, emitir y descargar una factura interna en PDF/Excel en **< 2 minutos**.
  * Reducir el peso del catálogo PDF descargable en **≥ 85%** (de ~50 MB a **< 5 MB**).
  * **0 errores** de cálculo proporcional `g / kg` en esencias y **0 filtraciones** de costos internos (`PRECIO 1`) a usuarios de Punto de Venta o clientes públicos.
  * Importación completa de las 666 referencias de `Inventario.xlsx` en **< 30 segundos** con detección automática de duplicados.

---

## 2. Usuarios, Roles y Alcance de Acceso

| Rol | Descripción Operativa | Dispositivo Principal | Restricciones Clave |
| :--- | :--- | :--- | :--- |
| **Administrador Central (`admin`)** | Control total: Bodega, maestro de las 4 líneas, carga masiva Excel, gestión de puntos de venta, emisión/anulación de facturas internas, reportes de valores en USD, publicación del catálogo digital, PDF y QR. | Escritorio / Laptop (consulta en móvil) | Acceso exclusivo a `PRECIO 1` y valores monetarios internos. |
| **Encargado de Punto de Venta (`branch_manager`)** | Consulta únicamente el inventario de **su** sucursal asignada, revisa envíos pendientes, confirma recepción de mercancía (con observaciones) y registra salidas rápidas o ajustes de conteo físico en su tienda. | Móvil / Tablet / PC mostrador | **Cero acceso a datos financieros** (no ve costos ni totales USD) ni a Bodega u otras sucursales. |
| **Cliente Final (`public`)** | Navega el catálogo digital por enlace o QR sin iniciar sesión, filtra por sección/género/capacidad, amplía fotos, consulta por WhatsApp y descarga el catálogo PDF por sección. | Móvil (principal) / PC | Sin carrito ni login. Solo ve productos marcados como publicados. Nunca accede a stock interno ni `PRECIO 1`. |

---

## 3. Alcance de la Versión 1.0 (Priorización MoSCoW)

### Must Have (Imprescindibles para salir a Producción)
* [ ] `M1` **Autenticación y RBAC estricto en BD:** Roles `admin`, `branch_manager` (aislado por `branchId`, cero datos monetarios) y acceso público sin login al catálogo.
* [ ] `M2` **Inventario Maestro (4 líneas) + Bodega:** Registro individual, entradas de stock a Bodega y soporte de `Esencia` (`$/kg` con movimientos en `g` o `kg`), `Envase/Insumo` (`Und`), `Perfume Original` (`Und`) y `Réplica` (`Und`).
* [ ] `M3` **Carga Masiva Inteligente desde Excel:** Compatible directo con el formato `Inventario.xlsx` (4 columnas) más plantilla extendida opcional (incluyendo género, capacidad `ml`, familia olfativa, descripción del aroma y notas de salida/corazón/fondo); normalización de espacios, vista previa de validación (altas/actualizaciones por `REF`) y resolución de `REF` duplicados (`LZ-579`, `LZ-303`, `LZ-565`).
* [ ] `M4` **Puntos de Venta y Facturas Internas (Despachos):** CRUD de sucursales, generador ágil de factura interna con consecutivo automático (`FAC-0001`), estados `Borrador → Enviada → Recibida` (+ `Anulada` con reversión auditable) y registro rápido de salidas / conteo físico en cada PDV.
* [ ] `M5` **Descargas Elegantes y Control de Valores:** Descarga de Factura Interna en **PDF** (con logo Montemar, totales USD y espacio de firmas) y **Excel (`.xlsx`)** sanitizado para Admin; comprobante de entrega **sin precios** para PDV; panel resumen de cantidades y valores USD enviados por sucursal y rango de fechas.
* [ ] `M6` **Catálogo Digital Público (Sin Carrito y Sin Acceso Admin):** Enlace compartible con estética *Editorial de Lujo Montemar* (**sin íconos ni enlaces de login/admin**; el panel interno opera solo por URL directa `/admin` o `/login`), 4 secciones (`Perfumes Originales`, `Réplicas`, `Envases` por `ml` y `Esencias` por `Dama / Caballero / Unisex`), buscador instantáneo, filtro por **familia olfativa**, ficha editorial de detalle con **descripción del aroma y pirámide olfativa (`Salida / Corazón / Fondo`)**, `Precio Público` opcional (oculto por defecto y desacoplado de `PRECIO 1`), visor de imagen ampliada y botón discreto de WhatsApp.
* [ ] `M7` **Optimización de Fotos y Catálogo PDF por Sección:** Compresión automática en navegador de PNG sin fondo → WebP `800×800` transparente alojado en CDN, más generador de **Catálogo PDF editorial** con selección de secciones.
* [ ] `M8` **Código QR Descargable del Catálogo:** Generación y descarga en alta resolución desde el panel Admin del código QR apuntando al enlace público del catálogo para exhibir en tiendas físicas.

### Should Have (Alta prioridad en v1 si no compromete tiempos)
* [ ] `S1` **Alertas de stock bajo:** Umbral mínimo configurable por producto en Bodega y PDV con indicador visual limpio.
* [ ] `S2` **Devoluciones PDV → Bodega:** Registro trazable de mercancía devuelta desde una sucursal hacia Bodega.
* [ ] `S3` **Exportación Excel de resumen financiero por período:** Reporte consolidado de despachos, cantidades y valores USD por sucursal y fechas.

### Could Have (Planificado para v1.1)
* [ ] `C1` Recorte automático de fondo con IA en navegador para fotos que no vengan en PNG transparente.
* [ ] `C2` Selector de tema de páginas interiores (`Claro Editorial` vs. `Verde Bosque #022611`) en el generador de PDF del catálogo.

### Won't Have en v1.0 (Explícitamente FUERA de alcance — Control de Scope Creep)
* ❌ `W1` Carrito de compras, checkout, pasarelas de pago o cuentas/registro de clientes finales.
* ❌ `W2` Punto de Venta (POS), caja registradora o descuento automático por fórmulas/recetas de preparación (alcohol + esencia por venta).
* ❌ `W3` Facturación electrónica fiscal (Hacienda/DIAN), contabilidad general o integraciones con ERP externos.
* ❌ `W4` Escritura, emisión de facturas o ajustes de stock en modo offline.

---

## 4. Historias de Usuario y Criterios de Aceptación

### Módulo 1: Autenticación, Usuarios y Puntos de Venta
* **HU-1.1:** Como `admin`, quiero crear y administrar Puntos de Venta y asignar encargados a cada sucursal para descentralizar la confirmación de inventario sin exponer costos.
  * **CA-1:** Dado un usuario `branch_manager` asignado a `Sucursal Centro`, cuando inicia sesión, ve únicamente el stock y los envíos de `Sucursal Centro` sin ningún campo monetario en pantalla ni en las respuestas de red.
  * **CA-2 (Error/Seguridad):** Si un `branch_manager` intenta consultar directamente documentos de otra sucursal, `inventory_costs` o `invoices`, la base de datos rechaza la solicitud con `PERMISSION_DENIED`.

### Módulo 2: Inventario Maestro de Bodega e Importación Excel
* **HU-2.1:** Como `admin`, quiero subir un archivo Excel con el formato de `Inventario.xlsx` (o plantilla extendida) para poblar o actualizar precios y referencias masivamente.
  * **CA-1:** Dado el archivo `Inventario.xlsx` (666 filas), cuando el admin lo carga, el sistema limpia espacios finales en `REF`, clasifica automáticamente las 313 esencias (`kg`) y 353 envases/insumos (`Und`), alerta los 3 códigos `REF` duplicados (`LZ-579`, `LZ-303`, `LZ-565`) en una vista previa y permite confirmar la importación solo tras resolver conflictos.
  * **CA-2 (Borde):** Si una fila tiene precio negativo, no numérico o `REF` vacío, la vista previa marca esa fila como inválida e impide guardar datos corruptos.
* **HU-2.2:** Como `admin`, quiero crear productos individuales de cualquiera de las 4 líneas y registrar entradas de stock a Bodega para mantener las existencias al día.
  * **CA-1:** Al registrar una entrada de `2.5 kg` (o `2500 g`) para una esencia, el stock de Bodega se incrementa exactamente en `2500 g` y queda registrado el movimiento con fecha y usuario.
  * **CA-2 (Borde):** Si se intenta registrar una entrada con cantidad `<= 0`, el formulario bloquea el envío y no modifica el stock.

### Módulo 3: Facturas Internas (Despachos) y Stock en PDV
* **HU-3.1:** Como `admin`, quiero crear una Factura Interna seleccionando el Punto de Venta destino y agregando esencias (en `g` o `kg`) y productos por unidad, para calcular automáticamente el valor total en USD y despachar mercancía ágilmente.
  * **CA-1:** Dado una esencia con `PRECIO 1 = $34.50/kg`, cuando el admin agrega `250 g` (o `0.25 kg`), el sistema calcula subtotal `$8.63` (`round(250 / 1000 * 34.50, 2)`), suma el total general en USD y guarda la factura como `Borrador` sin afectar stock todavía.
  * **CA-2:** Cuando el admin marca la factura como `Enviada`, el sistema asigna (o confirma) consecutivo único `FAC-XXXX`, descuenta atómicamente las cantidades de Bodega y crea la proyección sin precios para el PDV destino.
  * **CA-3 (Borde):** Si alguna línea supera el stock disponible en Bodega, la transacción se aborta con un mensaje indicando el ítem insuficiente y ningún stock cambia.
* **HU-3.2:** Como `branch_manager`, quiero confirmar la recepción de un envío recibido de Bodega (pudiendo escribir observaciones) para que se sume automáticamente a mi inventario de tienda.
  * **CA-1:** Dado un envío en estado `Enviada` dirigido a mi sucursal, cuando pulso **Confirmar recepción**, el estado cambia a `Recibida` y cada ítem se suma atómicamente al stock de mi PDV.
  * **CA-2 (Borde):** Si intento confirmar dos veces el mismo envío o un envío `Anulada`, el sistema rechaza la operación de forma idempotente sin duplicar stock.
* **HU-3.3:** Como `admin`, quiero poder anular una factura interna indicando el motivo para corregir errores de despacho con auditoría completa.
  * **CA-1:** Al anular una factura `Enviada`, las cantidades retornan atómicamente a Bodega y el consecutivo queda marcado como `Anulada` (nunca se elimina ni reutiliza).
  * **CA-2:** Al anular una factura `Recibida`, las cantidades se descuentan del PDV y retornan a Bodega solo si el PDV mantiene saldo suficiente; de lo contrario, se bloquea y exige ajuste previo.
* **HU-3.4:** Como `branch_manager` (o `admin`), quiero registrar salidas rápidas o un conteo físico en mi Punto de Venta para mantener las existencias reales sin usar un POS.
  * **CA-1:** Al registrar una salida de `100 g` de esencia o `3 Und` de un frasco con motivo (ej. *Consumo / Venta* o *Conteo físico*), el stock del PDV se actualiza y queda trazado en el historial de movimientos.
  * **CA-2 (Borde):** No se permite registrar una salida que deje el stock del PDV por debajo de `0`.

### Módulo 4: Descargas Elegantes (PDF / Excel) y Reportes Financieros
* **HU-4.1:** Como `admin`, quiero descargar cualquier Factura Interna en PDF elegante o Excel (`.xlsx`) y consultar el acumulado de cantidades y valores USD por Punto de Venta y rango de fechas.
  * **CA-1:** El PDF generado incluye logotipo Montemar Parfums, consecutivo, fecha, destino, estado, tabla limpia de `REF`, producto, cantidad/unidad, precio unitario USD, subtotal USD, total general USD y bloque de firmas (*Entrega Bodega* / *Recibe PDV*).
  * **CA-2:** El archivo `.xlsx` descargado aplica formato limpio y sanitiza toda celda de texto que inicie con `=`, `+`, `-`, `@`, `\t` o `\r`.
  * **CA-3:** Si un `branch_manager` descarga el comprobante de entrega de un envío de su sucursal, el documento incluye únicamente referencias, nombres, cantidades, unidades y firmas (**cero columnas de precio o total**).

### Módulo 5: Catálogo Digital Público, PDF por Sección y Código QR
* **HU-5.1:** Como `admin`, quiero gestionar qué productos se publican en el catálogo digital, cargar su perfil olfativo (familia olfativa, descripción breve del aroma y notas de salida/corazón/fondo), subir sus fotos PNG sin fondo (comprimidas automáticamente a `800×800` WebP) y decidir si mostrar u ocultar su `Precio Público`.
  * **CA-1:** Al subir un PNG de 4 MB sin fondo, el navegador lo redimensiona/comprime a `<= 800×800` WebP transparente (`~50–90 KB`), lo sube a Cloudinary y guarda su URL segura en el producto sin bloquear la interfaz.
  * **CA-2:** Por defecto `showPublicPrice` está desactivado; si se activa, muestra únicamente `publicPrice` (nunca `PRECIO 1`). Los campos olfativos son opcionales (no bloquean publicación si aún no se han llenado, y no aplican a `Envases`).
* **HU-5.2:** Como `public` (cliente), quiero abrir el enlace del catálogo desde WhatsApp o un QR, explorar las 4 secciones (`Originales`, `Réplicas`, `Envases` por `ml` y `Esencias` por género), filtrar por familia olfativa, abrir la ficha de una fragancia para leer su descripción y notas olfativas, consultar por WhatsApp y descargar el catálogo PDF filtrado por sección.
  * **CA-1:** En móvil y escritorio, el catálogo carga limpio sin carrito ni botones/íconos de acceso a login/admin, con búsqueda instantánea y filtros funcionales por categoría, capacidad (`30/60/100 ml`), género (`Dama/Caballero/Unisex`) y familia olfativa (`Amaderada`, `Oriental / Ámbar`, `Floral`, `Cítrica`, `Fresca / Acuática`, `Gourmand / Dulce`, `Frutal`, `Especiada`, `Aromática / Fougère`, `Chipre`).
  * **CA-2:** Al tocar una fragancia (o expandir una esencia), se despliega su ficha editorial limpia con familia olfativa, descripción breve del aroma, notas de salida/corazón/fondo y botón discreto de consulta por WhatsApp.
  * **CA-3:** Al descargar el PDF eligiendo por ejemplo solo *Perfumes Originales*, genera un documento editorial elegante con portada Montemar Parfums y únicamente esa sección, con peso total `< 5 MB`.
* **HU-5.3:** Como `admin`, quiero descargar el Código QR del catálogo público en PNG de alta resolución para imprimirlo y colocarlo en los puntos de venta.
  * **CA-1:** El QR descargado apunta exactamente a la URL pública de producción del catálogo y es escaneable desde cualquier cámara móvil estándar.

---

## 5. Reglas de Negocio Innegociables

1. **RN-01 (Segregación Financiera Absoluta):** `PRECIO 1`, costos, subtotales y totales en USD existen únicamente en colecciones restringidas a `admin` (`inventory_costs`, `invoices`). Ninguna vista, consulta o exportación accesible por `branch_manager` o `public` puede recibir esos valores.
2. **RN-02 (Precisión de Esencias y Dinero):** Las existencias y movimientos de `Esencia` se almacenan internamente en **gramos (`g`)** para precisión exacta; la UI permite capturar en `g` o `kg` (`1 kg = 1000 g`). El importe de línea se calcula como `round((gramos / 1000) * precio1UsdPorKg, 2)` y todo monto USD se redondea determinísticamente a 2 decimales.
3. **RN-03 (No Negatividad de Stock):** Ninguna transición a `Enviada` ni salida de PDV puede dejar el stock resultante `< 0`.
4. **RN-04 (Consecutivo Inmutable):** Cada factura interna emitida recibe un consecutivo único secuencial (`FAC-0001`, `FAC-0002`, ...) mediante transacción atómica; los consecutivos nunca se borran ni reutilizan tras una anulación.
5. **RN-05 (Máquina de Estados de Factura):** Solo se permiten transiciones válidas: `Borrador → Enviada`, `Enviada → Recibida`, `Enviada → Anulada` y `Recibida → Anulada` (con motivo obligatorio). Una factura `Anulada` es inmutable.
6. **RN-06 (Desacoplamiento de Precios de Catálogo):** `publicPrice` es un campo independiente de `PRECIO 1`, opcional y oculto por defecto en el catálogo público.
7. **RN-07 (Higiene de Importación Excel):** Todo `REF` importado se normaliza (`trim()`); los códigos duplicados dentro del mismo archivo se bloquean en la vista previa hasta decisión explícita del Admin.
8. **RN-08 (Estándar Multimedia):** Toda fotografía de producto se procesa en cliente a un lienzo máximo de `800×800` px en formato `image/webp` con transparencia preservada antes de subir a Cloudinary.
9. **RN-09 (Sanitización de Exportaciones):** Toda celda textual exportada a `.xlsx` que comience con `=`, `+`, `-`, `@`, `\t` o `\r` se neutraliza con prefijo `'`.
10. **RN-10 (Minimalismo Visual):** Todas las pantallas respetan `docs/03_DESIGN_SYSTEM.md` con cero subtextos o etiquetas decorativas que sobrecarguen la interfaz.

---

## 6. Requisitos No Funcionales

* **Rendimiento:** Carga inicial del catálogo público `< 3s` en red 4G móvil; compresión de imagen en navegador `< 1.5s` por foto; generación de PDF de catálogo sin congelar la pestaña (con indicador de progreso).
* **Disponibilidad / Conectividad:** Web responsiva / PWA instalable operando con conexión a internet estándar (caché de lectura en catálogo público; sin escritura offline en v1).
* **Presupuesto operativo mensual objetivo:** **\$0–\$15 USD/mes** (iniciando en **\$0.00/mes** sin tarjeta mediante Firebase Spark + Cloudinary Free; dominio personalizado opcional ~\$12 USD/año).
* **Idioma y localización:** Español, moneda de gestión interna **USD (`$`)**, fechas en formato legible local (`DD/MM/YYYY`), zona horaria configurable (por defecto `America/Costa_Rica` / LATAM).

---

## 7. Aprobación de Gate 1

* **Revisado por:** _____________________
* **Fecha de aprobación:** _____________________
