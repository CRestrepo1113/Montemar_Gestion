# Montemar_Gestion — Constitución Operativa y Reglas del Agente

Este documento rige toda creación, modificación o corrección en **Montemar_Gestion** (Cliente: **Montemar Parfums** | Arquetipo: **Por definir en Fase 1 (Golden Path A/B/C o Excepción ADR-001)**). Antes de escribir código o editar vistas, consulta el documento rector correspondiente bajo demanda:

## 1. Documentos Rectores (Fuente Única de Verdad)

1. **[PRD y Reglas de Negocio](docs/01_PRD.md):** Alcance MoSCoW, roles, historias de usuario y criterios de aceptación.
2. **[Arquitectura y Entornos](docs/02_ARCHITECTURE.md) y [ADRs](docs/adr/):** Stack aprobado, modelo de datos, contratos API y aislamiento `Local` / `Staging` / `Prod`.
3. **[Sistema de Diseño UI](docs/03_DESIGN_SYSTEM.md):** Paleta de marca extraída de `Referencias/`, tipografía, jerarquía de botones/tarjetas y microcopy limpio.
4. **[Protocolo de Seguridad](docs/04_SECURITY_PROTOCOL.md):** Matriz RBAC/permisos, reglas de BD, anti-escalamiento, manejo de secretos y controles OWASP ASVS.
5. **[Backlog de Tareas y QA](docs/05_TASKS_AND_QA.md):** Tareas atómicas de 15–45 min, casos de prueba obligatorios y checklist UAT.
6. **[Runbook y Entrega](docs/06_RUNBOOK_HANDOFF.md):** Despliegue, variables de entorno, backups, rollback y manual de cliente.

---

## 2. Reglas Operativas Innegociables

* **Principio Spec-First:** Si cambia una regla de negocio, modelo de datos o permiso, actualiza primero el documento correspondiente en `docs/` antes o junto con el código.
* **Control de Versiones:** Nunca desarrolles directamente sobre `main`. Crea ramas cortas (`feature/<id>-<slug>` o `fix/<slug>`) y usa commits semánticos (`feat:`, `fix:`, `docs:`, `test:`, `security:`).
* **Aislamiento de Entornos y Secretos:**
  * Prohibido hardcodear API keys, contraseñas, tokens o IDs de otros proyectos/clientes.
  * Si faltan variables de entorno requeridas, la aplicación debe fallar o deshabilitarse de forma segura — jamás usar credenciales de respaldo.
  * Nunca apuntar scripts o CLI de desarrollo hacia el entorno de **Producción** sin confirmación humana explícita.
* **Seguridad de Dependencias (Anti-Slopsquatting):** Verifica que todo paquete nuevo exista en el registro oficial (npm/PyPI), tenga mantenimiento activo y licencia compatible antes de instalarlo.
* **Protección de Datos y Exportaciones:** Toda autorización real debe aplicarse en el servidor o en reglas de BD (nunca solo ocultando botones en UI). Toda exportación CSV/Excel debe sanitizar celdas contra inyección de fórmulas (`=`, `+`, `-`, `@`).
* **Limpieza Visual:** Respeta estrictamente `docs/03_DESIGN_SYSTEM.md`. No agregues subtítulos ni etiquetas decorativas innecesarias sin autorización explícita del usuario.

---

## 3. Control de Calidad Obligatorio Antes de Cerrar Cualquier Tarea

Ninguna tarea se reporta como completada hasta verificar en local:

1. **Pruebas críticas en verde:** Ejecutar pruebas unitarias de lógica de negocio, permisos y reglas de BD.
   * Comando: `<!-- COMPLETAR EN FASE 3: ej. npm test / pytest -->`
2. **Tipado y Linter sin errores:**
   * Comando: `<!-- COMPLETAR EN FASE 3: ej. npx tsc --noEmit && npm run lint / ruff check . -->`
3. **Compilación limpia (Build):**
   * Comando: `<!-- COMPLETAR EN FASE 3: ej. npm run build -->`
4. **Higiene documental:** Marcar como `[x]` las tareas cerradas en `docs/05_TASKS_AND_QA.md` y confirmar que `git status` no incluye archivos `.env`, temporales ni binarios no deseados.
