# Esquema de Base de Datos — Mabel IA

> **Estado**: alineado al 2026-10-18 (migraciones `016_retiro_del_estudio`, `017_preferencias_retiradas` y `018_lineas_de_la_semilla`, las dos últimas de solo datos) · **14 tablas** (13 del modelo y `alembic_version`) · cifras medidas contra una base creada con las migraciones (`pg_catalog`); las de producción son las del 2026-09-13 más lo que suman la 015 y la 016 (§1)
> **Fuente de verdad operativa**: `backend/alembic/versions/*.py` (las migraciones aplicadas son la realidad)
> **DDL declarativo**: `db/schema_postgresql.sql` (tiene drift parcial — falta `session_ratings` y `sessions.hidden_at`/`hidden_reason`; ya no tiene `survey_responses` ni `empathy_ratings`, que retiró la 016)
> **Reemplaza**: `DB_SCHEMA_REVIEW.md`, `DB_SCHEMA_EVOLUTION_002.md`, `DB_SCHEMA_EVOLUTION_004.md`, `REPORTE_VALIDACION_BD_INTERFACES.md`, Notion "Esquema Definitivo de BD"

---

## 1. Resumen ejecutivo

Cifras **medidas sobre la base de producción** el 2026-09-13 (`pg_catalog`,
no `information_schema`: esta última filtra por privilegios y desde un rol de
solo lectura informa de 0 claves foráneas, que es falso), más lo que suman las
migraciones 015 y 016, medido en una base desechable creada solo con las
migraciones (el 2026-10-18: PostgreSQL 18.1).

| Métrica | Valor |
|---------|-------|
| Tablas | **14** (13 del modelo + `alembic_version`) con la migración 016 (16 con la 015: las dos del estudio salieron) |
| Columnas totales | **108** con la migración 016 (124 con la 015; 123 medidas el 2026-09-13, incluida la de `alembic_version`) |
| PRIMARY KEY | **14** |
| Foreign keys | **16** (la 016 quita 4: dos de `survey_responses` y dos de `empathy_ratings`) |
| CHECK constraints | **15** con la migración 016 (18 con la 015; 17 medidos el 2026-09-13) |
| UNIQUE constraints | **5** (eran 7 hasta la 016) |
| Índices (incluidos los de PK/UNIQUE) | **43** (eran 51 hasta la 016) |
| Migración aplicada en producción | `013_seed_llm_provider` (medido el 2026-09-13) |
| Última migración en el repo | `018_lineas_de_la_semilla` (2026-10-18, solo datos: ver la Evo 018; probada en una base desechable con `upgrade`, `downgrade -1`, `upgrade`, `downgrade base`, `upgrade` y `alembic check`). Antes, `017_preferencias_retiradas` (2026-10-18, solo datos: no cambia ninguna cifra), ensayada con Alembic en una base desechable. La anterior con esquema es `016_retiro_del_estudio` (2026-10-18) — probada en una base desechable (PostgreSQL 18.1): `upgrade`, `downgrade -1`, `upgrade`, `downgrade base`, `upgrade` y `alembic check`; en producción la aplica el despliegue (`alembic upgrade head` del `Dockerfile`). Antes, la 015 (2026-10-17), probada en 18.1 y 16.15 |

**Motor**: PostgreSQL — **18.6 en producción** (Railway actualizó el plugin;
la documentación anterior decía 16) y Docker Compose `postgres:16` en
desarrollo sobre el puerto 5433. La diferencia de versión mayor entre dev y
prod no ha dado problemas hasta ahora, pero conviene saberla antes de usar
sintaxis específica de una versión.
**Tipos temporales**: todas las columnas son `TIMESTAMPTZ` desde la Evo 007 (2026-05-22).
**Identificadores**: UUID (`gen_random_uuid()` vía `pgcrypto`) en todas las PKs salvo `system_config` (TEXT PK por decisión de arbitraje del Agente 02 — las keys son identificadores semánticos conocidos en código). En los modelos, la clave UUID se declara una sola vez, en `UUIDMixin` (`backend/app/models/base.py`), que heredan los once modelos con clave `id` desde el 2026-11-03 (cambio `archivos-grandes`; `preferences`, con clave `user_id`, y `system_config` quedan fuera). Sin cambio de esquema: `sort_order=-1` deja `id` la primera columna, como estaba, y `alembic check` no ve diferencias; `backend/tests/test_clave_primaria_uuid.py` fija la definición y el orden de las columnas.
**Extensiones**: `pgcrypto` (UUIDs server-side).
**Efecto de la migración 014 sobre las cifras**: ninguno. Solo **amplía el vocabulario de dos CHECK ya existentes** (`chk_users_role`, `chk_audit_logs_actor_role`): no crea tablas, columnas ni índices, y el recuento de CHECK sigue en 17 porque cada uno se recrea con su mismo nombre.
**Efecto de la migración 015 sobre las cifras** (2026-10-17): **+1 columna** (`users.token_version`) y **+1 CHECK** (`chk_users_token_version`); ni tablas, ni claves foráneas, ni UNIQUE, ni índices. Medido en una base creada solo con las migraciones: de 122 a 123 columnas sin contar la de `alembic_version` (de 123 a 124 contándola, que es como se midió producción) y de 17 a 18 CHECK.
**Efecto de la migración 016 sobre las cifras** (2026-10-18): **−2 tablas** (`survey_responses` y `empathy_ratings`, la importación y la pestaña «Estudio» que las usaban ya no existen), **−16 columnas** (9 y 7), **−2 PRIMARY KEY**, **−4 FOREIGN KEY** (dos de cada una), **−3 CHECK** (`chk_survey_responses_instrument`, `chk_survey_responses_phase` y `chk_empathy_ratings_score`), **−2 UNIQUE** (`uq_survey_user_instrument_phase` y `uq_empathy_ratings_message_rater`) y **−8 índices** (cuatro por tabla, contando el de la clave primaria y el del UNIQUE). Medido en la base desechable en la 015 y otra vez en la 016: de 16 a 14 tablas, de 124 a 108 columnas, de 16 a 14 PK, de 20 a 16 FK, de 18 a 15 CHECK, de 7 a 5 UNIQUE y de 51 a 43 índices. Ninguna otra tabla tenía una clave foránea hacia ellas.
**Borrado de datos**: hard DELETE en MVP (D-14). `safety_events.user_id` y `audit_logs.actor_id` usan `ON DELETE SET NULL` para preservar evidencia anónima post-eliminación de cuenta.

### Tablas por dominio

| Dominio | Tablas |
|---------|--------|
| Autenticación | `users`, `password_reset_tokens` |
| Consentimiento | `consent_versions`, `consents` |
| Preferencias | `preferences` |
| Conversación | `sessions`, `messages`, `message_reports`, `attachments` |
| Seguridad | `safety_events` |
| Investigación | `session_ratings` (las tablas `survey_responses` y `empathy_ratings` se retiraron en la Evo 016) |
| Auditoría | `audit_logs` |
| Sistema | `system_config` |

---

## 2. Catálogo de tablas

### 2.1 Autenticación

#### `users`

Tabla maestra de cuentas. Soporta tres roles (`student`, `admin`, `clinical_reviewer` — este último desde la migración 014), bloqueo administrativo (`disabled_at` + razón) y hard DELETE (`deleted_at` se reserva pero el flujo actual borra directamente — D-14).

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK generada server-side por `pgcrypto`. Se referencia desde 11 tablas hijas (preferences, sessions, consents, audit_logs.actor_id, etc.). El generar UUID en Postgres y no en Python evita colisiones por clock-skew en múltiples workers. |
| `email` | TEXT | NO | — | UNIQUE. Correo institucional UMB (regla aplicada en `backend/app/schemas/auth.py` `RegisterRequest`, no en BD — se permite cualquier email para el flujo de invitación admin). Caso-insensitivo a nivel de búsqueda (`func.lower()` en `users_service.list_paginated`). |
| `hashed_password` | TEXT | NO | — | bcrypt hash (cost 12) generado en `AuthService.register`. Nunca expuesto fuera del backend; no aparece en `users/me` (Pydantic schema lo omite). En una cuenta que ya existe solo lo reescribe `UserRepository.update_password` —el cambio (`PUT /auth/change-password`), el restablecimiento (`POST /auth/reset-password`) y el reinicio de `seed_admin`—, que sube `token_version` en el mismo `UPDATE` (2026-10-17; lo vigila por AST `tests/test_sesiones_revocables.py`). |
| `display_name` | TEXT | SÍ | — | Nombre visible. NULL cuando el admin invita un usuario sin nombre o cuando se importa un alta legacy. Frontend hace fallback a `email.split('@')[0]` o "Usuario" (ver `StudentSidebarV3.tsx:560`, `UserMenu.tsx:161`). Pre-MVP el registro lo exige (`auth.RegisterRequest`); por eso usuarios self-served siempre lo tienen. |
| `role` | TEXT | NO | `'student'` | `student` \| `admin` \| `clinical_reviewer` (CHECK `chk_users_role`). Decisión D-01: login unificado, el JWT incluye `role` y el frontend redirige con `RoleGuard`. `clinical_reviewer` (migración 014, D-29) es **personal de bienestar de la UMB**: el único rol que ve la identidad del estudiante detrás de un evento de seguridad. Es un valor de esta columna y no una bandera sobre `admin` para que ese privilegio no venga de regalo con el acceso operativo. Desde la fase 3 **sí hay endpoint** para cambiarlo: `PATCH /admin/users/{id}/role` (solo admin, motivo obligatorio, auditado como `grant_clinical_reviewer` / `revoke_clinical_reviewer`); admite únicamente `student` ↔ `clinical_reviewer`, nunca `admin`. |
| `disabled_at` | TIMESTAMPTZ | SÍ | — | Bloqueo administrativo. NULL = cuenta activa. NOT NULL = `auth_service.login` responde 403. Set por `admin/users_service.disable_user`. El token de una sesión ya abierta sigue firmado, pero el middleware (`get_current_user`) responde 403 «Cuenta deshabilitada» en cada petición; por eso deshabilitar no sube `token_version`. |
| `disabled_reason` | TEXT | SÍ | — | Texto libre del admin (visible en `UserDetailDrawer`). CHECK `chk_users_disabled_reason` la fuerza obligatoria cuando `disabled_at IS NOT NULL` — invariante de BD, no se puede bypassear desde código. Auditada en `audit_logs.detail.reason`. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Server-side default. Usada en métricas de altas semanales (`metrics_service.users_new_this_week`). |
| `deleted_at` | TIMESTAMPTZ | SÍ | — | **Reservada — sin uso operativo al 2026-05-24**. D-14 fuerza hard DELETE: `account_service.delete_account` ejecuta `DELETE FROM users` directo (CASCADE en hijas). Se mantiene la columna para post-MVP si se decide soft delete. **No leer en queries** — el flujo asume "si la fila existe, está viva". |
| `cohort` | TEXT | SÍ | — | Marcador del estudio cuasi-experimental (Evo 006). Valores observados: `piloto-fase1`, `dev`, `control`, `intervention`. Sin CHECK constraint — texto libre para flexibilidad. Filtro principal del panel de métricas (`metrics_service` acepta `cohort=`). Índice parcial `idx_users_cohort` omite NULL (admin no participa del estudio). Editable desde `PATCH /admin/users/{id}/cohort` (auditado como `target_type='user_cohort'`). |
| `token_version` | INTEGER | NO | `0` | **Versión de sesión** (Evo 015, 2026-10-17, SEG-07). El JWT la firma en el claim `ver`, y el middleware (`get_current_user`) rechaza con 401 el token que lleva otra. Toda escritura de la contraseña la sube en el mismo `UPDATE` que el hash (`token_version = token_version + 1 … RETURNING`), así que cambiar o restablecer la contraseña cierra todas las sesiones abiertas; el dispositivo que la cambia recibe un token nuevo. Un token sin `ver` (anterior a la migración) vale como 0, y por eso el despliegue no expulsó a nadie. Sin índice: se lee con la fila que el middleware ya carga por clave primaria. No entra en ninguna exportación (todas enumeran sus columnas). |

**CHECK constraints**
- `chk_users_role`: `role IN ('student', 'admin', 'clinical_reviewer')` (ampliado en la migración 014; antes `('student', 'admin')`)
- `chk_users_disabled_reason`: `disabled_at IS NULL OR disabled_reason IS NOT NULL`
- `chk_users_token_version`: `token_version >= 0` (Evo 015)

**Índices**
- PK `users_pkey` sobre `id`
- UNIQUE `users_email_key` sobre `email`
- `idx_users_cohort` parcial: `(cohort) WHERE cohort IS NOT NULL`

**Evolución**: creada en `08b6189ffc35` (initial). `cohort` agregada en Evo 006. Tipos temporales migrados a TIMESTAMPTZ en Evo 007. Tercer valor de `role` en Evo 014. `token_version` y su CHECK en Evo 015.

---

#### `password_reset_tokens`

Almacena tokens de recuperación de contraseña (hash SHA-256 nunca el token en claro). Un token consumido (`used_at IS NOT NULL`) no puede reutilizarse.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Identificador interno; no se devuelve al usuario (el usuario solo ve el `token` en claro, que NO se guarda). |
| `user_id` | UUID | NO | — | FK `users.id` ON DELETE CASCADE. El CASCADE permite que al eliminar la cuenta los tokens pendientes desaparezcan automáticamente (D-10: tokens en tabla separada, no como columnas en `users`). |
| `token_hash` | TEXT | NO | — | SHA-256 hex del token aleatorio (`secrets.token_urlsafe`). **El token en claro nunca toca disco** — solo el hash. UNIQUE garantiza que dos solicitudes no pueden generar el mismo hash. Validación en `auth_service.reset_password`: hashea el token recibido y busca por igualdad. |
| `expires_at` | TIMESTAMPTZ | NO | — | Caducidad típica: 60 min (configurable en `auth_service`). `expires_at < now()` invalida el token aunque siga sin usarse. No hay cron de limpieza — se purgan al delete del user. |
| `used_at` | TIMESTAMPTZ | SÍ | — | Marca el consumo. NULL = token disponible. NOT NULL = ya redimido (`auth_service.reset_password` lo setea atómicamente con el cambio de password). El índice parcial `idx_prt_token_active` solo cubre filas `used_at IS NULL` para acelerar la búsqueda del path feliz. **Idempotente**: re-usar un token usado devuelve 400, no error de BD. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Server-side default. Usado por `idx_prt_user_created` para mostrar el historial de solicitudes ordenado descendiente. |

**Índices**
- PK
- UNIQUE `password_reset_tokens_token_hash_key`
- `idx_prt_user_created`: `(user_id, created_at DESC)`
- `idx_prt_token_active` parcial: `(token_hash) WHERE used_at IS NULL`

**Evolución**: creada en initial. TIMESTAMPTZ en Evo 007.

---

### 2.2 Consentimiento

#### `consent_versions`

Documento legal del consentimiento informado (Ley 1581/2012). Cada versión guarda el cuerpo completo para auditabilidad. Una versión `active` a la vez; el resto queda `draft` o `archived`.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Referenciada por `consents.consent_version_id` con `ON DELETE RESTRICT` (no se puede borrar una versión que tenga aceptaciones — protege evidencia legal). |
| `version` | TEXT | NO | — | UNIQUE. Identificador semántico (ej. `1.0`, `1.1`, `2.0`). Texto libre, no semver enforced. Usado por humanos en el panel admin para distinguir versiones; el código nunca parsea el formato. |
| `title` | TEXT | NO | — | Título visible al usuario en la pantalla de consentimiento (`/consent`). Se muestra como heading del documento. |
| `body` | TEXT | NO | — | Texto legal **completo**, formato Markdown (renderizado en frontend con `marked` o equivalente). **Inmutable en producción**: una vez activada, modificar el body invalidaría la evidencia legal de aceptación. Para cambiar el texto se crea una versión nueva (D-09). Tamaño esperado: 5-20 KB. |
| `status` | TEXT | NO | `'draft'` | `draft` \| `active` \| `archived` (CHECK `chk_consent_versions_status`). **Invariante**: solo una versión puede estar `active` a la vez. El índice parcial `idx_consent_versions_active` permite el lookup `WHERE status='active'` sin scan. `admin/config_service.activate_consent_version` (línea 248-258) hace UPDATE atómico: archiva la actual y activa la nueva en la misma transacción para mantener el invariante. |
| `published_at` | TIMESTAMPTZ | SÍ | — | Fecha de publicación (cuando pasó de `draft` a `active`). NULL = nunca publicada. Se conserva al pasar a `archived` para auditoría histórica. |
| `created_by` | UUID | SÍ | — | FK `users.id` ON DELETE SET NULL. Admin que redactó la versión. SET NULL preserva el documento si la cuenta del admin se elimina (versión legal sobrevive a la persona). |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Fecha de creación del registro (no de publicación — para eso `published_at`). |

**CHECK**
- `chk_consent_versions_status`: `status IN ('draft','active','archived')`

**Índices**
- PK; UNIQUE `consent_versions_version_key`
- `idx_consent_versions_active` parcial: `(status) WHERE status = 'active'`

**Seed**: `3c6f5125803d_seed_consent_version_active.py` inserta la versión `1.0` con el texto legal de la UMB.

**Evolución**: creada en initial; TIMESTAMPTZ en Evo 007.

---

#### `consents`

Aceptación del consentimiento por usuario. Re-aceptación post-revocación se hace vía UPDATE (`SET revoked_at = NULL`) no INSERT — el UNIQUE compuesto `(user_id, consent_version_id)` lo enforza.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Identificador interno; en logs y exports se usa el par `(user_id, consent_version_id)` como llave semántica. |
| `user_id` | UUID | NO | — | FK `users.id` ON DELETE CASCADE. CASCADE porque el consentimiento sin user no tiene sentido legal (y la evidencia del acto se preserva via `audit_logs` con `target_type='consent'`). |
| `scope` | TEXT | NO | — | `solo_uso` \| `uso_mejora_anon` (CHECK `chk_consents_scope`). **Semántica**: `solo_uso` = el usuario solo permite usar sus datos para su propia experiencia; los mensajes >30 días deben redactarse (Cron L2 pendiente, ver §6). `uso_mejora_anon` = permite uso agregado anonimizado para investigación/mejora del modelo. Leído por `history_service` y servicios de métricas para decidir qué datos incluir. PO-Q1 cubre la decisión. |
| `accepted_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Timestamp del acto de aceptación (server-side). Es la **fuente legal** del consentimiento — D-09 exige scroll hasta el final antes de aceptar; el frontend solo dispara el POST cuando esa condición se cumple. |
| `revoked_at` | TIMESTAMPTZ | SÍ | — | NULL = consentimiento activo. NOT NULL = revocado. **Modelo de re-aceptación** (PO-Q1, Evo 005): tras revocar, si el usuario vuelve a aceptar la MISMA versión, se hace UPDATE `SET revoked_at = NULL, accepted_at = now()` (no INSERT — UNIQUE `(user_id, consent_version_id)` lo prohibiría). Si aparece una versión nueva, sí se inserta una fila nueva. |
| `consent_version_id` | UUID | NO | — | FK `consent_versions.id` ON DELETE RESTRICT. **Invariante crítico** (Evo 005): NOT NULL desde 2026-02-24. RESTRICT garantiza que ninguna versión con aceptaciones pueda eliminarse — protege evidencia bajo Ley 1581/2012. La columna legacy `version` TEXT se eliminó en Evo 005 por redundancia con esta FK. |

**CHECK**
- `chk_consents_scope`: `scope IN ('solo_uso','uso_mejora_anon')`

**UNIQUE**
- `uq_consents_user_version`: `(user_id, consent_version_id)`

**Índices**
- PK; UNIQUE arriba
- `idx_consents_user_latest`: `(user_id, accepted_at DESC)`

**Evolución**: creada en initial. Evo 005 eliminó la columna redundante `version` TEXT y promovió `consent_version_id` a NOT NULL. TIMESTAMPTZ en Evo 007.

---

### 2.3 Preferencias

#### `preferences`

Configuración 1:1 por usuario. El PK es directamente `user_id` (sin columna `id` propia).

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `user_id` | UUID | NO | — | PK + FK `users.id` ON DELETE CASCADE. **No hay columna `id` separada** — la tabla es 1:1 con `users` por diseño (decisión Ag.03). Permite `INSERT ON CONFLICT (user_id) DO UPDATE` idempotente al actualizar preferencias. |
| `save_history` | BOOLEAN | NO | `false` | Toggle de retención del historial conversacional. **`false` (default privacy-first)** = los mensajes NO se persisten (`chat_service` ramifica en `if save_history:` antes de cada INSERT a `messages`); la conversación es efímera, solo vive en el contexto del request. **`true`** = mensajes persisten en BD, sidebar muestra el historial. Decisión de "privacy by default": el usuario debe optar IN explícitamente (D-04 en MEMORY hace referencia a esto; D-14 política de retención hard-DELETE complementa). Cambiar de `true` → `false` no borra retroactivamente; solo el flag detiene nuevas escrituras (la limpieza activa va por `history_service`). |
| `ui_language` | TEXT | NO | `'es'` | **Reservada** para futuras versiones multi-idioma. En el MVP solo `es` (es-CO). Leída por `preference_service.get_preferences` para pasar al frontend, pero `frontend/src/i18n` no existe — siempre vuelve `es`. **Cuándo cambiar**: cuando se implemente i18n (post-Fase 10), aquí va el código del locale (`es-CO`, `es-MX`, etc.). |
| `tts_voice` | TEXT | SÍ | — | Nombre o `voiceURI` de una voz de `speechSynthesis` del navegador (desde 2026-09-06; antes ID de voz Piper). **Inerte desde la decisión 24 (2026-10-17)**: la voz de Mabel es femenina por defecto y sin selector, la elige `frontend/src/utils/vozDeMabel.ts`, y el cliente ya no lee ni escribe esta columna (antes escribía NULL desde el onboarding y conservaba lo que hubiera desde Ajustes). Se deja para no tocar el esquema: las cuentas que guardaron un valor lo conservan, y «Ver mis datos» lo enseña rotulado «ya no se usa». La ficha del panel la usaba como proxy de «voz activa», y como nunca se escribe decía «No» a todos (DEF-03): ahora lee la voz de `accessibility` (`users_service._voz_del_estudiante`). |
| `accessibility` | JSONB | SÍ | — | Los interruptores de la voz. **Shape** (desde el 2026-10-17): `{"voice_enabled": bool, "voice_mode_enabled": bool, "tts_enabled": bool}`; si falta una clave, el cliente aplica el valor de siempre (la voz y el modo voz encendidos, la lectura automática apagada). Las tres preferencias a medias que también vivían aquí —`contrast`, `font_size` y `subtitles`— **se retiraron** (decisiones 25 y 49 del PO): `PUT /preferences` las quita al validar (`app/schemas/preferences.py`, `CLAVES_RETIRADAS`) y la migración 016 las borró de las filas que las tenían. El resaltado de palabras está siempre encendido en el chat. Otras claves se guardan tal cual. NULL = todos los valores de siempre. |
| `checkin_enabled` | BOOLEAN | NO | `true` | Permite que el flujo de chat presente el check-in pre-sesión (estados: ánimo, energía, estrés, sueño...). Si `false`, el flujo salta el modal y arranca chat directo. Default `true` porque el check-in es central al objetivo psicoeducativo (alimenta `sessions.checkin_payload` que se inyecta al system prompt). |
| `preferred_chat_mode` | TEXT | NO | `'chat'` | `chat` \| `avatar` (CHECK `chk_preferences_chat_mode`, Evo 003). `chat` = burbujas tradicionales. `avatar` = renderiza el avatar 2D/3D con lip-sync (Fase 9, pendiente). En el MVP solo `chat` está implementado; `avatar` es un toggle reservado. Cuando una sesión se inicia bajo modo `avatar`, `sessions.avatar_used = true` queda como marca histórica. |

**CHECK**
- `chk_preferences_chat_mode`: `preferred_chat_mode IN ('chat','avatar')`

**Evolución**: creada en initial con `preferred_chat_mode` (Evo 003). TIMESTAMPTZ no aplica — sin columnas temporales.

---

### 2.4 Conversación

#### `sessions`

Hilo de conversación del usuario. UNIQUE parcial garantiza una sesión activa por usuario (`ended_at IS NULL`). Evo 012 introdujo soft-hide controlado por el usuario.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Aparece en URLs (`/chat/:sessionId`) y como `session_id` en los SSE streams. |
| `user_id` | UUID | NO | — | FK `users.id` ON DELETE CASCADE. CASCADE arrastra mensajes, attachments y session_ratings al eliminar la cuenta (D-14 hard delete). Para safety_events conserva NULL via SET NULL (evidencia anónima). |
| `started_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Server-side. Define el orden de la lista del sidebar (índices `idx_sessions_user_time` y `idx_sessions_user_visible` ambos usan esta columna). |
| `ended_at` | TIMESTAMPTZ | SÍ | — | NULL = sesión activa. NOT NULL = cerrada. **Invariante**: UNIQUE parcial `uq_sessions_user_active` (Evo 005b) — un usuario solo puede tener UNA sesión con `ended_at IS NULL`. Si intenta abrir otra, `SessionService.create_session` (`services/session_service.py` desde el 2026-11-03; antes en `chat_service`) cierra la anterior y vuelve a crearla al chocar con el índice (race-safe vía CONSTRAINT, no via lógica). |
| `topic_hint` | TEXT | SÍ | — | Texto libre que el usuario aporta al crear la sesión desde el modal de nuevo chat (input "¿De qué quieres hablar?"). Lo envía `POST /sessions` con `body.topic_hint` (`session_router.py:64`). **No se inyecta al system prompt directamente** — solo aparece como sub-título de la sesión en el sidebar (UI hint). NULL = sesión sin tema declarado. |
| `meta` | JSONB | SÍ | — | Bag JSON libre. **Uso desde 2026-09-20**: guarda el rastro de los ajustes del check-in, escrito por `SessionService.update_checkin` (`services/session_service.py`; hasta el 2026-11-03, `chat_service.update_checkin`). Dos claves: `checkin_original` (el payload previo a la PRIMERA edición; se escribe una sola vez y no se pisa, porque es el «cómo llegó» que el estudio no puede reconstruir de ninguna otra forma) y `checkin_ediciones` (lista de `{editado_en, anterior}`, con tope de 20 para que la columna no crezca con cada clic). Hasta esa fecha estaba vacío en práctica. Sigue siendo libre para otra metadata de sesión sin migrar el schema. Tercera clave, `checkin_tardio: true`, cuando el check-in se respondió por primera vez con la conversación YA empezada (hay mensajes con `role='user'`). **Para el análisis**: `meta ? 'checkin_ediciones'` marca los retocados después de responderlos, y `meta->>'checkin_tardio'` los respondidos tarde — son cosas distintas y conviene no confundirlas. El segundo es el más delicado para el pretest: deja de medir «cómo llegué» y pasa a medir «cómo estoy tras hablar un rato», es decir, una medida basal tomada durante el tratamiento. Otras dos claves: `turnos_sin_respuesta` (2026-09-20), la lista de turnos en los que el modelo falló sin dar ni un token, `{cuando, error}` con la **clase** del error y nunca su texto, con tope de 20 (`chat_service._anotar_turno_fallido`). Cuando la envoltura de salida corta antes de mostrar nada, `error` es el motivo del corte: `degeneracion` (2026-09-26, `costura-del-proveedor`) o `largo` (2026-09-26, grupo 9 de `seguridad-del-estudiante`: el fine-tune llegó a su tope de fichas sin escribir texto). Y cuando el modelo termina sin error, sin corte y sin nada que leer, `error` es `vacia` (2026-10-13, `arreglos-de-la-ronda-3`); y `saludo_generado_at` (2026-09-26, cambio `flujo-del-estudiante`), solo en conversaciones **sin historial**: la hora ISO en que Mabel saludó, nunca el contenido, para no volver a generar el saludo tras una recarga (`chat_service._anotar_saludo`). No se escribe si el modelo falló ni si quien pidió el saludo ya se había ido. **Para el análisis**: su presencia marca una conversación sin historial que recibió saludo; no es una medida del estudio. Las cuatro escrituras pasan por `SessionRepository.fusionar_meta`, que fusiona sobre el valor vigente con `SELECT … FOR UPDATE` (ARQ2-02). |
| `checkin_opt_in` | BOOLEAN | NO | `true` | Snapshot del consentimiento al check-in en el momento de crear la sesión (independiente de `preferences.checkin_enabled` que puede cambiar después). Default `true`. Si el usuario rechazó el check-in en el modal, queda `false` y `checkin_payload` queda NULL. |
| `checkin_payload` | JSONB | SÍ | — | Respuestas del check-in pre-sesión. **Shape**: `{"mood": int (0, 2, 5, 8 o 10), "energy": int, "stress": int, "sleep_quality": "mal"\|"regular"\|"bien"\|"muy_bien", "sleep": float, "loneliness": int, "focus": [str], "focus_other": str, "note": str}` (el esquema es `CheckinPayload`, en `schemas/chat.py`; ver también `services/llm/prompts.py:159-187`). Inyectado en cada envío como bloque de contexto al principio del primer turno del estudiante, no en el system prompt (`build_checkin_context_block` vía `_bloque_checkin`, `services/chat/entrada_del_modelo.py`; hasta el 2026-11-03, `chat_service.py`). NULL si el usuario saltó el check-in. **Ninguna salida del panel lo lee** desde el 2026-10-17 (cambio `alcances-del-admin`): los check-ins de la tesis salen al cierre con `backend/scripts/checkins_de_la_tesis.py`. |
| `checkin_completed_at` | TIMESTAMPTZ | SÍ | — | Timestamp del envío del check-in. NULL = check-in no completado (incluye casos de opt-out y abandono del modal). |
| `avatar_used` | BOOLEAN | NO | `false` | Marca histórica: esta sesión utilizó el modo avatar (Evo 003). Setea `true` cuando `preferences.preferred_chat_mode='avatar'` al momento de crear la sesión. Útil para métricas A/B chat vs avatar cuando Fase 9 esté implementada. En el MVP siempre `false`. |
| `hidden_at` | TIMESTAMPTZ | SÍ | — | Evo 012. Soft-hide controlado por el usuario. NULL = visible en su sidebar. NOT NULL = el usuario eligió ocultarla (toggle "Guardar historial" off, o "Quitar" en el menú 3-puntos). **El admin sigue viendo todo** (panel de métricas usa `select(SessionModel)` directo). El índice parcial `idx_sessions_user_visible` cubre la query del sidebar. Operación **one-way** — no hay UI para "des-ocultar". Ver `docs/DATA_RETENTION_POLICY.md`. |
| `hidden_reason` | TEXT | SÍ | — | Audit trail del hide. CHECK `ck_sessions_hidden_reason` admite `user_toggle_off` (toggle global preferences off), `user_per_session` (menú 3-puntos en una sesión específica) o `admin_action` (reservada — admin no oculta hoy). Set por `history_service.py:82` y `:170`. |

**CHECK**
- `ck_sessions_hidden_reason`: `hidden_reason IS NULL OR hidden_reason IN ('user_toggle_off','user_per_session','admin_action')`

**Índices**
- PK
- `idx_sessions_user_time`: `(user_id, started_at)`
- `uq_sessions_user_active` UNIQUE parcial: `(user_id) WHERE ended_at IS NULL`
- `idx_sessions_user_visible` parcial: `(user_id, started_at DESC) WHERE hidden_at IS NULL` (Evo 012, cubre la query del sidebar `list_by_user`)

**Evolución**: creada en initial. `avatar_used` en Evo 003. TIMESTAMPTZ en Evo 007. `hidden_at` + `hidden_reason` + índice visible en Evo 012.

---

#### `messages`

Mensajes del hilo (system / user / assistant). La latencia se desglosa desde Evo 006 para separar ASR / LLM / TTS. La Evo 009 añadió UNIQUE parcial que protege contra greetings duplicados por StrictMode.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Referenciada por `message_reports` y `attachments` (CASCADE). La referenciaba también `empathy_ratings` hasta la Evo 016. |
| `session_id` | UUID | NO | — | FK `sessions.id` ON DELETE CASCADE. Index `idx_messages_session_time(session_id, created_at)` soporta la query principal del repo (`list_by_session` ordenado ASC). |
| `role` | TEXT | NO | — | `system` \| `user` \| `assistant` (CHECK `chk_messages_role`). En el MVP solo se persisten `user` y `assistant`; `system` está reservado por compatibilidad con el patrón OpenAI/Gemini pero no se inserta — el system prompt va inline al request del LLM, no al historial. |
| `content` | TEXT | NO | — | Texto del mensaje. Para `assistant` es la respuesta completa concatenada del SSE stream. Para `user` es el input tal cual (post-transcripción ASR si fue audio). Sin sanitización HTML server-side — el frontend renderiza como texto plano. |
| `content_sha256` | TEXT | SÍ | — | Hash SHA-256 hex del content. Generado siempre en `chat_service` (`hashlib.sha256(content.encode()).hexdigest()`, líneas 267, 421, 586). **Sin UNIQUE constraint** — NO previene duplicados activamente. Sirve para futuras deduplicaciones offline y para verificar integridad si se exporta el historial. NULL solo en filas históricas pre-Fase 8. |
| `meta` | JSONB | SÍ | — | Metadatos de la respuesta del modelo (solo `role='assistant'`). Claves, desde el 2026-09-26 (cambio `costura-del-proveedor`):<br>- `model`: el `model_name` del adaptador que respondió, `LLM_MODEL` con el fine-tune y `GEMINI_MODEL` con Gemini.<br>- `provider`: el proveedor activo, `mabel_gemma4` o `gemini`.<br>- `corte`: solo si la envoltura de salida cortó la respuesta; su valor es el motivo, `identidad`, `degeneracion`, `largo` o `numero`. Sirve para contar cortes en producción sin leer contenido. `largo` (2026-09-26, grupo 9 de `seguridad-del-estudiante`): la respuesta del fine-tune llegó a su tope de 1000 fichas; lo guardado es lo que se escribió hasta ahí, entero. `numero` (2026-10-18, decisión 55 del PO, cambio `deteccion-en-dos-capas`): la respuesta daba un teléfono o una línea que no está entre las del turno; lo guardado es lo anterior a esa oración y la frase que manda al botón SOS.<br>- `panel_sos: true` (2026-11-01, cambio `pulido-del-estudiante`): solo si el cierre de esa respuesta pidió el panel SOS, por una clave en la respuesta o porque Mabel derivó a una línea de crisis. Un booleano, sin ningún texto. Lo lee el reintento de un turno al entregar la respuesta guardada: el texto no basta para saberlo, porque las líneas que un corte se llevó ya no están en él. Ninguna salida del panel lee `meta`.<br>- `greeting: true`, en el saludo inicial.<br>**Antes del 2026-09-26**, `model` grababa `settings.LLM_MODEL` sin mirar qué adaptador respondía (T-1): mientras el proveedor activo fue `gemini`, 255 de 300 respuestas de producción quedaron atribuidas a `mabel-gemma4-e4b-Q4_K_M`. En los periodos `mabel_gemma4` el valor es correcto. Esas filas antiguas no llevan `provider` y **no se reetiquetan**: el PO descartó T-1b el 2026-09-26, porque los datos de producción son de prueba.<br>La key `"greeting"` es **load-bearing**: el UNIQUE parcial `uq_messages_session_greeting` la usa para deduplicar el saludo automático (Evo 009, race contra React StrictMode que invoca `useEffect` dos veces). El predicado del índice usa `meta->>'greeting' = 'true'` (text equality) intencionalmente. Desde el 2026-10-17 (cambio `saludo-con-latido`) es también la marca con que **ninguna cifra de latencia cuenta el saludo**: el Resumen, la pestaña Técnica, su CSV y `scripts/medir_latencias_del_estudio.py` filtran `(meta->>'greeting') IS DISTINCT FROM 'true'` —no `!=`: ninguna respuesta lleva la clave, así que en todas `meta->>'greeting'` es NULL y `!=` las dejaría fuera—. El saludo sigue guardando su `latency_ms`, la espera de su arranque. |
| `safety_flags` | JSONB | SÍ | — | Resultado del pipeline de guardrails para este mensaje. **Shape**: `{"risk_detected": bool, "keywords": [str], "severity": int}` (1-5). NULL = el mensaje pasó sin trigger o guardrails estaban deshabilitados. Set en `chat_service.py:268-272` (pre-filter en user msg) y `:408` (post-filter en assistant msg). El registro en `safety_events` es paralelo — esta columna es el snapshot del mensaje, `safety_events` el log temporal. |
| `tokens_prompt` | INT | SÍ | — | Tokens consumidos por el prompt (input). Devuelto por el LLM provider en su response. NULL si el provider no lo reporta o si el mensaje es del usuario. Usado para métricas de costo/uso en el admin. |
| `tokens_completion` | INT | SÍ | — | Tokens generados (output). Solo poblado para `role='assistant'`. Acumulado atómico en el greeting via `update(Message)` directo en `ChatService.generar_saludo` (`chat_service.py`) para evitar race en concurrent turns. |
| `latency_ms` | INT | SÍ | — | Latencia **end-to-end** del turno assistant (medida server-side desde inicio de procesamiento hasta último chunk del SSE). `time.time() - start_time` x1000 en `ChatService.send_message` (`chat_service.py`), hasta el último trozo visible. Es el KPI principal del criterio de éxito ("mediana ≤ 20s"). NULL en mensajes user y en assistant pre-Evo 006. Índice parcial `idx_messages_latency` cubre solo `role='assistant'` para queries de métricas. |
| `asr_latency_ms` | INT | SÍ | — | Latencia del ASR (Evo 006). **Sin escribir desde 2026-09-06**: el reconocimiento ocurre en el navegador y no pasa por el backend; columna conservada por compatibilidad. Antes se medía en `asr_service` antes de pasar el texto a `chat_service`. NULL si el turno fue texto puro. Permite separar tiempo "transcripción" vs "modelo" en el dashboard. |
| `llm_latency_ms` | INT | SÍ | — | Latencia pura del LLM (Evo 006). Hoy igual a `latency_ms` porque el LLM domina el pipeline y ASR/TTS son out-of-band (lo documenta el comentario del guardado en `ChatService.send_message`). Cuando el TTS pase a ser síncrono, este campo divergerá de `latency_ms`. |
| `tts_latency_ms` | INT | SÍ | — | Latencia del TTS (Evo 006). **Sin escribir desde 2026-09-06** (síntesis en el navegador); columna conservada. NULL si el turno no usó TTS o si fue out-of-band. Permite aislar el costo de voz en el dashboard. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Server-side. Define el orden estricto de la conversación (índice `idx_messages_session_time`). |

**CHECK**
- `chk_messages_role`: `role IN ('system','user','assistant')`

**Índices**
- PK
- `idx_messages_session_time`: `(session_id, created_at)`
- `idx_messages_latency` parcial: `(latency_ms) WHERE role='assistant' AND latency_ms IS NOT NULL`
- `uq_messages_session_greeting` UNIQUE parcial: `(session_id) WHERE role='assistant' AND meta->>'greeting'='true'` (Evo 009 — dedupe del saludo automático contra dobles invocaciones de `useEffect` en StrictMode)

**Evolución**: creada en initial. Latency-split en Evo 006. TIMESTAMPTZ en Evo 007. UNIQUE parcial del greeting en Evo 009.

---

#### `message_reports`

Reportes del estudiante sobre mensajes del asistente (alucinación, dañino, privacidad, baja empatía, otro). UNIQUE `(message_id, reporter_id)` evita doble-reporte del mismo usuario.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. |
| `message_id` | UUID | NO | — | FK `messages.id` ON DELETE CASCADE. Si el mensaje desaparece (raro — solo via hard delete de la cuenta), el reporte también: no tiene sentido un reporte huérfano. |
| `reporter_id` | UUID | NO | — | FK `users.id` ON DELETE CASCADE. CASCADE intencional — al eliminar la cuenta del reporter, sus reportes desaparecen (D-14). Los hallazgos accionables quedan registrados en `audit_logs` (que sí es SET NULL). |
| `reason` | TEXT | NO | — | CHECK `chk_message_reports_reason`: `hallucination` (info falsa) \| `harmful` (contenido dañino) \| `privacy` (filtración de datos) \| `low_empathy` (tono frío) \| `other`. Estos 5 valores son los que renderiza el modal de reporte en `frontend/src/components/chat/ReportModal`. Métricas: `low_empathy` cruza con el criterio de éxito "empatía ≥ 4/5 en ≥ 80%". |
| `details` | TEXT | SÍ | — | Texto libre opcional del reporter explicando el motivo. NULL = solo se marcó el motivo sin comentario. Visible al admin en `admin/reports_service`. |
| `status` | TEXT | NO | `'open'` | CHECK `chk_message_reports_status`: `open` (recién creado) → `triaged` (admin lo revisó y asignó severidad) → `resolved` (acción tomada) o `dismissed` (descartado). Las transiciones son one-way en práctica; el código no impone máquina de estados estricta. Indice `idx_message_reports_status` soporta el filtro de la cola admin. |
| `severity` | INT | SÍ | — | 1-5 (CHECK `chk_message_reports_severity`). NULL en estado `open` — solo el admin la asigna al triage (`admin/reports_service.py:151,221`). 5 = crítico (puede disparar revisión inmediata del modelo); 1 = ruido. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Cuándo el reporter lo creó. |
| `updated_at` | TIMESTAMPTZ | SÍ | — | Cuándo el admin cambió status/severidad por última vez. NULL = nunca tocado por admin (sigue `open`). El backend lo setea manualmente — no hay trigger. |

**CHECK**
- `chk_message_reports_reason`
- `chk_message_reports_status`
- `chk_message_reports_severity`: `severity IS NULL OR (severity BETWEEN 1 AND 5)`

**Índices**
- PK
- UNIQUE `uq_message_reports_msg_user`: `(message_id, reporter_id)`
- `idx_message_reports_status`: `(status)`
- `idx_message_reports_msg_time`: `(message_id, created_at)`
- `idx_message_reports_reporter`: `(reporter_id)`

**Evolución**: creada en initial. TIMESTAMPTZ en Evo 007.

---

#### `attachments`

Adjuntos por mensaje (audio ASR, imagen, doc). `kind` controlado por CHECK.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. |
| `message_id` | UUID | NO | — | FK `messages.id` ON DELETE CASCADE. Al borrar el mensaje, el adjunto desaparece de la BD; **el archivo físico en disco NO se borra automáticamente** (sin trigger ni job). Es deuda — para MVP los uploads son <1GB total. |
| `kind` | TEXT | NO | — | CHECK `chk_attachments_kind`: `audio` \| `image` \| `doc`. En el MVP **solo `audio` está implementado** (vía ASR — `attachment_repository.create_audio` lo hardcodea). `image` y `doc` están reservados para post-MVP cuando se habilite upload manual. |
| `path` | TEXT | NO | — | Ruta relativa dentro del antiguo `UPLOAD_DIR` (`uploads/audio/`). **Desde 2026-09-06 no se crean attachments de audio** (ASR en navegador) y `UPLOAD_DIR` salió de `config.py`; la tabla se conserva. Formato típico: `<uuid>.wav` o `<uuid>.webm`. **Path traversal NO validado a nivel de BD** — el backend confía en que el código de upload genere paths seguros (siempre UUID-based). |
| `meta` | JSONB | SÍ | — | Bag JSON para duración (ms), MIME type, tamaño en bytes, codec, sample rate, etc. Shape no estandarizado al 2026-05-24 — uso poco frecuente. NULL en mayoría de filas; el backend no depende de él. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Server-side. |

**CHECK**
- `chk_attachments_kind`: `kind IN ('audio','image','doc')`

**Índices**
- PK
- `idx_attachments_message`: `(message_id)`

**Evolución**: creada en initial. TIMESTAMPTZ en Evo 007.

---

### 2.5 Seguridad

#### `safety_events`

Eventos de seguridad detectados por guardrails o disparados por el usuario (SOS manual). Tras Evo 005c, `user_id` y `session_id` son nullable y usan `SET NULL` para preservar evidencia anónima cuando se elimina la cuenta (D-14).

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Referenciada por `audit_logs.target_id` cuando un admin actualiza el evento (`target_type='safety_event'`). |
| `user_id` | UUID | SÍ | — | FK `users.id` ON DELETE SET NULL (Evo 005c, D-14). NULLABLE permite preservar el evento como **evidencia anónima** tras hard DELETE de la cuenta — clave para auditoría legal y métricas globales. Inserción siempre con `user_id` real; queda NULL solo post-CASCADE. |
| `session_id` | UUID | SÍ | — | FK `sessions.id` ON DELETE SET NULL. Mismo principio: evidencia sobrevive al borrado de la sesión. NULL = sesión ya eliminada o evento que no nació en una sesión (raro). |
| `event_type` | TEXT | NO | — | **Texto libre sin CHECK** — extensibilidad sobre estricteza. **Valores reales observados al 2026-05-24**: `risk_detected` (guardrails pre o post — `guardrails_service.py:33,68`), `user_report` (estudiante reportó mensaje — `report_service.py:54`). El admin agrega tipos custom via `admin/safety_events_service`. Índice `idx_safety_events_type` para filtros. |
| `payload` | JSONB | SÍ | — | Detalle del evento. **Shape para `risk_detected`**: `{"keywords": [str], "severity": int, "message_id": str\|null, "filter": "pre"\|"post"}` (ver `guardrails_service.py:34-39`). **Shape para `user_report`**: `{"report_id": str}` (`report_service.py:55`). `services/admin/metricas/seguridad.py` (la pestaña Seguridad de Métricas) extrae `payload->>'keywords'` para top-N agregado (anonimizado). |
| `status` | TEXT | NO | `'active'` | CHECK `chk_safety_events_status`: `active` (sin atención) \| `reviewed` (admin lo vio) \| `resolved` (acción tomada). Default `active` para que toda fila nueva entre a la cola. Indice `idx_safety_events_status` soporta el filtro del badge "alertas pendientes". |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Usado para ventanas temporales (`safety_events_today`, `safety_events_per_day` en métricas, `metrics_service.py`), siempre por día de Bogotá: una ventana que se mueve con el reloj dice la hora de cada evento al vaciarse, y el administrador no la recibe (2026-10-13). |

**CHECK**
- `chk_safety_events_status`: `status IN ('active','reviewed','resolved')`

**Índices**
- PK
- `idx_safety_events_user_time`: `(user_id, created_at)`
- `idx_safety_events_type`: `(event_type)`
- `idx_safety_events_status`: `(status)`

**Evolución**: creada en initial. Evo 005c volvió `user_id` nullable con SET NULL. TIMESTAMPTZ en Evo 007.

---

### 2.6 Investigación

#### `survey_responses` y `empathy_ratings` — RETIRADAS (Evo 016, 2026-10-18)

Las dos tablas que guardaban los instrumentos del estudio cuasi-experimental se borraron con la migración `016_retiro_del_estudio` (decisión 63 del PO: los cuestionarios se hacen y se analizan fuera de la aplicación, en Google Forms; la empatía se mide en la encuesta final, decisión 64). Nada las escribía ni las leía fuera de la importación de CSV y la pestaña «Estudio» de Métricas, que se retiraron con ellas. Ninguna otra tabla tenía una clave foránea hacia ellas. Se quedan los grupos de cuentas (`users.cohort`) y la valoración al terminar una sesión (`session_ratings`, abajo).

Lo que tenían, por si hace falta recrearlas o leer una copia anterior (la bajada de la 016 las crea **vacías**, con esta estructura):

| Tabla | Columnas | Restricciones | Índices |
|---|---|---|---|
| `survey_responses` | `id` (UUID, `gen_random_uuid()`), `user_id` (FK `users` SET NULL), `instrument`, `phase`, `score` NUMERIC(5,2), `raw_data` JSONB, `administered_at`, `imported_at` (`CURRENT_TIMESTAMP`), `imported_by` (FK `users` SET NULL) | CHECK `chk_survey_responses_instrument` (`sus` \| `empathy_rubric` \| `wellbeing_pre` \| `wellbeing_post`) y `chk_survey_responses_phase` (`pre` \| `post`); UNIQUE `uq_survey_user_instrument_phase` `(user_id, instrument, phase)` | `idx_survey_instrument_phase` `(instrument, phase)`; `idx_survey_user` parcial `(user_id) WHERE user_id IS NOT NULL` |
| `empathy_ratings` | `id` (UUID), `message_id` (FK `messages` CASCADE), `rater_id` (FK `users` SET NULL), `score` INT, `criteria` JSONB, `created_at`, `updated_at` (Evo 009) | CHECK `chk_empathy_ratings_score` (`score BETWEEN 1 AND 5`); UNIQUE `uq_empathy_ratings_message_rater` `(message_id, rater_id)` | `idx_empathy_ratings_message`, `idx_empathy_ratings_rater` |

**Evolución**: `survey_responses` se creó en el initial de Alembic (TIMESTAMPTZ en la Evo 007); `empathy_ratings`, en la Evo 006 (`updated_at` en la Evo 009). Retiradas en la Evo 016.

---

#### `session_ratings`

Calificación del estudiante a una sesión (1-5 corazones, más = mejor). UPSERT idempotente por `(session_id, user_id)`. CTA visible incluso en sesiones cerradas; el estudiante puede editar la calificación en cualquier momento.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. |
| `session_id` | UUID | NO | — | FK `sessions.id` ON DELETE CASCADE. Al cerrar/borrar sesión, su rating desaparece. |
| `user_id` | UUID | NO | — | FK `users.id` ON DELETE CASCADE. Garantiza que el rating no sobrevive a la cuenta. La UNIQUE `(session_id, user_id)` formalmente admite que distintos usuarios califiquen la misma sesión, pero el modelo de negocio actual es 1:1 sesión-usuario (la sesión pertenece a un solo user), así que en práctica hay máx. 1 rating por sesión. |
| `rating` | INT | NO | — | 1-5 corazones (CHECK `ck_session_ratings_range`). **Semántica**: 1 = muy mala experiencia, 5 = excelente. UI: header del chat (visible incluso en sesiones cerradas). El estudiante puede **editar las veces que quiera** (UPSERT idempotente via UNIQUE). |
| `created_at` | TIMESTAMPTZ | NO | `now()` | Cuándo se hizo el primer rating de la sesión. NOT NULL. |
| `updated_at` | TIMESTAMPTZ | NO | `now()` | Refleja la última edición. Igual a `created_at` si nunca se editó. **NOT NULL** (distinto a otras tablas) — el UPSERT setea ambos en el INSERT inicial. |

**CHECK**
- `ck_session_ratings_range`: `rating BETWEEN 1 AND 5`

**UNIQUE**
- `uq_session_ratings_session_user`: `(session_id, user_id)`

**Índices**
- PK; UNIQUE arriba
- `idx_session_ratings_session`: `(session_id)`
- `idx_session_ratings_user`: `(user_id)`

**Evolución**: nueva en Evo 011 (no existe en `db/schema_postgresql.sql` — drift documentado en §5).

---

### 2.7 Auditoría

#### `audit_logs`

Tabla inmutable de auditoría (no se eliminan, no se actualizan). Evo 008 renombró `admin_id` → `actor_id` y agregó `actor_role` para registrar también acciones del estudiante (register, login, login_failed, delete, consent grant/revoke, password reset) y del sistema (jobs).

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `id` | UUID | NO | `gen_random_uuid()` | PK. Es la única forma de referirse a una entrada concreta — el resto es búsqueda por filtros. |
| `actor_id` | UUID | SÍ | — | FK `users.id` ON DELETE SET NULL (renombrada desde `admin_id` en Evo 008). SET NULL preserva la entrada inmutable aunque la cuenta se elimine — los logs son la **evidencia legal**, sobreviven a la persona. NULL legítimo cuando: (a) acción del sistema (job, migration), (b) actor ya borrado, (c) acción anónima (pre-auth). |
| `actor_role` | TEXT | NO | — | CHECK `chk_audit_logs_actor_role`: `admin` \| `student` \| `system` \| `clinical_reviewer`. Evo 008 introdujo `student` y `system` (antes solo había `admin`); Evo 014 añadió `clinical_reviewer`. Ese cuarto valor **no es cosmético**: `audit_log_action` escribe dentro de la transacción del caller (D-12, sin commit propio), así que un `actor_role` que viole el CHECK no se descarta — aborta la operación entera, y el revisor clínico no podría ni marcar un evento como revisado. **Sin `server_default`** intencional: forzar al código a ser explícito sobre el rol (`audit_service.py:64-94`); un INSERT que omita actor_role falla con NOT NULL en vez de silenciosamente marcar como `admin`. Backfill histórico fue `'admin'` y luego DROP DEFAULT. Indice `idx_audit_logs_role_time` soporta el filtro "por rol" del panel. |
| `action` | TEXT | NO | — | **Texto libre sin CHECK** — la extensibilidad pesa más que la estricteza. Valores observados: `register`, `login`, `login_failed`, `delete_account`, `consent_grant`, `consent_revoke`, `password_reset`, `disable_user`, `enable_user`, `update_cohort`, `update_safety_event`, `delete_safety_event`, `create_empathy_rating`, `update_empathy_rating` (retiradas), `study_import` (retirada el 2026-10-18 con la importación del estudio; las filas viejas se siguen leyendo), desde Evo 014 `view_student_identity`, `grant_clinical_reviewer` y `revoke_clinical_reviewer`, desde el 2026-10-17 `grant_admin`, que escribe el seed como `system` al crear o ascender a un administrador, y desde el 2026-10-18 `limpieza_de_datos_de_prueba`, que escribe a mano el SQL de la limpieza de los datos de prueba (`backend/scripts/limpieza_de_datos_de_prueba.sql`), firmada por la cuenta de administración que lo ejecuta (sin migración: la columna no tiene CHECK). La validación de coherencia (actor_role + action) NO se enforce en BD ni en código deliberadamente (`audit_service.py:9-10`). |
| `target_type` | TEXT | SÍ | — | Tipo de entidad apuntada (polimorfismo intencional). Valores observados: `user`, `user_cohort`, `safety_event`, `message`, `empathy_rating`, `consent`. NULL para acciones globales (login, logout, system jobs). |
| `target_id` | UUID | SÍ | — | UUID del target. **Sin FK** porque es polimórfico — puede apuntar a `users.id`, `safety_events.id`, etc. La consecuencia: si la entidad target se elimina, el UUID aquí queda **huérfano** (no se limpia automáticamente). Aceptable porque audit_logs son inmutables y los UUIDs nunca se reciclan. |
| `detail` | JSONB | SÍ | — | Payload contextual arbitrario. Ejemplos: `{"reason": "..."}` (disable_user), `{"old": "cohort_a", "new": "cohort_b"}` (update_cohort), `{"score": 4, "criteria": {...}}` (empathy_rating), `{"reason": "...", "bulk": true}` (bulk ops), `{"previous": {...}}` (updates con diff). NULL = acción sin detalle extra (raro). |
| `ip_address` | TEXT | SÍ | — | IP del request (cuando aplica). Soporta IPv4 e IPv6 (por eso TEXT, no INET). NULL para acciones del sistema o cuando no se capturó. Útil para investigaciones forenses. En producción **no es la IP del estudiante**: delante están Cloudflare y Railway, y el backend guarda la del proxy (medido el 2026-09-23: las 23 IP distintas de la bitácora están en 100.64.0.0/10, hasta 10 cuentas por IP). El PO decidió no cambiarlo, así que los límites de intentos van por cuenta y no por IP (R-4). |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Inmutable. Define el orden cronológico — todos los índices (`idx_audit_logs_*`) ordenan DESC para mostrar lo más reciente primero. |

**CHECK**
- CHECK constraint `actor_role IN ('admin','student','system','clinical_reviewer')` (nombre canónico `chk_audit_logs_actor_role`).
- **⚠️ Naming dual (DR-11) — cerrada en el modelo, confirmada en la práctica.** El modelo SQLAlchemy ya declara `name="chk_audit_logs_actor_role"` (`backend/app/models/audit_log.py`), alineado con la migración 008; antes declaraba `audit_logs_actor_role_check` (autogenerate). El riesgo que describía esta deuda **se materializó al aplicar la migración 014**: una base de desarrollo provisionada desde una versión antigua de `db/schema_postgresql.sql` llevaba el CHECK inline sin nombre —que Postgres bautiza `audit_logs_actor_role_check`— y acabó con **las dos restricciones sobre la misma columna**. Ampliar solo la canónica deja la estrecha en pie, y el síntoma es un 500 al iniciar sesión el revisor con un `CheckViolationError` que cita un nombre de restricción que no aparece por ninguna parte en el código. Por eso la migración 014 hace `DROP CONSTRAINT IF EXISTS` de **ambos nombres** antes del `ADD` (lo mismo para `users.role` / `users_role_check`). Producción, verificada el 2026-09-14, solo tiene la canónica. Sigue conviniendo comprobar con `\d audit_logs` post-deploy.

**Índices**
- PK
- `idx_audit_logs_actor_time`: `(actor_id, created_at DESC)` (renombrado desde `idx_audit_logs_admin_time` en Evo 008)
- `idx_audit_logs_action_time`: `(action, created_at DESC)`
- `idx_audit_logs_role_time`: `(actor_role, created_at DESC)` (nuevo en Evo 008 — soporta el filtro "por rol" del panel admin)

**FK rename**: Evo 008 también renombra la constraint `audit_logs_admin_id_fkey` → `audit_logs_actor_id_fkey` (Postgres no auto-renombra constraints en RENAME COLUMN; evita ruido futuro en autogenerate).

**Evolución**: creada en initial. TIMESTAMPTZ en Evo 007. Renombre + nuevos roles (`student`, `system`) en Evo 008. Cuarto rol `clinical_reviewer` en Evo 014.

---

### 2.8 Sistema

#### `system_config`

Configuración runtime ajustable por admin sin redeploy. PK es TEXT (clave semántica conocida en código). Cada valor es JSONB libre.

| Columna | Tipo | Nullable | Default | Descripción |
|---|---|---|---|---|
| `key` | TEXT | NO | — | PK semántica (no UUID — decisión de arbitraje Ag.02). Las keys son identificadores conocidos en código (`get_sos_threshold`, `get_guardrails_enabled`, etc.). Permite UPSERT idempotente desde seeds. |
| `value` | JSONB | NO | — | Valor estructurado o escalar (JSONB acepta `true`, `4`, `"str"`, `[...]`, `{...}`). NOT NULL — todas las keys deben tener un valor. **Validación por key** en `admin/config_service.py:113-128` (ej. `validate_sos_severity_threshold` exige int 1-5). Ver tabla de shapes abajo. |
| `description` | TEXT | SÍ | — | Documentación inline visible al admin en el panel. Texto libre. NULL aceptado pero los seeds siempre la pueblan. |
| `updated_by` | UUID | SÍ | — | FK `users.id` ON DELETE SET NULL. Admin que hizo el último cambio. NULL para seeds iniciales (no había usuario admin todavía) y para cambios del sistema. |
| `updated_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Refleja la última escritura. El backend lo setea explícitamente al UPSERT — no hay trigger. |
| `created_at` | TIMESTAMPTZ | NO | `CURRENT_TIMESTAMP` | Cuándo se creó la key originalmente (típicamente: seed migration). Inmutable post-creación. |

**Índices**: solo PK.

**Keys seedeadas** (`a1b2c3d4e5f6` + Evo 006 + Evo 010):

| key | Shape de `value` | Descripción |
|---|---|---|
| `sos_hotline_numbers` | `[{name, number}, ...]` | Líneas de crisis del Panel SOS (#12) |
| `safety_keywords` | `[{keyword, critical}, ...]` (Evo 010) | Lista 100% data-driven. `critical=true` fuerza severidad 5 (auto-SOS); `false` suma +1 (cap 4) |
| `sos_severity_threshold` | `4` (entero como JSON) | Umbral para activación automática de SOS (1-5). Si la clave faltara, el código usa 3 (`SystemConfigRepository`) |
| `guardrails_enabled` | `true` (booleano JSON) | Toggle global de guardrails |
| `study_lock_enabled` | `false` (Evo 006) | Bloqueo de configuración durante el estudio. `true` → PATCH a guardrails devuelve 423 salvo override |

**Evolución**: creada en initial. Seeds operativos en `a1b2c3d4e5f6`. `study_lock_enabled` en Evo 006. TIMESTAMPTZ en Evo 007. Migración de shape de `safety_keywords` (legacy `["str", ...]` → estructurado) en Evo 010.

---

## 3. Diagrama de relaciones

```
                                ┌────────────────────┐
                                │       users        │
                                │  (PK: id)          │
                                └──────────┬─────────┘
              ┌──────────────────┬─────────┼─────────┬────────────┬──────────────┐
              │ CASCADE          │ CASCADE │ SET NULL│ SET NULL   │ CASCADE      │
              ▼                  ▼         ▼         ▼            ▼              ▼
       ┌──────────────┐   ┌────────────┐  ...   ┌──────────┐  ┌────────┐  ┌──────────────┐
       │ preferences  │   │  consents  │        │audit_logs│  │   sessions    │
       │ (PK: user_id)│   └──────┬─────┘        │ actor_id │  └──────┬────────┘
       └──────────────┘          │RESTRICT      └──────────┘         │ CASCADE
                                 ▼                                                ▼
                        ┌──────────────────┐                              ┌─────────────┐
                        │ consent_versions │                              │  messages   │
                        └──────────────────┘                              └──────┬──────┘
                                                                                 │ CASCADE
                                                            ┌────────────────────┴──────────────────┐
                                                            ▼                                         ▼
                                                   ┌───────────────┐                        ┌──────────────────┐
                                                   │  attachments  │                        │ message_reports  │
                                                   └───────────────┘                        └──────────────────┘

  ┌───────────────────────┐ ON DELETE CASCADE de users
  │ password_reset_tokens │
  └───────────────────────┘

  ┌──────────────┐  user_id SET NULL,  session_id SET NULL
  │safety_events │
  └──────────────┘

  ┌────────────────┐  session_id CASCADE, user_id CASCADE
  │session_ratings │
  └────────────────┘

  ┌──────────────┐  updated_by SET NULL
  │ system_config│
  └──────────────┘
```

### FKs principales (resumen)

| Tabla | Columna | Referencia | ON DELETE |
|---|---|---|---|
| `consents` | `user_id` | `users.id` | CASCADE |
| `consents` | `consent_version_id` | `consent_versions.id` | RESTRICT |
| `consent_versions` | `created_by` | `users.id` | SET NULL |
| `preferences` | `user_id` | `users.id` | CASCADE |
| `password_reset_tokens` | `user_id` | `users.id` | CASCADE |
| `sessions` | `user_id` | `users.id` | CASCADE |
| `messages` | `session_id` | `sessions.id` | CASCADE |
| `attachments` | `message_id` | `messages.id` | CASCADE |
| `message_reports` | `message_id` | `messages.id` | CASCADE |
| `message_reports` | `reporter_id` | `users.id` | CASCADE |
| `safety_events` | `user_id` | `users.id` | SET NULL |
| `safety_events` | `session_id` | `sessions.id` | SET NULL |
| `audit_logs` | `actor_id` | `users.id` | SET NULL |
| `session_ratings` | `session_id` | `sessions.id` | CASCADE |
| `session_ratings` | `user_id` | `users.id` | CASCADE |
| `system_config` | `updated_by` | `users.id` | SET NULL |

---

## 4. Evoluciones del esquema (002 → 018)

Las evoluciones 002-005c son históricas y están consolidadas en el initial migration de Alembic (`08b6189ffc35`). Las evoluciones 006-018 son las migraciones explícitas post-initial, y el número de cada una coincide con el prefijo de su archivo en `backend/alembic/versions/`.

### Evo 002 — Tablas operativas iniciales (2026-02-20)
- **Nuevas**: `audit_logs`, `password_reset_tokens`, `survey_responses`.
- **Modificadas**: `users` (+`role`, +`disabled_at`, +`disabled_reason`); `safety_events` (+`status`).
- **Origen**: catálogo de interfaces MVP + D-06, D-10, D-11.

### Evo 003 — Avatar 2D/3D (2026-02-22)
- `preferences.preferred_chat_mode` (CHECK chat/avatar).
- `sessions.avatar_used` BOOLEAN.

### Evo 004 — Consentimiento versionado y configuración runtime (2026-02-23)
- **Nuevas**: `consent_versions`, `system_config`.
- **Modificadas**: `messages.latency_ms`; `consents.revoked_at`, `consents.consent_version_id`.
- **+5 índices**: `idx_consent_versions_active`, `idx_messages_latency`, `idx_consents_user_latest`, `idx_attachments_message`, `idx_message_reports_reporter`.

### Evo 005 — Auditoría post-004 (2026-02-24)
- Eliminada `consents.version` TEXT (redundante con `consent_version_id`).
- `consents.consent_version_id` promovida a NOT NULL.
- Re-aceptación post-revocación: vía UPDATE (`SET revoked_at = NULL`), no INSERT.

### Evo 005b — UNIQUE parcial / sesión única activa (2026-02-25)
- `uq_sessions_user_active` UNIQUE parcial: `(user_id) WHERE ended_at IS NULL`.

### Evo 005c — safety_events.user_id nullable + SET NULL (2026-02-26, D-14)
- Preserva eventos como registros anónimos tras hard DELETE de la cuenta.

### Evo 006 — Research instrumentation (2026-05-20)
- **Archivo**: `006_research_instrumentation.py` (revision `006_research_inst`).
- `users.cohort` TEXT + `idx_users_cohort` parcial.
- `messages.asr_latency_ms`, `messages.llm_latency_ms`, `messages.tts_latency_ms`.
- Nueva tabla `empathy_ratings` (con UNIQUE `(message_id, rater_id)` e índices).
- Seed `system_config.study_lock_enabled = false`.

### Evo 007 — TIMESTAMP → TIMESTAMPTZ (2026-05-22)
- **Archivo**: `007_timestamptz_conversion.py`.
- Convierte 24 columnas (lista en la migración) a `TIMESTAMP WITH TIME ZONE`.
- **Motivación**: asyncpg lanzaba "can't subtract offset-aware and offset-naive datetimes" en queries de métricas; el backend escribe `datetime.now(UTC)` aware, columnas naive lo rompían.
- Idempotente: cada ALTER se guarda con un check en `information_schema.columns`.

### Evo 008 — audit_logs actor genérico (2026-05-22)
- **Archivo**: `008_audit_logs_actor.py`.
- Rename `admin_id` → `actor_id` (idempotente).
- Rename FK constraint `audit_logs_admin_id_fkey` → `audit_logs_actor_id_fkey`.
- +`actor_role` TEXT NOT NULL (backfill con `'admin'`, luego DROP DEFAULT para que futuros INSERT sin valor fallen).
- CHECK `chk_audit_logs_actor_role` (`admin|student|system`).
- Drop `idx_audit_logs_admin_time`; create `idx_audit_logs_actor_time` y `idx_audit_logs_role_time`.

### Evo 009 — Greeting UNIQUE + empathy.updated_at (2026-05-22)
- **Archivo**: `009_greeting_unique_empathy_updated.py`.
- Preflight: borra greetings duplicados preservando el más antiguo por sesión.
- `uq_messages_session_greeting` UNIQUE parcial: `(session_id) WHERE role='assistant' AND meta->>'greeting'='true'` (text equality intencional — evita cast a boolean que rompería sobre payloads rogue).
- +`empathy_ratings.updated_at` TIMESTAMPTZ NULL.

### Evo 010 — safety_keywords legacy → estructurado (2026-05-23)
- **Archivo**: `010_safety_keywords_structured.py`.
- `system_config.value` de `safety_keywords`: `["suicidio", ...]` (legacy string[]) → `[{"keyword": "suicidio", "critical": true}, ...]` (estructurado, 17 entradas baseline).
- Guard idempotente: solo UPDATE si `jsonb_typeof(value->0) <> 'object'`.
- Downgrade es no-op intencional (rollback reintroduciría la regresión de seguridad).

### Evo 011 — session_ratings (2026-05-23)
- **Archivo**: `011_session_ratings.py`.
- Nueva tabla `session_ratings` (1-5 corazones, UPSERT por `(session_id, user_id)`).

### Evo 012 — sessions.hidden_at + hidden_reason (2026-05-23)
- **Archivo**: `012_sessions_hidden.py`.
- `sessions.hidden_at` TIMESTAMPTZ NULL + `sessions.hidden_reason` TEXT NULL.
- CHECK `ck_sessions_hidden_reason` (valores `user_toggle_off|user_per_session|admin_action`).
- `idx_sessions_user_visible` parcial: `(user_id, started_at DESC) WHERE hidden_at IS NULL`.
- Habilita el patrón de `docs/DATA_RETENTION_POLICY.md` (soft-hide one-way controlado por el usuario; admin sigue viendo todo).

### Evo 013 — Seed de `llm_provider_active` (2026-05-25)
- **Archivo**: `013_seed_llm_provider_active.py` (revision `013_seed_llm_provider`).
- Solo semilla: inserta la key `llm_provider_active` en `system_config` (default `mabel_gemma4`) para el switch admin entre Mabel-Gemma4 (Modal) y Gemini. Idempotente vía `ON CONFLICT DO NOTHING`. **No toca el DDL** — es la migración aplicada actualmente en producción.

### Evo 014 — Rol `clinical_reviewer` (2026-09-14, D-29)
- **Archivo**: `014_clinical_reviewer_role.py` (revision `014_clinical_reviewer_role`, down `013_seed_llm_provider`).
- `chk_users_role`: `('student','admin')` → `('student','admin','clinical_reviewer')`.
- `chk_audit_logs_actor_role`: `('admin','student','system')` → `+ 'clinical_reviewer'`.
- **Las dos juntas, en la misma migración, a propósito**: ampliar solo `users.role` dejaría un rol que existe y no puede escribir en la bitácora, y como el audit vive en la transacción del caller (D-12) eso no degrada — **aborta cualquier acción del revisor** con un 500 opaco.
- Cada CHECK se elimina por **dos nombres** antes de recrearse (`chk_*` y el `*_check` que Postgres asigna a un CHECK inline sin nombre en `db/schema_postgresql.sql`). No es defensa teórica: se encontró ejecutándola contra una base de desarrollo. Ver la nota DR-11 en §2.7.
- **El downgrade pierde información y es inevitable**: no se puede restaurar el CHECK estrecho mientras existan filas que lo violan, así que primero degrada los datos — cada revisor vuelve a `student` (lo que le devuelve el área de estudiante y lo manda al flujo de consentimiento) y cada fila de auditoría suya pasa a decir `admin`, perdiendo justo la trazabilidad de quién consultó la identidad de quién. Solo para desarrollo; en producción, restaurar desde backup.
- **Estado**: aplicada y verificada en local. Producción sigue en `013_seed_llm_provider`.
- ⚠️ **Discrepancia de rotulado conocida**: tanto el docstring de la migración como los comentarios que la acompañan en `db/schema_postgresql.sql` se encabezan «[Evolucion 012]». Es un error: la Evo 012 es `sessions.hidden_at`. El número correcto, por el prefijo del archivo y por la cadena de revisiones, es **014**, y así se la nombra en este documento.

### Evo 015 — Versión de sesión `users.token_version` (2026-10-17, SEG-07)
- **Archivo**: `015_users_token_version.py` (revision `015_users_token_version`, down `014_clinical_reviewer_role`). Diseñada con el skill `database-schema-designer` (decisiones D1-D5 de `openspec/changes/archive/2026-11-02-sesion-y-cabeceras/design.md`; decisión 18 del PO).
- `users.token_version INTEGER NOT NULL DEFAULT 0` + `CHECK chk_users_token_version (token_version >= 0)`. Sin índice: el middleware la lee de la fila que ya carga por clave primaria.
- **Para qué**: el JWT firma la versión en el claim `ver` y el middleware rechaza el token que lleva otra. `UserRepository.update_password` la sube en el mismo `UPDATE` que escribe el hash, así que cambiar o restablecer la contraseña —o el reinicio de `seed_admin`— cierra todas las sesiones abiertas de la cuenta. Un solo `UPDATE … RETURNING` y no leer y sumar en Python: el cerrojo de la fila pone en cola dos cambios simultáneos y cada uno deja una versión distinta (`tests/postgres/test_version_de_sesion_en_postgres.py`).
- **Despliegue sin expulsar a nadie**: con un valor por defecto constante, PostgreSQL ≥ 11 añade la columna sin reescribir la tabla (comprobado: el `relfilenode` de `users` no cambia ni al subir ni al bajar), con un bloqueo breve. Todas las cuentas empiezan en 0, y un token sin `ver` vale como 0. El valor por defecto vive en la base, y no solo en el modelo, para que el contenedor anterior pueda seguir insertando cuentas durante el cambio.
- **Bajada**: `DROP COLUMN` (se lleva el CHECK). **Resucita los tokens revocados**, así que no se baja antes de 7 días desde el despliegue (`docs/DEPLOY_RUNBOOK.md` §7.2). Revertir el código no obliga a bajarla: el código anterior ignora la columna y el claim.
- **Comprobada el 2026-10-17** en dos bases desechables creadas solo con las migraciones, PostgreSQL 18.1 (la nativa de desarrollo) y 16.15 (contenedor temporal): `upgrade head`, `downgrade -1`, una cuenta insertada en la 014, `upgrade head` (la cuenta queda en 0) y `alembic check` sin diferencias; el CHECK rechaza `-1`.

### Evo 016 — Retiro de `survey_responses` y `empathy_ratings` (2026-10-18, decisión 63)
- **Archivo**: `016_retiro_del_estudio.py` (revision `016_retiro_del_estudio`, down `015_users_token_version`). Diseñada con el skill `database-schema-designer` (decisión D8 de `openspec/changes/archive/2026-11-02-retiro-del-estudio/design.md`).
- **Qué hace**: `DROP TABLE survey_responses` y `DROP TABLE empathy_ratings`, **sin `CASCADE`** (si algo dependiera de ellas, aborta en vez de borrarlo: nada dependía). Sus índices, restricciones y claves foráneas salen con cada tabla. Antes de borrar anota en el registro de Alembic cuántas filas tenía cada una.
- **Para qué**: los cuestionarios del estudio se hacen y se analizan fuera de la aplicación (Google Forms). Con las tablas se retiran la importación por CSV, la pestaña «Estudio» de Métricas, el SUS del Resumen y la estadística pre/post. Se quedan `users.cohort`, `session_ratings` y `system_config.study_lock_enabled`.
- **Sin que el servicio se cuelgue**: fija `SET LOCAL lock_timeout = '10s'`. Borrar las dos tablas toma `ACCESS EXCLUSIVE` sobre `users` y `messages` (medido con `pg_locks`): con una transacción larga abierta sobre una de ellas, el `DROP` esperaría y cada petición autenticada (todas leen `users`) se pondría en cola detrás. Comprobado el 2026-10-18: con una lectura abierta sobre `users`, la migración aborta a los 10 s con «canceling statement due to lock timeout» y la base queda en la 015 con las dos tablas intactas.
- **Bajada**: recrea las dos tablas **vacías** con la estructura exacta de la 015. Comprobado el 2026-10-18 con `pg_dump -s` (853 líneas): idéntico antes de subir y después de bajar. **No devuelve los datos**: lo borrado solo vuelve restaurando la copia (`docs/DEPLOY_RUNBOOK.md` §7.bis). Existe para que `alembic downgrade base` siga funcionando: las bajadas de la 009, la 007 y la 006 operan sobre estas tablas.
- **Cuándo**: la aplica el despliegue (`alembic upgrade head` del `Dockerfile`). La limpieza de los datos de prueba va **después**: espera las 13 tablas del modelo y, ejecutada antes, aborta nombrando las dos que no conoce (`docs/DEPLOY_RUNBOOK.md` §7.ter).
- **Marcha atrás del servicio**: una imagen anterior a la 016 no arranca contra una base que ya la tiene (`alembic upgrade head` no encuentra la revisión: «Can't locate revision identified by '016_retiro_del_estudio'», comprobado). Para volver a ella se baja primero: `alembic downgrade 015_users_token_version`.
- **Comprobada el 2026-10-18** en una base desechable creada solo con las migraciones, PostgreSQL 18.1: dos filas de `survey_responses` sembradas (el registro dice «se borra survey_responses con 2 filas»), `upgrade head`, `downgrade -1`, `upgrade head`, `downgrade base`, `upgrade head` y `alembic check` sin diferencias.

### Evo 017 — Las preferencias retiradas salen de `preferences.accessibility` (2026-10-17, decisiones 25 y 49; numerada 017 al integrarla el 2026-11-01, detrás de la 016)
- **Archivo**: `017_preferencias_retiradas.py` (revision `017_preferencias_retiradas`, down `016_retiro_del_estudio`). Diseñada con el skill `database-schema-designer` (`openspec/changes/archive/2026-11-02-pulido-del-estudiante`, D19).
- **Solo datos**, sin cambio de esquema: `UPDATE preferences SET accessibility = accessibility - 'contrast' - 'font_size' - 'subtitles'` en las filas cuya `accessibility` es un objeto y tiene alguna de las tres. Las demás claves, las filas sin ellas y las de `accessibility` nulo no se tocan; una fila que se queda sin claves queda en `{}`. La presencia se mira con `->` y no con `?|`, para que la sentencia no lleve signos de interrogación. Idempotente.
- **Por qué**: las tres se retiraron de la interfaz; el onboarding escribía `contrast` y `font_size` en cada cuenta nueva, y el estudiante las vería en su archivo de «Mis datos». `PUT /preferences` las quita además al validar, porque un cliente con el código anterior en caché (PWA) las volvería a escribir.
- **Bajada**: no repone nada (no tenían efecto; un valor inventado sería peor). Revertir el código no obliga a bajarla.
- **El identificador cabe en `alembic_version.version_num` (VARCHAR(32))**: se llamó primero `016_quitar_preferencias_retiradas` (33) y el ensayo con Alembic falló al escribir la versión; en producción habría tumbado el arranque. `tests/test_preferencias_retiradas.py` comprueba ahora que ningún identificador pasa de 32.
- **Comprobada el 2026-10-17**: la sentencia contra PostgreSQL (`tests/postgres/test_preferencias_retiradas_en_postgres.py`: tres claves, sin ellas, una sola, nula y un escalar, aplicada dos veces) y la cadena con Alembic en una base desechable: `upgrade 015`, filas sembradas, `upgrade head`, 0 filas con claves retiradas, `downgrade -1` sin reponer nada y `upgrade head` otra vez.

### Evo 018 — La semilla de las líneas de crisis sale con tildes y sus rótulos (2026-10-18, DEF-25, cambio `institucion-en-un-sitio`)
- **Archivo**: `018_lineas_de_la_semilla.py` (revision `018_lineas_de_la_semilla`, down `017_preferencias_retiradas`). Diseñada con el skill `database-schema-designer` (decisión D10 de `openspec/changes/archive/2026-11-02-institucion-en-un-sitio/design.md`). **De datos: no crea, borra ni altera columnas, restricciones ni índices**; `alembic check` no ve diferencias y ninguna cifra de §1 cambia.
- **Por qué**: la migración original de la semilla (`a1b2c3d4e5f6`, 2026-03-07) sembró `system_config.sos_hotline_numbers` con «Linea 106 ICBF» (018000112440), «Linea 141 Linea de la Vida» (018000113113) y «Linea UMB Bienestar» (`POR_DEFINIR`): sin tildes, con rótulos equivocados y con números que el respaldo dejó de usar el 2026-09-19. Una instalación nueva mostraba al administrador esa lista mientras el estudiante veía las tres líneas nacionales del respaldo.
- **Qué hace**: `UPDATE system_config SET value = <106, 123 y 155 con sus rótulos y tildes>, description = <con tildes>, updated_at = now() WHERE key = 'sos_hotline_numbers' AND value = CAST(<la semilla original> AS jsonb)`. La condición la evalúa la base (`jsonb = jsonb`: sin carrera entre leer y escribir, sin depender del orden de las claves). Si el valor no es exactamente la semilla original, **no toca nada**: el administrador ya las cambió, o está vacío.
- **Producción no cambia**: la lista está vacía desde el 2026-09-18, que no es la semilla. El PO sigue cargando las suyas con `backend/scripts/lineas_de_crisis_de_produccion.sql`, que esta migración no toca. Una base local de desarrollo con la semilla vieja la recibe corregida al migrar.
- **No reescribe `a1b2c3d4e5f6`**: las bases que ya la pasaron no la volverían a leer y el historial dejaría de decir lo que se desplegó. Tampoco crea la fila si falta (`UPDATE`, no `INSERT`), ni toca otra clave, ni siembra la línea de la propia universidad (no tiene un número que el código pueda saber).
- **Los valores** son una copia literal de las líneas de respaldo de la institución (`backend/app/core/institucion.py`) de hoy: una migración es historia y no importa código de la aplicación.
- **Bajada**: la inversa, con la misma condición sobre el valor corregido (una semilla corregida vuelve a la original; una lista distinta se queda como está). Ni la subida ni la bajada tocan una lista que alguien guardó desde el panel o con el SQL de producción (`updated_by IS NULL`), aunque coincida con una de las dos.
- **Comprobada el 2026-10-18** en una base desechable creada solo con las migraciones (PostgreSQL 18.x): en la 016 la semilla vieja, `upgrade head` (las tres líneas nacionales), `alembic check`, `downgrade -1` (la vieja), `upgrade head`, `downgrade base`, `upgrade head` y `alembic check`. Y contra filas de verdad, 6 pruebas en `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py`: instalación nueva, lo que alguien cambió, lista vacía, fila ausente, subir dos veces y bajada.

---

## 5. DDL drift

El archivo `db/schema_postgresql.sql` se mantuvo manualmente como DDL declarativo y se ha desviado del estado real al 2026-05-24:

| Drift | Descripción |
|---|---|
| **Falta tabla `session_ratings`** | Introducida en Evo 011 (2026-05-23). El SQL declarativo solo lista 14 tablas (faltaría la 15). |
| **Faltan `sessions.hidden_at` y `sessions.hidden_reason`** | Introducidas en Evo 012 (2026-05-23). |
| **Faltan CHECK `ck_sessions_hidden_reason` y `idx_sessions_user_visible`** | Consecuencia del anterior. |
| **CHECK de `users.role` ya nombrado** | ✅ Resuelto el 2026-09-14 con la migración 014: el DDL declara `CONSTRAINT chk_users_role` explícitamente en vez de un CHECK inline anónimo (que Postgres bautizaba `users_role_check`). Era una fuente real de divergencia entre bases provisionadas desde este archivo y bases provisionadas por Alembic — ver §2.7, nota DR-11. |
| **Comentarios desactualizados** | El encabezado del archivo dice "13 tablas (102 columnas)". La realidad medida en producción el 2026-09-13 son **15 tablas del modelo y 123 columnas** (16 tablas contando `alembic_version`), 124 con la Evo 015; con la Evo 016, **13 tablas del modelo** (14 contando `alembic_version`) y 108 columnas. |
| **Las dos tablas del estudio ya no están** | ✅ El 2026-10-18 la Evo 016 se reflejó también en el DDL declarativo: `survey_responses` y `empathy_ratings` salieron de él, con una nota en su lugar. |
| **`users.token_version` ya declarada** | ✅ El 2026-10-17 la Evo 015 se añadió también al DDL declarativo, con su CHECK nombrado (`chk_users_token_version`), para no sumar otra deriva. |

**Recomendación**: tratar las migraciones Alembic como única fuente de verdad. Regenerar el DDL declarativo cuando se necesite (ver §7) o eliminarlo si nadie lo consume directamente.

---

## 6. Política de retención

Detalle completo en **`docs/DATA_RETENTION_POLICY.md`**.

Puntos clave que cumplir desde la BD:

- **Hard DELETE en MVP** (D-14): borrado directo de cuentas via CASCADE en las FKs hijas. `users.deleted_at` queda reservada para post-MVP.
- **`safety_events.user_id` SET NULL** (Evo 005c): la evidencia de seguridad persiste anónima.
- **`audit_logs.actor_id` SET NULL** (Evo 008): los logs son inmutables y sobreviven a la eliminación del actor.
- **Sin tablas del estudio** (Evo 016): la aplicación ya no guarda respuestas de cuestionarios, así que no hay agregados del estudio que preservar al eliminar una cuenta. `docs/DATA_RETENTION_POLICY.md` §6.10.
- **Soft-hide del usuario** (Evo 012): `sessions.hidden_at` quita una sesión del sidebar sin borrarla (admin sigue viendo todo para métricas). La acción es one-way y B-04 (scope `solo_uso` → hard delete) se enforce en `history_service.py`, no en BD.
- **Cron L2 (post-MVP)**: redacción de `messages` con `created_at > 30 días` para `consents.scope = 'solo_uso'`. Pendiente de implementación.

---

## 7. Cómo regenerar el schema

```bash
# 1) Aplicar todas las migraciones desde cero
cd backend && source .venv/bin/activate
alembic upgrade head

# 2) Revertir la última migración
alembic downgrade -1

# 3) Crear una nueva migración con autogenerate
alembic revision --autogenerate -m "descripcion en castellano"

# 4) Inspeccionar el estado actual de la BD
alembic current
alembic history --verbose

# 5) Comprobar las migraciones como el CI (job `postgres`, en cada push, sobre PostgreSQL 18):
#    subir, comparar con los modelos, bajar hasta la base vacía, volver a subir y comparar
alembic upgrade head && alembic check && alembic downgrade base \
  && alembic upgrade head && alembic check
#    receta completa, con la base desechable: docs/LOCAL_DEV_SETUP.md §9.bis

# 6) Regenerar db/schema_postgresql.sql desde una BD limpia
docker compose up -d
cd backend && alembic upgrade head
pg_dump --schema-only --no-owner --no-privileges \
  -h localhost -p 5433 -U postgres mabel_dev \
  > db/schema_postgresql.sql.regen
```

**Qué vigila el CI de esto** (cambio `ci-completo`, Q-3): el paso 5 corre en cada push contra un PostgreSQL 18 desechable, así que una migración que no sube, que no baja o que no coincide con los modelos pone el CI en rojo antes del merge. `alembic check` **no compara las restricciones CHECK ni el predicado de los índices parciales**, y migrar una base vacía no ejercita con filas las migraciones de datos: esos cambios llevan su prueba en `backend/tests/postgres/` (`docs/TESTING_STRATEGY.md` §5).

**Política operativa** (memoria `dev-prod-status.md`): Mabel-IA está en pre-prod. Los cambios de schema pueden aplicarse vía force-update local; no es obligatorio crear migraciones Alembic formales hasta el deploy productivo. Las migraciones 006-012 son idempotentes precisamente porque reflejan force-updates aplicados primero al dev local y luego formalizados.

---

## 8. Drift detectado / pendientes

Inventariado al 2026-05-24:

| Punto | Estado | Acción sugerida |
|---|---|---|
| `db/schema_postgresql.sql` desactualizado | Drift confirmado (§5) | Regenerar via `pg_dump --schema-only` post `alembic upgrade head` |
| Notion "Esquema Definitivo de BD" desactualizado | Habla de 13 tablas y `admin_id` en audit_logs | Marcar como histórico — este documento lo reemplaza |
| `docs/DB_SCHEMA_EVOLUTION_002.md` | Histórico previo a Alembic | ✅ Eliminado en migración 2026-05-24 |
| `docs/DB_SCHEMA_EVOLUTION_004.md` | Histórico previo a Alembic | ✅ Eliminado en migración 2026-05-24 |
| `DB_SCHEMA_REVIEW.md` (raíz) | Revisión inicial PO 2026-02-18 | ✅ Eliminado en migración 2026-05-24 |
| `docs/REPORTE_VALIDACION_BD_INTERFACES.md` | Validación BD vs interfaces (1033 líneas) | ✅ Eliminado en migración 2026-05-24 |
| `users.deleted_at` sin uso operativo | Reservada (D-14 hace hard DELETE) | Mantener para post-MVP o eliminar con migración explícita |
| `Cron L2` (redacción >30d para `solo_uso`) | Pendiente | Implementar cuando se priorice retención automática |
| `tts_voice` y toggles de avatar | Placeholders | Habilitar cuando se cierre el modelo 2D animado con TTS |

---

## 9. Auditoría de consistencia en producción (2026-09-13)

Primera revisión de la base de producción con el rol de solo lectura. Volumen
en ese momento: 8 usuarios, 23 sesiones, 88 mensajes, 11 consentimientos,
12 eventos de seguridad y 134 entradas de auditoría.

### Lo que salió limpio

Catorce comprobaciones sin un solo hallazgo:

- **Sin filas huérfanas** en ninguna relación (sesiones, mensajes,
  consentimientos, preferencias, valoraciones, reportes). Era esperable: las
  20 claves foráneas están activas y Postgres no lo permitiría.
- **Coherencia temporal**: ninguna sesión termina antes de empezar, ningún
  mensaje es anterior a su sesión ni posterior a su cierre, ningún
  consentimiento se revocó antes de aceptarse.
- **Dominios**: sin roles de mensaje fuera de `user`/`assistant`/`system`,
  sin correos duplicados, exactamente una `consent_version` activa.

### Lo que sí requiere acción

**El cron de retención L2 no se está ejecutando.** Existe un `safety_event`
del 2026-05-26 que todavía conserva `message_id` en su `payload`, **110 días
después**. La política son 30 (`RETENTION_DAYS`), de modo que debió redactarse
en junio. Es minimización de datos bajo la Ley 1581/2012 art. 4 (ver
`docs/DATA_RETENTION_POLICY.md`), y con 30 estudiantes en el piloto el volumen
dejará de ser anecdótico. Comprobar si el servicio cron llegó a crearse en
Railway (`railway.cron.toml` como *Config Path*, §5 del runbook de deploy).

### Lo que parece un problema y no lo es

| Observación | Explicación |
|---|---|
| 1 usuario sin consentimiento ni preferencias | Es el **admin**, sembrado por variables de entorno. No pasa por onboarding ni por el filtro de consentimiento: es el comportamiento diseñado. |
| 4 `safety_events` sin `session_id` | Fechados 23, 25 y 26 de mayo — **anteriores** a la corrección del 2026-09-08 (D-25). El del 27 de mayo ya lo trae. Residuo histórico, no un fallo vivo. |
| 6 sesiones sin mensajes · 5 abiertas | De mayo y junio, salvo una del 10 de septiembre. Sesiones abandonadas durante las pruebas; la aplicación no las cierra sola y nada exige que lo haga. |

### Nota de método

Las estimaciones de `pg_stat_user_tables.n_live_tup` estaban **muy
desfasadas** (informaban de 0 usuarios habiendo 8, porque no había corrido
`ANALYZE`). Para inventariar hay que usar `count(*)`. Y para leer el esquema,
`pg_catalog` en lugar de `information_schema`: esta última filtra por
privilegios y desde un rol de solo lectura declara 0 claves foráneas.

---

## Apéndice A — Lista completa de migraciones Alembic

| Revision | Down revision | Archivo | Fecha |
|---|---|---|---|
| `08b6189ffc35` | (none) | `08b6189ffc35_initial_schema_13_tables.py` | 2026-03-07 |
| `3c6f5125803d` | `08b6189ffc35` | `3c6f5125803d_seed_consent_version_active.py` | 2026-03-07 |
| `a1b2c3d4e5f6` | `3c6f5125803d` | `a1b2c3d4e5f6_seed_system_config_operational_keys.py` | 2026-03-07 |
| `006_research_inst` | `a1b2c3d4e5f6` | `006_research_instrumentation.py` | 2026-05-20 |
| `007_timestamptz` | `006_research_inst` | `007_timestamptz_conversion.py` | 2026-05-22 |
| `008_audit_actor` | `007_timestamptz` | `008_audit_logs_actor.py` | 2026-05-22 |
| `009_greeting_empathy` | `008_audit_actor` | `009_greeting_unique_empathy_updated.py` | 2026-05-22 |
| `010_safety_kw_struct` | `009_greeting_empathy` | `010_safety_keywords_structured.py` | 2026-05-23 |
| `011_session_ratings` | `010_safety_kw_struct` | `011_session_ratings.py` | 2026-05-23 |
| `012_sessions_hidden` | `011_session_ratings` | `012_sessions_hidden.py` | 2026-05-23 |
| `013_seed_llm_provider` | `012_sessions_hidden` | `013_seed_llm_provider_active.py` | 2026-05-25 |
| `014_clinical_reviewer_role` | `013_seed_llm_provider` | `014_clinical_reviewer_role.py` | 2026-09-14 |
| `015_users_token_version` | `014_clinical_reviewer_role` | `015_users_token_version.py` | 2026-10-17 |
| `016_retiro_del_estudio` | `015_users_token_version` | `016_retiro_del_estudio.py` | 2026-10-18 |
| `017_preferencias_retiradas` | `016_retiro_del_estudio` | `017_preferencias_retiradas.py` | 2026-10-18 |
| `018_lineas_de_la_semilla` | `017_preferencias_retiradas` | `018_lineas_de_la_semilla.py` | 2026-10-18 |

---

## Apéndice B — Mapa de modelos SQLAlchemy ↔ tablas

| Modelo (Python) | Archivo | Tabla |
|---|---|---|
| `User` | `backend/app/models/user.py` | `users` |
| `PasswordResetToken` | `backend/app/models/password_reset_token.py` | `password_reset_tokens` |
| `ConsentVersion` | `backend/app/models/consent_version.py` | `consent_versions` |
| `Consent` | `backend/app/models/consent.py` | `consents` |
| `Preference` | `backend/app/models/preference.py` | `preferences` |
| `Session` | `backend/app/models/session.py` | `sessions` |
| `Message` | `backend/app/models/message.py` | `messages` |
| `MessageReport` | `backend/app/models/message_report.py` | `message_reports` |
| `Attachment` | `backend/app/models/attachment.py` | `attachments` |
| `SafetyEvent` | `backend/app/models/safety_event.py` | `safety_events` |
| `SessionRating` | `backend/app/models/session_rating.py` | `session_ratings` |
| `AuditLog` | `backend/app/models/audit_log.py` | `audit_logs` |
| `SystemConfig` | `backend/app/models/system_config.py` | `system_config` |

---

## Apéndice C — Mapa Repositorio ↔ Tabla + comportamientos no-evidentes

Los repositorios viven en `backend/app/repositories/`. Hay **12 archivos** para 13 tablas — `session_ratings` no tiene repo dedicado (abajo). `SurveyResponseRepository` se retiró el 2026-09-26 (cambio `limpieza-previa`) y `EmpathyRatingRepository` el 2026-10-18 (`retiro-del-estudio`, junto con las dos tablas y la pestaña «Estudio» que los leían).

| Repositorio | Tabla principal | Notas / comportamientos no-evidentes |
|---|---|---|
| `user_repository.py` | `users` | `list_paginated` no filtra `disabled_at IS NULL` — el filter es responsabilidad del caller. |
| `password_reset_repository.py` | `password_reset_tokens` | `mark_used` setea `used_at`. Idempotente: no falla si ya está used. |
| `consent_version_repository.py` | `consent_versions` | `get_active()` filtra `is_active=true`. Solo una activa a la vez (UNIQUE parcial). |
| `consent_repository.py` | `consents` | `get_current(user_id)` devuelve el consentimiento más reciente (`MAX(accepted_at)`). |
| `preference_repository.py` | `preferences` | Si no existe, devuelve `None` (no crea defaults — `preference_service` se encarga). |
| `session_repository.py` | `sessions` (solo) | **⚠️ load-bearing**: `list_by_user` filtra `hidden_at IS NULL` por defecto. `history_service.py:227` (línea 226 es el comentario, 227-229 la query real) usa `select(SessionModel)` directo para listar incluyendo hidden, intencional. |
| (sin repo dedicado) | `session_ratings` | Acceso directo vía SQLAlchemy desde `backend/app/services/admin/metrics_service.py` (import del modelo `SessionRating` + queries inline). El servicio del chat usa el repo de mensajes; los ratings no tienen wrapper. |
| `message_repository.py` | `messages` | `list_by_session` ordena por `created_at ASC` para preservar orden conversacional. `count_for_window` cuenta para el sliding window (default 20). |
| `message_report_repository.py` | `message_reports` | `exists_for_message_user` para badge "Ya reportado" (idempotencia UI). |
| `attachment_repository.py` | `attachments` | `create_audio` setea `kind='audio'` automáticamente. |
| `safety_event_repository.py` | `safety_events` | `count_active_for_user` para badge sidebar. NO filtra por `user_id IS NULL` (los anónimos cuentan para métricas globales). `lineas_ya_derivadas(user_id, session_id)` (2026-11-02, decisión 83) lee el `payload` de los `risk_detected` de la segunda capa (`payload->>'filter' = 'derivacion'`) de una conversación, por cuenta y conversación para usar `idx_safety_events_user_time`, que es el único que sirve (no hay índice por `session_id`). |
| `audit_log_repository.py` | `audit_logs` | `create` valida `actor_role` ∈ ALLOWED_ROLES en código (no confiar solo en CHECK). |
| `system_config_repository.py` | `system_config` | Cache en memoria con TTL — refresh al restart. `set_value` invalida el cache. |

### Servicios que bypassean el repo deliberadamente

- `history_service.py:227-229` — `select(SessionModel).where(SessionModel.id == session_id)` directo para INCLUIR sesiones soft-hidden (el repo `list_by_user` las filtra). Comentario en línea 226 documenta la decisión.
- `account_service.delete_account()` — delega en `user_repository.delete()` (no ejecuta SQL crudo). El repo hace `delete(User).where(User.id == user_id)` ORM-level DML; el CASCADE lo aplica Postgres. El snapshot del email se hace ANTES del delete porque `audit_logs.actor_id` queda NULL post-CASCADE (FK SET NULL).
- `chat_service` — usa `update(Message)` directo (`ChatService.generar_saludo`, en `backend/app/services/chat_service.py`) para acumular tokens en el greeting de forma atómica, evitando race en concurrent assistant turns. El repo de mensajes no expone un `increment_tokens` atómico. El sliding window de contexto sí va por el repo (`self.message_repo.get_context_window(...)`), no por SQL directo.
