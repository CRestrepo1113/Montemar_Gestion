# Montemar_Gestion — Constitución Operativa y Reglas del Agente

Este documento rige toda creación, modificación o corrección en **Montemar_Gestion** (Cliente: **Montemar Parfums** | Arquetipo: **Golden Path A — Next.js Static PWA + Firebase Spark + Cloudinary Free**, ver [`ADR-001`](docs/adr/ADR-001-seleccion-stack.md)). Antes de escribir código o editar vistas, consulta el documento rector correspondiente bajo demanda:

## 1. Documentos Rectores (Fuente Única de Verdad)

1. **[PRD y Reglas de Negocio](docs/01_PRD.md):** Alcance MoSCoW v1, roles (`admin`, `branch_manager`, `public`), historias y reglas `RN-01`–`RN-10`.
2. **[Arquitectura y Entornos](docs/02_ARCHITECTURE.md) y [ADR-001](docs/adr/ADR-001-seleccion-stack.md):** Stack aprobado, colecciones segregadas en Firestore, transacciones ACID, `MediaStorageAdapter` (Cloudinary Free) y 3 entornos (`Local` / `Staging` / `Prod`).
3. **[Sistema de Diseño UI](docs/03_DESIGN_SYSTEM.md):** Paleta oficial (`#022611` + `#EAC559`), estética *Editorial de Lujo Montemar*, jerarquía limpia y cero subtexto redundante.
4. **[Protocolo de Seguridad](docs/04_SECURITY_PROTOCOL.md):** Matriz RBAC en `firestore.rules`, aislamiento financiero total, anti-escalamiento, preset endurecido de Cloudinary y controles OWASP ASVS.
5. **[Backlog de Tareas y QA](docs/05_TASKS_AND_QA.md):** Tareas atómicas de 15–45 min (`T0.1`–`T5.4`), pruebas críticas `QA-01`–`QA-09` y checklist UAT.
6. **[Runbook y Entrega](docs/06_RUNBOOK_HANDOFF.md):** Despliegue Firebase Hosting, variables de entorno, backups y manual de cliente.

---

## 2. Reglas Operativas Innegociables

* **Principio Spec-First:** Si cambia una regla de negocio, colección o permiso, actualiza primero el documento correspondiente en `docs/` antes o junto con el código.
* **Control de Versiones:** Nunca desarrolles directamente sobre `main`. Usa ramas cortas (`feature/<id>-<slug>` o `fix/<slug>`) y commits semánticos (`feat:`, `fix:`, `docs:`, `test:`, `security:`).
* **Aislamiento Financiero Estricto:** `PRECIO 1`, costos y totales USD viven únicamente en `inventory_costs` e `invoices` (solo `admin` en `firestore.rules`). Jamás expongas montos a `branch_manager` ni al catálogo público.
* **Aislamiento de Entornos y Secretos:**
  * Prohibido hardcodear credenciales, `CLOUDINARY_API_SECRET` o IDs de otros proyectos/clientes.
  * Si faltan variables de entorno requeridas, la app debe fallar de forma segura — jamás usar credenciales de respaldo.
  * Nunca ejecutar comandos CLI o despliegues contra **Producción** (`montemar-prod`) sin confirmación humana explícita.
* **Seguridad de Dependencias (Anti-Slopsquatting):** Usar `exceljs` (prohibido instalar `xlsx@0.18.5`). Verifica existencia oficial, mantenimiento y licencia en npm antes de añadir paquetes.
* **Integridad y Exportaciones:** Las esencias se almacenan internamente en gramos (`g`) con cálculo proporcional determinista a 2 decimales USD. Toda exportación `.xlsx` sanitiza fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
* **Limpieza Visual:** Respeta estrictamente `docs/03_DESIGN_SYSTEM.md`. No agregues subtítulos ni píldoras decorativas innecesarias.

---

## 3. Control de Calidad Obligatorio Antes de Cerrar Cualquier Tarea

Ninguna tarea se reporta como completada hasta verificar en local:

1. **Pruebas críticas y reglas BD en verde:**
   * Comando: `npm test` *(y `npm run test:rules` contra Firebase Emulator al tocar `firestore.rules` — activar en `T0.1`)*
2. **Tipado y Linter sin errores:**
   * Comando: `npx tsc --noEmit && npm run lint`
3. **Compilación limpia (Build estático):**
   * Comando: `npm run build`
4. **Higiene documental:** Marcar como `[x]` las tareas cerradas en `docs/05_TASKS_AND_QA.md` y confirmar que `git status` no incluye archivos `.env`, temporales ni binarios no deseados.
