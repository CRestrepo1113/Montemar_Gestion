# 03 — Sistema de Diseño UI y Microcopy: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Dirección Estética:** *Editorial de Lujo Montemar*
* **Insumos base:** `Referencias/01_Marca_e_Identidad/` y `Referencias/02_Referencias_Visuales/` (`Ref_1.webp`, `Ref_2.webp`, `Ref_3.webp`)
* **Modo de tema:** Claro Editorial Cálido (`#FAF9F6` / `#FFFFFF`) con encabezados, portadas y barra de marca en Verde Bosque Profundo (`#022611`) y acentos en Dorado Metálico (`#EAC559`).
* **Última actualización:** 2026-12-02

> Estas directrices son obligatorias para toda creación o edición de pantallas, componentes, modales, PDFs y vistas móviles.

---

## 1. Paleta de Colores y Tokens

### Superficies y Neutros (Estilo Editorial `Ref_1`–`Ref_3`)
| Token | Hex / Valor | Uso Exclusivo |
| :--- | :--- | :--- |
| `--bg-canvas` | `#FAF9F6` | Fondo general marfil cálido de la aplicación y del catálogo |
| `--bg-surface` | `#FFFFFF` | Tarjetas de producto, tablas, formularios y modales elevados |
| `--bg-surface-muted` | `#F3F1EC` | Lienzo suave para fotos silueteadas sin fondo, rieles de tabs y hover sutil |
| `--border-subtle` | `#E7E4DC` | Líneas divisorias finas (`1px`) entre tarjetas, tablas e inputs |
| `--text-primary` | `#111814` | Títulos, nombres de perfumes, valores KPI y texto principal (contraste >15:1) |
| `--text-secondary` | `#5B645E` | Metadatos (`REF`, marca en mayúsculas, capacidad `ml`, unidades `g`/`Und`) |

### Colores de Marca (Extraídos de `Logo_completo.png`)
| Token | Hex / Valor | Uso Exclusivo |
| :--- | :--- | :--- |
| `--brand-primary` | `#022611` | Encabezado de marca del catálogo, sidebar Admin, portadas PDF y botón CTA primario |
| `--brand-primary-hover` | `#053D1C` | Estado hover/active del botón CTA primario y enlaces destacados |
| `--brand-accent` | `#EAC559` | Logotipo dorado sobre `#022611`, acentos de ícono en navegación oscura y filetes finos editoriales *(nunca usar como texto sobre blanco)* |
| `--brand-accent-text` | `#8C6B14` | Dorado bronce accesible (`>= 4.6:1` sobre blanco/marfil) para indicadores sutiles en fondo claro |
| `--brand-accent-soft` | `#FDF8E7` | Fondo champagne muy tenue para resaltados puntuales |

### Colores Semánticos de Estado (Solo en Badges Compactos e Íconos)
* **Recibida / Disponible / Publicado:** Verde (`emerald-700` sobre `emerald-50` con borde `emerald-200`).
* **Enviada / En Tránsito:** Azul (`sky-700` sobre `sky-50` con borde `sky-200`).
* **Borrador / Stock Bajo:** Ámbar (`amber-800` sobre `amber-50` con borde `amber-200`).
* **Anulada / Sin Stock / Error:** Rojo (`rose-700` sobre `rose-50` con borde `rose-200`).

---

## 2. Tipografía y Jerarquía Visual

* **Fuente Display (Títulos editoriales, encabezados de vista y marca):** `Playfair Display` (serif de lujo de alto contraste, en armonía con el wordmark `MONTEMAR PARFUMS`).
* **Fuente Cuerpo y Datos (Tablas, formularios, filtros, botones y etiquetas):** `Plus Jakarta Sans` (geométrica limpia, excelente legibilidad en pantallas pequeñas).
* **Números Tabulares:** Aplicar obligatoriamente `font-variant-numeric: tabular-nums` en columnas de stock (`g`, `kg`, `Und`), `REF`, consecutivos (`FAC-0001`) y montos USD (`$`).
* **Escala Base:**
  * Título de página: `24px–28px` (`Playfair Display`, peso `600`, tracking `-0.01em`).
  * Marca / categoría en tarjeta catálogo: `11px` (`Plus Jakarta Sans`, mayúsculas, `tracking-[0.14em]`, `--text-secondary`).
  * Nombre de producto: `15px` (`Plus Jakarta Sans`, peso `600`, `--text-primary`, 1–2 líneas máx.).
  * Celdas de tabla y controles: `13px–14px` (`Plus Jakarta Sans`).
* **Contraste mínimo:** WCAG 2.1 AA (`>= 4.5:1` en texto normal, `>= 3:1` en texto grande y controles interactivos).

---

## 3. Reglas de Limpieza Visual y Microcopy

1. **Cero Subtítulos Redundantes por Defecto:** Prohibido agregar párrafos descriptivos debajo de encabezados de página, encabezados de tarjeta o títulos de modal, así como píldoras decorativas encima de títulos principales. La estructura y las etiquetas hablan por sí solas.
2. **Textos Cortos y Accionables:** Botones de 1 a 3 palabras (*"Nueva factura"*, *"Emitir envío"*, *"Confirmar recepción"*, *"Descargar PDF"*, *"Importar Excel"*). Cero jerga técnica visible al cliente final.
3. **Superficies Neutras:** Jamás teñir el fondo completo de una tarjeta según su estado; el estado se comunica exclusivamente mediante un badge compacto de una palabra (`Borrador`, `Enviada`, `Recibida`, `Anulada`).
4. **Espacio Negativo Generoso:** En el Catálogo Público, dejar respiro amplio alrededor de cada fotografía `800×800` (padding interno mínimo `20px–28px`) para replicar la sensación de boutique de perfumería de `Ref_2.webp` y `Ref_3.webp`.

---

## 4. Patrones de Componentes y Vistas Clave

### A. Encabezado y Jerarquía de Botones (2 Niveles)
* **Encabezado de Vista (Panel Interno):** Título principal a la izquierda y máximo **1 botón Primario** + acciones secundarias discretas a la derecha.
* **Botón Primario (Nivel 1):** Fondo `--brand-primary` (`#022611`), texto blanco (`#FFFFFF`), bordes redondeados sutiles (`8px`). Reservado al CTA principal de la vista o confirmación de modal.
* **Botón Secundario / Operativo (Nivel 2):** Superficie `--bg-surface` (`#FFFFFF`) con borde `--border-subtle` (`#E7E4DC`) y texto `--text-primary`; el acento semántico o dorado se aplica únicamente al ícono.
* **Pestañas y Filtros:** Patrón *Segmented Control* en riel `--bg-surface-muted` con contador integrado entre paréntesis: `Originales (42)`, `Pendientes (3)` (sin números prefijados ni badges sólidos internos).

### B. Catálogo Digital Público (Sin Carrito y Sin Acceso Interno)
* **Barra Superior:** Banda limpia en `#022611` con `Logo_nombre_PNG.png` dorado a la izquierda y únicamente dos acciones discretas a la derecha: **Descargar PDF** (outline sutil dorado/marfil) y botón **WhatsApp** (ícono + texto breve). **Prohibido incluir íconos, botones o enlaces de acceso al panel Admin/Login** en el catálogo público (el panel interno se accede únicamente por URL directa `/admin` o `/login`).
* **Navegación de 4 Secciones:** *Segmented Control* en riel `#F3F1EC`: `Originales`, `Réplicas`, `Envases`, `Esencias`, acompañado de un buscador sobrio y filtros contextuales compactos (capacidad `30 / 60 / 100 ml` en *Envases*; género `Dama / Caballero / Unisex` y **familia olfativa** en *Originales*, *Réplicas* y *Esencias*).
* **Tarjeta Fotográfica (`Originales`, `Réplicas`, `Envases`):**
  * Sin carrito, sin párrafos largos ni botones invasivos sobre la foto.
  * Marco cuadrado `1:1` sobre `#FAF9F6` o `#FFFFFF` con borde fino `#E7E4DC` y la imagen WebP `800×800` transparente flotando con amplio espacio negativo.
  * Pie minimalista: marca en mayúsculas discretas (`11px`), nombre limpio del perfume y, opcionalmente en una línea discreta, su **familia olfativa** (o capacidad `100 ml` en *Envases*) y `Precio Público` a la derecha solo si está habilitado.
* **Ficha Editorial de Fragancia (Modal / Drawer al tocar tarjeta o esencia — inspirado en `Ref_1.webp`):**
  * Mantiene la cuadrícula ultra-limpia y despliega al hacer clic: foto ampliada a la izquierda (o arriba en móvil), marca + nombre en `Playfair Display`, etiqueta sobria de **familia olfativa** (y género / intensidad / ocasión si están cargados), **descripción breve del aroma** (1–2 líneas) y pirámide olfativa en 3 filas finamente separadas (`Salida — ...`, `Corazón — ...`, `Fondo — ...`), cerrando con botón discreto de consulta por WhatsApp.
* **Vista `Esencias`:** Listado editorial elegante en 2–3 columnas (1 columna en móvil) ordenado alfabéticamente con filtros por género (`Todos`, `Dama`, `Caballero`, `Unisex`) y **familia olfativa**; cada fila muestra el nombre y familia olfativa, y al hacer clic abre/expande la descripción del aroma y sus notas olfativas.

### C. Panel Admin y Factura Interna
* **Navegación:** Sidebar izquierdo sobrio en `#022611` (`232px` en escritorio, cajón desplegable en móvil) con isotipo `Logotipo_PNG.png` dorado arriba y 5 enlaces planos: `Resumen`, `Inventario`, `Facturas`, `Puntos de Venta`, `Catálogo & QR`.
* **Generador de Factura Interna:** Encabezado de 1 sola línea (`Nueva factura interna`, `FAC-0042`, badge inline `Borrador` a la izquierda; `Guardar borrador`, `PDF`, `Excel` a la derecha). Layout de 2 columnas debajo (izquierda: selector holgado de Punto de Venta, buscador rápido de ítems y tabla limpia con conmutador `g / kg` para esencias y acción sutil eliminar fila `×`; derecha: resumen fijo con conteo, total USD tabular, observaciones y el **único CTA primario** `#022611` `Emitir envío`).

### D. Panel Encargado de Punto de Venta (`branch_manager`)
* **Mobile-First Estricto:** Encabezado compacto `#022611` con isotipo oficial `Logotipo_PNG.png`, nombre de sucursal y un único ícono discreto de cerrar sesión; solo 2 vistas principales: `Envíos` e `Inventario`.
* **Aislamiento Visual Total:** Cero columnas, símbolos `$` o etiquetas monetarias en pantalla ni en comprobantes.
* **Recepción:** Tarjeta limpia por envío pendiente con listado de ítems/cantidades, campo opcional de observación y CTA primario único: `Confirmar recepción`.

### E. Estándar de Documentos PDF
* **Catálogo PDF:** Portada en fondo sólido `#022611` con logo y título en dorado `#EAC559`; páginas interiores sobre blanco/marfil limpio con encabezados discretos `#022611`, grilla 2×2 o 2×3 de alta legibilidad para frascos oscuros/vidrio y listado elegante a 2 columnas para esencias.
* **Factura Interna PDF:** Encabezado editorial con logo, bloque de metadatos (`Consecutivo`, `Fecha`, `Destino`, `Estado`), tabla minimalista con líneas horizontales finas, total USD destacado (solo Admin) y espacio formal de firmas (*Entrega Bodega* / *Recibe PDV*).

### F. Estados Obligatorios
* Toda pantalla con carga asíncrona implementa **Skeleton** neutro (`animate-pulse` en tonos `#F3F1EC`), **Estado Vacío** sobrio (ícono fino + mensaje corto + acción directa si aplica) y **Error Recuperable** con botón `Reintentar`.

---

## 5. Responsividad (Mobile-First)

* Breakpoints estándar Tailwind (`sm: 640px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`).
* **Objetivos táctiles:** mínimo `44×44px` en todos los botones, filtros y controles móviles.
* **Grilla Catálogo:** `2` columnas en móvil (`390px`) para ver 4 perfumes de un vistazo con elegancia, `3` en tablet y `4` en escritorio (`1440px`).
* **Tablas operativas:** En móvil se transforman en tarjetas compactas apiladas con acciones claras sin desbordamiento horizontal.
