# 01 — Documento de Requisitos de Producto (PRD): Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Versión del PRD:** v1.0 (Borrador / Aprobado)
* **Fecha:** 2026-12-02
* **Estado:** Fase 1 — Pendiente de Aprobación

---

## 1. Problema de Negocio y Objetivo

* **Situación actual (Dolor):** <!-- Describe cómo trabaja hoy la empresa y qué problema concreto cuesta tiempo, dinero o errores. -->
* **Solución propuesta:** <!-- Qué hará el sistema en 2–3 frases claras. -->
* **Métricas de éxito (KPIs):** <!-- Ej: Reducir en 50% el tiempo de armado de pedidos; eliminar errores de stock negativo. -->

---

## 2. Usuarios, Roles y Alcance de Acceso

| Rol | Descripción Operativa | Dispositivo Principal | Restricciones Clave |
| :--- | :--- | :--- | :--- |
| `SuperAdmin / Dueño` | <!-- Ej: Control total, finanzas, aprobación de cuentas --> | PC / Móvil | <!-- Ninguna --> |
| `Operador / Staff` | <!-- Ej: Gestión operativa sin ver costos ni utilidades --> | PC / Tablet | <!-- Sin acceso a datos financieros --> |
| `Cliente / Externo` | <!-- Ej: Consulta catálogo y solicita pedidos --> | Móvil | <!-- Solo sus propios registros --> |

---

## 3. Alcance de la Versión 1.0 (Priorización MoSCoW)

### Must Have (Imprescindibles para salir a Producción)
* [ ] M1: <!-- Requisito obligatorio -->
* [ ] M2: <!-- Requisito obligatorio -->

### Should Have (Importantes, si el tiempo/alcance lo permite)
* [ ] S1: <!-- Requisito deseable -->

### Could Have (Mejoras opcionales)
* [ ] C1: <!-- Opcional -->

### Won't Have en v1.0 (Explícitamente FUERA de alcance — Control de Scope Creep)
* ❌ W1: <!-- Ej: Facturación electrónica directa ante hacienda (evaluar en Fase 2) -->
* ❌ W2: <!-- Ej: App nativa en App Store / Play Store -->

---

## 4. Historias de Usuario y Criterios de Aceptación

### Módulo 1: <!-- Nombre del Módulo -->
* **HU-1.1:** Como `[ROL]`, quiero `[ACCIÓN]` para `[BENEFICIO]`.
  * **Criterio de Aceptación 1:** Dado `[estado inicial]`, cuando `[acción]`, entonces `[resultado verificable]`.
  * **Criterio de Aceptación 2 (Caso borde / error):** Si `[condición inválida]`, el sistema rechaza la operación con un mensaje claro sin alterar datos.

---

## 5. Reglas de Negocio Innegociables

1. **RN-01:** <!-- Ej: El stock de inventario nunca puede quedar negativo tras un despacho. -->
2. **RN-02:** <!-- Ej: Ningún usuario en estado "pendiente" puede ver precios ni listas mayoristas. -->
3. **RN-03:** <!-- Ej: Los cálculos monetarios deben redondearse de forma determinista a 2 decimales. -->

---

## 6. Requisitos No Funcionales

* **Rendimiento:** Tiempo de carga inicial `< 3s` en red 4G móvil.
* **Disponibilidad / Offline:** <!-- Ej: Solo online / PWA con lectura cacheada / Offline-first -->
* **Presupuesto operativo mensual objetivo:** <!-- Ej: <= $20 USD/mes -->
* **Idioma y localización:** Español, moneda `[COP / MXN / USD]`, zona horaria `[America/Bogota / ...]`.

---

## 7. Aprobación de Gate 1

* **Revisado por:** _____________________
* **Fecha de aprobación:** _____________________
