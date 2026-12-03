# 03 — Sistema de Diseño UI y Microcopy: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Insumos base:** `Referencias/01_Marca_e_Identidad/` y `Referencias/02_Referencias_Visuales/`
* **Modo de tema:** <!-- Claro minimalista / Oscuro industrial / Dual -->
* **Última actualización:** 2026-12-02

> Estas directrices son obligatorias para toda creación o edición de pantallas, componentes y modales.

---

## 1. Paleta de Colores y Tokens

### Superficies y Neutros
| Token | Hex / Valor | Uso Exclusivo |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F8FAFC` | Fondo general de la aplicación |
| `--bg-surface` | `#FFFFFF` | Tarjetas, modales y paneles elevados |
| `--border-subtle` | `#E2E8F0` | Bordes limpios de tarjetas e inputs |
| `--text-primary` | `#0F172A` | Títulos, valores KPI y texto principal |
| `--text-secondary` | `#475569` | Etiquetas de apoyo y metadatos |

### Colores de Marca (Extraídos del Logotipo del Cliente)
| Token | Hex / Valor | Uso Exclusivo |
| :--- | :--- | :--- |
| `--brand-primary` | `<!-- #HEX -->` | Botón CTA principal, estado activo destacado |
| `--brand-primary-hover` | `<!-- #HEX -->` | Hover del CTA principal |
| `--brand-accent` | `<!-- #HEX -->` | Acentos puntuales e íconos destacados |

### Colores Semánticos de Estado (Solo en Badges Compactos e Íconos)
* **Éxito / Completado / Disponible:** Verde (`emerald-700` sobre `emerald-50` con borde `emerald-200`).
* **En Proceso / En Revisión:** Azul (`sky-700` sobre `sky-50` con borde `sky-200`).
* **Pendiente / Advertencia:** Ámbar (`amber-800` sobre `amber-50` con borde `amber-200`).
* **Error / Crítico / Rechazado:** Rojo (`rose-700` sobre `rose-50` con borde `rose-200`).

---

## 2. Tipografía y Jerarquía Visual

* **Fuente Display (Títulos y KPIs):** `<!-- Ej: Outfit / Inter / Plus Jakarta Sans -->`
* **Fuente Cuerpo (Tablas, formularios, texto):** `<!-- Ej: Inter / Plus Jakarta Sans -->`
* **Contraste mínimo:** WCAG 2.1 AA (`>= 4.5:1` en texto normal, `>= 3:1` en texto grande y controles).

---

## 3. Reglas de Limpieza Visual y Microcopy

1. **Cero Subtítulos Redundantes por Defecto:** No colocar párrafos explicativos debajo de encabezados de página, tarjetas o modales, ni píldoras decorativas encima de títulos principales. Si un caso excepcional requiere aclaración, consultar antes al usuario.
2. **Textos Cortos y Accionables:** Botones de 1 a 3 palabras (*"Guardar"*, *"Nuevo pedido"*, *"Aprobar"*). Cero jerga técnica visible al cliente final.
3. **Superficies Neutras:** Nunca teñir el fondo completo de una tarjeta según su estado; comunicar el estado exclusivamente mediante un badge compacto.

---

## 4. Patrones de Componentes Estándar

* **Encabezado de Vista:** Contenedor limpio con título principal a la izquierda y máximo **1 botón primario** + acciones secundarias neutras a la derecha.
* **Jerarquía de Botones (2 Niveles):**
  1. **Primario (Nivel 1):** Relleno con `--brand-primary`, reservado exclusivamente al CTA principal de la vista o confirmación de modal.
  2. **Secundario / Operativo (Nivel 2):** Superficie neutra con borde sutil; el color semántico se aplica únicamente al ícono.
* **Pestañas y Filtros:** Patrón *Segmented Control* en riel neutro con contador integrado entre paréntesis: `Pendientes (4)` (sin numeración prefijada ni badges sólidos internos).
* **Estados Obligatorios:** Toda vista con datos debe contemplar estado *Cargando (Skeleton)*, *Vacío (Empty State claro)* y *Error recuperable*.

---

## 5. Responsividad (Mobile-First)

* Breakpoints estándar (`sm: 640px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`).
* En móvil: objetivos táctiles mínimos de `44x44px`, tablas convertibles a tarjetas o scroll horizontal controlado y navegación inferior o cajón limpio.
