# 05 — Backlog de Tareas Atómicas, Plan de QA y UAT: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Objetivo:** Ejecutar el desarrollo en tareas atómicas de **15 a 45 minutos**, verificables de forma independiente, manteniendo trazabilidad real del avance.

---

## 1. Backlog de Ejecución por Hitos

> **Convención:** `[ ]` Pendiente · `[/]` En progreso · `[x]` Completada y verificada en local/CI

### Hito 0 — Setup y Entornos (Fase 3)
* [ ] `T0.1` Configurar esqueleto del proyecto, tipado estricto, linter y runner de pruebas.
* [ ] `T0.2` Configurar `.env.example`, emulador local / Docker Compose y script de seed inicial.
* [ ] `T0.3` Activar workflow CI en GitHub Actions y validar primer PR en verde.

### Hito 1 — Autenticación, Roles y Base de Datos
* [ ] `T1.1` Definir esquema de base de datos / reglas de seguridad iniciales y script de seed.
* [ ] `T1.2` Implementar flujo de autenticación y middleware/reglas de RBAC.
* [ ] `T1.3` Escribir pruebas unitarias de permisos y anti-escalamiento de privilegios.

### Hito 2 — Módulo Funcional Principal (Core)
* [ ] `T2.1` <!-- Tarea atómica concreta (15-45 min) -->
* [ ] `T2.2` <!-- Pruebas unitarias de lógica crítica del Hito 2 -->

### Hito 3 — Integración UI, Reportes y Cierre de MVP
* [ ] `T3.1` <!-- Conectar vistas aplicando docs/03_DESIGN_SYSTEM.md -->
* [ ] `T3.2` <!-- Exportaciones sanitizadas / reportes clave -->

---

## 2. Plan de Pruebas Obligatorias (Lógica Crítica y Seguridad)

| ID | Módulo / Regla | Escenario de Prueba (Entrada → Proceso) | Resultado Esperado | Tipo | Estado |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `QA-01` | Seguridad RBAC | Usuario sin privilegios intenta acceder a datos financieros/admin | Respuesta `403` / `PERMISSION_DENIED`; cero fuga de datos | Unit / Reglas BD | `[ ]` |
| `QA-02` | Lógica Crítica | <!-- Ej: Despacho de stock / Cálculo de precios --> | <!-- Resultado exacto esperado --> | Unit | `[ ]` |
| `QA-03` | Caso Borde | <!-- Ej: Cantidad negativa / Campo vacío / Odómetro menor --> | Error controlado `400`; BD sin alterar | Unit / API | `[ ]` |
| `QA-04` | Flujo E2E UI | Recorrido completo en escritorio y móvil (Browser / Playwright) | Sin errores de consola ni red; fidelidad a `03_DESIGN_SYSTEM.md` | E2E Visual | `[ ]` |

---

## 3. Checklist de Pruebas de Aceptación del Cliente (UAT en Staging — Fase 6)

* **URL Staging:** `<!-- https://... -->`
* **Fecha de envío al cliente:** `<!-- YYYY-MM-DD -->`

| # | Flujo a Validar por el Cliente | Resultado | Observaciones (Bug vs. Mejora Fase 2) |
| :-: | :--- | :---: | :--- |
| 1 | Inicio de sesión y permisos correctos por cada rol | `[ ]` | |
| 2 | Creación, consulta y edición del flujo principal | `[ ]` | |
| 3 | Cálculos, reportes y exportaciones coinciden con `Referencias/` | `[ ]` | |
| 4 | Uso cómodo en celular y computadora | `[ ]` | |

* **Aprobación UAT del cliente:** _____________________ · **Fecha:** _____________________
