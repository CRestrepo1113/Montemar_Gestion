# 06 — Runbook Operativo y Entrega al Cliente (Handoff): Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Versión en Producción:** `v1.0.0`
* **Fecha de Release:** `<!-- YYYY-MM-DD -->`

---

## 1. Inventario de Servicios y Accesos en Producción

| Componente | Proveedor / Plataforma | Proyecto / URL Producción | Cuenta Propietaria |
| :--- | :--- | :--- | :--- |
| Repositorio Código | GitHub | `<!-- https://github.com/... -->` | <!-- Propietario --> |
| Frontend / Web | <!-- Firebase Hosting / Vercel --> | `<!-- https://... -->` | <!-- Cliente / Aislado --> |
| Backend / API | <!-- Cloud Run / Render / N/A --> | `<!-- https://... -->` | <!-- Cliente / Aislado --> |
| Base de Datos | <!-- Firestore / PostgreSQL --> | `<!-- Nombre proyecto/instancia -->` | <!-- Cliente / Aislado --> |

> **Regla:** Nunca escribir contraseñas ni llaves privadas en este archivo; referenciar únicamente el gestor de secretos o la consola del proveedor.

---

## 2. Checklist Pre-Despliegue a Producción

* [ ] UAT aprobado por el cliente en `Staging` (Gate 6).
* [ ] Pull Request hacia `main` con CI 100% en verde (`typecheck`, `lint`, `tests`, `build`, `audit`, `gitleaks`).
* [ ] Variables de entorno y secretos de **Producción** verificados (aislados de Staging/Dev).
* [ ] Reglas de seguridad e índices de BD desplegados y verificados.
* [ ] Alertas de presupuesto (*Budget Alerts*) y backups automáticos activados.
* [ ] Tag de versión creado (`git tag -a v1.0.0 -m "Release v1.0.0"`).

---

## 3. Procedimiento de Despliegue y Rollback

### Despliegue Estándar
1. Fusionar PR aprobado hacia `main`.
2. Verificar ejecución automática del pipeline de despliegue (o ejecutar comando autorizado con confirmación manual).
3. Ejecutar **Smoke Test Post-Despliegue** (Sección 4).

### Procedimiento de Rollback (Si ocurre un fallo crítico)
1. **Frontend (Firebase Hosting / Vercel):** Revertir a la versión estable anterior desde la consola (*Release History → Rollback*) o re-desplegar el tag git anterior (`git checkout vX.Y.Z`).
2. **Backend (Cloud Run / Render):** Redirigir 100% del tráfico a la revisión previa estable.
3. **Base de Datos:** Restaurar desde el último backup automático previo a la migración (nunca ejecutar migraciones destructivas sin respaldo previo).

---

## 4. Smoke Test Post-Despliegue (Producción)

* [ ] Carga de página principal sin errores en consola del navegador ni HTTPS roto.
* [ ] Inicio de sesión funcional con cuenta de prueba/administrador.
* [ ] Operación de lectura/escritura básica verificada (y dato de prueba limpiado).
* [ ] Confirmado bloqueo de acceso no autorizado a vistas/datos restringidos.

---

## 5. Manual Rápido para el Cliente y Soporte

* **Guía de uso diario:** <!-- Enlazar manual PDF/video o resumir los 4 pasos clave de operación diaria para cada rol. -->
* **Respaldos y frecuencia:** <!-- Ej: Backup diario automático con retención de 14 días. -->
* **Canal de soporte y ventana de respuesta:** <!-- Indicar canal oficial para reportar incidentes y alcance de garantía vs. nuevas funcionalidades. -->
