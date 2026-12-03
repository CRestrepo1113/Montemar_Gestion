# 04 — Protocolo de Seguridad y Privacidad: Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Estándar Base:** OWASP ASVS (Nivel 1 / Nivel 2 para datos sensibles) + NIST SSDF (SP 800-218 / 218A)
* **Última actualización:** 2026-12-02

> **Principio Rector:** Toda regla de autorización debe cumplirse en el servidor (API/Guards/RLS) o en reglas nativas de BD (`firestore.rules`). Ocultar elementos en la interfaz gráfica **NO** es seguridad.

---

## 1. Matriz de Permisos y Protección de Datos (RBAC)

| Recurso / Tabla / Colección | Público (Sin login) | Usuario Estándar | Staff / Operador | Admin / Dueño | Datos Sensibles / Reglas |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `public_catalog` *(ejemplo)* | Lectura | Lectura | Lectura | CRUD | **PROHIBIDO** incluir precios internos o costos |
| `users` / `profiles` | ❌ | Solo propio doc (campos no privilegiados) | Lectura limitada | CRUD | Bloquear auto-edición de `role`, `status`, `permissions` |
| `finanzas` / `costos` | ❌ | ❌ | ❌ | CRUD | Segregación estricta solo Admin/Dueño |
| <!-- Recurso adicional --> | ❌ | <!-- Permiso --> | <!-- Permiso --> | CRUD | <!-- Regla --> |

---

## 2. Reglas Anti-Escalamiento de Privilegios

1. **Registro seguro:** Todo registro público crea el usuario con el rol de menor privilegio y/o estado `pendiente`, verificado en servidor o `firestore.rules`.
2. **Campos inmutables por el propio usuario:** Prohibido permitir que un usuario modifique por API/SDK sus propios campos de autorización (`rol`, `estado_acceso`, `assigned_branches`, `saldo`, `plan`).
3. **Higiene de caché local:** Al cerrar sesión o detectar revocación de permisos, purgar inmediatamente `localStorage`, `sessionStorage` e `IndexedDB`.

---

## 3. Secretos, Entornos y Cadena de Suministro

* **Cero secretos en el repositorio:** Todas las claves viven en `.env.local` (ignorado) o en GitHub Secrets / Secret Manager.
* **Validación de dependencias (Anti-Slopsquatting):** Antes de añadir un paquete nuevo sugerido por IA, confirmar nombre exacto, repositorio oficial y descargas legítimas en npm/PyPI. Ejecutar `npm audit` o `pip-audit` en CI.
* **Escaneo de secretos:** Gitleaks habilitado en GitHub Actions para impedir commits accidentales de credenciales.

---

## 4. Validación de Entradas y Sanitización de Salidas

* **Validación de esquemas:** Validar todas las entradas del usuario y webhooks en el límite del sistema (Zod en TypeScript / Pydantic en Python). Validar montos, porcentajes y cantidades como números finitos no negativos.
* **Prevención de Inyecciones:** Consultas parametrizadas (ORM / prepared statements), cero concatenación SQL, evitar `dangerouslySetInnerHTML` o sanitizar con DOMPurify.
* **Exportaciones Excel / CSV seguras:** Toda celda de texto exportada debe pasar por sanitización contra *Formula Injection* (prefijar con `'` si inicia con `=`, `+`, `-`, `@`, `\t` o `\r`).

---

## 5. Checklist de Auditoría Pre-Staging (Gate 5)

* [ ] Ninguna regla abierta (`allow read, write: if true` o endpoints sin guard de autenticación).
* [ ] Pruebas automatizadas confirman que un rol no autorizado recibe `403 Forbidden` / `PERMISSION_DENIED` al intentar leer datos financieros o ajenos.
* [ ] Sin credenciales hardcodeadas ni archivos `.env` rastreados por Git (`git ls-files | findstr .env`).
* [ ] `npm audit` / `pip-audit` sin vulnerabilidades Críticas ni Altas sin mitigar.
* [ ] Headers de seguridad / CORS restringidos a los dominios autorizados de Staging y Producción.
* [ ] Exportaciones y formularios validados contra entradas maliciosas y casos borde.
