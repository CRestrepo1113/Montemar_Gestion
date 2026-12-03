# 02 — Arquitectura Técnica y Entornos: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Arquetipo elegido:** Por definir en Fase 1 (Golden Path A/B/C o Excepción ADR-001) *(Golden Path A / B / C o Excepción documentada en `docs/adr/ADR-001`)*
* **Última actualización:** 2026-12-02

---

## 1. Resumen del Stack Tecnológico

| Capa | Tecnología Elegida | Versión / Estándar | Justificación Breve |
| :--- | :--- | :--- | :--- |
| **Frontend / UI** | <!-- Ej: React + Vite + Tailwind / Next.js --> | TypeScript `strict: true` | <!-- Por qué --> |
| **Backend / API** | <!-- Ej: Firebase / NestJS / FastAPI --> | <!-- vX --> | <!-- Por qué --> |
| **Base de Datos** | <!-- Ej: Cloud Firestore / PostgreSQL 15+ / SQLite --> | <!-- vX --> | <!-- Integridad / costo --> |
| **Autenticación** | <!-- Ej: Firebase Auth / JWT + bcrypt --> | <!-- Estándar --> | <!-- Por qué --> |
| **Almacenamiento** | <!-- Ej: Firebase Storage / Cloud Storage / Local --> | <!-- --> | <!-- Por qué --> |
| **Testing** | <!-- Ej: Vitest + Rules Emulator / Jest / Pytest + Playwright --> | <!-- --> | <!-- Cobertura crítica --> |
| **Hosting / Infra** | <!-- Ej: Firebase Hosting / Cloud Run / Render / Local --> | <!-- --> | <!-- Costo estimado/mes --> |

> **Decisiones Arquitectónicas (ADRs):** Consultar la carpeta [`docs/adr/`](./adr/) para el registro histórico de trade-offs y excepciones al Golden Path.

---

## 2. Diagrama de Arquitectura

```mermaid
flowchart LR
    U["Usuario (Móvil / PC)"] --> FE["Frontend / UI"]
    FE --> AUTH["Autenticación y RBAC"]
    FE --> API["Backend / Reglas de Negocio"]
    API --> DB[("Base de Datos")]
    API --> ST["Almacenamiento de Archivos"]
```

---

## 3. Modelo de Datos y Entidades Principales

<!-- Documenta aquí tablas SQL o colecciones Firestore, claves primarias, relaciones críticas e índices obligatorios. -->

| Entidad / Colección | Campos Clave | Relaciones / Índices | Sensibilidad |
| :--- | :--- | :--- | :--- |
| `users` / `clientes` | `id`, `email`, `role`, `status` | Índice único en `email` | Media (PII) |
| <!-- Entidad 2 --> | <!-- Campos --> | <!-- Relaciones --> | <!-- Pública / Privada / Financiera --> |

---

## 4. Contratos de API / Operaciones Críticas

<!-- Lista los endpoints principales o servicios de dominio con sus entradas, salidas, roles permitidos y códigos de error esperados. -->

| Operación / Endpoint | Método | Roles Permitidos | Validación de Entrada | Efecto Atómico |
| :--- | :--- | :--- | :--- | :--- |
| `/api/v1/health` | `GET` | Público | N/A | Verifica servicio + BD |
| <!-- Endpoint --> | <!-- POST/PATCH --> | <!-- Roles --> | <!-- Schema Zod/Pydantic --> | <!-- Transacción --> |

---

## 5. Estrategia de 3 Entornos (Aislamiento Total)

| Entorno | Proyecto / URL / Destino | Base de Datos | Variables de Entorno | Despliegue |
| :--- | :--- | :--- | :--- | :--- |
| **Local (Dev)** | `http://localhost:PORT` | Emulador local / Docker Compose | `.env.local` (ignorado en Git) | Manual local |
| **Staging / Preview** | `<!-- URL Staging -->` | `<cliente>-staging` | GitHub Secrets (`STAGING_*`) | Automático en PR / `staging` |
| **Producción** | `<!-- URL Prod -->` | `<cliente>-prod` | GitHub Secrets (`PROD_*`) | Desde `main` con CI verde + aprobación |

---

## 6. Estimación de Costos Operativos para el Cliente

* **Nivel inicial (tráfico actual):** `<!-- Ej: $0 - $15 USD/mes -->`
* **Límites del tier gratuito y alertas:** Configurar Budget Alert al 50%, 80% y 100% del presupuesto mensual en la consola del proveedor.
* **Titularidad de cuentas:** `<!-- Indicar si el proyecto cloud está a nombre del cliente o aislado por cliente -->`
