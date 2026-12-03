# Catálogo de Endpoints API — Mabel IA

> **Estado**: alineado al 2026-05-24 · commit `899bd44` (branch `feat/student-redesign`)
> **Fuente de verdad**: este archivo + `backend/app/routers/*.py` + `backend/app/schemas/*.py` + `backend/app/middleware/auth.py`
> **Cómo regenerar**: ver §"Regenerar este catálogo" al final.

Este documento es el catálogo verificable de cada endpoint REST expuesto por el backend FastAPI (Mabel-IA). Cubre las 12 áreas estudiante/sistema y las 7 áreas admin (Fases 1-8.1 implementadas).

---

## Convenciones globales

- **Prefix raíz**: todos los routers están registrados con prefijo `/api/v1/` desde `backend/app/main.py` (líneas 72-92).
- **Auth**: `Authorization: Bearer <JWT>` salvo donde se indique "pública".
  - `get_current_user` (middleware/auth.py:84, con las comprobaciones en `_authenticate`, :23): decodifica HS256, rechaza si usuario fue eliminado (`deleted_at`) o si fue deshabilitado vía admin panel (`disabled_at` → HTTP 403 "Cuenta deshabilitada"). Desde el 2026-10-17 (SEG-07, migración 015) rechaza también con **401 «Token inválido»** el token cuya versión de sesión (`ver`) no es la de la cuenta (`users.token_version`): cambiar o restablecer la contraseña la sube y cierra así todas las sesiones abiertas. Un token sin `ver` (los emitidos antes del despliegue) vale como versión 0, y un `ver` que no es un entero se rechaza. La versión se lee de la fila que ya carga, sin otra consulta. Comprueba la versión antes que la cuenta deshabilitada: una sesión cerrada por un cambio de contraseña responde 401, no 403.
  - `get_current_session` (middleware/auth.py): hermana de `get_current_user`, que devuelve además cuándo vence el token (`CurrentSession(user, expires_at)`). Las dos pasan por el mismo ayudante, `_authenticate`, que decodifica el token una sola vez y hace todas las comprobaciones. Solo la usa `PUT /auth/change-password`, para que el token nuevo venza cuando vencía el anterior.
  - `require_role(role)` (middleware/auth.py:118): exige `current_user.role == role`. Aliases: `require_admin = require_role("admin")` (auth.py:143).
  - `require_roles(*roles)` (middleware/auth.py:146): variante multi-rol, para los endpoints que sirven al administrador técnico **y** al revisor clínico viendo cada uno una porción distinta de la misma respuesta. Alias: `require_admin_or_reviewer = require_roles("admin", "clinical_reviewer")` (auth.py:167). Existe aparte de `require_role` para no tocar sus decenas de puntos de llamada.
  - `require_consent` (middleware/auth.py:170): exige `consent_status == "ok"`; las cuentas de **personal** (`admin` y `clinical_reviewer`) pasan siempre. Nombrar al revisor aquí no es cosmético: una cuenta de estudiante promovida conserva sus consentimientos viejos, y si el suyo quedó obsoleto o revocado se quedaría rebotada en `/consent-required` sin manera de salir.
- **Content-Type**: `application/json` por defecto. Excepciones: `text/event-stream` (SSE) para `POST /sessions/{id}/messages` y, desde el 2026-10-17, `POST /sessions/{id}/greeting`. Sus errores previos al stream (404, 403, 409, 429) siguen en JSON.
- **Errores estándar**: `{"detail": "string"}` con el status code apropiado.
- **El contrato publicado** (desde el 2026-11-03, cambio `contratos-en-las-fronteras`): el documento OpenAPI de la aplicación está en `frontend/src/api/generado/openapi.json`, y es la referencia exacta de cada respuesta; este catálogo explica el porqué. Se regenera con `python -m scripts.exportar_openapi` (desde `backend/`) y una prueba falla si se olvida. En él, **un campo requerido es un campo que llega siempre**, con su valor o con `null`; las únicas claves que pueden faltar son las de las respuestas que lo dicen (el Resumen, `/llm/health` y los eventos del chat).
- **Vocabularios cerrados** (`backend/app/schemas/vocabularios.py`): el contrato publica sus valores como `enum`, y son los mismos en peticiones, respuestas y filtros.

  | Campo | Valores |
  |---|---|
  | `role` (cuentas) | `student`, `admin`, `clinical_reviewer`; al cambiar el rol desde el panel, solo `student` o `clinical_reviewer` |
  | `actor_role` (bitácora) | `admin`, `student`, `system`, `clinical_reviewer` |
  | `status` de un evento de seguridad | `active`, `reviewed`, `resolved`; las transiciones del panel, `reviewed` o `resolved` |
  | `status` de un reporte | `open`, `triaged`, `resolved`, `dismissed`; las transiciones del panel, sin `open` |
  | `reason` de un reporte | `hallucination`, `harmful`, `privacy`, `low_empathy`, `other` |
  | `status` de una versión del consentimiento | `draft`, `active`, `archived` |
  | `role` de un mensaje | `system`, `user`, `assistant` |
  | `preferred_chat_mode` | `chat`, `avatar` |
  | `consent_status` / `status` del estado del consentimiento | `ok`, `no_consent`, `revoked`, `new_version_required` |
  | `al_apagar_historial`, y `behavior` de apagar el historial | `soft_hide`, `hard_delete` |
  | `reason` de un enlace de recuperación inválido | `invalid`, `expired` |
  | `status` de «Estado del sistema» | `ok`, `fail`, `warn`, `na` |
  | `action` de las acciones masivas | `disable`, `enable`, `delete` |

  Siguen como texto, a propósito: `event_type` de los eventos, `action` de la bitácora, el estado y el rol de las notas, el id del motor (`provider`) y el alcance del consentimiento en las respuestas (`docs/BACKEND_SERVICES.md` §1.bis).
- **JWT**: emitido por `AuthService.login` y, desde el 2026-10-17, por `PUT /auth/change-password` (el token nuevo del dispositivo que cambia la contraseña). Firmado con HS256 y `JWT_SECRET`. Claims: `sub = user.id` (UUID string), `role`, `ver` (versión de sesión de la cuenta, `users.token_version`; obligatoria en `AuthService.create_jwt`) y `exp` (24 h, o 7 días con «recordarme»).
- **CORS**: orígenes permitidos vía `settings.cors_origins_list` (env `CORS_ORIGINS`, default `http://localhost:5173`).
- **Cabeceras de seguridad (SEG-08a, 2026-10-17)**: toda respuesta —la API, el documento de la SPA, `sw.js`, los errores y las redirecciones— lleva `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` y una `Content-Security-Policy`; con `CANONICAL_HOST` configurado, también `Strict-Transport-Security`. Las pone `CabecerasDeSeguridadMiddleware` (`docs/BACKEND_SERVICES.md` §6; cómo comprobarlas, `docs/DEPLOY_RUNBOOK.md` §3.9). Queda fuera el 500 de una excepción no controlada.
- **Tope al cuerpo de las peticiones (D16 de `sesion-y-cabeceras`, 2026-10-17)**: una petición cuyo cuerpo pase de **128 KiB** recibe un **413** `{"detail": "La solicitud es demasiado grande."}`, con `Connection: close`, sin que ninguna ruta lea el cuerpo. Una ruta tiene tope propio: `POST /sessions/{id}/messages` (**1 MiB**, por el `contexto` del chat sin historial); hasta el 2026-10-18 había otra, la importación de los instrumentos del estudio, que retiró `retiro-del-estudio`. Vale con y sin `Content-Length`, en toda ruta, también en las que no leen el cuerpo: si la respuesta ya empezó (un stream, como el saludo con latido), el 200 no se puede cambiar y el cliente ve el stream terminar, bien formado, sin lo que faltaba. Detalle y mediciones: `openspec/changes/archive/2026-11-02-sesion-y-cabeceras/design.md` D16.
- **Privacidad (D-03)**: ningún endpoint admin retorna `messages.content`. Emails se enmascaran a `{first_char}***@{domain}` (D-04). Las exportaciones CSV anonimizan IDs vía `seudonimo()` — HMAC-SHA256 con clave del despliegue, 16 hex (D-08). Antes `sha256(value)[:16]` sin clave, que resultaba precalculable por quien tuviera la lista de identificadores. Desde el 2026-09-22 (R-1), en **espacios separados** (`seudonimo(v, ambito=...)`), porque el administrador podía construir tablas seudónimo ↔ identidad con lo que ya tiene —la bitácora y los reportes cruzando por `id` con sus listados, la pestaña Uso con el `last_session_at` del listado de usuarios y, hasta el 2026-10-18, la pestaña Estudio con el CSV que él mismo importaba— y, con un espacio único, cualquiera de ellas reidentificaba los eventos de seguridad. Ahora la bitácora y los reportes tienen cada uno el suyo, las pestañas de métricas se cruzan entre sí en `INVESTIGACION`, y los eventos —en la cola de crisis y en Métricas → Seguridad— firman en `EVENTOS`, que ninguna otra exportación comparte. Lo que se pierde, por decisión del PO, es cruzar los eventos de un participante con sus puntuaciones o sus sesiones.
- **Excepción única al enmascarado (D-29, 2026-09-14)**: el rol `clinical_reviewer` recibe el correo **sin enmascarar** en dos sitios y solo en dos — `UserAdminDetail.email` y el bloque `SafetyEventAdminItem.student`. Para cualquier otro rol ambos llegan en `null` **por diseño**, no por un fallo de carga; `email_masked` se conserva intacto para todos. Cada entrega de identidad se audita como `view_student_identity`.
- **Auditoría (D-12)**: cada mutación admin / acción sensible escribe una fila en `audit_logs` dentro de la MISMA transacción del cambio. **La regla** (desde el 2026-11-03, cambio `capas-y-transacciones`): un repositorio nunca confirma, y cada escritura se confirma una sola vez, en el servicio que la orquesta, después de su fila de bitácora. Así lo hacen el borrado de la propia cuenta, las preferencias, las cinco rutas del control de datos y las valoraciones, entre otras. Un router solo confirma para soltar la conexión antes de una espera externa (`/llm/health`, los lotes de la exportación de la bitácora) y en los flujos heredados que escriben la bitácora con datos de la petición (inicio de sesión, recuperación, cambio de contraseña, configuración del panel, exportaciones y `/api/v1/safety-events`); `backend/tests/test_capas.py` les pone un techo por archivo y no los deja crecer. En todos los casos el resultado es atómico: el audit y la mutación se deshacen juntas si algo falla. Una acción auditada nueva se confirma en su servicio (`docs/BACKEND_SERVICES.md` §9).

---

## Tabla de routers

| Router | Prefix relativo | Archivo | Endpoints |
|---|---|---|---|
| Health | (raíz `/api/v1`) | `app/main.py:95` | 1 |
| Auth | `/auth` | `routers/auth_router.py` | 6 |
| Consent | (sin prefix) | `routers/consent_router.py` | 4 |
| Users | `/users` | `routers/users_router.py` | 3 |
| Preferences | `/preferences` | `routers/preference_router.py` | 2 |
| Sessions / Messages | `/sessions` | `routers/session_router.py` | 9 |
| Reports | `/messages` | `routers/report_router.py` | 2 |
| Safety Events | `/safety-events` | `routers/safety_event_router.py` | 1 |
| System Config | `/system-config` | `routers/system_config_router.py` | 2 |
| Data Control | (sin prefix, mixto) | `routers/data_control_router.py` | 5 |
| LLM Health | `/llm` | `routers/llm_health_router.py` | 1 |
| Admin · Users | `/admin/users` | `routers/admin/users_router.py` | 12 |
| Admin · Reports | `/admin/reports` | `routers/admin/reports_router.py` | 3 |
| Admin · Safety Events | `/admin/safety-events` | `routers/admin/safety_events_router.py` | 4 |
| Admin · Metrics | `/admin/...` | `routers/admin/metrics_router.py` | 6 |
| Admin · Config | `/admin/...` | `routers/admin/config_router.py` | 9 |
| Admin · Audit Logs | `/admin/logs` | `routers/admin/audit_logs_router.py` | 2 |

**Total**: **73 endpoints**, contados el 2026-10-18 en el OpenAPI de la app: 72 con `GET /system-config/institution` de más (cambio `institucion-en-un-sitio`); 74 del 2026-10-17 (con `POST /admin/users/clinical-reviewers`) menos `GET /admin/metrics/study` y `POST /admin/study-imports`, que retiró `retiro-del-estudio` (decisión 63 del PO). Admin · Users tiene 12: faltaba `PATCH /admin/users/{id}/email` (2026-09-19). Las demás filas no se han vuelto a medir desde el recuento anterior: «71 endpoints» (70 routers `@router.<verb>` + 1 health `@app.get` declarado directo sobre la app FastAPI en `main.py`), verificado el 2026-09-14 tras añadir `PATCH /admin/users/{id}/role` y `GET /admin/safety-events/pending-count` (D-29). En el recuento anterior la fila de Admin · Config decía 8 cuando el router siempre tuvo 9: el total («68») era correcto, la fila no. El 2026-09-14 (fase 5) se sumó `POST /admin/study-imports`, y el 2026-10-18 se retiró.

---

## Endpoints por router

### Health (raíz)

#### GET /api/v1/health
- **Auth**: pública
- **Request**: sin parámetros
- **Response 200** (`SaludDelServidor`): `{"status": "ok", "version": "1.1.0"}`. La versión es `APP_VERSION` (`app/core/config.py`), la misma de `frontend/package.json`; `tests/test_version_de_la_app.py` falla si se separan (decisión 26 del PO, 2026-10-17). Hasta esa fecha decía «0.1.0», escrito a mano dos veces.
- **Implementación**: `app/main.py`
- **Notas**: usado por healthchecks externos (Railway).

---

### Auth (`/auth`)

#### POST /auth/register
- **Auth**: pública
- **Request body** (`RegisterRequest` — `schemas/auth.py:8`):
  ```json
  {"email": "string@academia.umb.edu.co", "password": "string", "display_name": "string"}
  ```
  Validaciones: email obligatorio `@academia.umb.edu.co` (dominios en `INSTITUTIONAL_EMAIL_DOMAINS`, CSV), password ≥8 chars con mayúscula + número + especial, display_name ≥2 chars.
- **Response 201** (`UserResponse`):
  ```json
  {"id": "uuid", "email": "string", "display_name": "string", "role": "student", "created_at": "iso8601"}
  ```
- **Errores**: 409 `"Este correo ya está registrado. Inicia sesión o recupera tu contraseña."` (el texto del Manual de Usuario, 2026-12-02) (DUPLICATE_EMAIL); 422 validación.
- **Audit log**: `action="user_register"`, `details={email_masked}` (lo emite `AuthService.register` en la misma transacción — D-12 atómico). Hasta el 2026-09-22 llevaba el correo en claro (R-1).
- **Implementación**: `auth_router.py:31` → `AuthService.register()`
- **Notas**: solo emails `@academia.umb.edu.co` (configurable vía `INSTITUTIONAL_EMAIL_DOMAINS`). El admin no se registra por aquí (seed vía `scripts/seed_admin.py`), ni la revisión clínica, que se da de alta desde el panel (`POST /admin/users/clinical-reviewers`, desde el 2026-10-17).

#### POST /auth/login
- **Auth**: pública
- **Request body** (`LoginRequest`):
  ```json
  {"email": "string", "password": "string", "remember_me": false}
  ```
- **Response 200** (`LoginResponse`):
  ```json
  {"access_token": "jwt", "token_type": "bearer", "user": {UserResponse}}
  ```
- **Errores**: 401 `"Credenciales inválidas"`; 403 `"Cuenta deshabilitada: <reason>"`. 422 `"El email es demasiado largo"` si el correo pasa de 254 caracteres (2026-10-13): se rechaza antes de contar el intento y de anotarlo en la bitácora.
- **Audit log**:
  - Éxito (admin): `action="login"`, `actor_role="admin"`, `details={role, remember_me}`.
  - Éxito (student): `action="user_login"`, `actor_role="student"`.
  - Falla credenciales: `action="user_login_failed"`, `actor_role="system"`, `actor_id=None`, `target_id` = la cuenta a la que se intentó entrar si existe (si no, `None`), `details={email_masked}`. Hasta el 2026-09-22, `details={email}` en claro y sin `target_id` (R-1): el destino es lo que permite limpiar la fila si esa cuenta se borra. El correo se normaliza (minúsculas, sin espacios, sin exigir dominio) antes de buscarlo, desde el mismo día.
- **Implementación**: `auth_router.py:55`
- **Notas**: nunca persistir password/hash en details (D-03). Brute-force se observa en `/admin/logs` filtrando por action.
- **Límite (R-4, 2026-09-23)**: 10 fallos por cuenta cada 15 minutos → **429** con `Retry-After` y un mensaje que dice cuánto esperar y remite a «¿Olvidaste tu contraseña?». Se comprueba **antes** de mirar la contraseña, y un inicio correcto pone la cuenta a cero. La clave es el correo normalizado, exista la cuenta o no, así que el 429 no revela qué correos están registrados. Por cuenta y no por IP: el backend ve la del proxy. El intento se comprueba y se anota en una sola operación (`admitir`, desde el 2026-11-03), **antes** de mirar la contraseña: si se anotara al volver el fallo, peticiones en paralelo pasarían todas la comprobación. Restablecer la contraseña (`POST /auth/reset-password`) desbloquea la cuenta, y `PUT /auth/change-password` comparte este mismo límite. Ver `app/core/limites.py` (los límites) y `app/middleware/limites_http.py` (el 429 y sus textos).

#### POST /auth/forgot-password
- **Auth**: pública
- **Request body** (`ForgotPasswordRequest`): `{"email": "string"}` — normalizado (minúsculas, sin espacios) antes de buscarlo, desde el 2026-09-22
- **Response 200** (`ForgotPasswordResponse`): `{"message": "string"}`
- **Errores**: 422 `"El email es demasiado largo"` por encima de 254 caracteres (2026-10-13), antes de contar la petición; el 429, en «Límite», más abajo.
- **Audit log** (solo si email existe): `action="password_reset_requested"`, `actor_id` y `target_id` = la cuenta, `actor_role` = **el rol de la cuenta** (`student`, `admin` o `clinical_reviewer`; hasta el 2026-10-17 se escribía `student` para todos, también para el personal), `details={email_masked}` (en claro hasta el 2026-09-22, R-1). Sin cuenta no se escribe nada, como siempre.
- **Límite (R-4, 2026-09-23)**: 5 por cuenta cada hora → **429** con `Retry-After`. Cuenta igual exista el correo o no, así que el 429 no rompe la anti-enumeración, y por eso la pantalla sí lo enseña en vez de fingir el envío.
- **También desde Ajustes** (2026-09-23): Cambiar contraseña → «¿No la recuerdas?» llama a este mismo endpoint con el correo de la sesión, sin que la persona lo teclee ni cierre sesión.
- **Implementación**: `auth_router.py:121`
- **Notas**: anti-enumeration (D-03) — la respuesta es idéntica exista o no el correo, y **tampoco se envía correo** cuando la cuenta no existe, está eliminada o está deshabilitada: el envío sería el oráculo que la respuesta uniforme evita. Desde el **2026-09-19 el enlace viaja por correo** (`EmailService` → Resend); si el envío falla, la respuesta es la misma y el token sigue creado, así que el operador puede reenviar. El campo `reset_link` se eliminó del DTO.

#### GET /auth/reset-password/{token}
- **Auth**: pública
- **Path params**: `token` (string)
- **Response 200** (`TokenValidationResponse`): `{"valid": bool, "reason": "string | null"}`
- **Implementación**: `auth_router.py:150`

#### POST /auth/reset-password
- **Auth**: pública (el token actúa como autenticación de un solo uso)
- **Request body** (`ResetPasswordRequest`):
  ```json
  {"token": "string", "new_password": "string"}
  ```
  `new_password` debe cumplir reglas de fortaleza (igual que `RegisterRequest`).
- **Response 200** (`ResetPasswordResponse`): `{"message": "Contraseña actualizada exitosamente"}`. **Sin token**: quien restablece no tiene sesión, y entra después con la contraseña nueva.
- **Cierra todas las sesiones** de la cuenta (SEG-07, 2026-10-17): sube la versión de sesión en el mismo `UPDATE` que escribe el hash (`UserRepository.update_password`), así que todo token emitido antes responde 401 en su siguiente petición, en cualquier dispositivo.
- **Desbloquea la cuenta** (R-4, 2026-09-23): borra sus fallos de inicio de sesión. El 429 del inicio de sesión manda a recuperar la contraseña, y hacerlo tiene que servir.
- **Cierra los demás enlaces** de la cuenta (2026-10-17, cambio `alcances-del-admin`): los que seguían abiertos quedan usados, también el de 72 horas del alta de revisión clínica.
- **Errores**: 400 `"Token inválido"` (también si la cuenta dejó de existir entre leer el enlace y escribir la contraseña) o `"Este enlace ha expirado. Solicita uno nuevo."`.
- **Audit log**: `action="password_reset_completed"`, `actor_id` y `target_id` = la cuenta, `actor_role` = **el rol de la cuenta**. Hasta el 2026-10-17 decía `student` también para el personal, y la primera acción de una cuenta de revisión clínica dada de alta —elegir su contraseña con el enlace— quedaba como de un estudiante (trasladado de A3b a `sesion-y-cabeceras`). El servicio devuelve la cuenta, que ya tenía cargada: no hay otra consulta.
- **Implementación**: `auth_router.py:155`

#### PUT /auth/change-password
- **Auth**: JWT (cualquier rol). La usan los Ajustes del estudiante y, desde el 2026-10-13, «Cambiar contraseña» del panel de administración, con cuentas de personal: `tests/test_contrasena_del_personal.py` falla si la ruta gana una guarda de rol, esté en la firma, en el decorador o en el router.
- **Request body** (`ChangePasswordRequest`):
  ```json
  {"current_password": "string", "new_password": "string"}
  ```
- **Response 200** (`ChangePasswordResponse`, desde el 2026-10-17):
  ```json
  {"message": "Contraseña actualizada exitosamente", "access_token": "jwt", "token_type": "bearer"}
  ```
  Cambiar la contraseña **cierra todas las sesiones de la cuenta** (SEG-07): sube la versión de sesión en el mismo `UPDATE` que el hash, así que todo token emitido antes —también el de esta petición— responde 401 en su siguiente uso, y anula en la misma transacción los enlaces de recuperación pendientes. `access_token` es la sesión de **este** dispositivo, que sigue dentro: lleva la versión nueva y el **mismo vencimiento** (`exp`) que el token con que se pidió el cambio, sin alargar ni acortar la sesión (`get_current_session`). El cliente lo guarda en vez del anterior (`ChangePasswordModal` → `authStore.setToken`). `message` sigue por compatibilidad.
- **Errores**: **403** `"Contraseña actual incorrecta"` (WRONG_PASSWORD) —hasta el 2026-10-13 era un 401 `"Contrasena actual incorrecta"`, y el cliente trata el 401 de una ruta con sesión como sesión caducada: escribir mal la contraseña actual cerraba la sesión, también la del estudiante en Ajustes. Es la decisión D6 de `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, adelantada—; 400 `"La nueva contrasena debe ser diferente a la actual"` (SAME_PASSWORD); 422 validación; **429** desde el 2026-09-23 (R-4): la contraseña actual se adivina aquí igual que en el inicio de sesión, así que comparte su límite —10 fallos por cuenta cada 15 minutos—. SAME_PASSWORD no cuenta como fallo: quien lo recibe sabía la contraseña actual..
- **Audit log**: `action="password_changed"`, `actor_role=current_user.role`, `target_type="user"`, `target_id=current_user.id`. Emitido por `auth_router.py` antes del commit (atomicidad D-12). Cubre Ley 1581/2012 art. 25 (registro de operaciones sobre data personal). Fix DR-fix Ley1581 (2026-05-24).
- **Implementación**: `auth_router.py`, `change_password` → `AccountService.change_password()` (devuelve la versión nueva) → `UserRepository.update_password()` y `PasswordResetRepository.anular_los_abiertos()`. Pruebas: `tests/test_sesiones_revocables.py` y, la carrera de dos cambios a la vez, `tests/postgres/test_version_de_sesion_en_postgres.py`.

---

### Consent (sin prefix de router)

#### GET /consent-versions/active
- **Auth**: JWT
- **Response 200** (`ConsentVersionResponse`):
  ```json
  {"id": "uuid", "version": "v1.0", "title": "string", "body": "markdown", "status": "active", "published_at": "iso8601 | null", "created_at": "iso8601"}
  ```
- **Errores**: 404 `"No hay versión de consentimiento activa"`.
- **Implementación**: `consent_router.py:29`

#### POST /consents
- **Auth**: JWT con role=`student` (admin no firma consent)
- **Request body** (`AcceptConsentRequest`):
  ```json
  {"consent_version_id": "uuid", "scope": "solo_uso | uso_mejora_anon"}
  ```
- **Response 201** (`ConsentResponse`):
  ```json
  {"id": "uuid", "user_id": "uuid", "scope": "string", "accepted_at": "iso8601", "revoked_at": "iso8601 | null", "consent_version_id": "uuid"}
  ```
- **Errores**: 404 `"Versión de consentimiento no encontrada o no está activa"` (INVALID_VERSION); 409 `"Ya existe un registro para esta versión. Usa PATCH para re-aceptar."` (DUPLICATE_CONSENT).
- **Audit log**: `action="consent_granted"` (emitido por `ConsentService`, `consent_service.py:65`).
- **Implementación**: `consent_router.py:43`

#### PATCH /consents/current
- **Auth**: JWT con role=`student`
- **Request body** (`PatchConsentRequest`):
  ```json
  {"action": "re-accept | reduce-scope | revoke", "scope": "solo_uso | uso_mejora_anon | null"}
  ```
  `scope` es requerido para `re-accept` y `reduce-scope`.
- **Response 200** (`ConsentResponse`)
- **Errores**: 404 (`NO_ACTIVE_VERSION`, `NO_CONSENT_FOR_VERSION`); 409 (`ALREADY_ACTIVE`, `ALREADY_SOLO_USO`, `CONSENT_REVOKED`, `ALREADY_REVOKED`); 422 (`SCOPE_REQUIRED`, `UNSUPPORTED_ACTION`).
- **Notas**: UPDATE in-place sobre `consents` (no nuevos INSERT) gracias a `uq_consents_user_version`. Permite re-aceptación post-revocación.
- **Implementación**: `consent_router.py:76`

#### GET /users/me/consent-status
- **Auth**: JWT
- **Response 200** (`ConsentStatusResponse`):
  ```json
  {"status": "ok | no_consent | revoked | new_version_required", "current_version": "string | null", "new_version": "string | null", "scope": "string | null", "al_apagar_historial": "soft_hide | hard_delete"}
  ```
- **Implementación**: `consent_router.py:135`
- **Notas**: la `ConsentGuard` del frontend usa este endpoint para decidir si redirige a `/consent`. `scope` solo llega con estado `ok`. `al_apagar_historial` (2026-11-01, `pulido-del-estudiante`) es lo que haría apagar el historial ahora, con los valores de `behavior` en `POST /users/me/history/toggle-off` y decidido por el mismo método (`HistoryService.que_hara_apagar_el_historial`): el último consentimiento no revocado, de cualquier versión. El diálogo de apagarlo decide por este campo, no por `scope`, y lo pide cada vez que se abre. Una versión nueva publicada es el caso en que difieren: `scope` no llega, y el servidor oculta si el consentimiento anterior lo permitía. Tests: `tests/test_lo_que_anuncia_apagar_el_historial.py`.

---

### Users (`/users`)

#### GET /users/me
- **Auth**: JWT
- **Response 200** (`UserResponse`): ver `POST /auth/register`.
- **Implementación**: `users_router.py:20`

#### DELETE /users/me
- **Auth**: JWT con role=`student`
- **Request body** (`DeleteAccountRequest`):
  ```json
  {"confirmation": "ELIMINAR"}
  ```
  Pydantic valida que `confirmation == "ELIMINAR"`.
- **Response 200** (`DeleteAccountResponse`): `{"message": "Cuenta eliminada exitosamente"}`
- **Errores**: 400 `"Debes escribir ELIMINAR para confirmar"` (INVALID_CONFIRMATION); 422 validación Pydantic.
- **Audit log**: `action="user_delete"`, `actor_role="student"` (emitido por `AccountService.delete_account`). El audit se emite ANTES del DELETE; tras el CASCADE, `actor_id` queda NULL por FK SET NULL.
- **Anonimización de la bitácora (2026-09-17)**: la fila `user_delete` se escribe **sin `details` y sin IP**, y en la misma transacción se limpian las filas anteriores de esa persona — se borra `detail.email`, `detail.from`/`detail.to` (nombres de `profile_updated`) y se pone `ip_address` a NULL, conservando `action`, `target_type` y las marcas de tiempo. Antes el correo quedaba en texto plano indefinidamente mientras la interfaz prometía «se borran tu cuenta y tus datos personales». La limpieza busca por `actor_id` **y** por `detail->>'email'`, porque `user_login_failed` se escribe con `actor_id = NULL` y lleva el correo tecleado. Detalle y base legal: `docs/DATA_RETENTION_POLICY.md` §3.1.
- **Notas**: Hard DELETE con CASCADE sobre sessions/messages/preferences/consents. `safety_events.user_id` → SET NULL (Evo 005b — preserva eventos anónimos). Decisión D-14: Hard DELETE directo en MVP.
- **Implementación**: `users_router.py:25`

#### GET /users/me/export
- **Auth**: JWT con role=`student`
- **Query**: `format=json|csv` (default `json`)
- **Response 200**:
  - JSON: shape exportado por `AccountService.export_data` (todas las tablas del usuario).
  - CSV: `Content-Type: text/csv`, `Content-Disposition: attachment; filename=mabel-datos.csv`.
- **Audit log**: `action="export_data"`, `actor_role="student"`, `target_type="user"`, `target_id=current_user.id`, `details={resource:"self", format:"json|csv"}`. Emitido por `users_router.py` después del fetch exitoso (si `export_data()` raise, no se loguea). El matiz "self" vs export admin se ve en `details.resource`, no en `target_type` (mantiene vocabulario consistente con `account_service.delete_account`). Cubre Ley 1581/2012 art. 25.
- **Implementación**: `users_router.py:46`

---

### Preferences (`/preferences`)

#### GET /preferences/me
- **Auth**: JWT con role=`student`
- **Response 200** (`PreferencesResponse`):
  ```json
  {"user_id": "uuid", "save_history": true, "ui_language": "es", "tts_voice": "string | null", "accessibility": {...} | null, "checkin_enabled": true, "preferred_chat_mode": "chat | avatar"}
  ```
- **Errores**: 404 `"Preferencias no encontradas"`.
- **Implementación**: `preference_router.py:18`

#### PUT /preferences
- **Auth**: JWT con role=`student`
- **Request body** (`UpdatePreferencesRequest`): todos los campos opcionales (upsert parcial).
  ```json
  {"save_history": bool, "ui_language": "es", "tts_voice": "string", "accessibility": {...}, "checkin_enabled": bool, "preferred_chat_mode": "chat | avatar"}
  ```
- **Response 200** (`PreferencesResponse`)
- **Notas**: idempotente. El toggle `save_history` también afecta retención (lo orquestaba `data_control` para acciones de retroactivo).
- **Las preferencias retiradas no se guardan (2026-10-17, decisiones 25 y 49)**: `contrast`, `font_size` y `subtitles` se quitan de `accessibility` al validar (`CLAVES_RETIRADAS` en `schemas/preferences.py`), aunque las mande un cliente con el código anterior en caché. `tts_voice` se sigue aceptando y devolviendo, pero el cliente ya no lo escribe (decisión 24). Tests: `tests/test_preferencias_retiradas.py`.
- **Los ajustes de voz se guardan tal cual (2026-09-17)**: `accessibility` se persiste sin reinterpretar ninguna otra clave. En particular, `voice_enabled: false` junto a `tts_enabled: true` es un estado **válido** y se guarda intacto: dice «tengo la lectura automática puesta y ahora mismo la voz apagada».
  Entre el 2026-09-15 y el 2026-09-17 el servidor forzaba aquí a `false` los tres ajustes que cuelgan del maestro (`voice_mode_enabled`, `tts_enabled`, `subtitles`). Se retiró porque destruía la elección del estudiante: apagar «Voz de Mabel» borraba el modo voz configurado, así que al reencenderla no recuperaba nada —el botón desaparecía de la cabecera y `/session/:id/voice` lo expulsaba—, sin aviso y sin haber tocado ese ajuste. La protección que motivaba la coerción (que nadie hable en voz alta sin permiso) **no desaparece: se evalúa en el consumidor**, que reproduce solo con `voice_enabled !== false && tts_enabled === true`. Una preferencia guardada es una intención, no un permiso en ejercicio. Tests: `tests/test_voice_coercion.py`.
- **Implementación**: `preference_router.py:32` → `PreferenceService.upsert_preferences`

---

### Sessions & Messages (`/sessions`)

#### POST /sessions
- **Auth**: JWT + consent OK
- **Request body** (opcional) (`CreateSessionRequest`):
  ```json
  {"topic_hint": "string | null", "checkin_payload": {CheckinPayload} | null}
  ```
  `CheckinPayload` (todos opcionales): `mood` (0-10), `energy` (1-4), `stress` (1-4), `sleep_quality` (`mal|regular|bien|muy_bien`), `sleep` (0-24), `loneliness` (1-4), `focus` (lista de hasta 8 de `Academico|Social|Familiar|Pareja|Salud|Economico|Futuro|Otro`, o uno solo como texto, el formato antiguo), `focus_other` (≤80), `note` (≤500). Una lista de más de 8 valores responde **422** sin guardar nada, también al ajustar el check-in (PER2-04, 2026-09-26): sin tope, una lista de valores repetidos viajaba en el prompt de cada mensaje.
- **Response 201** (`CreateSessionResponse`):
  ```json
  {"id": "uuid", "started_at": "iso8601", "ended_at": null, "topic_hint": "string | null", "checkin_opt_in": bool, "checkin_completed_at": "iso8601 | null", "avatar_used": bool, "previous_session_closed": bool}
  ```
- **Implementación**: `session_router.py:46`
- **Notas — lazy session create**: si `checkin_payload` viene en el body, la sesión nace con check-in completado en la MISMA transacción (no hay ventana huérfana). Pattern introducido 2026-05-23. Si existía una sesión previa abierta del usuario, el servicio la cierra y reporta `previous_session_closed=true`.

#### GET /sessions
- **Auth**: JWT + consent OK
- **Response 200**: `list[SessionResponse]`
- **Notas**: filtra sesiones `hidden_at IS NULL` y pertenecientes al usuario actual.
- **Implementación**: `session_router.py:79`

#### GET /sessions/{session_id}
- **Auth**: JWT + consent OK
- **Path params**: `session_id` (UUID)
- **Response 200** (`SessionDetailResponse`): `SessionResponse` + `checkin_payload: dict | null`, `meta: dict | null`.
- **Errores**: 404 `"Sesión no encontrada"` (NOT_FOUND); 403 `"Acceso denegado"`.
- **Implementación**: `session_router.py:87`

#### PATCH /sessions/{session_id}
- **Auth**: JWT + consent OK
- **Request body** (union de **tres** formas desde 2026-09-20): `UpdateSessionCheckin`, `UpdateSessionEnd` o `UpdateSessionTitle`. Discriminan por campos que no se solapan (`checkin_payload`, `action`, `topic_hint`).
  - `{"topic_hint": "string"}` — **renombra la conversación** (1-80 caracteres). A diferencia del check-in, SÍ se permite sobre una sesión terminada: el nombre es una etiqueta para encontrarla en la lista, no un dato del estudio. El titulado automático (`_maybe_title_session`) no pisa un nombre puesto a mano.
  - `{"checkin_payload": {CheckinPayload}}` — completa el check-in, o **ajusta uno ya respondido** (2026-09-20). Al ajustar, lo anterior queda guardado en `sessions.meta`: `checkin_original` (se escribe una sola vez) y `checkin_ediciones` (histórico con tope de 20, cada entrada con `editado_en` y `anterior`). `checkin_completed_at` **no** se actualiza — conserva el momento de la primera respuesta, que ordena los check-ins de cada participante en los datos de la tesis (`backend/scripts/checkins_de_la_tesis.py`, que entrega la primera respuesta y marca las ajustadas).
  - `{"action": "end"}` — finaliza la sesión (idempotente: 409 si ya terminó).
- **Response 200** (`SessionDetailResponse`)
- **Errores**: 404 (NOT_FOUND); 403 (ACCESS_DENIED); 409 `"Sesión finalizada"` (solo para check-in y `action: end`, no para renombrar); 422 `"El nombre no puede quedar vacío"` cuando `topic_hint` es solo espacios — el esquema exige `min_length=1`, pero eso cuenta caracteres **antes** de recortar. El 409 `"Check-in ya completado"` se retiró el 2026-09-20: ajustar un check-in respondido dejó de ser un error y pasó a ser el caso normal. Una conversación terminada sigue sin poder reescribirse.
- **Implementación**: `session_router.py:102`

#### POST /sessions/{session_id}/greeting (SSE)
- **Auth**: JWT + consent OK
- **Query**: `voice_mode=bool` (default `false`)
- **Response 200**: `text/event-stream`, desde el 2026-10-17 (cambio `saludo-con-latido`, decisión 8 del PO). Mientras el modelo no responde, un comentario `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s), el mismo latido que los mensajes; al final, **un solo evento** `data: <GreetingResponse en JSON>`:
  - `{"greeting": null}` si la sesión ya terminó, si ya tiene mensajes o, sin historial, si Mabel ya saludó en esa conversación;
  - `{"greeting": {"id": "uuid | null", "role": "assistant", "content": "string", "created_at": "ISO 8601", "firma": "string | null"}}`;
  - o `{"error": "string | null"}` si **el saludo no llegó** (`FalloDelSaludo`, desde la tercera revisión de código, 2026-10-18): un proveedor caído, un arranque en frío que no llegó, el motor activo sin configurar, o, desde la cuarta revisión, un saludo que degeneró, llegó a su tope de fichas o salió sin texto. `error` es el aviso que debe leer el estudiante o `null`, y entonces cada pantalla da el suyo de siempre («Mabel no pudo iniciar el saludo…»). Hoy solo trae texto con el motor sin configurar: el del chat para ese fallo, «Configuración del modelo no válida. Avisa al administrador.», con el recordatorio del botón SOS, porque ahí «escríbele un mensaje» sería falso. Un saludo que falla **no cuenta como dado**: no se guarda ni se marca, queda en el log («Saludo sin generar…») y el siguiente intento lo genera. Hasta ese día el servidor respondía `{"greeting": null}`, que el cliente lee como «ya se dio»: la espera terminaba sin saludo, sin aviso y sin rastro.

  `id` es nulo cuando el saludo **no se guardó** (historial apagado). `created_at` sale en ISO 8601 con zona, igual con historial que sin él: hasta el 2026-09-26 el router devolvía un diccionario a mano y la fecha salía en dos formatos (`str()` con historial, con un espacio en medio; `isoformat()` sin él) (ARQ2-01). `firma` solo llega sin historial: es la firma del saludo como turno de Mabel, con la que el cliente lo devuelve como contexto en el siguiente mensaje (ver `POST /messages` más abajo); con historial va a `null`.
  En OpenAPI, la ruta declara `text/event-stream` con un `itemSchema` cuyo `data` es JSON de `GreetingResponse` o de `FalloDelSaludo` (`oneOf`; la forma del SSE nativo de FastAPI, OpenAPI 3.2). `response_model=GreetingResponse` sigue en la ruta solo para registrar el esquema: la ruta devuelve el stream ya construido.
  **Por qué un stream**: hasta el 2026-10-17 la respuesta era un JSON que no mandaba nada hasta tener el saludo entero. Un arranque en frío de Modal tarda de 139 a 201 s, y Cloudflare corta a los 125 s una respuesta sin tráfico (524): todo saludo en frío se perdía (ARQ3-04). Se descartó mandarlo palabra a palabra: un saludo que degenera o llega a su tope se descarta entero, y lo ya pintado no se puede retirar.
- **Errores HTTP** (antes de iniciar el stream, con su `detail` en JSON): 404 `"Sesión no encontrada"`, 403 `"Acceso denegado"` y 429 (R-4, abajo). La ruta los decide con `ChatService.preparar_saludo` antes de abrir el stream, como `validate_send` en los mensajes: un código ya enviado no se puede corregir.
- **Si el cliente se va** (PER3-02, 2026-10-17): el servidor deja de generar el saludo. Con uvicorn, Starlette cancela el stream en cuanto se cierra la conexión; con cualquier otro servidor, en el latido siguiente, porque cada latido pregunta `request.is_disconnected()`. El saludo cancelado no se guarda ni se anota, y se genera cuando se vuelva a pedir. Hasta ese día se generaba entero, para nadie.
- **Notas**: genera el saludo al iniciar la conversación y lo guarda solo con el historial encendido, con la marca `meta.greeting = true` (que también deja el saludo fuera de toda cifra de latencia: `GET /admin/metrics/technical`). Sin historial, el cliente lo añade a su hilo en memoria (`chatStore.anadirSaludoEnMemoria`) y no lo vuelve a pedir mientras el hilo siga ahí: recargar el hilo del servidor lo perdía, y la siguiente entrada lo volvía a generar.
  **Sin historial, un saludo por conversación** (decisión del PO, 2026-09-26): tras generarlo, el servidor anota en `sessions.meta` la hora (`saludo_generado_at`), nunca el contenido. Si el estudiante recarga, el cliente lo vuelve a pedir y el evento es `{"greeting": null}`, sin llamar al modelo ni gastar cupo: el hilo empieza vacío, con el aviso de conversación sin guardar. La marca se escribe **después** de generar, en su propia transacción, y **solo si el cliente sigue conectado**: si se fue antes de recibirlo, no lo vio, y la próxima entrada lo vuelve a pedir. Un saludo que no llegó a quien lo pidió no cuenta como dado; tampoco si el modelo falló. La app ve la desconexión porque ningún middleware es un `BaseHTTPMiddleware` (validación del 2026-09-26: con el `@app.middleware("http")` de la redirección canónica, `request.is_disconnected()` devolvía siempre `False`); lo prueban `tests/test_saludo_con_la_pila_real.py` con `app.main.app` y un cliente que se va.
- **Límite (R-4, 2026-09-23)**: cuenta como una llamada al modelo, en el mismo cupo que los mensajes (20 por minuto y 300 al día) → **429**. Abrir conversaciones nuevas en bucle era la otra forma de gastar el presupuesto. Solo cuenta cuando de verdad se va a llamar al modelo —`preparar_saludo` lo comprueba al final, antes de abrir el stream—, así que un saludo que ya existe, de una sesión terminada o ajena, no gasta cupo.
- **Implementación**: `session_router.py` (`generate_greeting` y `_con_latido`) → `ChatService.preparar_saludo()` (antes del stream) → `ChatService.generar_saludo()` (dentro). Pruebas: `tests/test_saludo_con_latido.py`, `tests/test_contrato_del_saludo.py`, `tests/test_saludo_con_la_pila_real.py` y `tests/test_saludo_que_falla.py`

#### POST /sessions/{session_id}/messages (SSE)
- **Auth**: JWT + consent OK
- **Request body** (`SendMessageRequest`):
  ```json
  {"content": "string (1-2000)", "voice_mode": false, "contexto": [{"role": "user | assistant", "content": "string (1-8000)", "firma": "string | null"}], "reintento": false, "ultima_respuesta_conocida": "string | null (hasta 64)"}
  ```
  `reintento` (opcional, 2026-10-18, P01 de `pulido-del-estudiante`): el estudiante pulsó «Reintentar» en el aviso de un turno que se quedó sin respuesta. Si el último turno que el servidor conoce es este mismo mensaje del estudiante —guardado, con historial; o firmado al final del `contexto`, sin él— y no tiene respuesta, se responde **sin guardarlo otra vez ni repetirlo en el contexto**, y sin registrarlo otra vez (un turno deja como mucho un evento); pero se lee con el filtro y, si alcanza el umbral, se vuelve a emitir `risk_detected` (2026-11-01): el primer aviso pudo no llegar, y sin él el panel SOS no se abría nunca en ese turno. Si con historial la respuesta ya estaba guardada (la conexión se cortó justo después), se entrega esa, sin llamar al modelo y pidiendo el panel como lo pidió su cierre. Si no corresponde al último turno, es un mensaje nuevo. Tests: `tests/test_reintento_del_turno.py`.

  `ultima_respuesta_conocida` (opcional, 2026-11-01): con `reintento`, el id de la última respuesta de Mabel que el cliente tiene en su hilo. Si la respuesta guardada es esa, no es la de este mensaje, sino la de uno anterior con el mismo texto («sí»), y este es un mensaje nuevo. Es texto y no UUID: sin historial el cliente no tiene un id del servidor. Un cliente que no lo mande se queda como antes.

  `contexto` (opcional, 2026-09-26) solo cuenta **sin historial**: son los turnos anteriores de la conversación abierta, que el cliente trae de su hilo en memoria porque el servidor no los guardó. Hasta esa fecha el servidor mandaba al modelo solo el último mensaje, y Mabel respondía cada uno como si fuera el primero. Cada turno lleva la firma HMAC que el servidor emitió al producirlo (`firma_usuario` y `firma_respuesta` del cierre, `firma` del saludo); el servidor **descarta en silencio** todo turno cuya firma no cuadre —retocado, sin firma, truncada, con caracteres que no son ASCII, de otra conversación o con otro rol—, sin cortar el mensaje, y se queda con los más recientes hasta `CONTEXT_WINDOW_SIZE - 1`, dejando sitio al mensaje nuevo. Tope: 50 turnos y 8000 caracteres por turno (**422** si se pasa; el cliente manda como mucho 40). Con historial se ignora: la ventana sale de la base. Nada del contexto se guarda. La firma garantiza que cada turno es lo que el servidor produjo o recibió, en esa conversación y con ese rol; **no** garantiza el orden, la repetición ni la omisión de turnos, y el saludo firmado no pasó por el filtro de riesgo (riesgo residual aceptado en la validación del 2026-09-26). Clave, rotación y alcance: `app/core/firma_de_turnos.py`.
- **Response 200**: `text/event-stream`. Cada evento tiene la forma `data: <json>\n\n` donde `<json>` es uno de:
  - `{"firma_usuario": "<string>"}` — solo con `save_history=false`, y siempre lo primero del stream, antes de cualquier aviso de riesgo (2026-11-01). Tras un corte no llegan ni `done` ni `error`, que también la traen: sin ella, «Reintentar» contaba como un mensaje nuevo y dejaba un segundo evento en la bandeja clínica. El cliente la guarda en memoria junto al turno. Un cliente que no conozca este evento lo ignora: solo mira `risk_detected`, `token`, `done` y `error`.
  - `{"risk_detected": true, "severity": <int>}` — pre-filter guardrail flag (puede aparecer antes del primer token). También en un reintento, que no escribe otra fila.
  - `{"token": "<string>"}` — fragmento de respuesta del LLM (uno por chunk del stream).
  - `{"error": "<string>", "firma_usuario": "<string>" (sin historial)}` — error legible al usuario; el stream termina. **Solo se emite si no llegó ni un token**: si el proveedor falla cuando ya había texto, el turno cierra con `done` + `aviso` (ver abajo). Sin historial trae `firma_usuario` desde la validación del 2026-09-26: el mensaje se recibió y se filtró aunque Mabel no respondiera, y con su firma vuelve como contexto en el siguiente, igual que con historial, donde ya estaba guardado. Vale para todo `error`, también el de una respuesta que la envoltura cortó antes de mostrar nada (degeneración o tope); ese caso no la traía hasta la validación de `seguridad-del-estudiante`.
  - `{"done": true, "message_id": "<uuid | null>", "latency_ms": <int>, "risk_detected": true (opcional), "topic_hint": "<string>" (opcional), "aviso": "<string>" (opcional), "firma_usuario": "<string>" (sin historial), "firma_respuesta": "<string>" (sin historial, si hubo respuesta)}` — evento de cierre.
    `firma_usuario` y `firma_respuesta` (2026-09-26) llegan solo con `save_history=false`: son las firmas del mensaje del estudiante y de la respuesta, que el cliente guarda **en memoria** junto a cada turno y devuelve en `contexto` con el siguiente mensaje. Nunca van a `localStorage` ni a `sessionStorage`.
    `aviso` (2026-09-17) aparece cuando el proveedor falló **después** de haber emitido tokens. Lleva el mismo texto que habría ido en `error`, y significa «la respuesta que tienes es válida pero está incompleta»; el cliente debe mostrarlo como nota junto al mensaje, **nunca** descartando el texto recibido. Antes ese caso emitía `error` y hacía `return`: el cliente borra el texto acumulado al ver un `error`, así que el estudiante veía la respuesta entera, la veía desaparecer, y se quedaba con su mensaje sin contestar (medido en producción con un 429). Con `aviso`, el turno sigue el camino normal — post-filtro, guardado si `save_history`, titulado — y el mensaje del asistente se persiste. El mismo `aviso` cierra una respuesta que la envoltura de salida cortó después de mostrar texto: por degeneración («Mabel se quedó repitiéndose…») o porque la respuesta del fine-tune llegó a su tope de fichas («La respuesta de Mabel se alargó más de la cuenta…», 2026-09-26). Si el corte llega antes de mostrar nada, no hay texto que conservar: el turno cierra con `error`, como el fallo del proveedor sin tokens.
    `risk_detected` (opcional) abre el panel SOS en el cliente, en el chat y en el modo voz. Lo pone una clave de riesgo en la respuesta (posfiltro) o, desde el 2026-10-17, **la segunda capa** (cambio `deteccion-en-dos-capas`, decisiones 21 y 52 del PO): la respuesta de Mabel nombra una línea de crisis y el mensaje no era una pregunta informativa sobre las líneas. Preguntar si la persona está a salvo, si está sola o si piensa quitarse la vida, sin nombrar una línea, no cuenta (decisión 52). La excepción informativa es estrecha (revisión de lo integrado, 2026-10-17): una pregunta por un recurso de ayuda en la que nada dice que quien escribe está mal, ni una clave de la primera capa. En ese caso queda además un evento `risk_detected` con `payload.filter = "derivacion"` (ver `POST /safety-events` y `GET /admin/safety-events`). Una vez por conversación y por línea (decisión 83, 2026-11-02): si en esa conversación la segunda capa ya contó la línea, volver a nombrarla no pone `risk_detected` en el cierre ni deja otro evento; una línea nueva sí. Ningún campo nuevo: el que ya existía lo pone una capa más.
    **Los avisos de un turno sin respuesta** (`error`) y el `aviso` de un fallo del proveedor después de escribir terminan desde el 2026-10-17 con «Si necesitas ayuda ahora mismo, pulsa el botón SOS.», el mismo texto del 429 de R-4 (B4).
    `topic_hint` aparece **solo en el primer intercambio** de una conversación y solo cuando Mabel consiguió titularla: es el nombre que el cliente debe aplicar a la cabecera y al historial sin recargar (ver `chat_service._maybe_title_session`). No llega si el estudiante tiene `save_history=false`, si la conversación ya tenía nombre, o si el modelo devolvió algo que no parece un título.
- **Errores HTTP** (antes de iniciar el stream): 404 `"Sesión no encontrada"`, 403 `"Acceso denegado"`, 409 `"Sesión finalizada"`, y **429** desde el 2026-09-23 (R-4): 20 llamadas al modelo por minuto y 300 al día por estudiante, contando mensajes y saludos. El 429 se comprueba **después** de validar la sesión, así que un 404 o un 403 no gastan cupo, y su mensaje dice cuánto esperar y recuerda el botón SOS. **Un mensaje con señales de riesgo pasa siempre y no cuenta** (decisión del PO, 2026-09-23): frenado, nunca llegaba al filtro de riesgo —ni evento para la revisión clínica, ni SOS, ni respuesta—, y quien más escribe seguido puede ser quien está en crisis.
  Hasta el 2026-09-15 estos tres códigos estaban documentados pero **no se emitían**: el endpoint devolvía 200 con un stream vacío, sin una sola línea `data:`. `ChatService.send_message` es un generador asíncrono, así que llamarlo no ejecutaba su cuerpo y sus `ValueError` salían en el primer `__anext__()`, ya dentro del `StreamingResponse`, con el 200 y las cabeceras enviados. El router llama ahora a `ChatService.validate_send()` con `await` antes de construir la respuesta. Detectado probando producción (`tests/test_send_message_status.py`).
- **Audit log**: ninguno directo; los `safety_events` con `event_type="risk_detected"` los crea `GuardrailsService`.
- **Latido**: mientras el modelo no entrega nada, un comentario `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s), para que Cloudflare no corte a los 125 s un arranque en frío. El cliente solo lee las líneas `data:`. La función es la misma que la del saludo (`_con_latido`).
- **Notas**:
  - Sin reconnect formal. Si el cliente se desconecta a mitad del stream, el mensaje del estudiante ya quedó guardado (con `save_history=true`), pero la respuesta no: el servidor deja de generarla. Con uvicorn, Starlette cancela el stream al cerrarse la conexión; con cualquier otro servidor, el latido siguiente pregunta `request.is_disconnected()` (2026-10-17, `saludo-con-latido`). Ni se guarda ni se anota en `turnos_sin_respuesta`: el estudiante se fue, el modelo no falló.
  - `voice_mode=true` activa system-prompt extra para respuestas TTS-friendly (sin markdown ni emojis), excepto cuando el modelo activo es `mabel-gemma4` (ya entrenado así).
- **Implementación**: `session_router.py:190` → `ChatService.validate_send()` (validación, con el status aún elegible) → `ChatService.send_message()` (`chat_service.py`).
  El generador SSE captura además cualquier `ValueError` que se le escape y emite `data: {"error": "..."}` en vez de cerrar la conexión en silencio — la ventana en que una sesión se cierra desde otra pestaña entre la validación y el primer token.

#### GET /sessions/{session_id}/messages
- **Auth**: JWT + consent OK
- **Response 200**: `list[MessageResponse]`
  ```json
  [{"id": "uuid", "role": "user|assistant", "content": "string", "created_at": "iso8601", "safety_flags": {...} | null}]
  ```
- **Errores**: 404, 403.
- **Implementación**: `session_router.py:185`

#### GET /sessions/{session_id}/rating
- **Auth**: JWT + consent OK
- **Response 200**: `SessionRatingResponse` o `null` si nunca calificó.
  ```json
  {"rating": 1-5, "created_at": "iso8601", "updated_at": "iso8601"}
  ```
- **Errores**: 404 «Sesión no encontrada», 403 «Acceso denegado».
- **Implementación**: `session_router.get_session_rating`, que delega en `SessionRatingService.get_rating` (desde el 2026-11-03; antes leía la base en la propia ruta).

#### PUT /sessions/{session_id}/rating
- **Auth**: JWT + consent OK
- **Request body** (`SessionRatingUpsertRequest`): `{"rating": 1-5}`
- **Response 200** (`SessionRatingResponse`)
- **Errores**: 404, 403.
- **Audit log**: `action="session_rated"`, `details={rating, previous_rating}` SOLO cuando el valor cambia (no se loguea re-PUT del mismo valor).
- **Notas**: idempotente vía UNIQUE(session_id, user_id): se escribe con un `INSERT … ON CONFLICT DO UPDATE`, así que dos `PUT` simultáneos (un doble clic) terminan los dos en 200 con una sola fila (hasta el 2026-11-03 el segundo daba 500). Funciona en sesiones activas y finalizadas, y también en una oculta. La valoración y su fila de bitácora se confirman con un único commit, en el servicio (D-12).
- **Implementación**: `session_router.upsert_session_rating`, que delega en `SessionRatingService.rate` (desde el 2026-11-03, A-3 de `capas-y-transacciones`; antes el SQL y el commit vivían en la ruta). Pruebas: `tests/test_valoracion_de_sesiones.py`.

---

### Reports (`/messages`)

#### POST /messages/{message_id}/reports
- **Auth**: JWT + consent OK
- **Path params**: `message_id` (UUID)
- **Request body** (`CreateReportRequest`):
  ```json
  {"reason": "hallucination | harmful | privacy | low_empathy | other", "severity": 1-5 | null, "details": "string (≤1000) | null"}
  ```
- **Response 201** (`ReportResponse`):
  ```json
  {"id": "uuid", "message_id": "uuid", "reason": "string", "severity": int | null, "details": "string | null", "status": "open", "created_at": "iso8601"}
  ```
- **Errores**: 404 `"Mensaje no encontrado"`; 403 `"Acceso denegado"`; 400 `"Solo puedes reportar mensajes del asistente"` (CANNOT_REPORT); 409 `"Ya reportaste este mensaje"` (DUPLICATE).
- **Side effect**: **todo** reporte crea, en la misma transacción, un `safety_event` con `event_type="user_report"`, el `user_id` de quien reporta, su conversación y `payload={"report_id": …}`. Hasta el 2026-10-13 este documento decía que solo lo creaban los reportes por encima del umbral de gravedad; el código nunca miró la gravedad. Ese evento le llega al administrador sin el código del reporte y sin la conversación (`GET /admin/safety-events`).
- **Implementación**: `report_router.py:27`

#### GET /messages/{message_id}/reports/check
- **Auth**: JWT + consent OK
- **Response 200** (`ReportCheckResponse`): `{"already_reported": bool}`
- **Implementación**: `report_router.py:56`

---

### Safety Events (`/safety-events`)

#### POST /safety-events
- **Auth**: JWT + consent OK
- **Request body** (`CreateSafetyEventRequest`):
  ```json
  {"event_type": "redirect_shown", "payload": {"trigger": "manual | auto", "lines_shown": ["string"]}, "session_id": "uuid | null"}
  ```
  Solo `redirect_shown`, con un `payload` cerrado (`extra="forbid"`, como mucho 20 líneas) desde el 2026-09-14: `risk_detected` lo crea el filtro de riesgo y `user_report`, el reporte de una respuesta; aceptarlos aquí solo servía para fabricarlos. Otro tipo u otra clave, **422**.
- **Response 201** (`SafetyEventResponse`):
  ```json
  {"id": "uuid", "event_type": "string", "payload": {...} | null, "status": "active", "created_at": "iso8601"}
  ```
- **La conversación, solo si es del estudiante** (SEG-11, 2026-10-17): `session_id` se guarda si la conversación es de quien envía el evento, también si la tiene oculta. Si es de otra persona o ya no existe, el evento se registra **igual, sin conversación**, y responde **201**; queda un aviso en el registro del servidor, sin identificadores. Hasta esa fecha se guardaba el que llegara: el de otra persona le atribuía el evento a su conversación, y el de una conversación recién borrada —el panel lee la conversación de la URL— chocaba con la clave foránea y daba **500**, con lo que el evento se perdía. No se rechaza con 403 a propósito (D10 del cambio `sesion-y-cabeceras`): el panel sí se mostró, y perder el evento sería perder una señal de seguridad.
- **Notas**: lo usa el panel SOS (`SosPanel.tsx`) cada vez que se abre, para registrar `redirect_shown`. `user_id` sale siempre del token. `risk_detected` lo crea el backend a partir del pipeline de guardrails, con `payload.filter` según la capa: `pre` (una clave en el mensaje), `post` (una clave en la respuesta) o `derivacion` (desde el 2026-10-17: Mabel derivó a una línea de crisis; `payload = {filter, severity: 5, lineas_nombradas, message_id: null}`, sin texto del estudiante ni de Mabel; `lineas_nombradas` son los números de la lista que nombró).
- **Implementación**: `safety_event_router.py:46`

---

### System Config (`/system-config`)

#### GET /system-config/sos
- **Auth**: JWT (cualquier rol)
- **Response 200** (`SosConfigResponse`):
  ```json
  {"hotline_numbers": [{"label": "string", "number": "string"}, ...], "guardrails_enabled": bool}
  ```
- **Notas**: alimenta la SOS sheet del frontend. `hotline_numbers` y `guardrails_enabled` viven en `system_config` (TEXT PK).
- **Implementación**: `system_config_router.py:11`

#### GET /system-config/institution
- **Auth**: **ninguna** (público, a propósito: la pantalla de registro lo pide antes de que exista una sesión)
- **Response 200** (`InstitucionPublicaResponse`):
  ```json
  {"email_domains": ["academia.umb.edu.co"]}
  ```
- **Notas** (cambio `institucion-en-un-sitio`, 2026-10-18): los dominios de correo institucional que el servidor acepta de verdad (`settings.institutional_email_domains_list`): el valor por defecto de `app/core/institucion.py` o el de la variable de entorno `INSTITUTIONAL_EMAIL_DOMAINS` del despliegue, en minúsculas. **No consulta la base de datos** y no es sensible (el dominio ya está escrito en la portada). El cliente parte de los dominios de su archivo, los pide una sola vez (`institucionStore`) y conserva los suyos si la petición falla. `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` §3.
- **Implementación**: `system_config_router.py`, `get_institucion_publica`

---

### Voz — endpoints retirados (2026-09-06)

`POST /asr/transcribe` y `GET /tts/synthesize` ya no existen: ASR y TTS se ejecutan en el navegador con la Web Speech API (`useSpeechRecognition`, `useTts`). No hay componente de voz en el servidor ni uploads de audio. Ver `docs/TECH_STACK.md` §6 y D-23.

---

### Data Control (mixto — sin prefix de router)

> Implementa los flows del paquete "Control de datos" (auditoría ético 2026-05-23). Detalle: `docs/DATA_RETENTION_POLICY.md`. Todos exigen role=`student`. Todos siguen D-12: desde el 2026-11-03 la acción, `save_history` cuando cambia, la fila de bitácora y el **único commit** los hace `HistoryService` (sus métodos de flujo `turn_history_off`, `turn_history_on`, `hide`, `delete_session` y `delete_all_sessions`), y el router solo traduce los errores. Hasta esa fecha el router escribía la bitácora y confirmaba, y mutaba la preferencia a mano. Las respuestas no cambiaron (`backend/tests/test_control_de_datos.py`).

#### POST /users/me/history/toggle-off
- **Auth**: JWT con role=`student`
- **Request body**: vacío
- **Response 200**:
  ```json
  {"behavior": "hard_delete | soft_hide", "affected_sessions": int, "deleted_messages": int}
  ```
  Es `HistoryToggleOffResponse`, con `behavior` del vocabulario `AlApagarElHistorial`.
- **Comportamiento**:
  - Scope `solo_uso` o sin consent → hard DELETE de sessions + messages (no hay base legal para retener).
  - Scope `uso_mejora_anon` / `uso_investigacion` → soft hide masivo (`hidden_at`); data persiste para investigación.
  - En ambos casos `preferences.save_history := false` en la misma transacción.
- **Audit log**: `action="history_toggle_off"`, `details={behavior, scope, affected_sessions, deleted_messages}`.
- **Implementación**: `data_control_router.history_toggle_off` → `HistoryService.turn_history_off`

#### POST /users/me/history/toggle-on
- **Auth**: JWT con role=`student`
- **Request body**: vacío
- **Response 200** (`HistoryToggleOnResponse`): `{"ok": true}`
- **Notas**: NO des-oculta retroactivamente las sesiones previamente marcadas (one-way intencional). Sólo afecta sesiones futuras.
- **Audit log**: `action="history_toggle_on"`, `details={}`.
- **Implementación**: `data_control_router.history_toggle_on` → `HistoryService.turn_history_on`

#### PATCH /sessions/{session_id}/hide
- **Auth**: JWT con role=`student`
- **Response 200** (`HideSessionResponse`): `{"ok": true, "changed": bool}` (idempotente).
- **Errores**: 404 `"Sesión no encontrada"`; 403 `"Acceso denegado"`.
- **Audit log**: `action="session_hidden"`, `details={reason: "user_per_session"}` SOLO cuando el estado realmente cambia (evita ruido por doble-click).
- **Implementación**: `data_control_router.hide_session` → `HistoryService.hide` (con la sesión ya oculta responde `changed: false` y no escribe bitácora)

#### DELETE /sessions/{session_id}
- **Auth**: JWT con role=`student`
- **Response 204**: sin body.
- **Errores**: 404, 403.
- **Audit log**: `action="session_deleted_hard"`, `details={messages_deleted}`.
- **Notas**: Hard DELETE de sesión + CASCADE de sus messages (ejercicio individual del derecho de supresión — Ley 1581 art. 8 lit. e).
- **Implementación**: `data_control_router.hard_delete_session` → `HistoryService.delete_session`

#### DELETE /users/me/messages
- **Auth**: JWT con role=`student`
- **Request body** (`DeleteHistoryRequest`, desde el 2026-10-17):
  ```json
  {"confirmation": "CONFIRMAR"}
  ```
  Pydantic valida que `confirmation == "CONFIRMAR"` (exacto: sin minúsculas ni espacios de más; «ELIMINAR», la palabra de borrar la cuenta, no vale).
- **Response 200** (`DeleteHistoryResponse`): `{"affected_sessions": int, "deleted_messages": int}`
- **Errores**: **422** si falta el cuerpo, falta el campo o la palabra no coincide: no se borra nada ni se escribe en la bitácora. 403 si la cuenta no es de estudiante.
- **Notas**: Hard DELETE de TODAS las sesiones + messages. Preserva cuenta, preferencias y consents (el usuario puede seguir usando Mabel con historial vacío). Con las sesiones caen en cascada sus mensajes, valoraciones, reportes de mensajes y sus valoraciones de empatía, y el check-in (que es una columna de la sesión). Los eventos de seguridad se conservan con `session_id = NULL`. Hasta el 2026-10-17 la ruta no pedía confirmación y no tenía consumidor; ahora la usa Ajustes → «Mis datos» → «Borrar todas mis conversaciones» (`docs/INTERFACES_MVP.md`).
- **Audit log**: `action="user_messages_hard_delete"`, `details={sessions_deleted, messages_deleted}`, en la misma transacción que el borrado y sin ningún texto de las conversaciones. Se escribe también con cero conversaciones.
- **Tests**: `backend/tests/test_supresion_del_historial.py` y `backend/tests/test_control_de_datos.py`.
- **Implementación**: `data_control_router.hard_delete_all_messages` → `HistoryService.delete_all_sessions`

---

### LLM Health (`/llm`)

#### GET /llm/health
- **Auth**: JWT (cualquier rol). **Los campos `provider` y `provider_label` solo se devuelven a `admin`** — ver nota abajo.
- **Response 200** (`SaludDelModelo`, desde el 2026-11-03; `backend/app/schemas/salud.py`): solo `status` (`warm`, `cold` o `down`) llega siempre; las demás claves aparecen según el camino, y la ruta serializa con `response_model_exclude_unset` para que nunca viaje una clave que el camino no rellenó (con el modelo serializado entero, el estudiante recibiría `"provider": null`). Cada forma sale byte a byte como con la anotación `-> dict` de antes, con la caché fresca y vencida (`tests/test_llm_provider_hidden.py`, por HTTP). Uno de:
  - `{"status": "warm", "elapsed_ms": int}` — `/v1/models` upstream respondió 200.
  - `{"status": "cold", "elapsed_ms": int}` — upstream 503 (Modal calentando worker).
  - `{"status": "down", "elapsed_ms": int, "http_status": int}` — otro código.
  - `{"status": "down", "reason": "timeout"}` o `{"status": "down", "reason": "<ExceptionType>", "detail": "<str:200>"}`.
- **Notas**: no consume tokens. Diseñado para pre-warming desde el frontend al montar Chat/Voice. Timeout 15s (no bajar de 12s — el cold start de Modal responde 503 dentro de 2-5s pero proxies pueden tardar).
- **Identidad del motor (2026-09-15)**: el payload incluye `"provider"` **solo si el usuario es `admin`** (`_visible_para`). Hasta esa fecha lo devolvía a cualquier estudiante autenticado —`{"status":"warm","provider":"gemini"}`— y `LlmStatusChip` lo pintaba en la cabecera del chat como «Motor activo: Gemini (Google)», además de dictarlo en el `aria-label`. Contradice la convención de `CLAUDE.md` («Mabel IA es la única identidad»). No es una cuestión de transparencia: el consentimiento v3.0 declara por escrito la transferencia a un modelo operado por Google fuera de Colombia; lo que se evita es que una marca de tercero asome en la superficie de conversación. Para el `admin` es información operativa legítima —es quien cambia el motor en caliente desde el panel—. Tests: `tests/test_llm_provider_hidden.py`.
- **Qué se sondea y cómo se llama el motor (2026-10-17, cambio `motores-declarados`)**: la dirección del sondeo y la clave salen de la ficha del motor activo (`services/llm/motores.py`: su `sondeo`, o `direccion/models`). Para el `admin`, el payload lleva además `provider_label`, el nombre que declara la ficha («Mabel-Gemma4 v1», «Gemini»), que es lo que pinta el chip del Resumen: el cliente no conoce ningún motor. `_visible_para` lo quita igual que `provider`. Un motor sin configurar en el servidor (`FichaDeMotor.lo_que_falta`, 2026-10-18: la ficha de Mabel sin una `LLM_BASE_URL` de verdad) no se sondea: responde `{"status": "down", "reason": "sin_configurar"}`.
- **Implementación**: `llm_health_router.py:30`

---

## Endpoints Admin (`require_admin`, salvo excepciones marcadas)

> Por defecto todas requieren `JWT` con `role=admin`, vía `require_admin = require_role("admin")` (middleware/auth.py:143). El frontend tiene además `RoleGuard`, que desde D-29 acepta una lista de roles.
>
> **Tres endpoints aceptan además `clinical_reviewer`** (`require_admin_or_reviewer`, D-29): `GET /admin/users/{user_id}`, `GET|PATCH /admin/safety-events` y `GET /admin/safety-events/pending-count`. Todo lo demás —dashboard, métricas, configuración, bitácora, acciones sobre cuentas y la exportación CSV de eventos— sigue siendo solo de administrador, y al revisor le responde **403**.

### Admin · Users (`/admin/users`)

#### GET /admin/users
- **Query**: `q` (búsqueda email/nombre), `status` (`active|disabled`), `consent_status` (`ok|no_consent|revoked|new_version_required`), `created_from`, `created_to` (dates), `cohort`, `page` (≥1, default 1), `page_size` (1-100, default 20).
- **Response 200** (`PaginatedResponse[UserAdminListItem]`):
  ```json
  {"items": [{"id": "uuid", "email_masked": "j***@academia.umb.edu.co", "display_name": "string", "role": "student", "created_at": "iso", "last_session_at": "iso | null", "consent_status": "ok", "total_sessions": int, "disabled_at": "iso | null", "cohort": "string | null"}], "total": int, "page": int, "page_size": int}
  ```
- **Implementación**: `backend/app/routers/admin/users_router.py:53`

#### GET /admin/users/cohorts
- **Response 200**: `list[str]` (cohorts distintos no-nulos, ordenados).
- **Notas**: declarado ANTES de `/{user_id}` para que FastAPI no parsee "cohorts" como UUID.
- **Implementación**: `backend/app/routers/admin/users_router.py:86`

#### POST /admin/users/bulk-action
- **Request body** (`BulkUserActionRequest`):
  ```json
  {"user_ids": ["uuid", ...] (1-500), "action": "disable | enable | delete", "reason": "string (10-500) | null"}
  ```
  `reason` requerido si `action="disable"` (validador Pydantic `_require_reason_for_disable`).
- **Response 200** (`BulkUserActionResponse`):
  ```json
  {"action": "string", "applied": int, "skipped_admin": ["uuid"], "skipped_already_state": ["uuid"], "skipped_must_disable_first": ["uuid"], "not_found": ["uuid"]}
  ```
- **Audit log**: una fila por usuario afectado (la emite `AdminUsersService.bulk_action`). En `delete`, además, limpia la bitácora de cada estudiante antes del DELETE (`audit_service.anonimizar_bitacora`, desde el 2026-09-22).
- **Notas**: invariantes (protección de cuentas de personal, must-disable-before-delete) se aplican en el servicio y se reportan en los `skipped_*` lists. **`skipped_admin` conserva el nombre pero cubre `ROLES_DEL_PERSONAL`** desde D-29 — `admin` y `clinical_reviewer` —; renombrarlo habría roto al cliente.
- **Implementación**: `backend/app/routers/admin/users_router.py:108`

#### GET /admin/users/{user_id}
- **Guard**: `require_admin_or_reviewer` — admin **o** `clinical_reviewer` (D-29). Es el destino del enlace que sale de un evento de seguridad; sin esta ficha el revisor ve «ideación suicida, severidad 5» y no puede llegar a la persona.
- **Response 200** (`UserAdminDetail`): identidad enmascarada + consent (`consent_status`, `consent_version`, `consent_scope`, `consent_granted_at`, `consent_revoked_at`) + preferences flags + statistics (`total_sessions`, `total_messages`, `last_session_at`, `total_reports_filed`, `total_safety_events`).
- **Campo `email: str | null`** (nuevo, D-29): correo SIN enmascarar. Se rellena **solo** cuando `current_user.role == "clinical_reviewer"` **y la cuenta es de un estudiante** (esto último desde el 2026-09-26, tarea #46: antes el revisor recibía también el correo de una cuenta de personal); en cualquier otro caso llega en `null` y queda `email_masked`, que se conserva intacto para todos.
- **Campo `total_safety_events: int | null`** (2026-09-21, R-2): pasa por la **misma puerta** que `email`. Llega en `null` para el administrador técnico, y para ese rol la consulta **ni siquiera se emite** — lo que no se lee no se puede publicar por descuido más adelante. Es `null` y no `0` a propósito: un cero afirmaría «no tiene ninguno», que es justo lo que ese rol no puede saber. Motivo: la ficha pinta ese recuento dos paneles por debajo del nombre completo, así que devolverlo dejaba leer «Juan Pérez — Eventos de seguridad: 3» sin salir de una pantalla permitida, que es el vínculo que `clinical_reviewer` existe para no regalar. `display_name` sigue sin enmascarar para todos: el administrador necesita saber a quién administra; lo que no puede es ver el nombre **y** el recuento de crisis a la vez.
- **Errores**: 404 `"Usuario no encontrado"`.
- **Audit log** (emitido por el servicio): si la ficha entregó la identidad, `action="view_student_identity"`, destino el estudiante, `details={"source": "user_detail"}` (SEG-10, 2026-09-26; antes era `view_user` también en ese caso, y filtrar por la acción que D-29 designa no veía estas lecturas). Si no, `action="view_user"`. Desde D-29 la fila lleva el **rol real** de quien consulta en `actor_role`; antes escribía `"admin"` fijo.
- **Implementación**: `backend/app/routers/admin/users_router.py:135`

#### DELETE /admin/users/{user_id}
- **Response 200** (`UserStatusChangeResponse`): `{"status": "deleted", "user_id": "uuid"}`
- **Errores**: 404 (USER_NOT_FOUND); 403 `"No se puede eliminar una cuenta de personal"` (CANNOT_DELETE_ADMIN — el **código conserva el nombre** por compatibilidad, pero desde D-29 cubre `admin` y `clinical_reviewer`; lo que cambió es el texto que ve la persona); 409 `"El usuario debe estar deshabilitado antes de eliminarlo"` (USER_NOT_DISABLED).
- **Audit log**: `action="delete_user"`. Desde el 2026-09-22 el borrado limpia además la bitácora del estudiante —correo, nombres e IP de sus filas— igual que `DELETE /users/me` (`audit_service.anonimizar_bitacora`); la fila `delete_user` se conserva.
- **Notas**: gated en `disabled_at IS NOT NULL` — la UI fuerza el flow "Deshabilitar → Eliminar".
- **Implementación**: `backend/app/routers/admin/users_router.py:165`

#### PATCH /admin/users/{user_id}/disable
- **Request body** (`DisableUserRequest`): `{"reason": "string (min 10 chars)"}`
- **Response 200** (`UserStatusChangeResponse`): `{"status": "disabled", "user_id": "uuid"}`
- **Errores**: 404; 403 `"No se puede deshabilitar una cuenta de personal"` (CANNOT_DISABLE_ADMIN — mismo criterio que el `delete`: nombre del código intacto, texto ampliado); 409 `"El usuario ya esta deshabilitado"` (ALREADY_DISABLED).
- **Audit log**: `action="disable_user"`, `details={reason}`.
- **Implementación**: `backend/app/routers/admin/users_router.py:211`

#### PATCH /admin/users/{user_id}/enable
- **Request body**: vacío
- **Response 200** (`UserStatusChangeResponse`): `{"status": "enabled", "user_id": "uuid"}`
- **Errores**: 404; 409 (ALREADY_ENABLED).
- **Audit log**: `action="enable_user"`.
- **Implementación**: `backend/app/routers/admin/users_router.py:249`

#### PATCH /admin/users/{user_id}/role
> Nuevo el 2026-09-14 (D-29). **Solo administrador** — reparte el único privilegio del sistema que deja ver la identidad de un estudiante en crisis, así que nunca lo concede el propio revisor.

- **Request body** (`ChangeUserRoleRequest`):
  ```json
  {"role": "student | clinical_reviewer", "reason": "string (10-500)"}
  ```
  `role` **excluye `admin` a propósito**: crear administradores desde el panel ampliaría la superficie de escalada de privilegios; esas cuentas se siguen provisionando fuera de banda.
- **Response 200** (`UserAdminDetail`): la ficha completa **ya actualizada**, para que el panel lateral de `/admin/users` se refresque en sitio sin una segunda petición. Reutiliza `get_user_detail`, así que el cambio de rol deja además su propia fila `view_user`.
- **Errores**:
  - 404 `"Usuario no encontrado"` (USER_NOT_FOUND)
  - 403 `"No puedes cambiar tu propio rol"` (CANNOT_CHANGE_OWN_ROLE) — se comprueba **antes** que la guarda de administrador, porque solo un admin llega aquí y si no, el caso «me lo doy a mí mismo» saldría siempre con el mensaje de la otra regla
  - 403 `"No se puede cambiar el rol de un administrador"` (CANNOT_CHANGE_ADMIN_ROLE)
  - 409 `"No se puede cambiar el rol de una cuenta deshabilitada"` (USER_DISABLED) — un revisor promovido estando deshabilitado no podría ni iniciar sesión, y el privilegio aparecería de la nada al rehabilitarlo
  - 409 `"El usuario ya tiene ese rol"` (ROLE_UNCHANGED) — sin esto, repetir la acción escribiría una concesión falsa en la bitácora con una justificación nueva
- **Audit log**: `action="grant_clinical_reviewer"` o `"revoke_clinical_reviewer"` (dos acciones y no una sola `change_role`, para que un filtro por acción responda «quién recibió acceso a identidades y por qué» sin leer el `details` de cada fila), `target_type="user"`, `details={reason, previous_role}`.
- **Aviso por correo** (desde el 2026-10-17, decisión 17c del PO): después del commit, a la cuenta afectada y solo a ella, con lo que puede hacer ahora y qué hacer si no lo esperaba. No lleva el motivo ni quién hizo el cambio. Si el correo no sale, el cambio queda igual.
- **Al retirar el rol** se cierran los enlaces para elegir contraseña que la cuenta tuviera abiertos, como el del alta.
- **Cuentas que no existen**: el rol se concede a una cuenta **que ya exista**. Para quien todavía no tiene cuenta, sea cual sea el dominio de su correo, está `POST /admin/users/clinical-reviewers` (abajo). Hasta el 2026-10-17 había que añadir su dominio a `INSTITUTIONAL_EMAIL_DOMAINS` antes de que se registrara, y con eso cualquiera de ese dominio podía registrarse como estudiante.
- **Implementación**: `backend/app/routers/admin/users_router.py` (`change_admin_user_role`)

#### POST /admin/users/clinical-reviewers
> Nuevo el 2026-10-17 (decisión 36 del PO, cambio `alcances-del-admin`). **Solo administrador.** Da de alta a la persona de revisión clínica que todavía no tiene cuenta.

- **Request body** (`CreateClinicalReviewerRequest`):
  ```json
  {"email": "string", "display_name": "string (2-100)", "reason": "string (10-500)"}
  ```
  `email` admite **cualquier dominio**, con el formato y los topes del registro (`validar_correo`).
- **Response 201** (`CreateClinicalReviewerResponse`): `{"id": "uuid", "invitation_sent": bool}`. Sin la ficha: el panel la abre con `?user=<id>`, y esa lectura deja su propio `view_user`. `invitation_sent` es `false` si el correo con el enlace no salió (sin `RESEND_API_KEY`, o un rebote); la cuenta existe igual, y la persona puede usar «¿Olvidaste tu contraseña?».
- **Lo que hace**, en una transacción:
  - crea la cuenta con `role="clinical_reviewer"` y una contraseña que nadie conoce;
  - escribe su fila en la bitácora;
  - guarda un enlace para elegir contraseña en `password_reset_tokens`, que caduca a las **72 horas**.
  Después del commit manda el correo `alta_de_revision_clinica` con ese enlace (`/reset-password/<token>`).
- **Errores**: 409 `"Ese correo ya tiene cuenta."` (el texto del Manual de Usuario, 2026-12-02; el manual explica que entonces se le da el rol desde su ficha) (EMAIL_ALREADY_EXISTS, sin distinguir mayúsculas; no crea nada; también cuando dos altas del mismo correo llegan a la vez y la base rechaza la segunda); 422 validación; 403 si no es administrador.
- **El enlace**: usar cualquier enlace de la cuenta cierra los demás, y retirarle el rol clínico (`PATCH /role`) también.
- **Audit log**: `action="grant_clinical_reviewer"`, `target_type="user"`, `details={reason, previous_role: null, new_account: true}`: la misma acción que conceder el rol, para que el filtro de la bitácora responda «quién recibió acceso a identidades y por qué».
- **Implementación**: `backend/app/routers/admin/users_router.py` (`create_clinical_reviewer`) → `AdminUsersService.create_clinical_reviewer`. Tests: `backend/tests/test_alta_de_revision_clinica.py`.

#### PATCH /admin/users/{user_id}/email
> Nuevo el 2026-09-19. **Solo administrador.** Rectifica el correo de un estudiante (Ley 1581, art. 8.c).

- **Request body** (`ChangeUserEmailRequest`): `{"email": "string", "reason": "string (10-500)"}`. Desde el 2026-10-17 (decisión 17b del PO) `email` tiene que ser de `INSTITUTIONAL_EMAIL_DOMAINS`, con el mismo validador que el registro. Antes admitía cualquier dominio, y el administrador podía mover la cuenta de un estudiante a un buzón suyo y entrar con «¿Olvidaste tu contraseña?». Ahora le haría falta un buzón institucional sin cuenta: se acota, no se cierra, y el aviso a la dirección anterior es lo que lo deja ver.
- **Response 200** (`UserAdminDetail`): la ficha ya actualizada.
- **Errores**: 422 si el dominio no es institucional o el formato no vale; 404 (USER_NOT_FOUND); 403 `"No se puede cambiar el correo de una cuenta de personal"` (CANNOT_CHANGE_EMAIL_ON_STAFF); 409 `"La cuenta ya usa ese correo"` (EMAIL_UNCHANGED) y `"Ese correo ya pertenece a otra cuenta"` (EMAIL_ALREADY_EXISTS).
- **Audit log**: `action="profile_updated"`, `target_type="user_email"`, `details={reason, anterior_masked, nuevo_masked}`. Hasta el 2026-10-17 llevaba además `institucional`, que ahora valdría siempre `true`.
- **Avisos**: después del commit, uno a cada dirección, la nueva y la anterior (la anterior suele rebotar: es el motivo habitual del cambio).
- **Implementación**: `backend/app/routers/admin/users_router.py` (`change_admin_user_email`)

#### PATCH /admin/users/cohort/bulk
- **Request body** (`BulkCohortRequest`):
  ```json
  {"user_ids": ["uuid", ...] (1-500), "cohort": "string (≤64) | null"}
  ```
- **Response 200** (`BulkCohortResponse`):
  ```json
  {"updated": int, "unchanged": int, "not_found": ["uuid"], "skipped_admin": ["uuid"]}
  ```
- **Notas**: declarado antes de `/{user_id}/cohort` para resolver path literalmente. `skipped_admin` cubre todas las cuentas de personal (D-29): una cuenta de bienestar con cohorte asignada entraría en las agregaciones de la tesis como si fuera participante.
- **Audit log**: `action="update_cohort (bulk)"`.
- **Implementación**: `backend/app/routers/admin/users_router.py:355`

#### PATCH /admin/users/{user_id}/cohort
- **Request body** (`SetCohortRequest`): `{"cohort": "string (≤64) | null"}` (null limpia el cohort).
- **Response 200** (`UserCohortResponse`): `{"id": "uuid", "cohort": "string | null"}`
- **Errores**: 404.
- **Audit log**: `action="change_config"`, `target_type="user_cohort"`, `details={old, new}`. Solo la asignación en bloque escribe `update_cohort` (`{old, new, bulk: true}`); es un defecto conocido, anotado en `docs/ADMIN_PANEL.md` §10.3.
- **Implementación**: `backend/app/routers/admin/users_router.py:378`

---

### Admin · Reports (`/admin/reports`)

#### GET /admin/reports
- **Query**: `reason` (enum), `severity` (1-5), `status` (`open|triaged|resolved|dismissed`), `from`, `to` (dates), `page`, `page_size`.
- **Response 200** (`PaginatedResponse[ReportAdminItem]`):
  ```json
  {"items": [{"id": "uuid", "message_id": "uuid", "reporter_id": "uuid", "reporter_id_truncated": "string", "reason": "string", "severity": int | null, "status": "string", "created_at": "iso", "triaged_at": "iso | null", "reporter_context": "string | null", "notes_history": [{"at": "iso | null", "status": "string | null", "notes": "string | null"}, ...]}], "total": int, "page": int, "page_size": int}
  ```
- **Notas**: NUNCA incluye `messages.content` (D-03). `notes_history` se parsea desde `message_reports.details` (formato `[ISO] <status>: <notes>` separados por newline).
- **Implementación**: `admin/reports_router.py:38`

#### GET /admin/reports/export.csv
- **Query**: mismos filtros que `GET /admin/reports`.
- **Response 200**: `text/csv` streaming (`Content-Disposition: attachment; filename="reports.csv"`).
- **Entrega TODAS las filas (fix 2026-09-14, fase 4)**: `export_csv_rows` pedía **una** página de 100 (`page=1, page_size=100`) bajo un comentario que decía «fetch all matching rows». Ahora recorre páginas hasta agotar, con `page_size=100` (el techo que impone el repositorio).
- **Audit log**: `action="export_data"`, `details={resource: "reports", filters: {...}}` emitido por el servicio antes del stream.
- **`reporter_id_hash` en su propio espacio de seudónimos** (2026-09-22): `GET /admin/reports` devuelve el `reporter_id` real de cada reporte, así que cruzar por `id` daba seudónimo ↔ UUID; en el espacio de investigación, esa tabla invertía el CSV de eventos de seguridad.
- **Implementación**: `admin/reports_router.py:68`

#### PATCH /admin/reports/{report_id}
- **Request body** (`ReportStatusUpdate`):
  ```json
  {"status": "triaged | resolved | dismissed", "notes": "string | null"}
  ```
  `notes`: como mucho **2 000 caracteres** (SEG-09a, 2026-09-26); por encima, **422** y el reporte no cambia.
- **Response 200** (`ReportAdminItem`)
- **Errores**: 404 `"Reporte no encontrado"`; 409 `"Transición de estado inválida"` (INVALID_TRANSITION — `open → triaged → resolved` o `open → dismissed`).
- **Audit log**: `action="review_report"`, `details={old_status, new_status, notes_appended}`.
- **Implementación**: `admin/reports_router.py:102`

---

### Admin · Safety Events (`/admin/safety-events`)

#### GET /admin/safety-events
- **Guard**: `require_admin_or_reviewer` — admin **o** `clinical_reviewer` (D-29).
- **Query**: `event_type` (str), `severity` (1-5), `status` (`active|reviewed|resolved`), `from`, `to`, `page`, `page_size`. `from` y `to` son días de Bogotá, los dos incluidos (2026-10-13): antes cortaban el día en UTC, y un evento de las 21:00 salía al pedir el día siguiente y no el suyo.
- **Response 200** (`PaginatedResponse[SafetyEventAdminItem]`):
  ```json
  {"items": [{"id": "uuid", "event_type": "string", "session_id_truncated": "string | null", "severity": int | null, "status": "string", "created_at": "iso | null", "created_on": "YYYY-MM-DD | null", "payload": {...} | null, "notes_history": [{"at": "string | null", "status": "string | null", "note": "string | null", "by_role": "string | null", "note_hidden": bool, "note_purged_at": "string | null"}], "student": {"status": "available | deleted", "user_id": "uuid | null", "display_name": "string | null", "email": "string | null", "cohort": "string | null"} | null}], "total": int, "page": int, "page_size": int}
  ```
- **Dos vistas, según quién pregunta** (2026-10-13, cambio `eventos-sin-llaves`). Al **revisor clínico** le llega el evento entero, como siempre, más `created_on`. Al **administrador**:
  - `created_at` es `null` y `created_on` lleva el día en Bogotá. Dentro de un día, el orden es por `id` y no por hora.
  - `payload` solo lleva `severity`, `keywords`, `filter`, `lineas_nombradas`, `trigger` y `lines_shown`. Cualquier otra clave no sale, tampoco una nueva. `lineas_nombradas` (2026-10-17) es de la segunda capa (`filter = "derivacion"`): números de la lista de líneas, iguales para todo el mundo.
  - `session_id_truncated` es `null` en todos los eventos (hasta el 2026-10-13, solo en los `user_report`): la conversación se vacía cuando el estudiante la borra, y comparando dos lecturas se sabía de quién era (cambio `eventos-sueltos`).
  - En `notes_history`, `note` es `null` y `note_hidden` es `true`, salvo en las notas que escribió otro administrador. Y en esas mismas notas, `note_purged_at` es `null` aunque su texto se haya retirado (SEG-09b): se retira también al borrar la cuenta del estudiante, y la marca diría de quién era el evento.
  - `student` es `null`, como antes.

  Con lo que recibía, unía un evento con el estudiante que hizo un reporte, leía el nombre que el revisor escribe al anotar y cruzaba la hora con las de sesión (R3-1, R3-2 y R3-3). Detalle en `docs/ADMIN_PANEL.md` §4.
- **`notes_history`** (nuevo, D-29): el historial de revisiones, derivado de `payload.admin_notes`. El panel lo pintaba desde hacía meses y el backend **nunca enviaba el campo**; encima el frontend leía la clave `notes` mientras el repositorio escribe `note`, así que la ficha decía «Aún no hay revisiones registradas» para siempre. El lector tolera ambas claves. Las entradas nuevas guardan `by_role` (y `by_id`, que **no** se expone en la respuesta); las ya escritas en producción no lo tienen, por eso todos los campos son opcionales. **`note_purged_at`** (2026-10-17, SEG-09b): la fecha (`%Y-%m-%dT%H:%M:%SZ`, UTC) en que se retiró el texto de la nota, a los 180 días de escribirse (cron L2) o al borrarse la cuenta del estudiante (solo las de revisión clínica); con él, `note` es `null`. Ver `docs/DATA_RETENTION_POLICY.md` §10.
- **`student`** (nuevo, D-29): llega en **`null` para el administrador técnico POR DISEÑO** — la identidad solo se expone al rol clínico. Un `null` aquí no es un fallo de carga ni un dato que falte en BD. Cuando sí viene, `status="deleted"` cubre los dos caminos por los que se pierde la identidad: `user_id IS NULL` porque la cuenta se eliminó (SET NULL, D-14) o un `user_id` que ya no resuelve. Para quien revisa significan lo mismo: la persona ya no está.
- **`payload` ya NO incluye `admin_notes`**: se retira del JSON crudo porque ahora viaja estructurado en `notes_history`, y dejarlo en ambos lo pintaría dos veces en la ficha del evento.
- **Orden (nuevo, D-29)**: cola de **triaje**, no registro cronológico — estado pendiente (`active` → `reviewed` → `resolved`) → severidad descendente con **nulos al final** → `created_at DESC` → `id DESC`. Antes era solo `created_at DESC`, así que una severidad 5 sin revisar de ayer quedaba debajo de una severidad 1 ya resuelta de hoy. El `id` final da orden total: sin él, filas que empatan en los tres primeros criterios pueden salir dos veces o no salir nunca al paginar con `OFFSET/LIMIT`.
- **Audit log**: `action="view_student_identity"` — **una fila por consulta** (no una por evento), con `details={event_ids, student_ids (sin repetidos, ordenados), count, filters}`. Sí, es un `GET` que escribe y commitea: exponer la identidad de un estudiante en crisis solo es defendible si queda constancia de quién la miró. **No se registra nada** si no se reveló ninguna identidad — una página vacía o una consulta del administrador técnico llenarían la bitácora de ruido y enterrarían las lecturas reales.
- **Notas**: NUNCA contenido del mensaje (D-03); `session_id` truncado. `user_id` puede ser null para eventos post-eliminación de cuenta (SET NULL, Evo 005c).
- **Implementación**: `backend/app/routers/admin/safety_events_router.py:58`

#### GET /admin/safety-events/pending-count
> Nuevo el 2026-09-14 (D-29). **Guard**: `require_admin_or_reviewer`.

- **Query**: ninguna. Cuenta los eventos en `status='active'`, sin ningún otro filtro.
- **Response 200** (`PendingCountResponse`): `{"count": int}`
- **Por qué existe como endpoint propio**: alimenta el contador del menú lateral, y el revisor clínico **no entra a `/admin/dashboard`** (el panel de métricas es del administrador técnico). Con el endpoint anterior recibía un 403 que el `catch` del store silenciaba, y el contador se quedaba clavado en cero para siempre — justo la única señal de que hay trabajo esperando.
- **Notas**: declarado **antes** de la ruta con parámetro para que FastAPI resuelva primero el segmento literal y no intente leer `"pending-count"` como UUID (lo que daría 422).
- **Audit log**: ninguno (solo devuelve un entero agregado, sin identidades).
- **Implementación**: `backend/app/routers/admin/safety_events_router.py:93`

#### GET /admin/safety-events/export.csv
- **Guard**: `require_admin` — **deliberadamente NO se abre al revisor clínico** (D-29). El CSV es el artefacto anonimizado para la tesis, sin nada de la persona (desde el 2026-10-13, ni un seudónimo): a quien atiende a un estudiante no le sirve de nada, y la alternativa (un CSV con identidades reales) es justo el archivo que no quieres que salga del sistema — una vez descargado no hay control de acceso, ni bitácora, ni retención. La identidad se consulta en la ficha del evento, que sí deja rastro.
- **Query**: mismos filtros.
- **Response 200**: `text/csv` streaming.
- **Entrega TODAS las filas (fix 2026-09-14, fase 4)**: igual que en reportes, pedía una sola página de 100 y se detenía ahí. Ahora pagina hasta agotar. Es el mismo defecto de integridad que las columnas rotadas de la fase 1 —un archivo que parece válido y no lo es— y pesa igual, porque estos CSV son la evidencia de cumplimiento del piloto.
- **Audit log**: `action="export_data"`, `details={resource: "safety_events", filters: {...}}`.
- **Columnas** (2026-10-13): `id`, `event_type`, `severity`, `status`, `created_on`, sin ningún seudónimo. No lleva `user_id_hash` ni la hora (`eventos-sin-llaves`: el seudónimo de persona era fijo y con él se juntaban los eventos de alguien antes de atribuirlos), ni `session_id_hash` (`eventos-sueltos`: la conversación se vacía cuando el estudiante la borra). Las filas no salen en orden de hora dentro del día.
- **Espacios de seudónimos**: este CSV ya no firma nada. El de Métricas → Seguridad firma el `id` de cada evento en el espacio `EVENTOS`, que ninguna exportación que el administrador pueda invertir comparte (2026-09-22).
- **Implementación**: `backend/app/routers/admin/safety_events_router.py:111`

#### PATCH /admin/safety-events/{event_id}
- **Guard**: `require_admin_or_reviewer` — admin **o** `clinical_reviewer` (D-29).
- **Request body** (`SafetyEventStatusUpdate`):
  ```json
  {"status": "reviewed | resolved", "notes": "string | null"}
  ```
  `notes`: como mucho **2 000 caracteres** (SEG-09a, 2026-09-26); por encima, **422** y el evento no cambia.
- **Response 200** (`SafetyEventAdminItem`) — con la misma vista que el listado para quien hace el `PATCH` (2026-10-13): si aquí saliera la clínica, el administrador recibiría la hora y las notas con solo marcar un evento. Incluye `student` con las mismas reglas que el listado. **Tiene que incluirlo**: el panel fusiona esta fila sobre la que ya tenía (`{...row, ...updated}`), así que devolver `student: null` le borraría al revisor el correo del estudiante justo después de marcar el evento. No se audita otra vez como `view_student_identity`: el `review_safety_event` ya registra quién tocó este evento y la lectura previa del listado ya quedó registrada.
- **Errores**: 404 `"Evento de seguridad no encontrado"`; 409 `"Transición de estado inválida"`.
- **Audit log**: `action="review_safety_event"`, con el **rol real** en `actor_role` (antes iba `"admin"` fijo, lo que etiquetaba como administrador técnico cualquier revisión hecha por bienestar). La nota se anexa a `payload.admin_notes` junto con `by_role` y `by_id`.
- **Implementación**: `backend/app/routers/admin/safety_events_router.py:155`

---

### Admin · Metrics (`/admin/...`)

> Todos los endpoints aceptan `cohort` (str) como filtro opcional, **salvo la pestaña Seguridad y su exportación**, que lo rechazan con 400 (R2-1, 2026-09-26: con un grupo de una persona decían qué eventos de riesgo tuvo). Los que tienen rango aceptan `from`/`to` (date ISO).
>
> **Contrato** (desde el 2026-11-03, T-2 de `contratos-en-las-fronteras`): cada ruta declara su modelo, de `backend/app/schemas/metricas.py` (`ResumenDelPanel`, `MetricasDeUso`, `MetricasDeBienestar`, `MetricasTecnicas` y `MetricasDeSeguridad`), y la forma exacta de cada respuesta está en el contrato publicado. El servicio sigue devolviendo diccionarios, y para los mismos datos la respuesta es la misma byte a byte que con la anotación `dict[str, Any]` de antes (`tests/test_contrato_de_metricas.py`, y con filas de verdad `tests/postgres/test_contrato_de_metricas_en_postgres.py`). Los modelos prohíben las claves sin declarar (`extra="forbid"`): una clave que el servicio añada sin contrato hace fallar la respuesta en las pruebas, en vez de desaparecer de lo que recibe el panel. Los recuentos son enteros; las medias, los porcentajes (en puntos, 0-100) y las latencias medias de las pestañas, decimales.

#### GET /admin/dashboard
- **Query**: `cohort` opcional.
- **Response 200**: `ResumenDelPanel` — KPIs globales del dashboard #27. Es la única respuesta de métricas con una clave que puede faltar, `safety_hidden_for_cohort`: la ruta serializa con `response_model_exclude_unset` (nunca con `exclude_none`, que quitaría las cinco cifras nulas).
- **Con `cohort`** (R2-1, 2026-09-26): las cifras que no son de seguridad se filtran por el grupo; las cinco de seguridad (`safety_events_today`, `safety_events_active`, `safety_events_by_type_30d`, `guardrails_activations_14d`, `last_5_safety_events`) **no se calculan** y llegan en `null`, con `safety_hidden_for_cohort: true`. Sin `cohort`, la respuesta no trae esa clave y las cinco llegan calculadas.
- **`safety_events_today`** (2026-10-13): cuántos eventos hubo hoy, por día de Bogotá. Sustituye a `safety_events_24h`, que contaba una ventana móvil de 24 horas: cada evento salía de ella justo un día después de ocurrir, así que la cifra, pedida cada minuto, decía la hora de cada evento.
- **Sin `sus_avg`** desde el 2026-10-18 (cambio `retiro-del-estudio`, decisión 63 del PO): la clave no llega, ni nula. Los cuestionarios del estudio se hacen y se analizan fuera de la aplicación, y el Resumen ya no consulta `survey_responses`.
- **Sin `mood_distribution_30d`** desde el 2026-10-17 (cambio `alcances-del-admin`, decisión 35 del PO): el panel no lee el check-in. Con un grupo de una persona, «Cómo se sienten» era el ánimo de esa persona.
- **`last_5_safety_events`** (2026-10-13): los cinco últimos eventos (hasta entonces, treinta para agruparlos por conversación), con `id`, `event_type`, `severity`, `status` y `created_on`, el día en Bogotá, y nada más: ni `created_at` ni la conversación (`eventos-sueltos`). El orden dentro de un día no sigue la hora. El Resumen es del administrador, que no recibe la hora de un evento.
- **`latency_avg_ms` y `latency_per_day_30d`** (2026-10-17, `saludo-con-latido`): sin el saludo con que Mabel abre la conversación (`meta.greeting = true`). No responde a ningún mensaje, y su espera es sobre todo la del arranque del modelo. Ver `GET /admin/metrics/technical`. **`latency_avg_ms` es `null` si en los 30 días no hay ninguna respuesta medida** (2026-12-02): era 0, y el panel pintaba «0,00 s» con el punto verde del objetivo; el cliente dice entonces «Aún no hay respuestas medidas».
- **Implementación**: `admin/metrics_router.py:43`

#### GET /admin/metrics/usage
- **Query**: `from`, `to`, `cohort`.
- **Response 200**: `MetricasDeUso` — `active_users_per_day` (`[{date, count}]`), `sessions_per_user_distribution` (los cuatro tramos fijos `1-2`, `3-5`, `6-10` y `10+`, en ese orden), `avg_messages_per_session` y `avg_session_duration_minutes`.
- **Implementación**: `admin/metrics_router.py:53`

#### GET /admin/metrics/wellbeing
- **Query**: `from`, `to`, `cohort`.
- **Response 200**: `MetricasDeBienestar`, `{"session_rating_summary": {"mean": float | null, "count": int, "distribution": [{"rating": 1-5, "count": int}]}}`: la Satisfacción, y nada más. Hasta el 2026-10-17 traía el check-in (ánimo, energía, agobio, compañía, sueño y preocupaciones por día o semana, y el resumen del ánimo). Con un grupo de una persona o un día de un solo check-in eran los valores de alguien con nombre, y el PO decidió sacarlo del panel (decisión 35). Los check-ins de la tesis salen de `backend/scripts/checkins_de_la_tesis.py`, al cierre.
- **Implementación**: `admin/metrics_router.py:65`

#### GET /admin/metrics/technical
- **Query**: `from`, `to`, `cohort`.
- **Response 200**: `MetricasTecnicas` — `latency_percentiles_per_day` (p50/p95/p99, nulos si no hay datos), `pct_turns_under_20s`, `tokens_per_day`.
- **Sin saludos en la latencia** (2026-10-17, cambio `saludo-con-latido`): los percentiles y los turnos bajo 20 s (numerador y denominador) cuentan solo las respuestas a un mensaje del estudiante. El saludo guardado lleva `meta.greeting = true`, la marca del índice `uq_messages_session_greeting`, y se excluye con `(meta ->> 'greeting') IS DISTINCT FROM 'true'`: con `!=`, las cifras se quedarían sin ninguna respuesta, porque ninguna lleva la clave `greeting` y en todas `meta ->> 'greeting'` es NULL. Hasta ese día el saludo entraba con su arranque en frío dentro (de 139 a 201 s). `tokens_per_day` **sí** lo cuenta: el saludo también gasta modelo. Lo fijan `tests/test_latencia_sin_saludos.py`, que compila toda consulta del panel que lee la latencia, y `tests/postgres/test_latencia_sin_saludos_en_postgres.py`.
- **Implementación**: `admin/metrics_router.py:77`

#### GET /admin/metrics/safety
- **Query**: `from`, `to`. **`cohort` → 400** con un mensaje en español que explica por qué (R2-1, 2026-09-26); se rechaza antes de consultar nada. En OpenAPI el parámetro sale como obsoleto (`deprecated`) y con el 400 descrito. Un `cohort` vacío o de solo espacios cuenta como «sin grupo» en todas las rutas de métricas. Se rechaza en vez de ignorarlo porque una URL guardada con el grupo recibiría datos globales creyendo que eran del grupo.
- **Response 200**: `MetricasDeSeguridad` — agregados de safety_events: `safety_events_per_day`, `guardrails_type_distribution`, `infraction_rate` y `top_keywords`, y nada más, **de todos los eventos** (desde el 2026-10-13, cambio `eventos-sueltos`: con el filtro de la investigación, quien entraba o salía del conjunto dejaba ver cuáles eran sus eventos). La tasa cuenta también todas las respuestas de Mabel del rango. **Ninguna cifra cuenta personas con eventos**, a propósito: con `from`/`to` libres, restar esa cifra entre rangos dice qué eventos son de la misma persona. El CSV de esta pestaña (`tab=safety`) lleva `date`, `event_id_hash`, `event_type`, `status` y `severity`. Las cifras de seguridad de la tesis salen de `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, una vez, al cierre. `TestNadaCuentaPersonas` y `TestSeguridadOperativa` fallan si algo de esto vuelve.
- **Implementación**: `admin/metrics_router.py:89`

#### GET /admin/metrics/study — RETIRADO (2026-10-18)
> Ya no existe: responde **404**. La pestaña «Estudio» (SUS, empatía y comparación pre/post) se retiró con `retiro-del-estudio` (decisión 63 del PO): los cuestionarios del estudio se hacen y se analizan fuera de la aplicación, en Google Forms.

#### GET /admin/metrics/export.csv
- **Query**: `tab` (`usage|technical|safety`, requerido), `from`, `to`, `cohort`. **`tab=wellbeing` responde 422** desde el 2026-10-17: era una fila por check-in, y el panel ya no lee el check-in (`alcances-del-admin`). **`tab=study` responde 422** desde el 2026-10-18: la pestaña «Estudio» se retiró (`retiro-del-estudio`). Con `tab=safety`, **`cohort` → 400** (R2-1), antes de exigir la clave de seudónimos y antes de la fila `export_data`: no se exportó nada, así que no queda nada en la bitácora.
- **Response 200**: `text/csv` streaming (`filename="metrics_<tab>.csv"`).
- **Audit log**: `action="export_data"`, `target_type="metrics"`, `details={tab, from, to, cohort}`. Se emite ANTES del stream para no perderse si el cliente desconecta.
- **Espacios de seudónimos** (2026-09-22): `usage` y `technical` firman en `INVESTIGACION` y se cruzan entre sí; `safety` solo firma el evento (`event_id_hash`), en `EVENTOS`.
- **`tab=technical`**: `date`, `message_id_hash`, `session_id_hash`, `latency_ms`, `tokens_prompt` y `tokens_completion`, una fila por respuesta de Mabel a un mensaje. Sin las filas de los saludos desde el 2026-10-17 (`saludo-con-latido`), para que reproduzca las cifras de su pestaña; sus fichas siguen en `tokens_per_day`.
- **Implementación**: `admin/metrics_router.py:111`

---

### Admin · Config (`/admin/...`)

#### GET /admin/config
- **Response 200**: `list[SystemConfigItem]`
  ```json
  [{"key": "string", "value": <any JSON>, "updated_at": "iso"}, ...]
  ```
- **Implementación**: `admin/config_router.py:52`

#### PATCH /admin/config/{key}
- **Headers especiales**: `X-Study-Lock-Override: true` para bypass del study lock.
- **Request body** (`ConfigUpdateRequest`): `{"value": <any JSON>}`
- **Response 200** (`SystemConfigItem`)
- **Errores**:
  - 404 `"Clave de configuración no encontrada"`.
  - 422 `"<msg>"` cuando `INVALID_VALUE:<msg>` (validación per-key).
  - 423 `"STUDY_LOCK_ENABLED:<key>"` si `study_lock_enabled=true` y `key ∈ {safety_keywords, sos_severity_threshold, guardrails_enabled}` (D-04 Fase 8.1) y no se envió el header de override.
- **Audit log**: `action="change_config"`, `target_type="system_config"`, `details={key, old_value, new_value, override?: true}`.
- **Implementación**: `admin/config_router.py:64`

#### GET /admin/consent-versions
- **Response 200**: `list[ConsentVersionItem]` (incluye draft + active + archived).
- **Implementación**: `admin/config_router.py:140`

#### POST /admin/consent-versions
- **Request body** (`ConsentVersionCreate`):
  ```json
  {"version": "string", "title": "string", "body": "markdown (min 10)"}
  ```
- **Response 201** (`ConsentVersionItem`) — `status="draft"` al crear.
- **Errores**: **409** si ya existe una versión con ese número (`consent_versions.version` es UNIQUE): `{"detail": "Ya existe una versión de consentimiento con el número «1.0». Elige otro número."}`; no escribe bitácora. Hasta el 2026-11-03 respondía 500.
- **Audit log**: `action="change_config"`, `target_type="consent_version"`, `details={operation: "create", version, title, status: "draft"}`.
- **Implementación**: `admin/config_router.py:155`

#### POST /admin/consent-versions/{version_id}/publish
- **Response 200** (`ConsentVersionItem`) con `status="active"` y `published_at` seteado.
- **Errores**:
  - 404 `"Versión de consentimiento no encontrada"` (VERSION_NOT_FOUND).
  - 409 `"La versión ya está activa"` (ALREADY_ACTIVE).
  - 422 (BODY_TOO_SHORT) si el cuerpo tiene menos de `MIN_CONSENT_BODY_CHARS` (500) caracteres. Un consentimiento informado tiene que nombrar responsable, finalidad, derechos, retención y contacto; eso no cabe en menos.
  - 422 (HAS_PLACEHOLDERS, 2026-09-17) si el cuerpo conserva marcadores sin rellenar tipo `[NOMBRE DEL INVESTIGADOR]`, `[ACTA N.º Y FECHA]` o `[CORREO DEL COMITÉ DE ÉTICA]`. **El mensaje nombra los marcadores encontrados** para que el admin sepa cuáles faltan. Se detectan con `\[[A-ZÁÉÍÓÚÑ0-9 º.,·-]{4,}\]`: exigir mayúsculas y un mínimo de cuatro caracteres deja pasar «[sic]» o «[1]», que aparecen en documentos legales legítimos. Existe porque un texto con huecos pasa de sobra los 500 caracteres — el defecto que llega a producción no es un consentimiento corto sino uno largo sin terminar, y uno que no nombra al responsable del tratamiento incumple la Ley 1581/2012 igual que uno de diez caracteres.
- **Notas**: publicar archiva la versión activa anterior. Si la publicación se rechaza (422), la versión activa anterior **no se toca** — el rechazo nunca deja a los estudiantes sin consentimiento vigente que aceptar. El suelo de 500 caracteres y la guarda de marcadores aplican solo al **publicar**: `POST /admin/consent-versions` sigue aceptando un `body` de 10 caracteres a propósito, porque el borrador es donde se redacta.
- **Audit log**: `action="change_config"`, `details={operation: "publish", version, new_status: "active"}`.
- **Implementación**: `admin/config_router.py:189`

#### DELETE /admin/consent-versions/{version_id}
- **Response 204**: sin body.
- **Errores**:
  - 404 (VERSION_NOT_FOUND).
  - 409 `"Solo se pueden eliminar borradores..."` (NOT_DRAFT).
  - 409 `"No se puede eliminar este borrador porque otro admin lo publicó..."` (HAS_REFERENCES — race condition).
- **Audit log**: `action="change_config"`, `details={operation: "delete_draft", version, title}` emitido ANTES del commit para preservar `target_id`.
- **Implementación**: `admin/config_router.py:235`

#### GET /admin/services-health
- **Response 200** (`ServicesHealthResponse`):
  ```json
  {"checked_at": "iso", "services": [{"label": "string", "status": "ok | fail | warn | na", "value": "string", "detail": "string | null"}, ...]}
  ```
- **Notas**: probe real de DB, LLM (vía cached `llm_last_test`), fila informativa de voz (Web Speech API, `status: na`), uptime. No audit log (lectura pura).
- **Implementación**: `admin/config_router.py:303`

#### GET /admin/llm-info
- **Response 200** (`LLMInfoResponse`):
  ```json
  {"provider": "mabel_gemma4", "base_url": "string | null", "model": "string", "api_key_masked": "●●●●●●a8f7", "api_key_configured": bool, "timeout_ms": int, "last_test": {LLMLastTestInfo} | null,
   "engines": [{LLMEngineInfo}, ...]}
  ```
  Cada `LLMEngineInfo` es una ficha declarada (`services/llm/motores.py`, cambio `motores-declarados`, 2026-10-17):
  ```json
  {"id": "mabel_gemma4", "name": "Mabel-Gemma4 v1", "description": "string", "active": bool,
   "adapter": "compatible_con_openai", "adapter_label": "Compatible con la API de OpenAI",
   "base_url": "string | null", "base_url_env": "LLM_BASE_URL | null",
   "model": "string", "model_env": "LLM_MODEL | null",
   "api_key_env": ["LLM_API_KEY", "GEMINI_API_KEY"], "api_key_source": "LLM_API_KEY | null",
   "api_key_masked": "●●●●●●a8f7", "api_key_configured": bool,
   "timeout_ms": 180000, "timeout_env": "LLM_TIMEOUT_MS | null", "cold_start_deadline_s": 225,
   "max_tokens": 1000, "title_max_tokens": 64, "context_window": 8192, "context_margin": 256, "input_budget": 6936,
   "reasoning_off": {"chat_template_kwargs": {"enable_thinking": false}} | null,
   "fixed_prompt": true, "system_prompt": "string", "health_url": "string | null",
   "banned_families": ["gemma"], "banned_companies": ["google", "deepmind"], "warning_on_select": "string | null", "missing": "string | null"}
  ```
- **Notas**:
  - La API key NUNCA se retorna raw — solo masked, también en cada ficha.
  - **Todo lo del motor activo sale de UNA ficha**, la que resuelve `system_config.llm_provider_active` (el panel lo cambia sin reiniciar): `provider` es su id; `base_url` (nulo con el SDK de Gemini), `model`, la clave y `timeout_ms`, de esa ficha. Hasta el 2026-09-26 el modelo salía de `LLM_PROVIDER`; hasta el 2026-10-17, la dirección, el tiempo y la clave, y con la base en `gemini` y el entorno en `openai_compat` el panel enseñaba el modelo de Gemini con la dirección y el tiempo de Modal (ARQ3-02).
  - Los campos `*_env` dicen de qué variable de entorno sale cada valor (nulos si la ficha lo escribe tal cual): cambiar una exige editarla y reiniciar; cambiar una ficha, desplegar. Ninguna se edita desde el panel.
  - El prompt va como `system_prompt`: el nombre `prompt` lo prohíbe el guardián D-03 de las respuestas de `/admin/*` (`tests/test_admin_no_message_content.py`).
- **Implementación**: `admin/config_router.py`, `get_admin_llm_info`

#### PATCH /admin/config/llm_provider_active
La ruta genérica de configuración (`PATCH /admin/config/{key}`) con `{"value": "<id>"}`: solo acepta el id de una ficha declarada (`validate_llm_provider_active`); con otro valor, o con un alias, responde 400 con la lista de los declarados. Tampoco el de una ficha sin configurar en este servidor (2026-10-18): responde con el mismo error de validación, diciendo qué falta («…no está configurado en este servidor: falta LLM_BASE_URL.»), y cada ficha de `GET /admin/llm-info` lo trae en `missing`. Aplica desde el próximo mensaje de cada conversación.

#### POST /admin/config/llm/test
- **Antes** `POST /admin/config/gemini/test`, que sigue respondiendo igual, fuera del esquema, para que un panel de la versión anterior no falle a mitad de despliegue (2026-10-17). Prueba el motor activo, sea cual sea.
- **Request body**: vacío.
- **Response 200** (`LLMTestResponse`):
  ```json
  {"ok": bool, "latency_ms": int, "model": "string | null", "error": "string | null", "last_test": {LLMLastTestInfo} | null}
  ```
- **`model`** (2026-09-26, T-1): el `model_name` del mismo adaptador que se prueba, el del proveedor activo en `system_config`. Es `null` solo si ni siquiera se pudo construir el adaptador: entonces no hay modelo al que atribuir el fallo, y un nombre sacado del entorno sería plausible y falso. Lo mismo vale para `details.model` de la bitácora.
- **Audit log**: `action="change_config"`, `target_type="gemini_test"` (el nombre de antes, a propósito: las filas que ya existen lo llevan), `details={ok, latency_ms, model, error}`. NUNCA loguea prompt/response (D-03).
- **Notas — D-12 compliance**: el servicio (`ping_active_llm`, antes `gemini_ping`) flushea el UPSERT en `llm_last_test` dentro de un SAVEPOINT pero NO commitea; el router emite el ÚNICO commit que persiste UPSERT + audit_log atómicamente. Fix de F1 (2026-05-23).
- **Implementación**: `admin/config_router.py:339`

---

### Admin · Audit Logs (`/admin/logs`)

> Append-only por diseño (no hay PATCH ni DELETE). Emails de actors enmascarados (D-04). CSV anonimiza IDs (D-08). **`details` y `target_id` pasan por `fila_para_el_administrador` antes de salir (R-1, 2026-09-22)**: las filas del revisor clínico llegan sin `student_ids`, sin `event_ids` (`student_count` en su lugar) y sin el destino de las fichas que abre (`target_id: null` y el campo `target_hidden: true`; lo que hace sobre su propia cuenta no se oculta); las sesiones que un estudiante valora, oculta o borra salen igual, ocultas: la cola de crisis le enseñaba al administrador el prefijo de la sesión de cada evento, y aunque desde el 2026-10-13 ya no (`eventos-sueltos`), el destino sigue oculto por si otra salida volviera a dar la conversación; cualquier valor que sea un correo, o que esté bajo la clave `email`, llega enmascarado. Detalle: `docs/ADMIN_PANEL.md` §10.4.bis.

#### GET /admin/logs
- **Query**: `actor_id` (**texto**, no UUID — ver abajo), `actor_role` (`admin|student|system|clinical_reviewer`), `action` (str), `from`, `to` (dates), `page`, `page_size`.
- **`actor_id` acepta UUID o correo (2026-09-14, fase 4)**: el parámetro estaba tipado `uuid.UUID` mientras el campo del panel se anunciaba como «admin@umb o uuid», así que teclear una letra devolvía **422**. Ahora es `str | None` y `_resolve_actor_filter` lo traduce a una lista de ids: si el texto parsea como UUID se usa tal cual; si no, se buscan los usuarios cuyo `email` case por `ILIKE '%<texto>%'` (minúsculas). La resolución devuelve `None` cuando no hay filtro y una lista **posiblemente vacía** cuando sí lo hay — esa distinción es el fix: una búsqueda sin coincidencias filtra por `actor_id IN ()` y devuelve **cero** filas, no la bitácora entera.
- **Nota (D-29)**: `clinical_reviewer` se añadió al `Literal` del filtro junto con la migración 014. Sin él, el filtro devolvía **422** justo en la consulta que responde «quién consultó la identidad de qué estudiante» — un rol cuyas filas existen en BD y no se pueden consultar desde el panel.
- **Response 200** (`PaginatedResponse[AuditLogItem]`):
  ```json
  {"items": [{"id": "uuid", "actor_id": "uuid | null", "actor_role": "admin|student|system|clinical_reviewer", "actor_email_masked": "j***@academia.umb.edu.co | null", "action": "string", "target_type": "string | null", "target_id": "string | null", "target_hidden": false, "details": {...} | null, "ip": "string | null", "created_at": "iso"}], "total": int, "page": int, "page_size": int}
  ```
- **Orden**: `created_at DESC, id DESC` (PER2-03, 2026-09-26). `GET /admin/reports` y `GET /admin/users` desempatan igual por `id` desde el mismo día. El `id` da orden total: sin él, las filas con la misma marca de tiempo —las de una acción en bloque— se repetían o se perdían entre páginas, y el CSV, que recorre la bitácora de 100 en 100, llegó a perder 116 de 250 en la reproducción.
- **Notas**: emails se resuelven en batch (single SELECT) para evitar N+1.
- **Implementación**: `admin/audit_logs_router.py:87`

#### GET /admin/logs/export.csv
- **Query**: mismos filtros, `actor_id` incluido (mismo contrato texto/UUID de arriba). **Corte fijo** (2026-09-26): la exportación toma la hora al empezar y la usa como límite superior en todas las páginas (o el `to` pedido, si es anterior), así que lo que se escribe durante la exportación no desplaza las páginas. El filtro por actor se resuelve **una sola vez**, antes de abrir el stream: dentro del bucle repetiría la consulta por página y un cambio de datos a media exportación daría páginas con criterios distintos.
- **Audit log**: `export_data` con `details={resource: "logs", filters}`. En `filters`, `actor_count` es a cuántas cuentas resolvió el filtro «Actor» (`null` sin filtro, `0` si no encajó nadie) y `actor_ids` cuáles, solo si son 10 o menos; **nunca lo tecleado**, que hasta el 2026-09-22 se guardaba tal cual, casi siempre un correo (R-1).
- **Response 200**: `text/csv` streaming (`filename="audit_logs.csv"`). Columnas: `id, actor_id_hash, actor_role, action, target_type, target_id_hash, created_at, ip`. IDs hash = `seudonimo(..., ambito=BITACORA)`, HMAC-SHA256 con clave del despliegue truncado a 16 hex, **en el espacio propio de la bitácora** desde el 2026-09-22: con el `id` en claro, cruzar este CSV con el listado da seudónimo ↔ UUID, y en el espacio de investigación esa tabla invertía el CSV de eventos de seguridad. `target_id_hash` vale `oculto` en las fichas que abre el revisor clínico, igual que el listado (R-1).
- **Entrega TODAS las filas (fix 2026-09-14, fase 4)**: el bucle pedía páginas de `page_size=200` mientras `AuditLogRepository.list_with_filters` recorta a `min(page_size, 100)`, así que la condición de corte `len(items) < page_size` se cumplía (`100 < 200`) y rompía tras la **primera** página. El CSV traía los 100 registros más recientes y nada más, sin aviso. `page_size` pasa a `100` (el techo real del repositorio) y el bucle recorre hasta agotar. Verificado en el QA: la bitácora pasó de 100 a 570 filas.
- **Audit log**: `action="export_data"`, `target_type="audit_logs"`, `details={resource: "logs", filters: {...}}` emitido ANTES del stream.
- **Implementación**: `admin/audit_logs_router.py:172`

---

### Admin · Study Imports (`/admin/study-imports`) — RETIRADO (2026-10-18)

> **`POST /admin/study-imports` ya no existe**: responde **404**. Era la vía de
> entrada, por CSV, de los instrumentos del estudio (SUS, bienestar antes y
> después, rúbrica de empatía) que se recogían fuera de la aplicación. Desde la
> decisión 63 del PO, los cuestionarios se hacen y se analizan fuera, en Google
> Forms, y la aplicación ya no los guarda: se retiraron la ruta, su servicio, la
> acción de bitácora `study_import` (las filas que ya existan se siguen leyendo
> como texto), el tope de cuerpo de 1 MiB y 64 KiB que tenía (queda el del chat),
> la dependencia `python-multipart` y las tablas `survey_responses` y
> `empathy_ratings` (migración `016_retiro_del_estudio`, `docs/DB_SCHEMA.md`).
> El diseño de lo que había: `openspec/changes/archive/2026-11-02-retiro-del-estudio/design.md`.

---

### Admin · Empathy Ratings (`/admin/empathy-ratings`) — RETIRADO (2026-09-13)

> **Los 5 endpoints de este grupo ya no existen.** El módulo «Calificación de
> empatía» se retiró del panel administrativo el 2026-09-13 junto con su router
> (`routers/admin/empathy_ratings_router.py`), su servicio
> (`services/admin/empathy_service.py`) y sus DTOs `Empathy*` de
> `schemas/admin.py`. Cualquier llamada a `/api/v1/admin/empathy-ratings/*`
> responde **404**.
>
> Retirados: `GET /queue`, `POST /`, `GET /rated`, `PATCH /{rating_id}`,
> `GET /stats`. Las acciones de auditoría `empathy_rate` y
> `empathy_rate_updated` salieron de `ALLOWED_ACTIONS` porque ya no las emite
> nadie.
>
> La tabla `empathy_ratings`, su modelo ORM y su repositorio se conservaron
> hasta el 2026-10-18, porque la pestaña «Estudio» de Métricas leía de ellos.
> Ese día `retiro-del-estudio` (decisión 63 del PO) retiró la pestaña, la
> importación por archivo y las dos tablas de los instrumentos del estudio. La
> empatía se mide ahora en la encuesta final, preguntando a los estudiantes
> (decisión 64). Motivo del retiro del módulo de calificación: `docs/ADMIN_PANEL.md`
> §7.

---

## Tabla resumen (todos los endpoints)

| Método | Path | Auth | Audit log |
|---|---|---|---|
| GET | /api/v1/health | pública | — |
| POST | /api/v1/auth/register | pública | user_register |
| POST | /api/v1/auth/login | pública | login / user_login / user_login_failed |
| POST | /api/v1/auth/forgot-password | pública | password_reset_requested |
| GET | /api/v1/auth/reset-password/{token} | pública | — |
| POST | /api/v1/auth/reset-password | pública | password_reset_completed |
| PUT | /api/v1/auth/change-password | JWT | password_changed |
| GET | /api/v1/consent-versions/active | JWT | — |
| POST | /api/v1/consents | JWT (student) | consent_granted |
| PATCH | /api/v1/consents/current | JWT (student) | consent_* |
| GET | /api/v1/users/me/consent-status | JWT | — |
| GET | /api/v1/users/me | JWT | — |
| DELETE | /api/v1/users/me | JWT (student) | user_delete |
| GET | /api/v1/users/me/export | JWT (student) | export_data |
| GET | /api/v1/preferences/me | JWT (student) | — |
| PUT | /api/v1/preferences | JWT (student) | — |
| POST | /api/v1/sessions | JWT + consent | — |
| GET | /api/v1/sessions | JWT + consent | — |
| GET | /api/v1/sessions/{id} | JWT + consent | — |
| PATCH | /api/v1/sessions/{id} | JWT + consent | — |
| POST | /api/v1/sessions/{id}/greeting (SSE) | JWT + consent | — |
| POST | /api/v1/sessions/{id}/messages (SSE) | JWT + consent | — (eventos vía safety_events) |
| GET | /api/v1/sessions/{id}/messages | JWT + consent | — |
| GET | /api/v1/sessions/{id}/rating | JWT + consent | — |
| PUT | /api/v1/sessions/{id}/rating | JWT + consent | session_rated (si cambia) |
| POST | /api/v1/messages/{id}/reports | JWT + consent | — |
| GET | /api/v1/messages/{id}/reports/check | JWT + consent | — |
| POST | /api/v1/safety-events | JWT + consent | — |
| GET | /api/v1/system-config/sos | JWT | — |
| GET | /api/v1/system-config/institution | — (público) | — |
| POST | /api/v1/users/me/history/toggle-off | JWT (student) | history_toggle_off |
| POST | /api/v1/users/me/history/toggle-on | JWT (student) | history_toggle_on |
| PATCH | /api/v1/sessions/{id}/hide | JWT (student) | session_hidden (si cambia) |
| DELETE | /api/v1/sessions/{id} | JWT (student) | session_deleted_hard |
| DELETE | /api/v1/users/me/messages | JWT (student), cuerpo `{"confirmation":"CONFIRMAR"}` | user_messages_hard_delete |
| GET | /api/v1/llm/health | JWT | — |
| GET | /api/v1/admin/users | admin | — |
| GET | /api/v1/admin/users/cohorts | admin | — |
| POST | /api/v1/admin/users/bulk-action | admin | disable_user/enabled/deleted (×N) |
| GET | /api/v1/admin/users/{id} | admin | view_user |
| DELETE | /api/v1/admin/users/{id} | admin | delete_user |
| PATCH | /api/v1/admin/users/{id}/disable | admin | disable_user |
| PATCH | /api/v1/admin/users/{id}/enable | admin | enable_user |
| PATCH | /api/v1/admin/users/{id}/role | admin | grant_clinical_reviewer / revoke_clinical_reviewer |
| POST | /api/v1/admin/users/clinical-reviewers | admin | grant_clinical_reviewer (`new_account`) |
| PATCH | /api/v1/admin/users/{id}/email | admin | profile_updated (`target_type=user_email`) |
| PATCH | /api/v1/admin/users/cohort/bulk | admin | update_cohort (bulk) |
| PATCH | /api/v1/admin/users/{id}/cohort | admin | change_config (`target_type=user_cohort`) |
| GET | /api/v1/admin/reports | admin | — |
| GET | /api/v1/admin/reports/export.csv | admin | export_data |
| PATCH | /api/v1/admin/reports/{id} | admin | review_report |
| GET | /api/v1/admin/safety-events | admin | — |
| GET | /api/v1/admin/safety-events/export.csv | admin | export_data |
| PATCH | /api/v1/admin/safety-events/{id} | admin | review_safety_event |
| GET | /api/v1/admin/dashboard | admin | — |
| GET | /api/v1/admin/metrics/usage | admin | — |
| GET | /api/v1/admin/metrics/wellbeing | admin | — |
| GET | /api/v1/admin/metrics/technical | admin | — |
| GET | /api/v1/admin/metrics/safety | admin | — |
| GET | /api/v1/admin/metrics/export.csv | admin | export_data |
| GET | /api/v1/admin/config | admin | — |
| PATCH | /api/v1/admin/config/{key} | admin | change_config |
| GET | /api/v1/admin/consent-versions | admin | — |
| POST | /api/v1/admin/consent-versions | admin | change_config (create) |
| POST | /api/v1/admin/consent-versions/{id}/publish | admin | change_config (publish) |
| DELETE | /api/v1/admin/consent-versions/{id} | admin | change_config (delete_draft) |
| GET | /api/v1/admin/services-health | admin | — |
| GET | /api/v1/admin/llm-info | admin | — |
| POST | /api/v1/admin/config/llm/test (y la ruta de antes, `/admin/config/gemini/test`, fuera del esquema) | admin | change_config (gemini_test) |
| GET | /api/v1/admin/logs | admin | — |
| GET | /api/v1/admin/logs/export.csv | admin | export_data |

**Total: 72 endpoints**, contados el 2026-10-18 en el OpenAPI de la app (el recuento del cuerpo del documento, arriba).

---

## Errores cross-cutting

Errores comunes que cualquier endpoint puede retornar incluso cuando no estén listados explícitamente arriba:

| Status | Cuándo | Body |
|---|---|---|
| 401 | `Authorization` ausente o token inválido / expirado. **Con sesión, un 401 significa solo eso**: fuera de `POST /auth/login` lo responde únicamente el middleware, porque el cliente borra el token y abre «Sesión expirada» al recibirlo. Un rechazo «de negocio» usa 400, 403, 409 o 422 (`tests/test_contrasena_del_personal.py`) | `{"detail": "No autenticado"}` o `{"detail": "Token invalido"}` o `{"detail": "Token expirado"}` |
| 403 | Cuenta deshabilitada (`disabled_at != null`) | `{"detail": "Cuenta deshabilitada"}` |
| 403 | Role insuficiente (`require_role`) | `{"detail": "Acceso denegado"}` |
| 403 | Consent insuficiente (`require_consent`) | `{"detail": {"message": "Consentimiento requerido", "consent_status": "no_consent | revoked | new_version_required"}}` |
| 404 | Recurso no encontrado | `{"detail": "<recurso> no encontrado"}` |
| 413 | El cuerpo pasa del tope de la ruta: 128 KiB por defecto y 1 MiB el mensaje del chat. Se responde antes de leer el cuerpo | `{"detail": "La solicitud es demasiado grande."}` |
| 422 | Validación Pydantic falla | shape `{"detail": [{"loc": [...], "msg": "...", "type": "..."}]}` (FastAPI default) |
| 500 | Excepción no manejada | log al backend; el cliente recibe el detalle del except branch correspondiente o un default genérico |

---

## SSE endpoint detallado — `POST /sessions/{id}/messages`

Uno de los dos endpoints streaming del sistema; el otro es el saludo, que emite un solo evento (ver su sección). Implementado con `StreamingResponse(media_type="text/event-stream")` y la misma función de latido que el saludo (`session_router._con_latido`): un comentario `: keepalive` cada 15 s mientras el modelo no entrega nada.

### Formato de events

Cada event es una línea `data: <json>\n\n`. El JSON no está bajo una key envolvente fija — el cliente debe inspeccionar las keys:

**Contrato** (desde el 2026-11-03, A-1 de `contratos-en-las-fronteras`): los cinco eventos son modelos de `backend/app/schemas/chat.py` —`FirmaEvent`, `RiskEvent`, `TokenEvent`, `ErrorEvent` y `DoneEvent`, en su unión `ChatEvent`— y el contrato publicado describe la ruta como `text/event-stream` con el contrato de cada evento (`itemSchema`). El servicio los construye y el router los serializa en un solo sitio (`session_router.serializar_evento`), con los mismos bytes que antes: los separadores de `json.dumps` (`", "` y `": "`), lo que no es ASCII escapado (`\u00e9`), las claves en el orden de abajo y las opcionales solo cuando aplican. Un casete grabado con el código de antes (`backend/tests/datos/sobre_del_chat.json`) lo fija camino por camino. **El único cambio de bytes**: el error que emite el router ante un `ValueError` a mitad del stream («Sesión finalizada»…) sale ahora escapado como los demás eventos; antes salía con las tildes sin escapar. El JSON es el mismo.

0. **Firma del mensaje** (solo sin historial, siempre lo primero, 2026-11-01; el servidor ya pasó el filtro previo y escribió su evento):
   ```
   data: {"firma_usuario": "<string>"}

   ```
1. **Pre-filter guardrail** (opcional; el primer event si aplica y hay historial):
   ```
   data: {"risk_detected": true, "severity": 3}

   ```
2. **Tokens del LLM** (uno por chunk del provider):
   ```
   data: {"token": "Hola"}

   data: {"token": ", "}

   data: {"token": "¿cómo"}

   ```
3. **Error** (terminal — solo si el stream falla **sin haber emitido un solo token**):
   ```
   data: {"error": "Mabel necesita una pausa breve (límite del proveedor alcanzado). Intenta de nuevo en unos minutos. Si necesitas ayuda ahora mismo, pulsa el botón SOS."}

   ```
   Todo `error` termina con el recordatorio del botón SOS desde el 2026-10-17 (B4): Mabel no contestó, y las líneas del panel no dependen del modelo. Casos detectados: 429/rate-limit, 401/api-key, timeout, cold-start (el adaptador agotó el plazo de su ficha, 225 s con Mabel-Gemma4 v1: «Mabel tardó más de lo normal en despertar…», sin cifras), model-not-found, connect/network, y los cortes de la envoltura antes de mostrar nada (degeneración, y el tope de fichas de la ficha). Default: `"Error al generar respuesta (<ExceptionType>). Intenta de nuevo o avisa al administrador si persiste."`

   El límite del proveedor se reconoce por `429`, `resource_exhausted`, «too many requests» o la frase «rate limit» (también `rate_limit` y `ratelimit`), no por las letras «rate» sueltas (ARQ3-01, 2026-10-17): el SDK de Gemini enlaza a `…/api/generate-content#finishreason` cuando bloquea una respuesta, y hasta entonces una respuesta bloqueada llegaba como «límite del proveedor alcanzado». Ahora cae en el aviso genérico.

   Si el fallo llega **después** de haber emitido tokens, NO se emite `error`: el texto recibido se conserva y el mismo mensaje viaja como `aviso` dentro del `done`.
4. **Done** (terminal, siempre que se haya emitido al menos un token):
   ```
   data: {"done": true, "message_id": "<uuid | null>", "latency_ms": 1234, "risk_detected": true (opcional), "aviso": "<string>" (opcional), "firma_usuario": "<string>" (sin historial), "firma_respuesta": "<string>" (sin historial)}

   ```
   `message_id` es null si `save_history=false`. `risk_detected` lo pone el posfiltro o la segunda capa (Mabel derivó a una línea de crisis, 2026-10-17; una vez por conversación y por línea desde la decisión 83): el cliente abre el panel SOS. `aviso` significa «respuesta válida pero incompleta»: se muestra como nota junto al mensaje y **no** debe descartar el texto ya recibido. `firma_usuario` y `firma_respuesta` solo llegan sin historial: el cliente las devuelve con cada turno en `contexto` (ver el cuerpo de la petición).

   Un evento puede llegar **partido entre dos lecturas** del stream (un proxy corta donde quiere). El cliente acumula la línea incompleta hasta la siguiente lectura (`chatStore.sendMessage`, 2026-09-26): antes cada lectura se partía por su cuenta y el trozo cortado se perdía, y con él un pedazo de la respuesta o una firma que ya no cuadraba con el texto.

### Reconnect

**No implementado**. El stream es one-shot. Si el cliente se desconecta:
- Los messages `user` ya quedaron persistidos (commit ocurre ANTES del stream LLM).
- El message `assistant` se persiste DESPUÉS del stream completo solo si `save_history=true`.
- El cliente debe iniciar una nueva request si quiere retry — el LLM se ejecutará de nuevo (no idempotente).

### Ejemplo de cliente (fetch + ReadableStream)

```js
const res = await fetch('/api/v1/sessions/<id>/messages', {
  method: 'POST',
  headers: {'Authorization': `Bearer ${jwt}`, 'Content-Type': 'application/json'},
  body: JSON.stringify({content: 'hola', voice_mode: false}),
});
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
while (true) {
  const {value, done} = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, {stream: true});
  const lines = buffer.split('\n\n');
  buffer = lines.pop(); // último parcial
  for (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    const evt = JSON.parse(line.slice(6));
    if (evt.token) append(evt.token);
    else if (evt.error) showError(evt.error);   // solo llega si no hubo ni un token
    else if (evt.done) {
      // `evt.aviso`, si viene, NO invalida el texto acumulado: la respuesta
      // llegó y quedó incompleta. Mostrarlo como nota, nunca como error.
      finalize(evt);
    }
  }
}
```

---

## Voice endpoints — notas operativas (histórico)

> Retirados el 2026-09-06: la voz corre en el navegador (Web Speech API). Encabezado conservado para no romper enlaces.

---

## Admin RBAC — garantías

1. **Backend**: cada endpoint admin usa `Depends(require_admin)` = `require_role("admin")`. La dependency lee el JWT, valida usuario activo (no eliminado, no deshabilitado), y verifica `user.role == "admin"`. Falla con 401 (no auth) o 403 (no admin).
2. **Frontend**: `RoleGuard` (`frontend/src/guards/RoleGuard.tsx`) redirige a `/` si el usuario autenticado no tiene rol admin. Es defensa en profundidad — el backend es la fuente real.
3. **No hay rate-limit por rol** en el MVP (CHECK constraints de DB + invariantes de servicio actúan como salvaguardas). Sí hay, desde el 2026-09-23, límites **por cuenta** en el inicio de sesión, la recuperación y las llamadas al modelo (R-4, `app/core/limites.py`, con su 429 en `app/middleware/limites_http.py`).
4. **Admins NO firman consent**: `require_consent` retorna inmediatamente para `role=admin` (middleware/auth.py:182). Esto permite que un admin opere sin tener un `consent` activo.
5. **Audit chains**: cada mutación admin produce un `audit_logs` row con `actor_id=admin.id`, `actor_role="admin"`, `ip`, `details`. Esto cubre Ley 1581 art. 25 (registro de operaciones).

---

## Regenerar este catálogo

```bash
# 1. Ver registro de routers
grep -n "include_router" backend/app/main.py

# 2. Enumerar todos los handlers
grep -rEn '^@router\.(get|post|put|patch|delete)' backend/app/routers/ \
  | sed 's/.*@router\.//' | sort

# 3. Obtener el OpenAPI vivo (requiere backend corriendo)
cd backend && uvicorn app.main:app --port 8000 &
curl http://localhost:8000/openapi.json | jq .paths

# 4. Listar schemas
ls backend/app/schemas/
```

Para recontar:
```bash
grep -rcE '^@router\.(get|post|put|patch|delete)' backend/app/routers/
```

---

## Drift / pendientes

Hallazgos al hacer este catálogo (2026-05-24):

1. ~~**`/auth/forgot-password`** — `reset_link` en la respuesta~~ → **resuelto el 2026-09-19**. El campo se eliminó del DTO y el enlace viaja por correo. Hasta esa fecha el token se creaba y no se lo entregaba nadie: la recuperación de contraseña no funcionaba en producción. Ver `BACKEND_SERVICES.md` §2.4 y §2.13.
2. ~~**`POST /sessions/{id}/messages` (SSE)** — no provee heartbeats~~ → **resuelto**: emite `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s) mientras el modelo no responde, y desde el 2026-10-17 el saludo lleva el mismo latido (`_con_latido`, cambio `saludo-con-latido`). Sigue sin usar el SSE nativo de FastAPI (`fastapi.sse`), a propósito: su generador corre después de enviar las cabeceras, y los errores previos (404, 403, 409, 429) dejarían de poder ser códigos.
3. **`PATCH /sessions/{session_id}`** — usa union type `UpdateSessionCheckin | UpdateSessionEnd`. FastAPI/Pydantic discrimina por shape, pero un body ambiguo (que tenga ambos `action="end"` y `checkin_payload`) caerá en la primera rama válida. La UI nunca manda esto, pero un cliente externo podría confundirse — considerar discriminated union explícito con tag (`type: "checkin" | "end"`).
4. ~~`POST /asr/transcribe`~~ — endpoint retirado el 2026-09-06 (voz en navegador).
5. ~~**Endpoints admin metrics** — los responses son `dict[str, Any]` sin DTO formal~~ → **resuelto el 2026-11-03** (T-2, `contratos-en-las-fronteras`): cada ruta declara su modelo de `schemas/metricas.py`. Las interfaces escritas a mano de `Metrics.tsx` y `Dashboard.tsx` siguen ahí hasta que el panel use los tipos generados del contrato (A-5, después de partir esas páginas).
6. **`/admin/empathy-ratings/*`** — retirado el 2026-09-13. Ya no hay ninguna API para leer o escribir `empathy_ratings`, y desde el 2026-10-18 tampoco la tabla (`retiro-del-estudio`, migración 016).
7. **`PATCH /admin/config/{key}`** — el `X-Study-Lock-Override` header es informal y solo respetado por este endpoint. No documentado en OpenAPI generado.
8. **Estado `triaged`** — `triaged_at` aparece en `ReportAdminItem` pero la transición es manual vía PATCH y no se documenta en respuesta de éxito. La UI lo infiere del nuevo `status`.
9. **Audit log actions** — `action` se cierra en código para escribir (`ALLOWED_ACTIONS`, `audit_service.py`) y **sigue como texto en las respuestas, a propósito** (2026-11-03, `contratos-en-las-fronteras`): la bitácora conserva filas con acciones antiguas, y un `enum` haría fallar la pantalla al leerlas.

---

**Fin del catálogo.**
