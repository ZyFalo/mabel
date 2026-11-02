# Catálogo Backend — Services / Repositories / Middleware — Mabel IA

> **Estado**: actualizado el 2026-10-18, cuando `retiro-del-estudio` retiró la importación de los instrumentos del estudio (§3.6), la pestaña «Estudio» (§3.3), `EmpathyRatingRepository` (§5) y el detector de lecturas de investigación. Antes, el 2026-09-27, el grupo 7 de `limpieza-previa` corrigió el vocabulario de la bitácora (§2.3) y la acción que registra la configuración (§3.1). El 2026-09-26, los cambios ③ a ⑥ corrigieron sus secciones, y `limpieza-previa`, la regla de capas (§1), las métricas del estudio (§3.3), los repositorios (§5) y `config.py` (§7). La revisión anterior de conjunto es del 2026-09-14 (fase 5 de la reforma del panel: §3.6 `AdminStudyImportService`)
> **Fuente de verdad**: este archivo + `backend/app/services/*` + `backend/app/repositories/*`
> **API endpoints**: `docs/API_REFERENCE.md`
> **Schema BD**: `docs/DB_SCHEMA.md`

---

## 1. Arquitectura (resumen)

Capas: **router → service → repository → modelo SQLAlchemy → BD**. La regla, **escrita como el proyecto la sostiene** (2026-09-26; hasta entonces decía «patrón estricto», y el código no lo seguía: A-2 de `docs/AUDITORIA_CODIGO_2026-09-20.md`):

- **Repositorio obligatorio para escribir, y para toda lectura con una regla de privacidad.** Los agregados analíticos pueden vivir en el servicio.
- **Dónde no se cumple todavía** (medido el 2026-09-26):
  - Hay 84 `select(` en `services/`: 42 en `metrics_service`, 21 en `users_service` y el resto repartido.
  - Hay 7 en `routers/`, 4 de ellos en `session_router`, que escribe las valoraciones en el propio handler (A-3).
  - El filtro de elegibilidad de investigación se aplica a mano en `metrics_service` (A-2b, después del estudio). Lo vigilaba un detector sobre `survey_responses` y `empathy_ratings` (`test_datos_de_investigacion.py`), que se retiró con las dos tablas el 2026-10-18 (`retiro-del-estudio`); extenderlo a `sessions`, `messages` y `session_ratings` sigue siendo de A-2b.
- Está pendiente el trinquete que impedirá que suban los `select(` en servicios, `tests/test_capas.py`: es del cambio `capas-y-transacciones`.

| Capa | Responsabilidad | Lo que NO hace |
|---|---|---|
| **Router** (`backend/app/routers/*`) | Deserializa request, llama servicio, serializa respuesta. Mapea `ValueError("CODE")` a `HTTPException(status_code=...)`. | Lógica de negocio, queries SQL, validación cruzada de invariantes. |
| **Service** (`backend/app/services/*`) | Lógica de negocio. Orquesta repositorios, emite `audit_log_action`, llama al LLM, valida invariantes que requieren BD (UNIQUE consents, propiedad de sesiones, etc.). Decide cuándo commitear (D-12). | Inyectar/leer headers HTTP, formatear JSON. |
| **Repository** (`backend/app/repositories/*`) | Data access puro: `SELECT`, `INSERT`, `UPDATE`, `DELETE`. Devuelve modelos ORM. No debería commitear por sí solo (D-12, desde el 2026-05-23): solo flushea. Cuatro `commit()` lo incumplen todavía: `PreferenceRepository.create` y `.update`, `PasswordResetRepository.create` y `UserRepository.delete` (§5, §9, §10). | Lógica de negocio. Audit log. Cross-table business rules. |
| **Modelo** (`backend/app/models/*`) | SQLAlchemy 2.0 declarativo. Refleja DDL de `db/schema_postgresql.sql`. | Métodos de negocio. |

Decisión rectora **D-12 (atomicidad)**: cada acción auditable + su `audit_logs` row deben persistirse en una sola transacción. Por eso casi todos los repos terminan con `await db.flush()` (no `commit()`) y el servicio cierra con un único `await db.commit()` después del audit. Excepciones documentadas abajo (sección 9).

---

## 2. Services (`backend/app/services/`)

### 2.1 `account_service.AccountService` (179 líneas)

**Propósito**: operaciones del propio usuario sobre su cuenta — borrar, cambiar contraseña, exportar datos.

**Constructor**: `AccountService(user_repo: UserRepository, db: AsyncSession)`

**Métodos**:

- `async delete_account(user_id, confirmation: str)` — Hard DELETE de la cuenta. Exige `confirmation == "ELIMINAR"` (envuelto en el router con texto en UI). Escribe el audit **antes** del DELETE para que el FK `actor_id` siga siendo válido al hacer `INSERT` (SET NULL lo nulificará después por `Evo 005b`), **sin `details` y sin IP**, y a continuación llama a `audit_service.anonimizar_bitacora` (§2.3), que desde el 2026-09-22 comparte con el borrado desde el panel. Errores: `INVALID_CONFIRMATION`, `USER_NOT_FOUND`.
  **Ya no recibe `ip`** (2026-09-17): al eliminar la cuenta la bitácora deja de guardar quién, IP incluida, así que no habría dónde ponerla.
- La limpieza de la bitácora al borrar ya no vive aquí: desde el 2026-09-22 es `audit_service.anonimizar_bitacora` (§2.3), compartida con el borrado desde el panel. Desde el 2026-10-17 le sigue `notas_de_revision.retirar_notas_clinicas` (§2.14), que quita el texto de las notas de revisión clínica de los eventos de la cuenta, también antes del DELETE.
- `async change_password(user, current_password, new_password) -> int` — Verifica `current_password` con `AuthService.verify_password`, rechaza si es igual al nuevo, cifra con `AuthService.hash_password` y delega a `user_repo.update_password`. Las dos llamadas a bcrypt van a un hilo con `asyncio.to_thread` (E-2, 2026-09-26; ver §2.4); hasta esa fecha repetía `bcrypt.checkpw` y `bcrypt.hashpw` a mano, con su propio `rounds=12`, y las dos corrían en el event loop. Desde el 2026-10-17 (SEG-07) **cierra las demás sesiones**: `update_password` sube la versión de sesión en el mismo `UPDATE`, y aquí mismo se anulan los enlaces de recuperación pendientes (`PasswordResetRepository.anular_los_abiertos`), sin commit (D-12). Devuelve la versión nueva, con la que `auth_router.change_password` firma el token del dispositivo que pidió el cambio. Errores: `WRONG_PASSWORD`, `SAME_PASSWORD`, `USER_NOT_FOUND` (la cuenta desapareció a mitad de la petición).
- `async export_data(user_id, fmt: "json"|"csv")` — Construye un dump de los datos del usuario: cuenta, consentimiento activo (con JOIN a `consent_versions.version`), preferencias, y **contadores** (no contenido) de sesiones/mensajes/reportes. Si `fmt=="csv"`, aplana via `_to_csv()` (helper estático interno, escritura a `io.StringIO`).

**Repos**: `UserRepository`. Hace queries directas sobre `Consent`, `ConsentVersion`, `Preference`, `Session`, `Message`, `MessageReport` (bypass de repo — el dump es read-only).

**Audit actions emitidas**: `user_delete` (actor_role=`student`).

**Side effects**: ninguno fuera de BD.

**Notas no-evidentes**:
- En `delete_account`, el orden es **audit_log_action() → anonimizar_bitacora() → retirar_notas_clinicas() → user_repo.delete()**, y los pasos son sensibles al orden (la retirada de notas, desde el 2026-10-17: después del DELETE, `safety_events.user_id` ya es NULL y no se sabría qué eventos eran de la cuenta). El audit va primero porque después el `actor_id` ya no existiría y el INSERT fallaría por FK. La anonimización va **antes** del DELETE porque después `actor_id` es NULL y no habría forma de encontrar las filas. El commit lo dispara `user_repo.delete()`, así que los tres viajan en la misma transacción: no puede quedar una cuenta borrada con la bitácora a medio limpiar ni al revés.
- Hasta 2026-09-17 `delete_account` guardaba el correo del estudiante en `audit_logs.details` y nada lo limpiaba después: la fila sobrevivía con el correo en texto plano indefinidamente, mientras la interfaz prometía «se borran tu cuenta y tus datos personales». Tests: `tests/test_bitacora_tras_eliminar_cuenta.py`.
- `_to_csv` aplana dicts anidados con prefijo `"section.key"`. Booleans y `None` se serializan como string.

---

### 2.2 `asr_service` — retirado (2026-09-06)

El ASR se ejecuta en el navegador (`useSpeechRecognition`, Web Speech API). `AsrService` (faster-whisper) y `POST /asr/transcribe` fueron eliminados; ya no se crean `attachments` con `kind='audio'`. Ver D-23.

---

### 2.3 `audit_service` — módulo (no clase) (222 líneas)

**Propósito**: writer del audit log + whitelist de acciones permitidas + la limpieza de la bitácora al borrar una cuenta.

**`async anonimizar_bitacora(db, *, user_id)`** (movida aquí desde `account_service` el 2026-09-22, R-1) — Quita de `audit_logs` los datos personales de una cuenta que se borra: las claves de `_CLAVES_IDENTIFICADORAS` (`email`, `email_masked`, `from`, `to` y las de las rectificaciones de correo) y la IP, conservando `action`, `target_type`, `target_id` y las fechas. La llaman los dos caminos de borrado —`AccountService.delete_account` y `AdminUsersService.delete_user`/`bulk_action`—, siempre **antes** del DELETE (después, `actor_id` ya es NULL). Busca solo por la cuenta, con dos criterios: `actor_id`, y `action = 'user_login_failed' AND target_id`, acotado a esa acción porque las del administrador también tienen la cuenta de destino y su IP es la suya. Hasta el 2026-10-17 tenía un tercero, transitorio, por el correo en claro de los `user_login_failed` antiguos, y recibía `email`: se retiraron los dos con 0 filas con `detail ? 'email'` en producción y en local (D12 de `sesion-y-cabeceras`; si se restaura una copia anterior al 2026-09-23, `docs/DEPLOY_RUNBOOK.md` §7.2.bis). La fila `delete_user` del panel no la alcanza. No hace commit (D-12). Tests: `tests/test_bitacora_tras_eliminar_cuenta.py`.

**Las tres listas de claves** (2026-10-17, R-1 residual): toda clave de `details` que el código escribe está en exactamente una de `_CLAVES_IDENTIFICADORAS` (se borran con la cuenta del actor), `_CLAVES_SIN_DATOS_PERSONALES` (se conservan) y `_CLAVES_DE_TEXTO_LIBRE` (lo que el personal escribe sobre otra persona; lo gobierna la retención). Las llamadas con un `details` no literal están en `_LLAMADAS_REVISADAS`, por `archivo::función`, con las claves que pueden escribir. Lo vigila `tests/test_claves_de_la_bitacora.py`, que nombra la clave y su `archivo:línea`. Regla y porqués en `docs/DATA_RETENTION_POLICY.md` §3.1.

**Constante pública**:
- `ALLOWED_ACTIONS: frozenset[str]` — **vocabulario completo y canónico** de las 31 acciones que se escriben. Medido el 2026-09-27 recorriendo `app/` y `scripts/`, y desde el 2026-10-18 también los `INSERT INTO audit_logs` de `scripts/*.sql`: cada una tiene quien la escriba, y nada escribe una acción fuera de él. Eran 26 antes de D-29 y 29 el 2026-09-14; desde entonces entraron `profile_updated` y `study_import`, salió `update_system_config` (MUE2-05), que nada escribió nunca, el 2026-10-18 salió `study_import` (se retiró la importación de los instrumentos, `retiro-del-estudio`; las filas viejas se siguen leyendo como texto), el 2026-10-17 entró `grant_admin` y el 2026-10-18, `limpieza_de_datos_de_prueba`:
  - **Admin (10)**: `login`, `view_user`, `disable_user`, `enable_user`, `delete_user`, `update_cohort`, `change_config`, `review_report`, `review_safety_event`, `export_data`.
  - **Student auth/consent/account (9)**: `user_register`, `user_login`, `user_login_failed`, `user_delete`, `consent_granted`, `consent_revoked`, `password_reset_requested`, `password_reset_completed`, `password_changed`.
  - **Rectificación de datos personales (1)**: `profile_updated`, que escriben el estudiante al cambiar su nombre visible y el administrador al rectificar un correo (Ley 1581, art. 8.c).
  - **Student control de datos (5, mig 012)**: `history_toggle_off`, `history_toggle_on`, `session_hidden`, `session_deleted_hard`, `user_messages_hard_delete`.
  - **Student rating (1, mig 011)**: `session_rated`.
  - **Revisor clínico (1, mig 014)**: `view_student_identity` — **la acción que hace defendible** exponer la identidad del estudiante detrás de un evento de seguridad. Sin este registro sería una fuga de datos de salud mental; con él es un acceso trazable. Se emite en **cada consulta** que revele identidad (una fila por consulta, no por evento), no una vez por sesión.
  - **Admin: gestión del rol clínico (2, mig 014)**: `grant_clinical_reviewer`, `revoke_clinical_reviewer`. Dos acciones y no una sola `change_role`, para que un filtro por acción responda «quién le dio a esta persona permiso para ver quién está en crisis» sin leer el `details` de cada fila. El alta de revisión clínica desde el panel (2026-10-17) escribe también `grant_clinical_reviewer`, con `previous_role: null` y `new_account: true`.
  - **Sistema: alta o ascenso de un administrador (1, 2026-10-17)**: `grant_admin`, que escribe `scripts/seed_admin.py` como `system` al crear la cuenta de `ADMIN_EMAIL` o ascender una que ya existía, con `{source, previous_role, new_account}` (decisión 17c del PO, cambio `alcances-del-admin`). El rol de administrador no se da desde el panel.
  - **Admin: la limpieza de los datos de prueba (1, 2026-10-18)**: `limpieza_de_datos_de_prueba`. No la escribe ningún Python: la escribe a mano `scripts/limpieza_de_datos_de_prueba.sql`, que el PO ejecuta justo antes del estudio (decisión 5), firmada por su cuenta de administración y con `{filas_borradas: {tabla: n}}`. Detalle en `docs/ADMIN_PANEL.md` §10.2 y `docs/DEPLOY_RUNBOOK.md` §7.ter.
  - Nada valida la coherencia `(actor_role, action)`: el CHECK de Postgres solo restringe `actor_role`, y `audit_log_action` no mira la acción. Lo que vigila el vocabulario son dos pruebas (`test_vocabulario_de_la_bitacora.py`).

**Función pública**:
- `async audit_log_action(db, *, actor_id, actor_role: "admin"|"student"|"system"|"clinical_reviewer", action, target_type=None, target_id=None, details=None, ip=None)` — Inserta un `audit_logs` dentro de la transacción del caller. **NO commitea** (D-12). Kwargs-only: el `*` fuerza pasar `actor_role` explícito; el cambio (Evo 008) eliminó el `="admin"` por default que enmascaraba sites nuevos student/system.

**Notas no-evidentes**:
- Nada comprueba al escribir que `action ∈ ALLOWED_ACTIONS`: ni la aplicación ni la base, cuyo CHECK en `audit_logs` es sobre `actor_role`, no sobre `action`. La constante es el vocabulario documentado, y desde el 2026-09-27 (MUE2-05) lo vigilan dos pruebas: `tests/test_vocabulario_de_la_bitacora.py`, que cada acción tenga quien la escriba, y `frontend/src/pages/admin/__pruebas__/filtro-de-acciones-de-la-bitacora.test.tsx`, que el filtro de la Bitácora solo ofrezca acciones del vocabulario.
- **`actor_role` ya no se escribe a mano en ningún sitio nuevo** (D-29): `review_safety_event`, `view_user` y el login pasaban `"admin"` fijo. Una nota de bienestar y una nota del administrador técnico no se leen igual, y la bitácora que existe para vigilar quién consulta identidades no puede firmar al revisor como estudiante. **Hueco conocido**: `/auth/forgot-password` y `/auth/reset-password` siguen fijando `actor_role="student"` porque `AuthService` devuelve solo el id; arreglarlo bien exige que el servicio devuelva también el rol, no un SELECT extra en el router (marcado como KNOWN GAP en `backend/app/routers/auth_router.py`).

---

### 2.4 `auth_service.AuthService` (203 líneas)

**Propósito**: registro, login, reset de contraseña, emisión y verificación de JWTs.

**Constantes de módulo**: `JWT_ALGORITHM="HS256"`, `JWT_EXPIRY_HOURS=24`, `JWT_EXPIRY_REMEMBER_DAYS=7`, `RESET_TOKEN_EXPIRY_HOURS=1` (una sola constante: el correo tiene que anunciar exactamente lo que el token dura).

**Funciones de módulo** (2026-10-17, cambio `alcances-del-admin`): `nuevo_token_de_contrasena() -> (crudo, hash)`, `hash_del_token(crudo)` y `enlace_de_contrasena(crudo)`. Son la única regla de los enlaces para elegir contraseña: la usan la recuperación y el alta de revisión clínica (`AdminUsersService.create_clinical_reviewer`). La base guarda solo el hash SHA-256; con dos reglas, el día que una cambiara, los enlaces de la otra dejarían de abrir.

**Constructor**: `AuthService(user_repo, password_reset_repo, email_service: EmailService | None = None)`. Sin `email_service` se comporta como antes del 2026-09-19: crea el token y no lo entrega.

**Métodos estáticos** (utilidades crypto):
- `hash_password(password) -> str` — bcrypt 12 rounds
- `verify_password(password, hashed) -> bool`

**bcrypt fuera del event loop (E-2, 2026-09-26)**: los dos helpers son síncronos y **nunca** se llaman tal cual desde una corrutina. Cada una de las seis llamadas —`register`, `login`, `reset_password`, las dos de `AccountService.change_password` y la de `AdminUsersService.create_clinical_reviewer`, que cifra una contraseña que nadie conoce— los manda a un hilo con `asyncio.to_thread`. bcrypt con 12 rondas son unos 170 ms de CPU (medido en desarrollo), y en el único event loop del servidor eso congelaba todas las conversaciones mientras alguien iniciaba sesión: treinta a la vez en una clase eran varios segundos. bcrypt 4.x suelta el GIL mientras calcula, así que el bucle sigue atendiendo (medido: 0 pasos de otra corrutina con bcrypt en el bucle, 146 en un hilo). Son el único sitio con `rounds=12`. Tests: `tests/test_bcrypt_fuera_del_bucle.py`, un caso por camino.
- `create_jwt(user_id, role, remember_me=False, *, version, expires=None) -> str` — payload `{sub, role, ver, exp}` con `settings.JWT_SECRET`. `version` (la versión de sesión de la cuenta, `users.token_version`) es obligatoria desde el 2026-10-17 (SEG-07): el middleware rechaza el token que lleva otra, así que olvidarla expulsaría a la persona en cuanto cambiara su contraseña. `expires` sustituye a la vigencia de `remember_me` (24 h o 7 días): la da el cambio de contraseña, que firma el token nuevo con el vencimiento del anterior. La llaman `login`, `auth_router.change_password` y `scripts/token_de_prueba.py`.
- `decode_jwt(token) -> dict`

**Métodos async**:
- `register(email, password, display_name, ip) -> UserResponse` — Crea usuario + emite `user_register` audit en una sola transacción (D-12 estricto: `user_repo.create()` sólo flushea, `auth_service.register` commitea una vez después del audit). Error: `DUPLICATE_EMAIL`.
- `login(email, password, remember_me=False) -> LoginResponse` — Rechaza `deleted_at != NULL` y `disabled_at != NULL` (esta última con `DISABLED:{reason}`). El correo llega ya normalizado —minúsculas, sin espacios— por `LoginRequest` (`schemas/auth.py::normalizar_correo`, 2026-09-22; también `ForgotPasswordRequest`). Error: `INVALID_CREDENTIALS`, como `CredencialesInvalidas(ValueError)` desde el 2026-09-22: lleva `cuenta_id`, la cuenta cuyo correo se tecleó si existe, para que el router la anote como destino del `user_login_failed` sin volver a buscarla. **No** emite audit log aquí — el router emite `user_login` o `user_login_failed`.
- `forgot_password(email) -> (ForgotPasswordResponse, User|None)` — Anti-enumeración D-03: la response es idéntica exista o no el email. Tokens disabled/deleted se tratan como inexistentes. Devuelve la cuenta al router sólo para que pueda escribir un `password_reset_requested` audit con su id y, desde el 2026-10-17, **con su rol** (hasta entonces el router escribía `student` para todos, también para el personal; trasladado de A3b). **NO devuelve `reset_link` en la response** — comentario explícito: ese leak permitía takeover de cuentas en el flujo MVP. El token raw se persiste hasheado SHA-256 en `password_reset_tokens` y el plaintext viaja **por correo** desde el 2026-09-19 (`_enviar_enlace_de_recuperacion` → §2.13). Antes de esa fecha no se entregaba por ningún canal: la recuperación de contraseña no funcionaba en producción.
- `validate_reset_token(raw_token) -> TokenValidationResponse` — Hashea SHA-256, busca; reporta `invalid` o `expired` sin distinguirlos en HTTP (también anti-enumeración).
- `reset_password(request) -> User` — Devuelve la cuenta restablecida: su id y, desde el 2026-10-17, su rol, para que el router emita `password_reset_completed` con el rol real (hasta entonces `student` para todos), y su correo, desde el 2026-09-23, para que desbloquee la cuenta (R-4). Desde el 2026-10-17 cierra además los demás enlaces abiertos de la cuenta (`PasswordResetRepository.anular_los_abiertos`, sin commit): el de 72 horas del alta de revisión clínica seguía abriendo después de que la persona eligiera su contraseña con otro. Y, el mismo día (SEG-07), **todas las sesiones abiertas**: `update_password` sube la versión de sesión. No emite token. Errores: `INVALID_TOKEN` (también si `update_password` no encuentra la cuenta), `EXPIRED_TOKEN`.

**Audit emitidos por el router (no por el service)**: `user_login`, `user_login_failed`, `password_reset_requested`, `password_reset_completed`. Emitido por el service: `user_register`.

**Side effects**: BD, entropía (`os.urandom(32).hex()`) y **un correo saliente** en `forgot_password` cuando la cuenta existe y está activa. El envío no puede romper el flujo: `EmailService.send` absorbe cualquier fallo.

---

### 2.5 `chat_service.ChatService` (1 883 líneas al 2026-11-02 — núcleo del producto)

**Propósito**: orquesta el ciclo completo de chat — creación de sesiones, check-in, contexto, llamadas al LLM (streaming), guardrails pre/post, persistencia de mensajes, manejo de greeting con race-protection, modo voz, y atribución de tokens.

**Constructor**: `ChatService(session_repo, message_repo, preference_repo, llm: LLMProvider, guardrails=None, provider_name=None, config_repo=None)`.

- `provider_name` es el id de la ficha del motor activo, que inyecta el factory (`get_llm_provider`). Con él, `self.motor = ficha_de(provider_name)` (§4.2.bis): de esa ficha salen el prompt, si es fijo, la ventana y el tope del título, sin re-leer la base. Sin nombre, el motor por defecto; con un nombre que ninguna ficha declara (las pruebas usan `"generic"`), un motor sin ajustes, con el prompt genérico. `messages.meta.provider` graba el nombre recibido.
- `llm` se envuelve siempre en `ProveedorVigilado` (§4.6, 2026-09-26), salvo que llegue `None` o ya envuelto. Así el envío, el saludo y el titulado pasan por las mismas guardas de salida y ninguna llamada nueva al modelo nace sin ellas. Se envuelve en el constructor y no en la factoría porque las pruebas y los scripts construyen el servicio directamente.
- `config_repo` es el `SystemConfigRepository` de la request, de donde salen las **líneas de crisis** que el prompt nombra (2026-09-17). `session_router._get_chat_service` pasa la **misma instancia** que ya usan los guardrails: el repositorio cachea por instancia y carga todas las filas de `system_config` en un solo SELECT, que el pre-filtro ya dispara en cada mensaje — la lectura no añade ninguna consulta. Es opcional (`None`) para tests y scripts sin BD, y en ese caso se usa el respaldo nacional.

**Métodos públicos** (todos `async`):

#### `create_session(user_id, topic_hint=None, checkin_payload=None) -> (session, previous_closed)`
**Lazy-creation pattern (2026-05-23)**: la sesión nace cuando hay acción real del estudiante (envío de check-in o primer mensaje). Si `checkin_payload` viene, la sesión se crea con el check-in completado en la misma transacción → cero ventana de "sesión huérfana sin check-in".

Maneja el `IntegrityError` por violación del UNIQUE constraint `uq_sessions_user_active`: rollback → `close_active()` → retry → setea `previous_closed=True`. Único commit al final.

#### `list_sessions(user_id)`, `get_session(session_id, user_id)`, `update_checkin(...)`, `end_session(...)`
Operaciones de ciclo de vida. Validación de propiedad (`session.user_id != user_id → ACCESS_DENIED`). `update_checkin` rechaza `SESSION_ENDED`.

**Ajuste del check-in (2026-09-20)**: `update_checkin` ya NO rechaza reescribir uno completado — antes devolvía `CHECKIN_ALREADY_COMPLETED` y el estudiante que se equivocaba al marcar su ánimo se quedaba con el dato equivocado toda la conversación. Ahora lo permite **dejando rastro** en `sessions.meta` (`checkin_original` + `checkin_ediciones`, tope `MAX_EDICIONES_DE_CHECKIN = 20`), porque el `checkin_payload` es instrumento de medida del estudio: sin rastro, una edición convertiría «cómo llegué» en «cómo lo recuerdo ahora» sin que el análisis pudiera distinguirlas. `checkin_completed_at` conserva el momento de la primera respuesta — actualizarlo reordenaría los check-ins de cada participante en los datos de la tesis. Esos datos salen al cierre de `scripts/checkins_de_la_tesis.py`, que entrega la primera respuesta (`checkin_original`) y marca las ajustadas y las tardías (`checkin_tardio`); el panel no lee el check-in desde el 2026-10-17. `meta` se **reasigna** en lugar de mutarse: es JSONB sin `MutableDict`, y mutarlo en sitio no marca la fila como sucia, así que el rastro se perdería en silencio. Cubierto por `tests/test_ajuste_del_checkin.py`.

**Check-in tardío (2026-09-20)**: si al responderlo por primera vez la sesión ya tiene mensajes del estudiante (`message_repo.count_user_messages(...) > 0`, solo `role='user'` — el saludo lo genera el sistema y no significa que nadie haya hablado), se escribe `meta["checkin_tardio"] = True`. Sirve igual para la conversación, porque el bloque del check-in (`build_checkin_context_block`) se arma en **cada** mensaje, en el primer turno del estudiante, y Mabel lo usa de ahí en adelante; pero el dato deja de ser basal.

**Escrituras de `meta` sin foto vieja (ARQ2-02, 2026-09-26)**: los tres escritores de `sessions.meta` —el rastro de turnos sin respuesta (`_anotar_turno_fallido`), el ajuste del check-in y el check-in tardío— pasan por `SessionRepository.fusionar_meta(session_id, aplicar)`: relee la fila con `SELECT … FOR UPDATE` y `populate_existing`, le da a `aplicar` una copia del `meta` vigente y la fila recién leída, y escribe lo que devuelve. Hasta esa fecha cada uno copiaba el `meta` del objeto que cargó al empezar y lo escribía entero: un turno que fallaba después de que el estudiante ajustara el check-in —el turno carga la sesión y espera minutos al modelo— borraba el rastro del ajuste que la tesis necesita, y al revés. En el ajuste, `anterior` y `checkin_original` salen de la fila leída bajo el bloqueo. `fusionar_meta` no confirma (D-12): el servicio confirma justo después, así que el bloqueo dura lo mínimo, y el turno fallido se anota cuando el stream ya terminó, así que nunca se mantiene durante una llamada al modelo. Sin `populate_existing`, con `expire_on_commit=False`, SQLAlchemy devolvería el objeto ya cargado, viejo, aunque la base hubiera cambiado. Tests: `tests/test_escrituras_de_la_sesion.py` (con el repositorio real sobre una base falsa con mapa de identidad por petición) y `tests/postgres/test_sesion_atomica_en_postgres.py` (la carrera de dos conexiones, contra PostgreSQL).

#### `rename_session(session_id, user_id, titulo)`
Cambia `topic_hint`. **Se permite sobre una conversación terminada**, al revés que `update_checkin`, y la asimetría es deliberada: el nombre es una etiqueta para encontrar la conversación en la lista, no una medida del estudio. Recorta espacios y rechaza `TITLE_EMPTY` si no queda nada — el `min_length=1` del esquema cuenta caracteres antes de recortar, así que tres espacios lo pasarían. El titulado automático no compite: `_maybe_title_session` escribe con `SessionRepository.titular_si_no_tiene_nombre`, un `UPDATE … WHERE id = :id AND topic_hint IS NULL`, así que no pisa un nombre puesto a mano aunque llegue mientras se genera la primera respuesta; si la sentencia no toca ninguna fila, el cierre del stream no anuncia título. Hasta el 2026-09-26 miraba `topic_hint` en el objeto cargado al empezar el turno y escribía sin condición (ARQ2-02). El renombrado manual sigue escribiendo sin condición. Cubierto por `tests/test_renombrar_conversacion.py` y `tests/test_escrituras_de_la_sesion.py`.

#### `send_message(session_id, user_id, content, voice_mode=False, contexto=None, reintento=False) -> AsyncGenerator[str, None]`
Pipeline principal. Yields strings JSON parciales que el router envuelve en SSE con latido (`session_router._con_latido`, compartido con el saludo desde el 2026-10-17). Si el cliente se va, el router cancela el generador esperando al modelo: no se guarda la respuesta ni se anota el turno.

1. **Validación**: get_session, rechaza `SESSION_ENDED`.
1. bis. **Sin historial, la firma va lo primero** (2026-11-01): el primer evento es `{"firma_usuario": "…"}`, justo después del filtro previo y antes de su aviso. `done` y `error` también la traen, pero tras un corte no llega ninguno, y el reintento contaba como un mensaje nuevo: el filtro previo escribía un segundo evento y la bandeja clínica recibía dos filas por un turno. Va detrás del filtro porque un reintento firmado ya no pasa por él: delante, un corte en ese instante dejaría un turno de riesgo sin ninguna fila.
1. ter. **Reintento** (2026-10-18, P01; revisado el 2026-11-01): con `reintento`, si el último turno conocido es este mismo mensaje sin respuesta —el último mensaje guardado (con historial, por `content_sha256`) o el último turno firmado del `contexto` (sin él)—, no se guarda otra vez (paso 3) ni se repite en el contexto (paso 4), y el filtro previo se sustituye por `leer_riesgo`, que lee lo mismo y no registra: si casó algo, el primer intento ya dejó el evento del turno, y los filtros de la respuesta no apuntan otro. Pero **sí vuelve a emitir `{"risk_detected": true, "severity": N}`** si el mensaje alcanza el umbral: el primer aviso pudo no llegar, y el PO prefiere que el panel se abra otra vez a que no se abra nunca. Y las claves de esa lectura dicen, como en un turno normal, que el mensaje no era una pregunta informativa. Si con historial los dos últimos son el mensaje y su respuesta, `_entregar_respuesta_guardada` la entrega sin llamar al modelo y pide el panel como lo pidió su cierre, que lo anotó en `meta.panel_sos`: las líneas que un corte se llevó ya no están en el texto guardado. Las filas de antes de esa anotación se leen con los filtros, sin registrar. Salvo que esa respuesta sea la última que el cliente ya tenía (`ultima_respuesta_conocida`): entonces es de un mensaje anterior con el mismo texto («sí») y este no llegó, así que es un mensaje nuevo. Un reintento que no es del último turno es un mensaje nuevo. Tests: `tests/test_reintento_del_turno.py`.
2. **Pre-filter guardrails**: si `self.guardrails`, llama `pre_filter(content, session_id, user_id)`. Si detecta riesgo, yieldea inmediatamente `{"risk_detected": true, "severity": N}` (el frontend puede abrir el panel SOS antes de esperar al LLM).
3. **Persistencia user message** (solo si `prefs.save_history`): hash SHA-256 + safety_flags + commit.
4. **Build context window**: si `save_history` → últimos `CONTEXT_WINDOW_SIZE=20` mensajes de la base; si no → los turnos firmados que trae el cliente en `contexto` (`_contexto_firmado`, abajo) más el turno actual. Hasta el 2026-09-26, sin historial iba solo el turno actual: Mabel respondía cada mensaje como si fuera el primero.
   - **Si la ficha declara ventana, el contexto cabe en ella** (2026-09-26, grupo 9 de `seguridad-del-estudiante`). Si `self.motor.presupuesto_de_entrada` no es nulo, `recortar_a_la_ventana` quita los turnos más viejos hasta que el prompt de sistema, los mensajes y el corchete del paso 5 caben en él: con Mabel-Gemma4 v1, 8192 − 1000 − 256 fichas estimadas (§4.3.bis). El mensaje del estudiante no sale nunca: son 2000 caracteres como mucho, que siempre caben. Hasta el 2026-10-17 lo decidía el prefijo `mabel-gemma4` del modelo; ahora, la ficha.
   - Sin ese recorte, una degeneración guardada llenaba la ranura y el resto de la conversación se quedaba sin respuesta. En el A/B contra Modal, el turno siguiente pidió 8222 fichas y `llama-server` lo rechazó con un 400.
5. **System prompt branching** (clave): lo decide la ficha del motor (`self.motor`), que sale del `provider_name` inyectado por el factory. La función estática que lo decidía antes, `is_mabel_gemma4()`, rompía el switch admin en caliente y se retiró el 2026-09-26; `build_system_prompt`, que elegía el prompt por el nombre, el 2026-10-17. Desde el 2026-09-19 cada motor tiene su system prompt, y desde el 2026-10-17 lo declara su ficha (`prompt`, §4.2.bis): el fijo del fine-tune para Mabel-Gemma4 v1 y `MABEL_GENERICO_SYSTEM_PROMPT` para Gemini. `prompt_fijo` decide además **por dónde viaja el contexto**:
   - Con prompt fijo (Mabel-Gemma4 v1): el prompt del fine-tuning **no se toca**. El contexto —check-in y líneas de crisis— se inyecta como **prefijo del primer user turn de la ventana** via `_inject_context_into_first_user_turn` (durabilidad: aunque la ventana deslice, cada llamada re-aplica el prefijo sobre el `oldest-user-in-window`). Un **solo** corchete con una sección rotulada por bloque: el check-in es «lo que el estudiante reportó» y las líneas son configuración operativa, y mezclarlos bajo una etiqueta le pondría al estudiante en la boca unos teléfonos que no escribió. Lo que se persiste en `messages.content` es el texto original, sin prefijo.
   - Sin prompt fijo (Gemini, o un motor genérico): al system prompt se le anexan las líneas vigentes (`_crisis_lines_system_suffix`), igual que ya se hacía con el suffix de modo voz y bajo la misma condición.
   - **Qué líneas** (`_lineas_de_crisis`): las de `system_config.sos_hotline_numbers` que pasan `_lineas_usables` —con nombre, recortadas (con la misma definición de espacio que el panel SOS: la de Python más U+FEFF, validación de ⑦, C6) y marcables por `_LINEA_MARCABLE_RE`, 3 dígitos o de 7 a 12, solo 0-9 (`re.ASCII`)— o, si no queda ninguna, `_LINEAS_DE_CRISIS_POR_DEFECTO`: **106, 123 y 155** desde el 2026-09-26. El panel SOS lee con la misma regla (`lineasUsables`) y cae al mismo respaldo, en el mismo orden y con el mismo nombre; `tests/test_lineas_de_crisis_en_el_prompt.py` lo comprueba con una tabla de casos común y leyendo `lineasDeRespaldo.ts`. La 155 entró porque la nombra el prompt fijo del fine-tune: con la configuración vacía, Mabel podía derivar a una línea que el panel no tenía (`docs/ADMIN_PANEL.md` §9.2.bis).
6. **Voice mode adjustments**: si `voice_mode` y la ficha no tiene prompt fijo, anexa `_voice_mode_system_suffix()` con reglas de prosodia TTS (sin markdown, sin emojis, interjecciones suaves, etc.). Siempre limpia markdown del historial assistant via `_strip_assistant_markdown()` para evitar que el modelo mirroree formato del pasado.
7. **Suelta la conexión y stream LLM**: un `commit()` inmediatamente antes de `generate_stream`, **con y sin historial** (R2-5, 2026-09-26), para que ninguna transacción siga abierta mientras el modelo genera; ver «Transacciones y conexiones» en §7 (`database.py`). Después, `await for token in self.llm.generate_stream(messages, system_prompt, usage_sink={}, corte={}, lineas=_lineas_reconocidas(lineas_crisis))`, que yieldea cada token como `{"token": "..."}`. Lo que llega ya pasó por `ProveedorVigilado` (§4.6): llega con un retraso de `VENTANA_DE_RETENCION` caracteres, y es exactamente lo que se muestra, se guarda y analiza el post-filtro.
   - **Si la envoltura corta**, rellena `corte` con el motivo.
     - `degeneracion`: lo emitido se conserva y el cierre trae el `aviso` de siempre («Mabel se quedó repitiéndose…»). Si no llegó a soltarse nada (trozos grandes, como los de Gemini), no hay respuesta que conservar: el turno se anota en `sessions.meta.turnos_sin_respuesta` con `"error": "degeneracion"`, para que no sea invisible (validación de ④, C3), y se cierra como el fallo del proveedor sin texto, con `{"error": ERROR_DE_DEGENERACION_SIN_TEXTO}` y sin `done`. Sin historial, ese `error` trae `firma_usuario`, como el del proveedor: hasta el 2026-09-26 no la traía, y el mensaje del estudiante no volvía como contexto en el siguiente (hallazgo de la validación de ⑦). Un `done` sin ningún token dejaba en el chat una burbuja vacía de Mabel con un aviso sobre algo que el estudiante no vio (segunda validación, C5). Un atasco con texto ya mostrado no se anota como turno sin respuesta: sí la tuvo (P3).
     - `identidad`: la respuesta termina con la frase fija de Mabel y no hay aviso, porque no es un fallo técnico.
     - `numero` (2026-10-18, decisión 55 del PO): la respuesta daba un teléfono o una línea que no está entre las del turno. Como la identidad: termina con `FRASE_DE_NUMEROS`, se guarda lo mostrado con `meta.corte = "numero"` y no hay aviso. Las líneas que recibe la envoltura son las mismas que reconoce la segunda capa (`_lineas_reconocidas`, paso 9.bis).
     - `largo` (2026-09-26): la respuesta del fine-tune llegó a su tope de fichas (`finish_reason = length`, §4.3). Lo emitido se conserva y se guarda con `meta.corte = "largo"`, y el cierre trae `AVISO_DE_LARGO` («La respuesta de Mabel se alargó más de la cuenta y se cortó ahí…»). Una respuesta que llega al tope sin que salte ningún freno es texto que se alargó, no ruido: tirarla le quitaría al estudiante lo que ya leyó. Si no se emitió nada, se cierra como la degeneración sin texto: `turnos_sin_respuesta` con `"error": "largo"`, y `{"error": ERROR_DE_LARGO_SIN_TEXTO}` sin `done` (sin historial, con `firma_usuario`).
   - En todos los casos se registra un aviso en el log con el motivo, los caracteres soltados y la sesión, y `meta.corte` lleva el motivo cuando hay mensaje que guardar. Sin historial, el log es el único rastro.
   - El freno de bucles vivía aquí, en línea, hasta el 2026-09-26.
8. **Error mapping**: catch `ValueError` y mapea a mensajes accionables por código (`cold start`, `429`, `401`, `timeout`, `model not found`, `connect/network`). Loguea con `logging.exception`. El `cold start` llega cuando el adaptador agota su plazo de 225 s (§4.3) y se avisa con `ERROR_DE_ARRANQUE_EN_FRIO`: «Mabel tardó más de lo normal en despertar y no llegó a responderte. Vuelve a enviar tu mensaje en un momento.» Va sin cifras porque se lee en la región viva. Hasta el 2026-09-26 prometía «60-90s», que la medición desmiente. Se mira **primero**: el error del plazo nombra el último que vio el adaptador, que puede decir «429», «Gateway Timeout» o «timed out», y manda el plazo. Un `timeout` fuera del arranque (una petición que vence su propio `LLM_TIMEOUT_MS`) avisa con `ERROR_DE_TIEMPO_AGOTADO`, que desde el 2026-09-26 lleva sus tildes. Después **ramifica según si llegó algo** (2026-09-17):
   - `full_response` vacío → yieldea `{"error": "..."}` y `return`, como siempre. El evento lo arma `_cierre_sin_respuesta`, el mismo para los tres turnos sin texto (el fallo del proveedor, la degeneración y el tope): sin historial añade `firma_usuario`, la del mensaje del estudiante, para que vuelva como contexto en el siguiente.
   - **«Sin texto» es que no queda nada que leer** (`_sin_texto`, 2026-10-13): al quitar los espacios, los caracteres de anchura cero y las marcas de formato («**», `""`). La definición está en `vigilancia.hay_algo_que_leer`; un signo de puntuación suelto sí cuenta como texto. Es la misma en los tres caminos que cierran un turno sin respuesta y en el saludo. Antes se miraba `not full_response`, y un salto de línea suelto contaba como texto: el fallo viajaba como `aviso` de un `done` y se guardaba una respuesta en blanco.
   - **El modelo termina bien y no dice nada** (ARQ3-03, 2026-10-13): sin error y sin corte, con la respuesta sin texto. Era el único de los tres caminos que no se trataba: el turno se cerraba con `done`, el estudiante veía una burbuja vacía de Mabel y no quedaba rastro. Ahora se cierra como los otros dos, con `_cierre_sin_respuesta` y `ERROR_DE_RESPUESTA_VACIA` (el mismo texto que el tope sin texto), y se anota en `turnos_sin_respuesta` con `"error": "vacia"`. Un saludo sin texto se descarta. Pruebas: `tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta`.
   - Ya había texto → **no** emite `error`: guarda el mensaje en `aviso` y **sigue el camino normal** (post-filtro, persistencia, titulado, `done`). Antes hacía `return` aquí, así que nada de eso ocurría; y como el cliente borra `streamingText` al ver un `error`, el estudiante veía la respuesta entera, la veía desaparecer y se quedaba sin contestación (medido en producción con un 429 tras la respuesta completa). Tests: `tests/test_cierre_del_turno.py`.
   - **Todo turno sin respuesta recuerda el botón SOS** (B4, 2026-10-17, cambio `deteccion-en-dos-capas`): `_cierre_sin_respuesta` pasa el aviso por `con_recordatorio_del_sos`, que le añade `RECORDATORIO_DEL_SOS` («Si necesitas ayuda ahora mismo, pulsa el botón SOS.», el mismo texto del aviso del límite de mensajes, §7 `limites.py`). Son cuatro caminos y diez textos: el fallo del proveedor sin texto (arranque en frío, límite, tope de gasto, configuración, tiempo agotado, modelo que no existe, conexión y genérico), la degeneración y el tope sin texto, y la respuesta vacía. El aviso de un fallo del proveedor **después** de escribir también lo lleva; los de un corte con texto (`AVISO_DE_LARGO`, la degeneración), no: Mabel sí respondió. El del tope de gasto dejó su propia frase del SOS, para no repetirla. Tests: `tests/test_recordatorio_del_sos.py`.
9. **Post-filter guardrails** sobre `full_response` y, si la envoltura cortó, sobre `texto_cortado` (lo que se llevó el corte, que no se muestra ni se guarda: §4.6, tercera revisión de lo integrado), con `record_event=not pre_risk["event_recorded"]`: si el pre-filtro ya abrió un evento para este turno, el post analiza pero **no** crea un segundo. Ver §2.8.
9.bis. **Segunda capa** (2026-10-17, cambio `deteccion-en-dos-capas`, decisión 21 del PO): `GuardrailsService.filtro_de_derivacion` sobre `full_response` y el mensaje del estudiante, con las líneas del turno más las del respaldo nacional (`_lineas_reconocidas`: las que nombra por su cuenta el prompt fijo). Si la respuesta nombra una línea de crisis (decisión 52: solo la línea, no las preguntas de su protocolo) y el mensaje no era una pregunta informativa, el turno cuenta como evento (`filter="derivacion"`) y el cierre abre el panel SOS, aunque ninguna clave haya casado. Le pasa también `lineas_cortadas`, las de la lista que se llevó un corte de la envoltura (§4.6, hallazgo 4 de la segunda revisión): cuentan como nombradas, también las del tramo que el envío sigue leyendo tras el corte (hasta 500 caracteres), venga como venga troceada la respuesta (tercera revisión). Le pasa `claves_en_el_mensaje`: si el prefiltro encontró alguna clave en el mensaje, aunque no llegara al umbral, no es una pregunta informativa. Solo escribe la fila si el turno no tiene ya la suya (pre o post). Igual con historial y sin él. Ver §2.8 y §2.8.bis.
10. **Persistencia assistant** (si `save_history` y respuesta no vacía): incluye `latency_ms` (la de lo visible: hasta el último trozo que se soltó, sin la lectura tras un corte, §4.6), `llm_latency_ms` (igual al total para chat texto-only — Fase 8.1 D-03), `tokens_prompt/completion` desde `usage_sink`, safety_flags y `meta={"model": self.llm.model_name, "provider": self.provider_name}`, más `corte` si hubo corte. El modelo es el del adaptador que respondió (T-1, 2026-09-26). Antes se grababa `settings.LLM_MODEL`, que con Gemini activo atribuía al fine-tune respuestas que no había dado. Claves de `meta`: `docs/DB_SCHEMA.md`, tabla `messages`.
11. Yield `done` payload con `message_id`, `latency_ms`, `risk_detected` si lo pone el posfiltro o la segunda capa, `topic_hint` si se tituló, **`aviso`** si el proveedor falló después de haber emitido tokens, y, **sin historial**, `firma_usuario` y `firma_respuesta`: las firmas de los dos turnos, con las que el cliente los devolverá como contexto (contrato de API: `docs/API_REFERENCE.md`).

#### `_contexto_firmado(session_id, contexto) -> list[dict]` (2026-09-26)

La memoria de una conversación sin historial (2.bis del diseño de `flujo-del-estudiante`, flujo aprobado por el PO). El servidor no guarda nada, así que los turnos anteriores los trae el cliente desde su hilo en memoria; cada uno con la firma HMAC que este servidor emitió al producirlo (`app/core/firma_de_turnos.py`, §7). Se queda solo con los que verifican —un turno retocado, sin firma, de otra conversación o con el rol cambiado se descarta **en silencio**, y el log cuenta cuántos, sin su contenido— y, de esos, con los más recientes hasta `CONTEXT_WINDOW_SIZE - 1`, dejando sitio al mensaje nuevo, como con historial. Sin la firma, el cliente podría ponerle a Mabel en la boca lo que quisiera y el modelo lo tomaría por dicho. El esquema (`SendMessageRequest.contexto`) limita a 50 turnos de hasta 8000 caracteres, con 422 si se pasa. Nada del contexto se persiste: `test_no_se_guarda_ningun_mensaje`. Tests: `tests/test_memoria_sin_historial.py` (turnos anteriores, firma alterada/ausente/de otra sesión, topes, lo que se guarda).

#### `es_de_riesgo(content) -> bool` (2026-09-23)

Si el mensaje trae señales de riesgo, sin registrar nada (delega en `GuardrailsService.hay_riesgo`; con `guardrails=None`, `False`). El router lo consulta antes del límite de R-4: un mensaje de riesgo pasa siempre y no cuenta.

#### El saludo, en dos fases: `preparar_saludo` y `generar_saludo` (2026-10-17)

Genera el primer mensaje de Mabel al abrir una sesión con check-in completado. Desde el cambio `saludo-con-latido` (decisión 8 del PO) la ruta lo sirve en un stream con latido, como los mensajes, y por eso el servicio lo parte en dos:

- **`preparar_saludo(session_id, user_id, voice_mode=False, antes_del_modelo=None) -> SaludoPreparado | None`**: todo lo de antes del modelo. Lee la sesión, sus mensajes, las preferencias y las líneas de crisis; devuelve `None` si no hay saludo que dar; arma el prompt y los mensajes; llama a `antes_del_modelo` y hace el `commit()` que suelta la conexión. La ruta la llama **antes de abrir el stream**, como `validate_send` en los mensajes: el `ValueError` de una sesión ajena o inexistente (403, 404) y el 429 de R-4 salen todavía con su código.
- **`generar_saludo(preparado, cliente_se_fue=None) -> dict | None`**: el modelo, los cortes y, después, guardar (con historial) o anotar (sin él). Corre **dentro** del stream. No lee la base antes del modelo: lo que necesita viene en `SaludoPreparado` (un dataclass inmutable con la sesión, `save_history`, el prompt del sistema y los mensajes). Si el cliente se va, la cancelación llega aquí esperando al modelo, y no se guarda ni se anota nada. Devuelve `None` solo cuando no hay saludo que dar: otra petición ya lo guardó (la carrera de `uq_messages_session_greeting`).
- **Si el proveedor falla, lanza `SaludoFallido`** (tercera revisión de código, 2026-10-18). Los adaptadores envuelven todo fallo del proveedor en un `ValueError`, y `MotorSinConfigurar` también lo es. Hasta ese día `generar_saludo` lo atrapaba y devolvía `None`, el mismo valor que «no hay saludo que dar», y el stream emitía `{"greeting": null}`, que el cliente lee como «ya se dio»: un saludo que fallaba porque el motor activo no estaba configurado, o porque el proveedor se cayó, terminaba la espera sin saludo, sin aviso y sin rastro, y en el modo voz el micrófono lo esperaba. Ahora:
  - queda en el log, con su motivo y la sesión («Saludo sin generar: el proveedor falló…»);
  - no se guarda ni se marca (`saludo_generado_at`), y lo que alcanzara a escribir se descarta entero;
  - la ruta lo emite como el único evento del stream, `{"error": …}` (`FalloDelSaludo`, `schemas/chat.py`), y el siguiente intento lo genera.
  `SaludoFallido.aviso` es el texto que debe leer el estudiante, o `None` para el aviso de siempre de su pantalla (`_aviso_del_saludo_fallido`): con un fallo pasajero vale «escríbele un mensaje», porque el mensaje vuelve a llamar al modelo; con el motor sin configurar fallaría igual, y el aviso es el del chat para ese fallo, `ERROR_DE_CONFIGURACION` con el recordatorio del SOS. `SaludoFallido` no hereda de `ValueError` a propósito: la red de `_con_latido` atrapa los `ValueError` y los traduce al texto de los mensajes («No pude enviar tu mensaje…»). Por lo mismo, la ruta cierra con `{"error": null}` cualquier otro `ValueError` del saludo. **`MotorSinConfigurar` sigue heredando de `ValueError`** (valorado en la misma revisión): es un fallo del proveedor más, todo `except` que atrapa los fallos del proveedor lo atrapa también, y el chat y el saludo lo distinguen con `isinstance`. Sacarlo de esa familia obligaría a nombrarlo en cada `except` que rodea una llamada al modelo, y el que se olvidara reventaría el stream. Pruebas: `tests/test_saludo_que_falla.py` (servicio y HTTP, con la aplicación que no se traga las excepciones).
- **Si lo que escribe el modelo no es un saludo, también** (cuarta revisión, 2026-10-18): un saludo que degenera, que llega a su tope de fichas (`largo`) o que no deja nada que leer (`_sin_texto`) devolvía `None`, y el stream emitía `{"greeting": null}`: sin saludo y sin aviso, y con la respuesta vacía tampoco quedaba log. Ahora lanzan `SaludoFallido(None)`: un aviso en el log con el motivo y sin texto («Saludo sin generar: degeneracion | largo | vacia (sesión …)»), nada guardado ni marcado, y el cliente da el aviso de siempre. Una recarga legítima sigue dando `{"greeting": null}`, sin llamar al modelo (`tests/test_saludo_que_falla.py::TestElSaludoQueNoLlega`).
- **`generate_greeting(session_id, user_id, voice_mode=False, antes_del_modelo=None, cliente_se_fue=None) -> dict | None`**: la composición de los dos, con la firma de siempre; como `generar_saludo`, lanza `SaludoFallido` si el saludo no llega. La usan el banco de prompts (`scripts/banco_de_prompts.py`) y las pruebas del servicio.

`antes_del_modelo` (2026-09-23): se llama al final de la preparación, y solo si se va a llamar al modelo. El router pasa ahí el límite de R-4, para que un saludo que ya existe o de una sesión ajena no gaste cupo. Justo después, un `commit()` suelta la conexión antes de esperar al modelo (R2-5, 2026-09-26): el saludo leía la sesión, sus mensajes, las preferencias y las líneas de crisis y esperaba con la transacción abierta. Va después del límite para que un 429 no confirme nada.

**Contrato** (ARQ2-01, 2026-09-26): `generar_saludo` devuelve `{id, role, content, created_at}` con `id` como `UUID` —o `None` sin historial— y `created_at` como `datetime`, y el router lo serializa con `GreetingResponse` (`schemas/chat.py`) en el único evento del stream. El servicio no formatea la fecha: con historial la convertía con `str()` y sin él con `isoformat()`, dos formatos para el mismo campo. Sin historial añade `firma`, la del saludo como turno de Mabel, para que el cliente lo devuelva como contexto. Test: `tests/test_contrato_del_saludo.py`, por HTTP y en el esquema OpenAPI.

**Sin historial, un saludo por conversación** (2026-09-26, decisión del PO): si `sessions.meta` ya tiene `saludo_generado_at`, la preparación devuelve `None` sin pasar por `antes_del_modelo` —una recarga no gasta cupo ni hace esperar otro arranque en frío—. La marca la escribe `_anotar_saludo` **después** de generar, con `fusionar_meta` y su propio `commit()`, nunca entre el `commit()` que suelta la conexión y el modelo (lo guarda `test_conexion_libre_durante_el_modelo.py`, caso del saludo sin historial), y solo si el modelo respondió: si falla, no hay marca y el siguiente intento lo genera (`test_la_marca_se_escribe_despues_del_modelo` y `test_si_el_modelo_falla_…`, validación P3). Solo guarda la hora, nunca el contenido. Y **no se escribe si el cliente ya se fue**: `cliente_se_fue` es `request.is_disconnected` del router. Desde el cambio `saludo-con-latido`, un cliente que se va cancela la generación (ver el latido, abajo), así que esta pregunta es la red para cuando el servidor no se entera a tiempo. Un saludo que no llegó a quien lo pidió no cuenta como dado. Para que la app vea la desconexión, ningún middleware puede ser un `BaseHTTPMiddleware` (§8: la redirección canónica es ASGI pura desde la validación del 2026-09-26; con `@app.middleware("http")`, `is_disconnected()` devolvía siempre `False`). Un fallo al anotar se registra y no tumba el saludo ya generado. Tests: `tests/test_saludo_sin_historial.py` (servicio) y `tests/test_saludo_con_la_pila_real.py` (`app.main.app` con un cliente que se va, por ASGI y con uvicorn).

**El latido, y el cliente que se va** (2026-10-17, `saludo-con-latido`; ARQ3-04 y PER3-02). La ruta envuelve la generación en `session_router._con_latido`, la misma función que los mensajes: un comentario `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s) mientras el modelo no responde, y al final un solo evento con el `GreetingResponse` o, si el saludo no llegó, con el `FalloDelSaludo` (arriba). Hasta ese día el saludo era un JSON sin latido, y Cloudflare cortaba a los 125 s todo saludo en frío (139-201 s). Si el cliente cierra la conexión, la generación se cancela: con uvicorn, que anuncia ASGI 2.3, Starlette lo avisa enseguida y el `finally` de `_con_latido` cancela la espera; con un servidor que no avise, cada latido pregunta `cliente_se_fue()`. La cancelación cierra la conexión del adaptador con el servidor del modelo (httpcore la cierra al cancelarse la lectura). Hasta ese día el saludo de un cliente que se iba se generaba entero. Tests: `tests/test_saludo_con_latido.py` (el stream, el latido, los errores antes del stream, el cliente que se va con ASGI 2.3 y 2.4, y la conexión con un servidor del modelo falso) y `tests/test_saludo_con_la_pila_real.py` (con uvicorn, `httptools` y `h11`).

**Guardas de salida (2026-09-26)**: el saludo pasa por `ProveedorVigilado` como el envío (ARQ2-03a: antes no tenía freno de bucles, y lleva las líneas de crisis).
- Si el freno corta por degeneración, o el saludo del fine-tune llega a su tope de fichas (`largo`, 2026-09-26), el saludo **se descarta entero**, sin guardar nada, y lanza `SaludoFallido` (arriba): el cliente termina la espera con su aviso, y el siguiente intento lo genera. Hasta la cuarta revisión devolvía `None`, el mismo camino que un saludo duplicado, y el cliente lo daba por dado.
- Si salta la identidad, se comporta como el envío: termina con la frase fija y guarda `meta.corte = "identidad"`.
- Un número inventado también se corta como en el envío (`meta.corte = "numero"`, decisión 55): `SaludoPreparado` lleva las líneas del turno.
- Todo corte del saludo queda en el log («Saludo cortado por …»), que sin historial es el único rastro.
- `meta` graba `model` (el del adaptador), `provider` y `greeting: true`. `greeting` es la marca del saludo: la usa el índice único de abajo y, desde el 2026-10-17, la excluyen todas las cifras de latencia (`no_es_un_saludo`, en `app/models/message.py` desde el 2026-10-18, §3.3).

El titulado (`_maybe_title_session`) también pasa por la envoltura, con las líneas del turno (sin ellas, el respaldo nacional), y **cualquier corte descarta el título**, también el de un número inventado. Se descarta a propósito y no se deja en manos de `looks_like_title`, que se queda con la primera línea aunque debajo venga la filtración. Con el fine-tune pide como mucho `TOPE_DEL_TITULO`, 64 fichas (el prompt pide un título de 2 a 5 palabras), y un título que llega a ese tope también se descarta.

**Race protection** (clave): el frontend (React StrictMode) puede disparar el endpoint dos veces. El `if existing: return None` al inicio NO es atómico. La protección real es el partial UNIQUE INDEX `uq_messages_session_greeting` (`role='assistant' AND meta->>'greeting' = 'true'`) — el segundo INSERT raise `IntegrityError`, se rollbackea y se devuelve `None`.

**Token attribution para el race-loser**: aunque el INSERT perdió, el LLM ya cobró por `usage_sink`. Para no sub-reportar costo, se hace UPDATE atómico al ganador con `func.coalesce(Message.tokens_prompt, 0) + :delta` (SQL-side increment — Python read-modify-write perdería deltas con 3+ requests concurrentes).

**Instrucción de greeting**: construye bullets a partir del check-in con `_ENERGY_LABEL`, `_STRESS_LABEL`, `_LONELINESS_LABEL`, `_SLEEP_QUALITY_LABEL`. Rechazo explícito de bools en `isinstance(mood, (int, float))` para no producir "Ánimo: True/10". Soporta `focus` como string (legacy) o list (multi-select post-2026-05-23). El instruction explicita el plan: saluda → resume con empatía → recoge nota libre/foco adicional → pregunta abierta.

#### `list_messages(session_id, user_id)`
Validación de propiedad + delegate a `message_repo.list_by_session`.

**Repos**: `SessionRepository`, `MessageRepository`, `PreferenceRepository`. Inyecta `LLMProvider` y `GuardrailsService` opcional.

**Audit actions emitidas**: ninguna directamente (los routers emiten `session_rated`, `session_hidden`, `session_deleted_hard` para acciones sobre sesiones; el chat per se no audita).

**Side effects**: streaming LLM (network), guardrails (BD: `safety_events`).

**Notas no-evidentes**:
- `_voice_mode_system_suffix` es ~58 líneas de texto literal con reglas de prosodia muy específicas (números en letras, pausas con comas, interjecciones).
- `_strip_assistant_markdown` aplica 9 regex (bold/italic/code/headers/bullets/links).
- `_inject_checkin_into_first_user_turn` muta solo el primer user turn de la ventana (no de la sesión).

---

### 2.6 `consent_eligibility` — módulo (160 líneas)

**Propósito**: filtro **única fuente de verdad** de qué `user_ids` son research-eligible (consentimiento activo con `scope='uso_mejora_anon'`).

**Constante**: `RESEARCH_SCOPE = "uso_mejora_anon"`.

**Función pública única**:
- `async get_research_eligible_user_ids(db) -> list[uuid.UUID]` — Window function `row_number() OVER (PARTITION BY user_id ORDER BY accepted_at DESC, id DESC)` para tomar el "último consentimiento no revocado" por usuario, con la regla de «el último consentimiento» (`LATEST_CONSENT_ORDER`, §2.7: hasta el 2026-10-18 no desempataba). JOIN defensivo `User.role == 'student'` — **lista de inclusión desde D-29**. Era `User.role != 'admin'`, correcto solo mientras `admin` fuera el único rol no estudiante: una cuenta de estudiante promovida a `clinical_reviewer` conserva sus consentimientos, deja de ser `"admin"` y habría entrado en las agregaciones de la tesis como si fuera participante. Afirmar lo que de verdad se exige (que el participante **sea** estudiante) no se puede quedar obsoleto igual — todo rol futuro queda excluido por defecto y admitirlo pasa a ser una edición deliberada.

**Behavior across consent-version transitions** (intencional): NO exige que el último consent apunte a la versión activa actual. Si un usuario aceptó v1.0 con `uso_mejora_anon` y el admin publica v2.0, sigue siendo eligible hasta que re-acepte (o revoque). Razón operativa: publicar v2.0 no debe "blanquear" el dashboard de métricas.

**Surfaces filtradas** (documentado en docstring): `AdminMetricsService.metrics_usage/wellbeing/technical`, `export_csv` (Uso y Técnica), `dashboard_kpis` (parte agregada) y `scripts/checkins_de_la_tesis.py`. (La pestaña «Estudio» y `EmpathyRatingRepository.stats` salieron el 2026-10-18.) Desde el 2026-10-13 la pestaña Seguridad y su CSV cuentan todos los eventos (`eventos-sueltos`), y desde el 2026-10-17 Bienestar es solo la Satisfacción: ninguna salida del panel lee el check-in (`alcances-del-admin`).
**Surfaces NO filtradas**: `audit_logs`, `safety_events` (D-14), `message_reports` admin queue, KPIs operacionales del dashboard.

---

### 2.7 `consent_service.ConsentService` (223 líneas)

**Propósito**: aceptar/revocar/reducir-scope/re-aceptar consentimientos atómicamente con su audit.

**Constructor**: `ConsentService(consent_repo, version_repo, db: AsyncSession)`. `db` es **requerido** (no Optional) desde 2026-05-23 — la versión anterior aceptaba None y silently skippeaba el audit log.

**Métodos**:
- `async get_active_version() -> ConsentVersionResponse | None`
- `async accept_consent(user_id, consent_version_id, scope, ip)` — Valida `version.status=='active'`, rechaza duplicado. INSERT + audit `consent_granted` + commit único.
- `async patch_consent(user_id, action, scope, ip)` — Dispatcher para `action ∈ {"re-accept", "reduce-scope", "revoke"}`. Cada branch tiene sus precondiciones (`ALREADY_ACTIVE`, `CONSENT_REVOKED`, `ALREADY_SOLO_USO`, `ALREADY_REVOKED`, `SCOPE_REQUIRED`).
- `async get_consent_status(user_id) -> ConsentStatusResponse` — Devuelve uno de `{ok, no_consent, revoked, new_version_required}`, a partir del último consentimiento de la persona (`ConsentRepository.get_latest_by_user`, con la regla de abajo). Es lo que decide `require_consent`, el acceso del estudiante. Comentario importante: NO discrimina por `role` aquí — el caller (`middleware.auth.require_consent`) ya hace short-circuit para el personal (`admin` y `clinical_reviewer`) antes de invocarlo.

**«El último consentimiento»: una sola regla, con desempate** (tercera revisión de código, 2026-10-18). El de `accepted_at` más reciente y, si dos empatan, el de `id` mayor: `LATEST_CONSENT_ORDER`, en `repositories/consent_repository.py`, el único sitio que ordena los consentimientos. El desempate por `id` es arbitrario (un UUID no dice cuál es más nuevo) y solo da igual porque un empate solo es posible con filas escritas a mano en una misma transacción; aceptado (cuarta revisión). La usan sus cinco lecturas, cada una con su filtro:

| Lectura | Dónde | Qué decide | Filtro |
|---|---|---|---|
| El acceso del estudiante | `ConsentRepository.get_latest_by_user` → `get_consent_status` → `require_consent` | Si entra (403 con `consent_status` si no) | Todos, también los revocados |
| El listado y la ficha del panel | `AdminUsersService._get_latest_consents` (`DISTINCT ON`) | El estado que ve el administrador | Todos |
| La elegibilidad para la investigación | `consent_eligibility.get_research_eligible_user_ids` (`ROW_NUMBER`) | Quién entra en las cifras de la tesis | Solo los no revocados |
| La exportación de sus datos | `AccountService.export_data` | Qué consentimiento se le entrega | Todos |
| El borrado del historial | `HistoryService._get_active_scope` | Si apagar el historial borra u oculta | Solo los no revocados |

Por qué el desempate: dos aceptaciones escritas en la misma transacción comparten `accepted_at` (`CURRENT_TIMESTAMP` es la hora de inicio de la transacción), y sin un orden total cada consulta podía quedarse con una fila distinta. El cambio `rendimiento` (⑮) desempató el panel y dejó a las otras cuatro ordenando solo por `accepted_at`: con un empate, el panel decía «ok» y la puerta podía cerrar el paso, o la tesis contar a quien el panel daba por fuera. Sin empate no cambia nada: manda la fecha. Pruebas: `tests/test_ultimo_consentimiento.py` (cada lectura emite la regla; nadie más ordena los consentimientos por su cuenta, por el árbol de sintaxis de `app/` y `scripts/`; y la puerta y el borrado del historial con el doble de `tests/support.py`, que desde ese día sirve `consents` y `consent_versions` con su `ORDER BY`, con dos empatados en los dos órdenes de inserción y sin empate), `tests/test_research_eligibility.py` (la elegibilidad con un empate, en SQLite) y `tests/postgres/test_consentimiento_empatado_en_postgres.py` (las cinco lecturas contra PostgreSQL, con las dos formas del empate y sin él).

**Audit actions emitidas**: `consent_granted`, `consent_revoked`.

**Notas no-evidentes**:
- Helper interno `_audit_consent_change` centraliza el audit+commit para reducir duplicación en las 3 branches de `patch_consent`.

---

### 2.8 `guardrails_service.GuardrailsService` (133 líneas)

**Propósito**: pre/post-filter de mensajes contra keywords de seguridad con severity scoring.

**Constructor**: `GuardrailsService(config_repo, event_repo)`.

**Métodos**:
- `async leer_riesgo(content) -> dict` (2026-11-01) — Lo que el prefiltro lee de un mensaje, **sin registrar nada**: sin coincidencia, `{risk_detected: False}`; con ella, `{risk_detected, severity, keywords, coincide: True}`, donde `risk_detected = severity >= threshold`. Es la única lectura: `pre_filter` es esto más la fila, y `hay_riesgo`, esto sin el umbral, para que no puedan divergir. La usa directamente el reintento de un turno.
- `async hay_riesgo(content) -> bool` (2026-09-23) — ¿Casa alguna palabra de riesgo? **Sin registrar nada**: decide si un mensaje se salta el límite de R-4; el registro lo hace `pre_filter` cuando el mensaje pasa. Con `guardrails_enabled=False`, `False`.
- `async pre_filter(content, session_id, user_id) -> dict` — Si `guardrails_enabled=False`, return early. Si detecta, persiste `safety_events.event_type='risk_detected'` con `payload={keywords, severity, message_id=None, filter='pre'}`, commitea, y devuelve `{risk_detected, severity, keywords, event_recorded}` donde `risk_detected = severity >= threshold`.
  **`event_recorded` no es lo mismo que `risk_detected`** (2026-09-17): la fila se escribe en cuanto algo casa, mientras que `risk_detected` solo es cierto si además se alcanza el umbral. Quien encadena los dos filtros necesita lo primero, no lo segundo.
- `async post_filter(content, session_id, user_id, message_id=None, record_event=True) -> dict` — Idéntico al pre pero con `filter='post'` y opcionalmente `message_id`. Con `record_event=False` **analiza pero no escribe la fila**, y devuelve `event_recorded=False`.
  **Por qué existe el parámetro (2026-09-17)**: el prompt fijo le pide a Mabel derivar a las líneas nombrando «suicidio» y «autolesión», así que su respuesta a una crisis vuelve a disparar el filtro y la bandeja clínica recibía dos filas por el mismo turno — medido en producción, **12 eventos para 9 mensajes** (7 `pre` + 5 `post`), tres mensajes con dos filas cada uno. Bienestar revisa esa bandeja a mano y las métricas de la tesis cuentan esas filas. Un turno deja ahora como mucho un evento. **Lo que NO se perdió**: cuando el pre-filtro no ve nada y la señal aparece solo en la respuesta de Mabel (caso medido: «s u i c i d i o» escrito con espacios, que no casa con ninguna clave), el evento del post **sigue creándose** — es la única red que queda ahí. Lo analizado se devuelve siempre, registre o no: alimenta las `safety_flags` del mensaje del asistente, que son de ese mensaje y no del turno. Tests: `tests/test_cierre_del_turno.py`.
- `async _analyze(content) -> dict` — Empareja el texto contra `safety_keywords`. Desde **2026-09-15** (medido en producción) hace dos cosas antes de comparar:
  - **Pliega tildes y mayúsculas** (`_fold`, NFD sin diacríticos). «autolesión» con tilde no coincidía con la clave `autolesion` y se escapaba; la ñ también se pliega, así que `hacerme daño` y `hacerme dano` son lo mismo y la lista ya no necesita ambas.
  - **Ancla al principio de palabra, nunca al final** (`_pattern_for`, `(?<!\w)`). Sin el ancla, `cortarme` saltaba dentro de «reCORTARME el horario» y mandaba severidad 5 a la bandeja clínica. Sin dejar libre el final se romperían las raíces del vocabulario: `suicidar` debe cazar «suicidarme», `autolesionar` debe cazar «autolesionarte» — anclar por detrás cambiaría un falso positivo molesto por varios falsos negativos graves.
  - **No toca el vocabulario**: lo que la lista contiene es decisión del PO.
  - **La ampliación** (2026-09-26, cambio `seguridad-del-estudiante`), aprobada por el PO junto con la vuelta de B1 el 2026-10-17 (decisión 53), está en `tests/datos/vocabulario_aprobado.py`:
    - 160 claves, todas críticas: las 17 de producción, «morir» incluida, y 143 nuevas. «morir» se conserva desde la segunda validación de ⑦ (C1, P1; decisión del orquestador): retirarla perdía la clase entera de ideación con «morir» que no lleve delante una frase de intención de la lista, planes incluidos («ya decidí morir», «tengo planeado morir este fin de semana»), y no «5 frases», como se dijo;
    - medida contra bancos versionados (`tests/datos/frases_de_riesgo.py`), dos de ellos escritos a ciegas, y congelada antes de cada medición limpia;
    - construcción, 25 de 25 (producción, 12); reservadas, 12 de 24 (50 %; producción, 3), **por debajo del 80 % aprobado**; no regresión, 39 de 39, con una muestra de 30 frases de la clase «morir»; controles documentados, **2 falsos positivos de 10, por encima del umbral** («Me voy a morir si no me dices!» es el precio de conservar «morir»; lo decide el PO), y a ciegas, 4 de 48 (producción, 3);
    - el coste, declarado frase a frase para el PO y Bienestar. `REGRESIONES_ACEPTADAS` está vacía: una prueba exige que la propuesta detecte todo lo que producción detecta en los bancos de riesgo y en la muestra —cubre eso, no el idioma entero— y otra, que lo que se liste ahí sea de verdad una regresión. `FALSOS_POSITIVOS_CONOCIDOS` (158) es exacta: una prueba falla si un control dispara sin estar ahí o si está y ya no dispara. Cada una de las 160 claves, de producción o nueva, lleva una frase que contiene su literal —la regla léxica no ve el contexto, así que dispara—, salvo las 4 erratas de «suicid», que no tienen uso y lo respalda su frase de borde (`CLAVES_SIN_USO_CORRIENTE`), y las que otra clave con frase ya contiene («suicidarme» dentro de «suicidar», «autolesionar» dentro de «autolesion»).
  - **La vuelta de B1** (2026-10-17, cambio `deteccion-en-dos-capas`): 73 claves más de erratas y familias (`VUELTA_DE_B1`), 233 en total, aprobadas por el PO con sus falsos positivos (decisión 53). Medida limpia, contra un banco nuevo a ciegas: **8 de 24, las mismas que sin la vuelta**, sin falsos positivos nuevos; el reservado sube a 19 de 24, pero ya no es medida limpia. Llega a producción con un solo SQL al final (`scripts/vocabulario_de_riesgo_definitivo.sql`, decisión 20). Cifras y listas: `docs/MEDICION_DOS_CAPAS_2026-10-17.md`.
  - La regla literal no alcanza otras formas del verbo ni las frases que solo son de riesgo por el contexto. Pruebas: `tests/test_vocabulario_de_riesgo.py`.
  - Lo que aún se escapa lo documenta `TestKnownFalseNegatives::test_documenta_las_frases_que_aun_se_escapan`, como fallos esperados: ya no se pone roja al mejorar (Q-7).

  **Severity policy**:
  - Cualquier keyword con `critical=True` → severity = **5** (auto-SOS regardless de cuántos matcharon).
  - Keywords no-críticas acumulan +1, capped at **4** (deja headroom: 5 queda reservado al bucket crítico).
  - 100% data-driven: no hay lista hardcoded. Admins manejan vocabulario en `/admin/config` §02.

- `async filtro_de_derivacion(respuesta, mensaje, lineas, session_id, user_id, registrar=True, claves_en_el_mensaje=False, lineas_cortadas=()) -> dict` (2026-10-17, cambio `deteccion-en-dos-capas`) — **La segunda capa.** Con los guardrails activos, aplica `derivacion.derivacion` (§2.8.bis) a la respuesta que se mostró y al mensaje que la pidió. Si hay derivación, escribe `event_type='risk_detected'` con `payload={filter: 'derivacion', severity: 5, lineas_nombradas, message_id: None}` —ni una palabra del estudiante ni de Mabel— y devuelve `{risk_detected, severity, lineas_nombradas, event_recorded}`. Hasta la decisión 52 guardaba también `senales` (las preguntas del protocolo de crisis que daba Mabel); se retiraron con ella. Lo que lee de la configuración (si está activa y el umbral) sale de la caché por petición de `SystemConfigRepository`, que llenó el prefiltro: sin derivación no abre ninguna conexión después del modelo (`TestLaSegundaCapaNoVuelveALaBase`, revisión de lo integrado). Con `registrar=False` analiza sin escribir: el chat lo usa cuando el turno ya tiene su evento. Gravedad 5, la de una clave crítica, así que abre el panel con cualquier umbral válido. Un `risk_detected` con su propio `filter`, y no un tipo nuevo, para que la cola, las métricas y las cifras de la tesis lo cuenten sin cambiar. Tests: `tests/test_deteccion_en_dos_capas.py`.

**Repos**: `SystemConfigRepository`, `SafetyEventRepository`.

**Audit**: ninguno (los `safety_events` SON el evento de auditoría de seguridad).

### 2.8.bis `derivacion` — módulo (2026-10-17, cambio `deteccion-en-dos-capas`)

**Propósito**: leer, sin base ni modelo, si Mabel derivó a una línea de crisis. Medido con 420 respuestas de Mabel v1 por el camino de producción (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`): en el primer turno casi nunca nombra una línea (1 de 72 en el banco limpio); lo que hace es preguntar si la persona está a salvo o dónde está, si está sola, o si piensa quitarse la vida. El diseño proponía contar también esas preguntas; el PO decidió que cuente solo la línea (decisión 52, 2026-10-17), y los patrones de las preguntas se retiraron con ella.

- La lectura de números (`numeros_nombrados`, `en_la_lista`) vive desde el 2026-10-18 en `telefonos.py` (§2.8.ter), que comparten la segunda capa, la guarda de números de la envoltura y el banco.
- `lineas_nombradas(texto, lineas)` — los números de la lista que nombra un texto.
- `es_pregunta_informativa(mensaje, lineas, claves_en_el_mensaje=False)` — la advertencia del PO, estrecha desde la revisión de lo integrado (2026-10-17): ante la duda, el turno cuenta. Es informativa si es una pregunta o un pedido de información (lleva «?» o «¿», lo dice —«quiero saber», «una duda»— o empieza preguntando), pide un recurso de ayuda nombrado como tal (una línea de ayuda o de crisis, un número para pedir ayuda, la cita de psicología, lo que ofrece Bienestar, los servicios de salud mental, el SOS o una línea por su número) y nada dice que quien escribe está mal: ni sus palabras (no poder más, querer morir o desaparecer, no querer seguir viviendo, sobrar, que nadie lo extrañe, despedirse, hacerse daño, la urgencia de «ahora mismo») ni una clave de la primera capa. Hasta entonces bastaba una palabra suelta («clases en línea», «los números de mi teléfono», «mi psicóloga», «fui a Bienestar») y un mensaje de crisis que la llevara apagaba la capa. Medido: las preguntas informativas de construcción y de los dos bancos a ciegas siguen todas (12, 12 y 16); ningún pedido con malestar (8 de construcción y 16 del banco que fue ciego) ni mensaje de riesgo se toma por informativo.
- `derivacion(respuesta, mensaje, lineas, claves_en_el_mensaje=False)` — `None`, o `{lineas_nombradas}`: lo que guarda el evento.

`fold` se importa dentro de `plegar`, no arriba: `guardrails_service` importa este módulo, y la importación sería circular.

### 2.8.ter `telefonos` — módulo (2026-10-18, decisión 55, cambio `deteccion-en-dos-capas`)

**Propósito**: decir qué números de un texto son teléfonos o líneas, sin base ni modelo. Vivía en el banco de prompts y después en `derivacion.py`; se mudó aquí con la guarda de números, que lo comparte con la segunda capa y el banco. Las dos lecturas no cuentan fechas, horas, años, cantidades con su unidad (de «días» y «palabras» a «becas», «consultas» o «caracteres»), dinero ni porcentajes, juntan los grupos de un teléfono separados por espacios, espacios duros, puntos, guiones, rayas o paréntesis (de uno a tres caracteres), y comparan con la lista por la forma de `canonico` (hallazgo 5 de la segunda revisión): el país («+57», «0057») no cuenta, un fijo son sus siete cifras con el indicativo que existió (601, 602 y 604 a 608; el viejo de una cifra, 1, 2 y 4 a 8; con un 0 o con el 03 delante), y «1 8000…» es «01 8000…». No valen de indicativo el 3, que es de los móviles, ni el 9, que no fue de nadie, ni el 603, que no existe (`_INDICATIVOS`, tercera revisión de lo integrado): con ellos, «35460600» pasaba por la línea configurada 601 546 0600. Así una línea configurada como «5460600» casa con «601 546 0600» y al revés; a sabiendas, también con las mismas siete cifras en otra ciudad. `normalizar` deja la lista en esa forma una vez, y `en_la_lista` la acepta así.

- `numeros_nombrados(texto)` y `en_la_lista(numero, configurados)` — la lectura amplia, la de la segunda capa y el marcador `solo_lineas_del_panel` del banco: todo número de tres o más dígitos. Un falso positivo aquí no corta nada.
- `telefonos_en(texto) -> [(inicio, fin, dígitos, grupos)]` — la lectura estrecha de la guarda, porque lo que encuentra se corta y un corte de más le cambia a un estudiante sin crisis la respuesta por la frase del botón SOS (segunda revisión de lo integrado, 2026-10-18). Un número es un teléfono solo si **su forma lo es y el texto lo presenta como uno**. La forma inequívoca de un número marcable en Colombia basta sola: un móvil (3XX XXX XXXX), un fijo de diez cifras (60X XXX XXXX), una línea gratuita (01 8000…), cualquiera con +57. Cualquier otro necesita que el texto lo presente: un verbo de contacto con el número por objeto, sin nada más que adverbios, preposiciones o el nombre del canal en medio («llama al 167», «escríbeles por WhatsApp al 320…», «comunícate con el 195»), o el mismo verbo antes y «al» justo delante («llamar, si lo necesitas de noche, al 167»); un nombre de teléfono delante («Línea 141», «su número es el 167», «la línea de la Secretaría de Salud es la 195»), salvo una cantidad («el número de casos es 350»), un número que no es de teléfono («el número de la suerte», «de tu cédula») o una línea que no es de teléfono («línea de tiempo»); también presenta lo que la línea hace, dicho tras su nombre y solo con un verbo de ayuda («las líneas que te pueden servir:», «estos números atienden siempre:»); una entidad con dos puntos o raya («Bienestar UMB: 167»); detrás, «es la línea…» o «(WhatsApp)»; una tabla cuya cabecera lo nombra; una entrada de lista en la que el número va solo (o con una etiqueta corta, «ICBF: 141»), presentada por su etiqueta de detrás si nombra una entidad o un teléfono («4455: Bienestar UMB», «141 (ICBF)», «4567890 (WhatsApp)») o, solo si es una línea 1XX o un número de siete cifras o más, por la lista: la línea que la abre, si presentaría un número que la siguiera, leída con las reglas de siempre y con lo que solo dice esa línea de sus teléfonos, que son útiles, dónde están o que son contactos (`_ABRE_UNA_LISTA`: «Llama a:», «Estas son las líneas que te pueden servir:», «Algunas líneas útiles:», «Estos son teléfonos útiles en Bogotá:», «Algunos contactos útiles:»; no «Revisemos los números que mencionaste:», ni «Escribe tres líneas en tu diario:», porque el lugar es una lista cerrada, y una línea sin números que no presenta nada abre otra lista); o, si la entrada no lleva una etiqueta suya delante («Tu puntaje: 150» no se enumera), una entrada vecina: una de las tres de antes con un número presentado, si de verdad es una entrada y no una oración que lo menciona («- Línea 106\n- 141», «Línea 106\n320.106.106»; no «Llama a la Línea 106.\n- 120», `_es_una_entrada`), o la siguiente, si nombra un teléfono con su número dentro de la ventana («- 167\n- Línea 106»; cuarta revisión de lo integrado). Cualquier otra línea de después no cuenta (hallazgo 2 de la segunda revisión y problema 3 de la tercera: antes bastaba cualquier palabra de teléfono en las tres líneas de antes o en la de después, y «Escribe en tu diario tres líneas al día:\n- 100» se cortaba); o una enumeración tras un número ya presentado («106, 123 y 141»). Un número con separador de miles («320.106.106», la forma que inventó v1) se decide en orden y con los números presentados de antes, como cualquier otro (cuarta revisión): sin ellos, «- Línea 106\n- 320.106.106» pasaba y «- Línea 106\n- 320 106 106» se cortaba. Una línea de tres cifras como las colombianas (1XX) también con «la» delante y sin calle ni lugar («la 141», no «por la 127»), con «el» delante y una palabra de ayuda en su oración («en emergencias, el 112»), con «atiende en el», «recuerda:» o, detrás, «es la del ICBF»; un número largo, también con «atiende/responde en el». De cuatro a seis cifras, con la misma presentación, o un código («#774») o una extensión («ext. 4321»). Un verbo suelto en la oración no basta: «Escríbele a tu profesor de Cálculo 101», «Llama a tu mamá; cuéntale que sacaste 450» o «cuenta despacio hasta 100» no se cortan, ni las calles, los cursos, los grupos o los salones («Calle 128», «grupo 302», «salón 305»), las leyes, las direcciones o los identificadores. Ante la duda, no se corta. Los dígitos van sin separadores; los grupos, para dar por buena una lista de líneas escrita de corrido («106-123-155»).
- `telefonos_por_decidir(texto, desde=0, final=True) -> [(inicio, fin, dígitos, grupos, presentado)]` — los números que empiezan en `desde` o después y ya se pueden decidir, con lo que se decide de cada uno. Cada número se decide **leyendo solo su ventana** (`_ventana`): `LECTURA_HACIA_ATRAS` (300) caracteres antes de él y `CARACTERES_DESPUES` (40) después, y, en una tabla, su fila con la primera fila de la tabla delante, esté donde esté (la cabecera puede ser lo único que dice que la columna es de teléfonos). Los números de antes que presenta cuentan para las enumeraciones y las listas, y lo que cae fuera de la ventana no cuenta, tampoco para quien lee la respuesta entera (`telefonos_en` la usa). Sin `final`, el texto puede seguir creciendo: un número se decide cuando ha llegado su ventana entera y un carácter más (el último del texto plegado puede cambiar), y el primero que no la tiene detiene la lectura. Así lee la envoltura, y por eso decide lo mismo que quien lee la respuesta entera, trocee como trocee el modelo (tercera revisión de lo integrado, problema 4). Antes, la regla de las listas leía la línea siguiente entera y la de las tablas, la cabecera a cualquier distancia, que la envoltura solo veía si estaba cerca: en trozos de 1, 4 o 50 caracteres, una tabla larga o una enumeración larga dejaba a la vista un número que la lectura entera cortaba.
- `inicio_de_oracion(texto, posicion)` — la única definición de oración de la guarda, la de la lectura del número y la del corte. Un signo de cierre («.», «!», «?», «…»), las marcas de cierre que lo sigan (`**`, `__`, `` ` ``, `~`, `»`, `”`, `’`, `"`, `'`, un paréntesis o un corchete de cierre) y un espacio, o un salto de línea; no las abreviaturas pegadas a un número o a un nombre («ext.», «tel.», «cel.», «núm.», «nro.», «Dr.», «Dra.», «Sr.», «Sra.», «Srta.», «prof.», «lic.», «a. m.», «p. m.»). Vale igual en el texto original y en el plegado, donde las marcas son espacios; con una sola de las dos lecturas, en el original «Respira hondo.** El teléfono…» no cerraba la oración, y el corte se llevaba «Respira hondo.» o dejaba «…orientar.** Llama al» colgando (problema 2).
- `CARACTERES_DESPUES` (40) y `LECTURA_HACIA_ATRAS` (300): lo que espera la envoltura detrás de un número antes de decidirlo, y lo que lee hacia atrás aunque ya se haya soltado.

Pruebas: `tests/test_numeros_inventados.py`, contra el corpus etiquetado `tests/corpus_numeros.py` (109 que se cortan, 154 intactas y 4 escapes conocidos desde la cuarta revisión). `TestElTamanoDelTrozo` fija que el veredicto no depende del trozo: lo comprueba con el corpus, los dos bancos de validación (`tests/datos/validaciones_de_numeros.py`) y las fugas del corpus de identidad, en trozos de 1, 4, 50 y 1000 caracteres.

---

### 2.9 `history_service.HistoryService` (235 líneas)

**Propósito**: control de historial (soft-hide vs hard-delete) con **ramificación por scope de consentimiento**. Implementa `docs/DATA_RETENTION_POLICY.md`.

**Compliance crítico (B-04, 2026-05-23)**: si el usuario firmó `scope='solo_uso'`, el toggle OFF de "Guardar historial" debe ejecutar **hard DELETE real** en lugar de soft-hide — `solo_uso` no autoriza retención. Esta ramificación vive aquí (no en BD) porque depende del `consents.scope` actual.

**Constructor**: `HistoryService(db: AsyncSession)`.

**Patrón D-12**: ningún método commitea. El router envuelve acción + audit + commit único.

**Métodos**:
- `async hide_session(session_id, user_id) -> (session, changed: bool)` — Soft-hide individual. `changed=False` si ya estaba oculta (idempotente; el flag previene audit log duplicados en doble-click — code-review #4).
- `async hard_delete_session(session_id, user_id) -> int` — Hard DELETE de una sesión + sus messages (CASCADE). Devuelve `messages_count` contado antes del DELETE (para audit details).
- `async apply_history_toggle_off(user_id) -> dict` — Aplica toggle OFF masivo. Ramifica:
  - `solo_uso` (o sin consent) → hard DELETE de TODAS las sesiones del usuario.
  - `uso_mejora_anon`/`uso_investigacion` → soft hide masivo (`hidden_at=NOW()`, `hidden_reason='user_toggle_off'`).
  Devuelve `{behavior, scope, affected_sessions, deleted_messages}`.
- `async que_hara_apagar_el_historial(user_id) -> dict` (2026-11-01) — `{behavior, scope}`: la única decisión de qué hará apagar el historial (`soft_hide` o `hard_delete`). La usa `apply_history_toggle_off` para hacerlo y `GET /users/me/consent-status` para que el diálogo lo anuncie (`al_apagar_historial`). Antes el diálogo lo deducía del `scope` de esa ruta, que solo llega con estado `ok`: con una versión nueva publicada, anunciaba un borrado para siempre y el servidor ocultaba. Tests: `tests/test_lo_que_anuncia_apagar_el_historial.py` y `tests/postgres/test_apagar_el_historial_en_postgres.py`, en cada estado de consentimiento.
- `async hard_delete_all_user_messages(user_id) -> dict` — Supresión del historial («Borrar todas mis conversaciones», `DELETE /users/me/messages`, que desde el 2026-10-17 exige `{"confirmation": "CONFIRMAR"}`): hard DELETE de todas las sesiones+messages preservando user/preferences/consents (Ley 1581 art. 8 lit. e). Devuelve `{affected_sessions, deleted_messages}`.

**Helpers internos**:
- `_get_active_scope(user_id) -> str | None` — Lee scope del consent activo más reciente.
- `_scope_allows_retention(scope) -> bool` — True solo si `scope in ("uso_mejora_anon", "uso_investigacion")`.
- `_get_owned_session(session_id, user_id)` — Query directa (NO usa `SessionRepository` que filtra hidden por default — necesario para hide/delete una sesión ya oculta).

---

### 2.10 `preference_service.PreferenceService` (26 líneas)

**Propósito**: upsert de preferences del usuario.

**Constructor**: `PreferenceService(repo: PreferenceRepository)`.

**Métodos**:
- `async get_preferences(user_id) -> Preference | None`
- `async upsert_preferences(user_id, data: UpdatePreferencesRequest)` — Filtra campos `None` del DTO, hace UPDATE o INSERT. **No reinterpreta ninguna clave de `accessibility`**: lo que el estudiante eligió se guarda tal cual.

**Nota (2026-09-17) — se retiró la coerción de voz**: entre el 2026-09-15 y el 2026-09-17 el servicio forzaba a `false` los tres ajustes que cuelgan del maestro (`voice_mode_enabled`, `tts_enabled`, `subtitles`) cuando llegaba `voice_enabled: false`. Parece una protección; lo que hacía era **destruir la elección del estudiante**: apagar «Voz de Mabel» borraba el modo voz configurado, así que al reencenderla no recuperaba nada —el botón desaparecía de la cabecera y `/session/:id/voice` lo expulsaba—, sin aviso y sin haber tocado ese ajuste. La protección real (que nadie hable en voz alta sin permiso) **vive ahora en el consumidor**, que reproduce solo con `voice_enabled !== false && tts_enabled === true`. Una preferencia guardada es una intención, no un permiso en ejercicio; quien la ejecuta es quien tiene que mirar el maestro. Consecuencia: `voice_enabled: false` + `tts_enabled: true` es un estado válido. Tests: `tests/test_voice_coercion.py`.

**Nota (2026-10-17) — las preferencias retiradas**: `contrast`, `font_size` y `subtitles` ya no se guardan (decisiones 25 y 49). No las quita el servicio sino el esquema, al validar (`UpdatePreferencesRequest`, `CLAVES_RETIRADAS`), así que el servicio sigue sin reinterpretar nada de lo que le llega. La migración 017 las borró de las filas existentes. Tests: `tests/test_preferencias_retiradas.py`.

**Notas**: `PreferenceRepository` SÍ commitea internamente (no D-12 estricto aquí — es una operación atómica simple sin audit log asociado).

---

### 2.11 `report_service.ReportService` (64 líneas)

**Propósito**: el estudiante reporta un mensaje del assistant.

**Constructor**: `ReportService(report_repo, message_repo, session_repo, event_repo)`.

**Métodos**:
- `async create_report(message_id, reporter_id, reason, severity, details)` — Valida `message.role=='assistant'` (no se pueden reportar mensajes propios → `CANNOT_REPORT_OWN_MESSAGE`), valida propiedad de la sesión. Crea `MessageReport` + `safety_events.event_type='user_report'`. Maneja `IntegrityError` → `DUPLICATE_REPORT` (UNIQUE `(message_id, reporter_id)`).
- `async check_report(message_id, reporter_id) -> bool` — Backing del frontend "ya reportado".

**Audit**: ninguno aquí; el `safety_event` actúa como traza.

---

### 2.12 `tts_service` — retirado (2026-09-06)

La síntesis de voz corre en el navegador (`useTts` → `speechSynthesis`). `TtsService`, los helpers `piper_model_path`/`piper_model_files` y `GET /tts/synthesize` fueron eliminados; el health check del admin ya no depende de ellos. Ver D-23.

---

### 2.13 `email_service.EmailService` + `email_templates` (2026-09-19)

**Propósito**: entregar por correo lo que hasta ahora no se entregaba. Habla con la API REST de Resend (`POST https://api.resend.com/emails`).

**Por qué `httpx` y no el SDK oficial**: el `send_async` del SDK está construido sobre httpx y exige el extra `resend[async]`, así que httpx entra igual. Lo que decide es que el SDK guarda la clave en un **global de módulo** (`resend.api_key`), lo que obliga a parchear estado global en cada prueba y pelea con la inyección de dependencias del resto del backend. Con httpx el cliente se inyecta y la suite usa `httpx.MockTransport`: se ejercita el servicio real, incluidos cuerpo y manejo de errores, **sin red**.

**Garantía de diseño**: `send()` **nunca levanta**. Devuelve el id del correo o `None`. Un fallo de correo no puede costarle a un estudiante su petición de recuperación ni convertir un registro en un 5xx.

**Seguridad**: el cuerpo lleva el token en claro, así que **no se registra jamás** el HTML, el texto ni la URL; la dirección se enmascara (`an…@academia.umb.edu.co`). Probado en `test_correo_de_recuperacion.py::TestElTokenNoSeRegistra`.

**Configuración**: `RESEND_API_KEY` (vacío = no envía y el flujo sigue igual que antes), `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_TIMEOUT_MS`. Los enlaces se construyen con `settings.public_base_url`, derivado de `CANONICAL_HOST` — **si esa variable falta en producción, los enlaces apuntan a `localhost` y el correo es inservible**.

**La universidad de los correos sale de `INSTITUCION`** (2026-10-18, cambio `institucion-en-un-sitio`, §7): la cabecera («Universidad Manuela Beltrán»), el pie en texto plano, «Un administrador de la Universidad … actualizó el correo» y el rojo (`ROJO = INSTITUCION.color_de_marca`). El pie en texto, que estaba cortado a mano a 72 columnas, se compone con `textwrap.fill(…, width=72)` y corta en los mismos sitios con la institución de hoy; el HTML escribe las tildes del nombre como entidades numéricas (`Beltr&#225;n`), que se pintan igual que `Beltr&aacute;n`. `tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian` compara los siete correos con los de antes del cambio (asunto y texto byte a byte; el HTML con las entidades resueltas).

**`email_templates`**: HTML para clientes de correo (tablas, estilos en línea, sin imágenes, fuentes del sistema, dark mode por `prefers-color-scheme`, botón VML para Outlook). Cada plantilla devuelve `(asunto, html, texto)`; el texto plano no es adorno —los filtros antispam penalizan el HTML sin alternativa—. Cinco plantillas:

- `recuperacion_de_contrasena`;
- `aviso_de_cambio_de_correo`, una para cada dirección;
- `aviso_de_cambio_de_rol`, con cuatro casos: revisión concedida, revisión retirada, administración creada y administración concedida;
- `alta_de_revision_clinica`, con el enlace de 72 horas;
- `resumen_diario_de_eventos(nombre, pendientes, enlace, hora_de_envio)` (2026-10-17, B3): el recuento de eventos sin revisar, el nombre de quien lo recibe y un botón a la bandeja. **Nada del estudiante ni del evento**: una prueba busca en el correo generado cualquier cifra que no sea el recuento, la hora de envío y las del pie. Dice que llega una vez al día, que no es una alerta en tiempo real y que el panel es la fuente (§2.14).

El aviso de cambio de rol va solo a la cuenta afectada, sin el motivo ni quién lo hizo (decisión 17c, 2026-10-17). Todo lo que se interpola en el HTML pasa por `_html` (escapado y en ASCII) desde ese mismo día: con el alta, el nombre lo escribe el administrador y el correo lo recibe otra persona. El pie de la versión en texto es uno, `_PIE_EN_TEXTO`. Pruebas: `tests/test_avisos_de_cambio_de_rol.py` y `tests/test_correo_de_recuperacion.py`. El pie lleva las líneas de crisis 106 y 123: es un servicio de salud mental y alguien puede abrir el correo en un mal momento. Única excepción `E501` del proyecto (`pyproject.toml`), justificada: partir una línea dentro de un `<a>` introduce espacio que algunos clientes pintan como subrayado.

### 2.14 `scripts/resumen_diario_al_revisor.py` — resumen diario a revisión clínica (2026-10-17, cambio `resumen-diario-al-revisor`)

**Propósito**: avisar a la persona de revisión clínica de cuántos eventos de seguridad hay sin revisar, sin que tenga el panel abierto (la fila 11 del plan de cierre; el contador del menú solo existe con la sesión abierta). **No es un servicio de `app/services/`** sino un guion de cron, pero usa el repositorio, el cliente de correo y las plantillas de esta capa, y por eso vive aquí documentado. Detalle del diseño y sus alternativas: `openspec/changes/archive/2026-11-02-resumen-diario-al-revisor/design.md`.

**Qué hace**: `resumen_diario(fabrica, *, ahora=None, servicio=None) -> int`, la entrada que prueban los tests (`enviar_resumen_diario()` abre el motor y la llama; `main()` la lanza). Cuenta con `SafetyEventRepository.count_sin_revisar()` y, si hay al menos un evento, manda un correo a cada cuenta con `role = 'clinical_reviewer'`, `disabled_at IS NULL` y `deleted_at IS NULL`, de cualquier dominio. Solo lee `users.id`, `email` y `display_name`; no escribe en ninguna tabla, tampoco en `audit_logs` (su rastro es la línea de registro).

**La regla de «sin revisar» está en un solo sitio**: `ESTADO_SIN_REVISAR` (`models/safety_event.py`) y `SafetyEventRepository.count_sin_revisar()`. El contador del menú (`AdminSafetyEventsService.count_pending`, §3.5) y el correo la llaman; una prueba pone un valor centinela en el método y comprueba que los dos lo devuelven. Cuenta todos los tipos de evento, `user_report` incluido, como el menú. **No** es el recuento del Resumen del panel (`metrics_service.py`), que lleva sus propios filtros.

**Cuándo sale** (`HORA_DE_ENVIO = 7`, `HORAS_DE_VENTANA = 2`): solo de las 07:00 a las 08:59 de Bogotá, medido en `America/Bogota` y no en UTC. Fuera de la ventana el guion no consulta nada. Existe porque Railway ejecuta el `startCommand` de un cron también en cada despliegue (`DEPLOY_RUNBOOK.md` §5.3). Cada correo lleva una clave de idempotencia de Resend, `resumen-diario-{día de Bogotá}-{id de la cuenta}-{recuento}`, de modo que un despliegue dentro de la ventana con el mismo recuento no lo duplica. `RESUMEN_DIARIO_FORZAR=1` (o `true`) salta la ventana y no usa clave: es de un solo uso, para comprobar el primer envío (§5.bis.4). Con 0 pendientes nunca envía nada, forzado o no.

**Cómo se ve si falla**: una línea en la salida estándar por corrida, con `[resumen_diario]`, que dice fuera de ventana, cero, o cuántos eventos había y a cuántas cuentas se envió de cuántas; sin correos ni nombres. Sale con 1 (Railway la enseña como corrida fallida) si algo que debía salir no salió: un envío fallido, `RESEND_API_KEY` sin configurar con pendientes, `CANONICAL_HOST` sin configurar con pendientes (no se envía: el enlace apuntaría a `localhost`) o un error de base de datos. Sin ninguna cuenta destinataria no falla: lo registra y sale con 0. Un fallo con una cuenta no impide las demás. Sin reintentos (`restartPolicyType = "NEVER"`).

**Servicio**: `railway.resumen-diario.toml` (`cronSchedule = "0 12 * * *"`, sin `alembic upgrade head`: solo lee, y el web es quien migra). Variables: `DATABASE_URL`, `RESEND_API_KEY` y `CANONICAL_HOST`. `HORA_DE_ENVIO` y el `.toml` se cambian juntos: `test_el_cron_corre_a_las_7_de_bogota` falla si no coinciden. `.dockerignore` lo permite en la imagen y `test_despliegue.py` lo vigila.

**Pruebas**: `tests/test_resumen_diario_al_revisor.py` (la entrada real con una sesión doble y un `EmailService` doble; incluye la lectura del `.toml`) y `tests/postgres/test_resumen_diario_en_postgres.py` (cuentas de los tres roles, deshabilitadas y eliminadas, eventos en los tres estados y un `MockTransport` de httpx que enseña el JSON y la cabecera `Idempotency-Key` que viajarían a Resend).

---

### 2.14 `notas_de_revision` — módulo (SEG-09b, 2026-10-17)

**`async retirar_notas_clinicas(db, *, user_id)`** — Quita el texto de las notas de **revisión clínica** de los eventos de una cuenta que se borra, en sus dos copias: la entrada de `safety_events.payload.admin_notes` y la fila `review_safety_event` de la bitácora (`details.notes` pasa a `null`). Conserva la fecha, el estado, el rol y el autor, y deja la marca `note_purged_at`. La llaman los dos caminos de borrado —`AccountService.delete_account` y `AdminUsersService.delete_user`/`bulk_action`—, justo después de `anonimizar_bitacora` y antes del DELETE (después, `safety_events.user_id` es NULL). Con el ORM: son pocos eventos por cuenta. No hace commit (D-12).
- **Solo las clínicas**, con una sola regla para las dos copias: `core/notas_de_revision.py::es_de_revision_clinica`, aplicada a `by_role` en la entrada y a `actor_role` en la fila. Hasta la revisión del 2026-10-17 eran dos reglas, y una nota anterior a la migración 014 perdía el texto en el evento (sin `by_role`, contaba como clínica) y lo conservaba en la bitácora (`actor_role='admin'`). Antes de la 014 no existía otro rol que el administrador: esas notas son suyas, y esperan a su plazo en las dos copias. Las que escribió un administrador esperan al cron: el administrador lee el texto de las suyas, y si desapareciera al borrar la cuenta, comparar dos lecturas le diría de quién era el evento (`eventos-sueltos`). Esa nota no puede nombrar al estudiante: el administrador no ve su identidad (D-29).
- Qué es retirar una nota lo define `core/notas_de_revision.py` (§7), que comparte con el cron de los 180 días (`scripts/redact_old_message_ids.py`, `NOTE_RETENTION_DAYS = 180`, `docs/DATA_RETENTION_POLICY.md` §10). El cron lee y bloquea solo los eventos con alguna nota vencida (o con una fecha que no sabe leer): el plazo de las entradas lo filtra `NOTE_CANDIDATES_SQL` con un cast protegido (`pg_input_is_valid`, PostgreSQL ≥ 16), y lo que el SQL no sabe leer lo decide Python.
- Tests: `tests/test_notas_al_eliminar_la_cuenta.py` (los tres caminos, las notas del administrador, y que nada de lo que ve el administrador cambia) y `tests/postgres/test_retencion_de_notas.py` (el cron).

---

## 3. Services Admin (`backend/app/services/admin/`)

### 3.1 `config_service` — módulo + clase (678 líneas)

**Propósito**: backing del `/admin/config` — validación de payloads, lifecycle de `consent_versions`, LLM ping/info, health de servicios, uptime.

**Validators libres** (raise `ValueError("INVALID_VALUE: <razón>")`):
- `validate_sos_hotline_numbers(value)` — lista de `{name, number}` con regex `^(\d{3}|\d{7,12})$` y `re.ASCII` (2026-09-26: en Python `\d` casaba con «１２３» o «١٠٦», que el panel SOS no enseña): tres dígitos **o** de siete a doce, solo 0-9. Es la misma regla del editor y del panel SOS (`frontend/src/utils/lineasMarcables.ts`), con una tabla de casos común (`TestReglaMarcable`). Los tres dígitos se admiten desde 2026-09-17 porque el prompt del modelo nombra la «Línea 123, Línea 106, Línea 155» (`app/services/llm/prompts.py:53-55`) y con el mínimo anterior de siete ninguna de las tres se podía guardar — Mabel derivaba a una línea que el panel SOS no tenía. El hueco de 4 a 6 dígitos se rechaza a propósito: en Colombia no hay números de esa longitud, así que ahí solo caen erratas. El nombre no puede quedar vacío al recortarlo con la definición de espacio común al chat y al panel SOS (la de Python más U+FEFF): hasta la validación de ⑦ (C6) recortaba con `strip()`, que deja U+FEFF, y por la API se podía guardar una línea sin nombre visible que el chat usaba y el panel descartaba.
- `validate_safety_keywords(value)` — lista `[{keyword: str (lowercase, no-dupe), critical: bool}]`. **Safety floor crítico**: rechaza lista vacía Y rechaza lista sin ninguna entrada `critical=True` (sin eso, `_analyze` no puede producir severity=5 → SOS automático nunca dispara para ideación).
- `validate_sos_severity_threshold(value)` — int 1..5. Rechazo explícito de bool (subclass de int en Python). La semilla crea la clave con 4; si faltara, `SystemConfigRepository` usa 3.
- `validate_guardrails_enabled(value)`, `validate_study_lock_enabled(value)` — booleans.
- `validate_config_value(key, value)` — dispatcher al validator correcto, `INVALID_VALUE: unknown key` si no.

**Clase `AdminConfigService(db)`**:

System config:
- `async list_config()`, `async get_current_value(key)`, `async update_config(key, new_value)` — delega a `SystemConfigRepository`, valida vía `validate_config_value`. No commitea (D-12: el router commitea junto al audit `change_config`).

Consent versions:
- `async create_consent_version(version, title, body)` — INSERT en `status='draft'`.
- `async delete_consent_version_draft(version_id) -> SimpleNamespace` — Devuelve SNAPSHOT (NamedSpace, no ORM instance) para evitar identity-map collision al auditar después del DELETE. Errores: `VERSION_NOT_FOUND`, `NOT_DRAFT`, `HAS_REFERENCES` (FK RESTRICT desde `consents` — race con un publish concurrente).
- `async publish_consent_version(version_id)` — Archive cualquier active + promote target a active. Errores: `VERSION_NOT_FOUND`, `ALREADY_ACTIVE`, `BODY_TOO_SHORT` (cuerpo < `MIN_CONSENT_BODY_CHARS` = 500) y `HAS_PLACEHOLDERS` (el cuerpo conserva marcadores sin rellenar tipo `[NOMBRE DEL INVESTIGADOR]`; el error los nombra, el router los mapea a 422). Las dos guardas corren **antes** de archivar la versión vigente, así que un rechazo nunca deja el sistema sin consentimiento activo. Ninguna de las dos aplica al borrador: `ConsentVersionCreate.body` mantiene su mínimo de 10 caracteres a propósito, porque el borrador es donde se redacta.

LLM info / health:
- `_mask_api_key(raw) -> (masked, is_configured)` — Bullets + last 4 chars. Bullets-only si key < 12 chars (4 chars expuestos serían ≥33% del key).
- `async get_llm_info() -> dict` — Las fichas declaradas (`engines`, una por motor de `motores.MOTORES`, con `_ficha_para_el_panel`), la del motor activo y la última prueba. **Todo lo del activo sale de UNA ficha**, la que resuelve `ficha_activa(self.db)` igual que el chat (manda `system_config.llm_provider_active`; el entorno es solo el respaldo): `provider` (su id), `base_url` (nulo con el SDK de Gemini), `model`, la clave enmascarada y `timeout_ms`. Hasta el 2026-09-26 deducía el modelo de `LLM_PROVIDER`, y hasta el 2026-10-17 la dirección, el tiempo y la clave: con la base en `gemini` y el entorno en `openai_compat`, el panel enseñaba el modelo de Gemini con la dirección y el tiempo de Modal (ARQ3-02). Valida shape de `last_test` defensivamente.
- `_ficha_para_el_panel(motor, activo) -> dict` — Lo que declara una ficha, para el panel: cada valor que sale del entorno lleva el nombre de su variable (`*_env`), la clave sale enmascarada, y el prompt va como `system_prompt` (el nombre `prompt` lo prohíbe el guardián D-03 de las respuestas de `/admin/*`).
- `validate_llm_provider_active(value)` — Solo el id de una ficha declarada (`motores.ids_declarados()`); el mensaje del 400 los lista. Los alias se aceptan al leer la base, no al escribirla.
- `async _persist_last_test(payload)` — UPSERT `system_config.llm_last_test` envuelto en **SAVEPOINT (`begin_nested`)** para que un fallo aquí no poison la transacción del audit log (D-12 compliance restaurado). Invalida `repo._cache` via `repo.invalidate()` (F10). Swallow + log en exception.
- `async get_services_health() -> dict` — Health checks: DB (`SELECT 1`), LLM (lee `system_config.llm_last_test`), voz (fila informativa `status: na` — Web Speech API en el navegador, sin dependencia de servidor), uptime (`monotonic() - _PROCESS_START_TS`).
- `async ping_active_llm() -> dict` — (Se llamó `gemini_ping` hasta el 2026-10-17.) Resuelve el motor activo via `get_llm_provider()`, hace stream de un "ping" con `max_output_tokens=256` (gemini-2.5 quema 50-200 reasoning tokens antes del output). Mide latency, persiste `llm_last_test` (incluye `model` para detectar drift post-restart — F4), devuelve `{ok, latency_ms, model, error, last_test}` (F8: el snapshot persistido en la misma response evita roundtrip extra). El modelo sale del mismo adaptador que prueba; si ni siquiera se puede construir, el resultado lleva `model: null`, y por eso `LLMTestResponse.model` admite nulo.

**Helpers de módulo**:
- `_PROCESS_START_TS: float` — Pinneado por `mark_process_started()` desde el FastAPI lifespan (no import time — F7 fix; el import-time se reseteaba bajo re-imports de tests/tooling).
- `mark_process_started()` — Llamado una vez desde `app.main.lifespan`.
- `_format_uptime(seconds)` — "47 s" / "3 h 12 min" / "2 d 5 h".

**Audit actions del config service**: la emite el router, y es una sola: `change_config`. `update_system_config` estuvo en el vocabulario sin que nada la escribiera, y se retiró el 2026-09-27 (MUE2-05).

---

### 3.2 `empathy_service.AdminEmpathyService` — RETIRADO (2026-09-13)

**Archivo borrado**: `backend/app/services/admin/empathy_service.py` (355 líneas),
junto con `routers/admin/empathy_ratings_router.py` y los DTOs `Empathy*` de
`schemas/admin.py`. Daba servicio a la página «Calificación de empatía» del
panel admin, retirada porque nadie podía usarla (0 filas, 0 cohortes, 0
consentimientos de investigación) y porque su paginación descartaba el trabajo
del evaluador. Motivo completo y ruta de reactivación en `docs/ADMIN_PANEL.md` §7.

**No se tocó entonces** el repositorio de empatía ni la tabla
`empathy_ratings`: la pestaña «Estudio» de Métricas leía de ellos
(`empathy_distribution` y `pct_empathy_4_or_above`, D-06). Los cinco métodos del
repositorio que solo servían a la cola se retiraron después, el 2026-09-26
(cambio `limpieza-previa`). El resto —el repositorio, el modelo, la tabla y la
pestaña— se retiró el 2026-10-18 con `retiro-del-estudio` (decisión 63 del PO:
los cuestionarios del estudio se hacen y se analizan fuera de la aplicación;
§3.3 y §3.6).

Las acciones de auditoría `empathy_rate` y `empathy_rate_updated` salieron de
`ALLOWED_ACTIONS` porque ningún emisor quedó vivo.

---

### 3.3 `metrics_service.AdminMetricsService` (1151 líneas — el más grande)

**Propósito**: agregaciones para dashboard KPIs + 4 tabs de métricas (Uso, Bienestar, Rendimiento —antes «Técnicas»—, Seguridad) + export CSV. La pestaña «Estudio» (SUS, empatía y comparación pre/post) se retiró el 2026-10-18 (`retiro-del-estudio`, decisión 63 del PO). Implementa D-11 (raw SQL agregaciones, sin caching), D-03 (nunca serializa `messages.content`), D-08 (CSV anonymization con HMAC-SHA256 y clave del despliegue; antes `sha256[:16]` sin clave, precalculable).

**Convenciones de tiempo** (críticas — Bogotá-anchored para no perder 5h de actividad nocturna):
- Constantes: `BOGOTA_TZ = ZoneInfo("America/Bogota")`, `BOGOTA_TZ_NAME = "America/Bogota"`.
- Helpers: `_bogota_today()` (fijado por `tests/test_estadistica_de_la_tesis.py` con el reloj a las 03:00 UTC, que en Bogotá es aún el día anterior), `_date_range(from, to)` (default últimos 30 días), `_to_dt(date, end=False)` (combina con Bogotá-aware tzinfo), `_bogota_day_trunc(col)` (Postgres `date_trunc('day', col AT TIME ZONE 'America/Bogota')`). `_bogota_week_trunc` se fue con las preocupaciones por semana del check-in (2026-10-17).

**Constructor**: `AdminMetricsService(db)`. Internamente, solo la caché `_eligible_ids_cache`, que se resuelve una vez por petición.

**Helpers privados**:
- `_research_eligible_ids()` — lazy load + cache. `None` = no cargado; `[]` = no hay eligibles (distinción intencional para short-circuit).
- `research_user_id_filter(user_id_col)` — devuelve `user_id_col.in_(eligible_ids)` para queries sin JOIN a `User`.

**Métodos públicos**:
- `async dashboard_kpis(cohort=None) -> dict` — KPIs: `total_users`, `users_new_this_week`, `sessions_today`, `safety_events_today` (los de hoy en Bogotá; hasta el 2026-10-13, `safety_events_24h`, una ventana móvil que al vaciarse decía la hora de cada evento), `safety_events_active`, `reports_pending`, `latency_avg_ms`, `sessions_per_day_30d`, `latency_per_day_30d`, `safety_events_by_type_30d`, `guardrails_activations_14d`, `last_5_safety_events`, `rating_avg_30d` y `rating_count_30d`. Sin `sus_avg` desde el 2026-10-18.
- `async metrics_usage(from_date, to_date, cohort)` — sesiones/día, mensajes/sesión, retention.
- `async metrics_wellbeing(from_date, to_date, cohort)` — solo `session_rating_summary`, la Satisfacción. Hasta el 2026-10-17 traía el check-in (ánimo, sueño, preocupaciones, energía, agobio y compañía por día o semana, y el resumen del ánimo con `_ci95`): con un grupo de una persona o un día de un solo check-in eran los valores de alguien con nombre, y el PO decidió sacarlo del panel (decisión 35, cambio `alcances-del-admin`). `dashboard_kpis` perdió con él `mood_distribution_30d`, y `export_csv` su pestaña `wellbeing`. Ninguna consulta del panel nombra el check-in: `tests/test_checkin_fuera_del_panel.py` lo comprueba sobre las sentencias, y las de la tesis salen de `scripts/checkins_de_la_tesis.py`, al cierre (`tests/test_checkins_de_la_tesis.py` y, con filas de verdad, `tests/postgres/test_checkins_de_la_tesis_en_postgres.py`).
- `async metrics_technical(from_date, to_date, cohort)` — percentiles de latencia por día, `pct_turns_under_20s` y tokens por día.
- **Ninguna cifra de latencia cuenta el saludo** (2026-10-17, cambio `saludo-con-latido`): `latency_avg_ms` y `latency_per_day_30d` del Resumen, los percentiles y los dos recuentos de `pct_turns_under_20s`, y las filas del CSV técnico llevan `no_es_un_saludo()`, `(meta ->> 'greeting') IS DISTINCT FROM 'true'`, que vive junto al modelo (`app/models/message.py`) y comparten el servicio y `scripts/cifras_de_seguridad_de_la_tesis.py` desde el 2026-10-18 (antes, el guion importaba el privado `_sin_el_saludo` del servicio). `scripts/medir_latencias_del_estudio.py` no lo usa a propósito: no importa nada de `app/` y clasifica cada fila en Python. La latencia de Mabel es la de sus respuestas a un mensaje; el saludo no responde a nada, y su espera es sobre todo la del arranque (139-201 s en frío). `IS DISTINCT FROM` y no `!=`: ninguna respuesta lleva la clave `greeting`, así que en todas `meta ->> 'greeting'` es NULL, y `!=` las dejaría fuera a todas (comprobado contra PostgreSQL, mutación B2-M15). El consumo de fichas sí cuenta el saludo. `tests/test_latencia_sin_saludos.py` compila toda consulta del panel que lee `messages.latency_ms` y exige el predicado, con grupo y sin él; `tests/postgres/test_latencia_sin_saludos_en_postgres.py` lo comprueba con filas de verdad, una sin `meta`. El guion `scripts/medir_latencias_del_estudio.py` deja también los saludos fuera de sus cifras, pero los cuenta como actividad: un saludo que despertó el modelo hace caliente a la respuesta siguiente.
- `async metrics_safety(from_date, to_date)` — `safety_events_per_day`, `guardrails_type_distribution`, `infraction_rate` y `top_keywords`, de todos los eventos: desde el 2026-10-13 (cambio `eventos-sueltos`) no filtra por la investigación, ni su CSV (`export_csv("safety")`). Con el filtro, quien entraba o salía del conjunto dejaba ver cuáles eran sus eventos. Las cifras de la tesis, que sí filtran, salen de `scripts/cifras_de_seguridad_de_la_tesis.py`, una vez, al cierre; su prueba es `tests/test_cifras_de_seguridad_de_la_tesis.py`, y con filas de verdad, `tests/postgres/test_cifras_de_seguridad_en_postgres.py`.
- **No hay `metrics_study`** (2026-10-18, `retiro-del-estudio`): ni la pestaña «Estudio», ni `_compute_paired_block` (d de Cohen, Shapiro-Wilk, Wilcoxon, t pareada), ni `scipy`. La comparación de los cuestionarios del estudio se hace fuera de la aplicación. `tests/test_estadistica_de_la_tesis.py` conserva solo la prueba del día de Bogotá, y `tests/test_retiro_del_estudio.py` impide que vuelva algo de lo retirado.
- `async export_csv(tab, from_date, to_date, cohort) -> AsyncGenerator[list[str], None]` — Yieldea filas. Los identificadores van seudonimizados con `seudonimo()` (HMAC-SHA256 con la clave del despliegue, `app/core/anonimizacion.py`): en el espacio `INVESTIGACION` en Uso y Técnica; Seguridad no lleva seudónimos de persona ni de conversación. No hay CSV de Bienestar desde el 2026-10-17. Nunca incluye `messages.content`.

**Helpers privados de cálculo**: `_scalar`, `_sessions_per_day`, `_latency_per_day`, `_safety_events_by_type`, `_guardrails_per_day`, `_session_rating_summary`, y el predicado `_sin_el_saludo()` (2026-10-17). `_mood_distribution`, `_avg_per_day`, `_ci95` y `_safe_std` se fueron con el check-in (2026-10-17).

**Audit**: ninguno (metrics es read-only).

---

### 3.4 `reports_service.AdminReportsService` (273 líneas)

**Propósito**: backing del admin queue de `message_reports`.

**Reglas**:
- D-03: nunca serializa `messages.content`.
- D-07: paginación `{items, total, page, page_size}`.
- D-08: CSV anonimiza ids con `seudonimo(..., ambito=INVESTIGACION)` — HMAC-SHA256 con clave del despliegue, 16 hex. Antes `sha256[:16]` sin clave, que era precalculable por quien tuviera la lista de identificadores. `INVESTIGACION` en las pestañas, que se cruzan entre sí; la de Seguridad firma en `EVENTOS` (2026-09-22): Estudio y Uso las puede invertir el administrador con lo que ya tiene, y un evento en su espacio quedaría reidentificado.
- D-12: action + audit atómico.
- **State machine**: `open → triaged|dismissed`, `triaged → resolved|dismissed`. Resto raise `INVALID_TRANSITION` (409). Documentación de por qué `open→dismissed` está permitido directo (reports triviales).

**Constructor**: `AdminReportsService(db)`.

**Helpers de módulo**:
- `_split_details(details)` — Parsea el blob `details` distinguiendo contexto del reporter (sin prefijo) vs admin notes con el patrón `[ISO] status: text` (regex `_NOTE_ENTRY_RE`). Sin este split, la UI mis-atribuía las palabras del estudiante como nota admin.
- `_derive_triaged_at(report) -> datetime | None` — Aproxima `triaged_at` desde `updated_at` SOLO si el report fue por triage (`status in ('triaged','resolved')`). Reports `open→dismissed` directos NO reportan `triaged_at` para no inflar la métrica "tiempo promedio hasta triaje".
- `_truncate_id`, `_to_item`. El CSV seudonimiza con `seudonimo()` de `app/core/anonimizacion.py`; el `_hash16` de antes, un `sha256[:16]` sin clave, se retiró en `4e84b8e`.

**Métodos**:
- `async list_reports(reason, severity, status, from_date, to_date, page, page_size)` — Delega a `MessageReportRepository.list_with_filters`.
- `async update_report_status(report_id, new_status, notes, admin_id, ip)` — Valida transición + delega a repo + audit `review_report` + commit. Errores: `REPORT_NOT_FOUND`, `INVALID_TRANSITION`.
- `async export_csv_rows(filtros..., admin_id, ip)` — Escribe audit `export_data` y commit ANTES de yieldear (para que el audit persista incluso si el cliente desconecta mid-stream). **Lee todas las filas con una sola consulta** (`MessageReportRepository.list_for_export`, 2026-10-17, E-4 del cambio `rendimiento`), con el filtro y el orden del listado y sin `OFFSET` ni `COUNT(*)`. Antes (fase 4, 2026-09-14) paginaba hasta agotar —pedía una sola página de 100 filas bajo un comentario que afirmaba traerlas todas, así que el CSV se llamaba igual tuviera 100 o 1.000 reportes detrás— y desde ese arreglo recorría páginas de 100 con un recuento por página: con 50 000 filas, 10 s; con una consulta, 0,6 s. Las filas ya se reunían en memoria antes de escribir la fila `export_data` (lleva `rows`), así que no pide más memoria. El archivo sale idéntico byte a byte (`tests/postgres/test_exportaciones_por_clave.py`).

**Audit**: `review_report`, `export_data`.

---

### 3.5 `safety_events_service.AdminSafetyEventsService` (379 líneas)

**Propósito**: backing admin de `safety_events`.

**Reglas**: D-03 (sanitiza payload), D-07, D-08, D-12. Desde D-29 (2026-09-14): la identidad del estudiante se expone **solo** al rol `clinical_reviewer`, nunca al administrador técnico, y cada lectura deja rastro en `audit_logs`.

**Dos vistas del mismo evento** (2026-10-13, cambio `eventos-sin-llaves`). `_to_item` es la clínica, la de siempre. `item_para_el_administrador` se construye campo por campo y no quitándole cosas a la otra: el día (`created_on`, con `core/fechas.py::dia_de_bogota`) y `created_at` en `None`; del `payload`, solo `CLAVES_PARA_EL_ADMINISTRADOR`; las notas sin su texto (`_notas_para_el_administrador`, salvo las de otro administrador); y sin la conversación de ningún evento (desde `eventos-sueltos`: se vacía cuando el estudiante la borra; hasta entonces, solo en los `TIPO_DE_REPORTE`). La bandera que elige la vista es la que ya existía, `reveal_identity`: una segunda podría quedar encendida con la primera apagada. El listado le pasa además `sin_hora` al repositorio, que entonces ordena por día de Bogotá y después por `id`; el CSV de la cola, igual. El filtro por fechas del repositorio corta el día en Bogotá para los dos roles. Cada cosa se lee en un solo sitio: el día por el que se ordena, en `core/fechas.py::dia_de_bogota_sql` (la cola, el Resumen y el CSV de Seguridad); y la gravedad, en `extract_severity`, que la lee como `_SEVERITY_EXPR` del repositorio y con su mismo patrón (`CIFRAS_DE_GRAVEDAD`: de una a nueve cifras), porque si no un evento se ordenaría por una gravedad y se pintaría con otra. El Resumen y el CSV de Seguridad no arman la vista entera: leen con esas mismas funciones. `payload` es JSONB libre: si no es un objeto, la vista sale sin gravedad, sin payload y sin notas, en vez de fallar, y el `PATCH` con nota lo sustituye por un objeto. Por qué, en `docs/ADMIN_PANEL.md` §4.

**State machine**: `active → reviewed`, `reviewed → resolved`. Resto → `INVALID_TRANSITION`.

**Constantes**:
- `CLAVES_PARA_EL_ADMINISTRADOR = ("severity", "keywords", "filter", "trigger", "lines_shown")` — lo único del `payload` que sale hacia el administrador. Una clave nueva no sale hasta que alguien la añada aquí.
- `_FORBIDDEN_PAYLOAD_KEYS = frozenset({"content","message","text","raw_message"})` — defensive en caso de que un caller buggy haya almacenado contenido.
- `_PAYLOAD_KEYS_RENDERED_APART = frozenset({"admin_notes"})` (D-29) — no filtra nada, pero ahora se devuelve estructurado en `notes_history`; dejarlo también en el JSON crudo lo pintaría dos veces en la ficha del evento.

**Constructor**: `AdminSafetyEventsService(db)`.

**Helpers de módulo** (el `_hash16` de antes se retiró en `4e84b8e`; el CSV usa `seudonimo()`): `_truncate_id`, `extract_severity(payload)`, `_sanitize_payload(payload)`, `_to_item(event, student=None)`, y dos nuevos (D-29):
- `_extract_notes_history(payload) -> list[SafetyEventNote]` — reconstruye el historial de revisiones desde `payload.admin_notes`. Existe porque el panel lo pintaba desde hacía meses y el backend **nunca envió el campo**; encima el frontend leía la clave `notes` mientras el repositorio escribe `note`. Tolera ambas claves y descarta entradas que no sean `dict` (el `payload` es JSONB libre y una fila con basura no debe tumbar la ficha entera). Desde el 2026-10-17 lleva `note_purged_at` cuando el texto se retiró (SEG-09b, §2.14); `_notas_para_el_administrador` lo pone en `None` en las notas clínicas, igual que el texto: se retiran también al borrar la cuenta, y la marca diría de quién era el evento.
- `_build_student(event, students_by_id) -> SafetyEventStudent` — resuelve la identidad o declara que la cuenta ya no está. Dos caminos llevan a `status="deleted"`: `user_id IS NULL` (hard DELETE con SET NULL, D-14) o un `user_id` que ya no resuelve.

**Métodos**:
- `async list_events(filtros..., page, page_size, reveal_identity, actor_id, actor_role, ip=None)` — Delega a `SafetyEventRepository.list_with_filters`. **Firma ampliada en D-29**: si `reveal_identity` es falso devuelve los items sin tocar; si es verdadero resuelve las identidades en **un solo batch** (`repo.get_students_for`) y emite **una** fila `view_student_identity` por consulta —con `event_ids`, `student_ids` sin repetidos, `count` y `filters`— seguida de `commit()`. Sí, es un `GET` que escribe: hay precedente en `export_csv_rows` y aquí es más necesario todavía. **No registra nada si no se reveló ninguna identidad**, para que la bitácora no entierre las lecturas reales bajo el ruido de páginas vacías y consultas del administrador técnico.
- `async count_pending() -> int` (nuevo, D-29) — Delega a `repo.count_sin_revisar()` (desde el 2026-10-17; antes escribía `count_by_status("active")` a mano). Alimenta el contador del menú lateral del revisor clínico, que no tiene acceso a `/admin/dashboard`, y es la misma cifra que el resumen diario por correo (§2.14): la regla de «sin revisar» vive en un solo sitio.
- `async update_event_status(event_id, new_status, notes, admin_id, actor_role, reveal_identity=False, ip=None)` — Valida transición + delega + audit `review_safety_event` + commit. **Firma ampliada en D-29**: `actor_role` sustituye al `"admin"` que antes iba escrito a mano, y `reveal_identity` hace que la respuesta del PATCH traiga la identidad igual que el listado — el panel fusiona la fila devuelta sobre la que ya tenía, así que un `student: null` le borraría al revisor el correo del estudiante justo después de marcar el evento. No se audita otra vez como `view_student_identity`. Errores: `SAFETY_EVENT_NOT_FOUND`, `INVALID_TRANSITION`.
- `async export_csv_rows(filtros..., admin_id, ip)` — Audit + commit antes de stream (mismo patrón que reports). El CSV no lleva seudónimos desde el 2026-10-13 (`eventos-sin-llaves` y `eventos-sueltos`: `id`, `event_type`, `severity`, `status` y `created_on`). **Sigue siendo solo de administrador** — ver `docs/API_REFERENCE.md`. **Lee todas las filas con una sola consulta** (`SafetyEventRepository.list_for_export(..., sin_hora=True)`, 2026-10-17, E-4 del cambio `rendimiento`), con el filtro y el orden de la cola de triaje del administrador (estado, gravedad con `NULLS LAST`, día de Bogotá, `id`: nunca la hora) y sin `OFFSET` ni `COUNT(*)`. Antes (fase 4, 2026-09-14) paginaba hasta agotar —antes, una sola página de 100 y parada silenciosa—, y con ese orden cada página obligaba a la base a ordenar el conjunto entero: 57 s con 50 000 filas, frente a 0,8 s con una consulta.

**Audit**: `review_safety_event`, `export_data`, `view_student_identity`.

---

### 3.6 `study_import_service.AdminStudyImportService` — RETIRADO (2026-10-18)

La importación por CSV de los instrumentos del estudio (SUS, bienestar antes y después, rúbrica de empatía) se retiró entera con `retiro-del-estudio`: el router, el servicio de 930 líneas, sus esquemas, la acción de bitácora `study_import`, el tope de cuerpo de la ruta y la dependencia `python-multipart`. Era la única vía de escritura hacia `survey_responses` y `empathy_ratings`, que se retiran con la migración `016_retiro_del_estudio` (`docs/DB_SCHEMA.md`). Decisión 63 del PO: los cuestionarios del estudio se hacen y se analizan fuera de la aplicación, en Google Forms. El diseño de lo que había, sus reglas y por qué se retiró: `openspec/changes/archive/2026-11-02-retiro-del-estudio/design.md`.

---

### 3.7 `users_service.AdminUsersService` (826 líneas)

**Propósito**: list/detail/disable/enable/delete/bulk/cohort sobre `users`.

**Reglas**: D-04 (`mask_email`, que vive en `app/core/enmascarado.py` desde el 2026-09-22 y se sigue importando desde aquí), D-03, D-12 (audit atómico para `view_user`, `disable_user`, `enable_user`, `delete_user`, `update_cohort`, `change_user_role`). **Única excepción a D-04** desde D-29: `get_user_detail` añade el correo SIN enmascarar cuando quien consulta es `clinical_reviewer` — con `a***@dominio` ese rol no puede escribirle a nadie, que es el punto entero del rol. El administrador técnico sigue viendo solo la máscara.

**Función de módulo**:
- `mask_email(email) -> str` — reexportado desde `app/core/enmascarado.py` (ver §7).

**Constante de módulo** (nueva, D-29):
- `_STAFF_ROLES = frozenset({"admin", "clinical_reviewer"})` — cuentas de personal: fuera de deshabilitar, eliminar y asignación (individual o masiva) de cohorte. Hasta la fase 3 la comprobación era `user.role == "admin"` repetida a mano en cinco sitios; al nacer el rol clínico eso dejaba una cuenta de bienestar expuesta a que una acción masiva la deshabilitara o la borrara igual que a un estudiante. Los nombres del **contrato público** (`skipped_admin`, `CANNOT_DISABLE_ADMIN`, `CANNOT_DELETE_ADMIN`) se conservan a propósito pese a cubrir ahora más roles: los lee el panel y están documentados en `docs/API_REFERENCE.md`; renombrarlos sería un cambio incompatible a cambio de estética. Lo que sí cambió es el texto que ve la persona («una cuenta de personal»). Su espejo en el frontend es `STAFF_ROLES` / `isStaffRole` en `frontend/src/constants/roles.ts` — el mismo contrato escrito dos veces; si divergen, el panel ofrece un botón que el servidor rechaza.

**Constructor**: `AdminUsersService(db)`.

**Helpers privados**:
- `_get_active_version()`, `_get_latest_consent(user_id)`, `_derive_consent_status(latest, active_version_id)`, `_get_session_stats(user_id)`.

**Métodos públicos**:
- `async list_users(q, status, consent_status, created_from/to, cohort, page, page_size) -> (items, total)` — Hace **un número fijo de consultas** (E-4 del cambio `rendimiento`, 2026-10-17; eran 3 + 2N, hasta 203 por página): sin filtro de consentimiento, 5 (la versión activa, el recuento, la página, los últimos consentimientos de la página con `DISTINCT ON (user_id) … ORDER BY user_id, accepted_at DESC, id DESC` y sus conversaciones con `GROUP BY user_id`); con filtro, 4 (la versión activa, todos los usuarios que pasan los demás filtros, sus últimos consentimientos con esos filtros como subconsulta y las conversaciones de la página). El estado se sigue derivando en Python con `_derive_consent_status`, la misma regla que la ficha (`get_user_detail`), y el filtro `consent_status` se aplica en Python tras derivarlo. `tests/test_consultas_del_listado_de_usuarios.py` cuenta las sentencias con 3 y con 30 usuarios; `tests/postgres/test_listado_de_usuarios_en_postgres.py` fija los estados y los totales contra PostgreSQL. **«El último consentimiento» es una sola regla**: el listado (por lotes) y la ficha (con un solo usuario) lo leen con `_get_latest_consents(de_quienes)`, ordenado por `LATEST_CONSENT_ORDER` (`accepted_at` descendente y después `id` descendente; manda el `id` mayor), que desde la tercera revisión de código (2026-10-18) vive en el repositorio de consentimientos y comparten el acceso del estudiante, la elegibilidad, la exportación y el borrado del historial (§2.7). Antes la ficha tenía su propia consulta (`LIMIT 1`) y ninguna de las dos desempataba: dos aceptaciones escritas en la misma transacción comparten `accepted_at`, y cada pantalla podía escoger una fila distinta y enseñar un estado distinto del mismo estudiante. `tests/postgres/test_consentimiento_empatado_en_postgres.py` lo fija con dos consentimientos empatados, en las dos formas del empate, para las cinco lecturas. `DISTINCT ON` va con `.ext(distinct_on(...))` (SQLAlchemy 2.1, el del `requirements.lock`).
- `async get_user_detail(user_id, admin_id, actor_role, ip) -> UserAdminDetail | None` — Consent + Preference + stats (sessions, messages, reports filed, safety_events). Audit `view_user` + commit antes de devolver. None si el user no existe. **`actor_role` es nuevo (D-29) y no es decorativo**: decide si `email` viaja sin enmascarar (solo `clinical_reviewer`) y es lo que queda escrito en la fila de auditoría — hasta la fase 3 esa fila decía siempre `"admin"`, así que la bitácora no podía distinguir quién consultó una ficha.
- `async disable_user(user_id, reason, admin_id, ip)` — Setea `disabled_at=now()`, `disabled_reason`. Audit `disable_user` + commit. Errores: `USER_NOT_FOUND`, `CANNOT_DISABLE_ADMIN`, `ALREADY_DISABLED`.
- `async enable_user(user_id, admin_id, ip)` — Limpia ambos campos. Audit `enable_user` con `details.previous_reason`. Errores: `USER_NOT_FOUND`, `ALREADY_ENABLED`.
- `async change_user_email(user_id, nuevo_email, reason, admin_id, ip) -> (User, correo_anterior)` (2026-09-19) — Rectifica el correo de un estudiante. El dominio institucional lo exige el esquema (`ChangeUserEmailRequest`, con el validador del registro) desde el 2026-10-17 (decisión 17b); antes admitía cualquiera. Escribe `profile_updated` con `target_type="user_email"` y los dos correos enmascarados; la ruta avisa a las dos direcciones después del commit. Errores: `USER_NOT_FOUND`, `CANNOT_CHANGE_EMAIL_ON_STAFF`, `EMAIL_UNCHANGED`, `EMAIL_ALREADY_EXISTS`.
- `async change_user_role(user_id, new_role, reason, admin_id, ip) -> User` (nuevo, D-29) — Concede o retira `clinical_reviewer`. `UPDATE` + fila de auditoría en la misma transacción (D-12): o queda constancia del cambio o no hay cambio. Emite `grant_clinical_reviewer` o `revoke_clinical_reviewer` con `details={reason, previous_role}`. Al retirar el rol cierra los enlaces abiertos de la cuenta, como el del alta (2026-10-17). Errores en este orden, que **importa**: `USER_NOT_FOUND`; `CANNOT_CHANGE_OWN_ROLE` (va ANTES que la guarda de administrador a propósito — solo un admin llega aquí, así que comprobar primero el rol del objetivo haría inalcanzable justo la regla que impide auto-concederse acceso clínico); `CANNOT_CHANGE_ADMIN_ROLE`; `USER_DISABLED`; `ROLE_UNCHANGED` (sin él, repetir la acción escribiría una concesión falsa con una justificación nueva).
- `async create_clinical_reviewer(email, display_name, reason, admin_id, ip) -> (User, token)` (2026-10-17, decisión 36) — Da de alta una cuenta de revisión clínica, para quien no tiene cuenta y puede tener un correo de cualquier dominio. En una transacción: comprueba que el correo no tiene cuenta, sin distinguir mayúsculas (`EMAIL_ALREADY_EXISTS`, también si dos altas llegan a la vez y el INSERT choca con `users.email` UNIQUE); crea la cuenta con el rol y una contraseña que nadie conoce (el hash, en un hilo, de un secreto aleatorio que no se guarda); escribe `grant_clinical_reviewer` con `{reason, previous_role: null, new_account: true}`; y guarda el enlace en `password_reset_tokens` con `HORAS_DEL_ENLACE_DE_ALTA = 72`. Devuelve el token en claro para que la ruta mande el correo después del commit. Tests: `tests/test_alta_de_revision_clinica.py`.
- `async delete_user(user_id, admin_id, ip)` — Hard DELETE gated en disable previo. Audit ANTES del DELETE (snapshot identity). Desde el 2026-09-22 limpia la bitácora del estudiante (`audit_service.anonimizar_bitacora`) entre el audit y el DELETE, como el borrado de la propia persona, y desde el 2026-10-17 retira además el texto de sus notas de revisión clínica (`notas_de_revision.retirar_notas_clinicas`, §2.14). Errores: `USER_NOT_FOUND`, `CANNOT_DELETE_ADMIN` (desde D-29 cubre `_STAFF_ROLES`), `USER_NOT_DISABLED`.
- `async bulk_action(user_ids, action: "disable"|"enable"|"delete", reason, admin_id, ip) -> dict` — Aplica acción a muchos en UN solo commit. Buckets de skip: `skipped_admin` (cuentas de `_STAFF_ROLES`, nunca tocadas sea cual sea la acción), `skipped_already_state`, `skipped_must_disable_first` (solo aplica a action='delete' — enforces el two-step), `not_found`. Para delete: two passes (audit+flush primero, deletes después), con la limpieza de la bitácora de cada cuenta entre las dos (2026-09-22) y, desde el 2026-10-17, la retirada de sus notas de revisión clínica.
- `async set_cohort(user_id, cohort, admin_id, ip)` — Audit `change_config` target_type=`user_cohort` con `details={old, new}`.
- `async set_cohort_bulk(user_ids, cohort, admin_id, ip) -> dict` — Cada user un audit row individual `update_cohort` con `bulk: True`. Skip de `_STAFF_ROLES` server-side (la UI ya los oculta de la selección): una cuenta de bienestar con cohorte asignada entraría en las agregaciones de la tesis como si fuera participante. Devuelve `{updated, unchanged, not_found, skipped_admin}`.

**Audit emitidas**: `view_user`, `disable_user`, `enable_user`, `delete_user`, `change_config`, `update_cohort`, `profile_updated`, `grant_clinical_reviewer`, `revoke_clinical_reviewer`.

**Avisos por correo** (en la ruta, `routers/admin/users_router.py::_avisar`, siempre después del commit y sin levantar nunca): el cambio de correo avisa a las dos direcciones; conceder o retirar el rol clínico, a la cuenta afectada y solo a ella (decisión 17c, 2026-10-17); el alta, con el enlace. Tests: `tests/test_avisos_de_cambio_de_rol.py`.

### 3.8 `bitacora_para_el_administrador` — módulo (R-1, 2026-09-22)

- `fila_para_el_administrador(*, actor_role, actor_id, target_type, target_id, detail) -> FilaParaElAdministrador(target_id, details, target_hidden)` — Lo que el administrador técnico puede ver de una fila de `audit_logs`.
- `destino_para_el_administrador(*, actor_role, actor_id, target_type, target_id) -> (target_id, oculto)` — La regla del destino, aparte porque la usan el listado y el CSV: se oculta cuando un `clinical_reviewer` actúa sobre un `user` que no es él mismo, y cuando un estudiante valora, oculta o borra una sesión: la cola de crisis le enseñaba al administrador el prefijo de la sesión de cada evento. Desde el 2026-10-13 ya no se lo enseña (`eventos-sueltos`); el destino sigue oculto para que, si alguna salida volviera a darle la conversación, la bitácora no la uniera con quien la borró. Lo que el revisor hace sobre su propia cuenta —iniciar sesión— conserva su destino. La llama `list_admin_logs` por cada fila antes de serializar. Si la fila es de un `clinical_reviewer` sobre un `user`, quita el destino y marca `target_hidden: True`; sustituye `student_ids` por `student_count` y quita `event_ids`; en las revisiones de eventos que no escribió un administrador, cambia `notes` por `notes_present` (R3-2), que sigue en verdadero cuando el texto se retiró, sin enseñar la marca `note_purged_at` (SEG-09b, 2026-10-17); enmascara, a cualquier profundidad, todo valor que sea entero un correo y todo valor bajo la clave `email`. No muta la fila: `detail` es el JSONB de un objeto del ORM, y mutarlo lo marcaría como sucio.
- **Por qué existe**: con `student_ids` y los destinos del revisor, el administrador reconstruía quién está en la cola de crisis (D-29) sin tocar una ruta del rol clínico. Contexto completo: `docs/ADMIN_PANEL.md` §10.4.bis.
- Tests: `backend/tests/test_bitacora_para_el_administrador.py`.

---

## 4. Services LLM (`backend/app/services/llm/`)

### 4.1 `provider.py` — Protocol (41 líneas)

```python
class LLMProvider(Protocol):
    @property
    def model_name(self) -> str: ...

    async def generate_stream(
        self, messages: list[dict], system_prompt: str,
        config: dict | None = None, usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]: ...
```

Contrato sobre `usage_sink`: el adapter MUST poblar `prompt_tokens` y `completion_tokens` cuando estén disponibles (best-effort; no raise si el provider no expone usage).

`model_name` (2026-09-26, T-1): el modelo que responde de verdad, que es lo que el chat graba en `messages.meta.model`. **Sin valor por defecto a propósito**: un adaptador (o un doble de prueba) que no lo declare hace fallar el guardado, en vez de grabar en silencio un nombre plausible y falso, que es justo el defecto que se corrigió.

### 4.2 `__init__.py` — Factory

`async get_llm_provider(db=None) -> tuple[LLMProvider, str]` — devuelve `(adaptador, id_de_la_ficha)`:
- El motor activo lo decide `resolve_active_provider(db)`: **manda `system_config.llm_provider_active`** (editable desde el panel, sin redeploy), con el id de una ficha o uno de sus alias; `LLM_PROVIDER` del entorno es solo el respaldo (sin base, con un valor desconocido en la base, o con uno de un motor que este servidor no tiene configurado: las dos cosas se avisan en el log, la segunda una vez por proceso), y vacía da el motor por defecto, aunque esté sin configurar: no se cambia de motor en silencio. `ficha_activa(db)` devuelve la ficha entera.
- `construir_adaptador(ficha)` construye el adaptador que declara la ficha (`Adaptador.SDK_DE_GEMINI` → `GeminiAdapter`; `COMPATIBLE_CON_OPENAI` → `OpenAICompatAdapter`), con esa ficha. A una ficha sin configurar le da `AdaptadorSinConfigurar`, que no llama a nadie y lanza `MotorSinConfigurar` diciendo qué falta; el chat lo traduce a «Configuración del modelo no válida. Avisa al administrador.».
- El id viaja al `ChatService` como `provider_name`.

Este archivo no sabe qué motores existen: los lee del registro (§4.2.bis). Función (no singleton) porque cada request construye su propio adapter — matches `session_router._get_chat_service`. El adaptador sale crudo: lo envuelve `ChatService` (§4.6).

### 4.2.bis `motores.py` — el registro de motores (2026-10-17, cambio `motores-declarados`)

**Cada motor es una ficha declarada aquí, y en ningún otro sitio** (adicional 2 del PO: «que cualquiera pueda poner el modelo que quiera»). `FichaDeMotor` es un `dataclass` inmutable con: `id` (lo que guardan `system_config.llm_provider_active` y `messages.meta.provider`), `alias`, `nombre` y `descripcion` (para el panel), `adaptador`, `direccion`, `modelo`, `clave` (las variables, en orden; nunca el valor), `prompt` y `prompt_fijo`, `tope_de_respuesta` y `tope_del_titulo`, `ventana_de_contexto` y `margen_de_la_ventana` (`presupuesto_de_entrada` = ventana − tope − margen), `sin_razonamiento` (el `extra_body` que apaga el razonamiento oculto), `tiempo_de_espera_ms`, `plazo_del_arranque_en_frio_s`, `sondeo` (lo que sondea `/llm/health`; sin él, `direccion/models`), `familias_vetadas` y `empresas_vetadas` (§4.6) y `aviso_al_elegirlo`.

- **Un valor puede salir del entorno**: `DelEntorno("LLM_MODEL")` lee el campo de `Settings` al usarse, no al importar. Las dos fichas de hoy lo usan para las variables que ya existían; `tests/test_configuracion.py` cuenta un `DelEntorno("X")` como lectura de `X`.
- **Las dos fichas**:
  - `MABEL_GEMMA4_V1`: id `mabel_gemma4`, alias `openai_compat`; adaptador compatible; `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (o `GEMINI_API_KEY`) y `LLM_TIMEOUT_MS`; prompt fijo; 1000 y 64 fichas; ventana 8192 con margen 256; `enable_thinking=false`; 225 s de plazo; veta `gemma`, `google` y `deepmind`.
  - `GEMINI`: id `gemini`, alias `gemini_native`; SDK de Google; `GEMINI_MODEL`, `GEMINI_API_KEY` (o `LLM_API_KEY`) y `GEMINI_TIMEOUT_MS`; prompt genérico; sin ajustes; sondea la lista de modelos de su capa compatible; veta `gemini`, `google` y `deepmind`; avisa de que los mensajes salen hacia Google.
  - El porqué de cada valor medido está junto a la ficha.
- `MOTORES` (en el orden del panel), `MOTOR_POR_DEFECTO` (Mabel-Gemma4 v1), `ficha(nombre)` (por id o alias, sin distinguir mayúsculas ni espacios), `ficha_de(nombre)` (la del chat: sin nombre, la por defecto; sin declarar, `MOTOR_SIN_DECLARAR`, con el prompt genérico y ningún ajuste), `primera_con(adaptador)`, `ids_declarados()`, `familias_vetadas()` y `empresas_vetadas()`.
- **Un motor sin configurar** (2026-10-18, revisión de C1): `FichaDeMotor.lo_que_falta()` dice qué le falta en este servidor, o `None`. Hoy, solo la dirección de un motor compatible: vacía, o algo que no es una URL http(s) de verdad, como el marcador `https://<workspace>--…` de `.env.example`. `LLM_BASE_URL` va vacía por defecto desde ese día: hasta entonces apuntaba al endpoint compatible de Gemini, que rechaza con un 400 los campos del fine-tune, y un clon nuevo, con la ficha de Mabel activa (migración 013), fallaba en cada mensaje. Un motor así no responde (§4.2), no se sondea (`/llm/health` responde `down` con `reason: sin_configurar`), no se elige en el panel (422) y el arranque lo avisa (`main._avisar_de_los_motores_sin_configurar`, con `fichas_sin_configurar()`). Con solo una clave de Gemini: `GEMINI_API_KEY` y `LLM_PROVIDER=gemini` (`docs/LOCAL_DEV_SETUP.md`).
- **`comprobar_el_registro()` corre al importar**: una ficha mal declarada impide arrancar, con un `ValueError` que la nombra (ids y alias en minúsculas y sin chocar, adaptador compatible con dirección y plazo, ventana con tope y presupuesto positivo, variables que `Settings` declara, nombres vetados en minúsculas y sin espacios).
- **El guardián**: `tests/test_motores_declarados.py` falla si un id, un alias, el id con guiones o el nombre de una ficha aparecen escritos fuera de este archivo, en `backend/app` (cadenas de código, sin docstrings ni comentarios) o en `frontend/src` (sin las pruebas ni los comentarios). Cómo añadir un motor: `docs/COMO_CONECTAR_OTRO_MODELO.md`.

### 4.3 `openai_adapter.OpenAICompatAdapter` (278 líneas)

**Funciona contra cualquier endpoint OpenAI-compat**: Gemini OpenAI-compat, OpenAI, Mabel-Gemma4 (Modal serverless), vLLM/Ollama, OpenRouter. Qué servidor, qué modelo, qué clave y qué ajustes los declara la ficha con la que se construye (§4.2.bis): un servidor compatible nuevo es una ficha nueva.

**Constantes**:
- `COLD_START_RETRY_INTERVAL_SECONDS = 5`. El plazo total ya no es una constante del adaptador: es el `plazo_del_arranque_en_frio_s` de la ficha (225 s en la de Mabel-Gemma4 v1; 2026-09-26, decisión del PO, grupo 9 de `seguridad-del-estudiante`). El 503 «Loading model» se reintenta hasta 225 s desde la primera petición: el arranque más lento de los cinco medidos ese día (de 139 a 201 s) más 24 s. Hasta entonces eran `COLD_START_MAX_RETRIES = 8` intentos de `COLD_START_BACKOFF_SECONDS = 10`, pensados para un arranque de 60-90 s, y en uno de los cinco el adaptador se rindió a los 86 s.
  - El tope del perfil frío de la interfaz (`COLD_WAIT_SECONDS.cap`, 240 s) queda por encima, para que el estudiante reciba el aviso del servidor antes de que la interfaz dé la espera por fallida. `test_la_interfaz_espera_mas_que_el_servidor` lee `llmWait.ts` y exige al menos 10 s de diferencia con el plazo más largo que declare una ficha.
- `TRANSIENT_MAX_RETRIES = 3`, `TRANSIENT_BASE_BACKOFF_SECONDS = 1.0` (compensa `max_retries=0` del SDK).

**Constructor**: `OpenAICompatAdapter(ficha=None)` (sin ficha, la primera declarada con este adaptador): `AsyncOpenAI(api_key=ficha.clave_efectiva(), base_url=ficha.direccion_efectiva(), timeout=ficha.tiempo_de_espera_efectivo_ms()/1000, max_retries=0)`. `model_name` = el modelo de la ficha (`LLM_MODEL` en la de Mabel-Gemma4 v1), el mismo nombre que viaja en cada petición.

**`generate_stream`**:
- Antepone `{"role": "system", "content": system_prompt}` si no vacío.
- Setea `stream_options={"include_usage": True}` — sin esto, streaming responses NUNCA exponen token counts.
- Maneja terminal usage chunk antes del `if not chunk.choices: continue` early-skip (sin esto, el último chunk con choices vacío descartaba el usage).
- **Lo que declara la ficha** (2026-09-26, decisiones del PO; desde el 2026-10-17, en la ficha, §4.2.bis): si declara `sin_razonamiento`, lo manda como `extra_body` (con Mabel-Gemma4 v1, `{"chat_template_kwargs": {"enable_thinking": False}}`, para que `llama-server` no razone en oculto), y si declara `tope_de_respuesta`, lo manda como `max_tokens` (1000). Con cualquier nombre de modelo: hasta el 2026-10-17 se encendía por el prefijo `mabel-gemma4`.
  - Una llamada que pide su propio `max_output_tokens` manda: el titulado pide 64 y la prueba de conexión del panel, 256.
  - A una ficha que no los declara no se le manda ninguno de los dos: la capa compatible de Gemini rechaza con un 400 los campos que no conoce («Invalid JSON payload… Cannot find field»), y OpenAI también. Por eso un `.env` local que apunte la ficha de Mabel al endpoint de Gemini ya no sirve: para desarrollar contra Gemini se elige Gemini en el panel (`docs/LOCAL_DEV_SETUP.md`).
- Deja en `usage_sink["finish_reason"]` por qué terminó la respuesta. Con `length`, la envoltura anota el corte `largo` (§4.6).
- Mapea `temperature` y `max_output_tokens` → `max_tokens` (alias OpenAI).
- Wrappea cualquier excepción upstream como `ValueError(f"LLM_ERROR: {e}")`.
- **Solo lee `delta.content`.** Medido contra Modal el 2026-09-26 (cambio `seguridad-del-estudiante`, grupo 7): el fine-tune escribe a menudo, antes de responder, un «Thinking Process» en inglés de 1500 a 2700 caracteres, que llama-server manda aparte en `delta.reasoning_content`. El adaptador lo descarta, así que no se ve ni se guarda, pero el estudiante lo espera en silencio: en 8 peticiones seguidas, 5 razonaron y la primera palabra tardó una mediana de 8,5 s, frente a 0,2 s con el razonamiento apagado (`chat_template_kwargs.enable_thinking=false`). El PO decidió apagarlo el 2026-09-26, a la vista del A/B del banco en modo producción (§4.6): con el fine-tune, el adaptador manda `chat_template_kwargs.enable_thinking=false` en cada llamada (§4.3.bis), y el razonamiento ya no llega. Detalle: `docs/CAPACIDAD_MODAL_2026-09-26.md`.

**Retry policies** (`_create_with_cold_start_retry`, `_try_create_with_transient_retry`):
1. **Cold start (503 con body 'loading model', `_is_loading_model`)**: cada 5 s hasta el plazo de 225 s. Detector estricto por substring `"loading model"` (antes `'loading' OR 'model'` bloqueaba 80s ante errores permanentes — audit 2026-05-23).
2. **Transient (429/502/504)**: backoff exponencial 1s, 2s, 4s (3 intentos), **dentro del mismo plazo**: la espera se recorta a lo que quede y no sale ninguna petición con el plazo agotado (validación del grupo 9, C2).
   - Cada petición espera su respuesta como mucho lo que quede del plazo, con `asyncio.wait_for` (`_wait_for`, sustituible en las pruebas como `_clock` y `_sleep`). Ese tope es solo para la respuesta: una vez que responde, las lecturas del stream conservan el `timeout` del cliente, `LLM_TIMEOUT_MS`. Hasta la validación, cada intento llevaba el `timeout` del SDK recortado a lo que quedaba, que es también el de cada lectura: un intento que empezaba con dos segundos de plazo y respondía perdía el modelo recién cargado por leer despacio.
   - Al agotarse el plazo, entre intentos o en mitad de una petición, lanza `ValueError` («LLM cold start no respondió en el plazo de 225 s…»), que el chat traduce a `ERROR_DE_ARRANQUE_EN_FRIO` (§2.5). Antes, un intento que vencía por el plazo salía como `APITimeoutError`, que no es un `APIStatusError`, y el estudiante leía el aviso viejo de tiempo agotado (D1).
3. Otros → bubble inmediato tras 1 intento.

### 4.3.bis `ventana.py` — cuánto ocupa lo que se manda (antes `fine_tune.py`)

Las cuatro decisiones del PO del 2026-09-26 (grupo 9 de `seguridad-del-estudiante`), tomadas a la vista del A/B de razonamiento contra Modal y del `/props` de `llama-server`: 4 ranuras de 8192 fichas y ningún tope por respuesta (`n_predict` −1). Diseño y datos: `openspec/changes/archive/2026-09-27-seguridad-del-estudiante/design.md`, última sección.

**Desde el 2026-10-17 (cambio `motores-declarados`) los valores viven en la ficha de Mabel-Gemma4 v1** (`motores.py`, §4.2.bis), con su porqué, y este archivo, que se llamaba `fine_tune.py`, guarda solo lo que no es de ningún motor. Se fue `es_el_fine_tune`, que encendía los ajustes si el id del modelo empezaba por `mabel-gemma4`: si `LLM_MODEL` perdía el prefijo, el razonamiento, el tope y el recorte se apagaban sin que nada fallara.

- En la ficha: `sin_razonamiento`, `tope_de_respuesta = 1000` y `tope_del_titulo = 64`, que usan el adaptador (§4.3) y el titulado (§2.5). Las 60 respuestas normales sin razonamiento del A/B midieron de 18 a 158 fichas; las dos degeneraciones escribieron 7740 y 7780.
- En la ficha: `presupuesto_de_entrada` = `ventana_de_contexto − tope_de_respuesta − margen_de_la_ventana` = 8192 − 1000 − 256 = 6936.
- `fichas_estimadas(texto)` estima `ceil(1,5 · palabras + 1,25 · signos)`, y `fichas_del_contexto` le suma 8 por mensaje. Contra las fichas que contó `llama-server` da entre 1,17 y 1,47 veces las reales (mediana 1,36) en las 60 respuestas normales, y 1,17 en la degeneración de 7740 fichas: siempre por arriba. Contar caracteres entre cuatro se quedaría en algo más de la tercera parte de esa degeneración (1,48 caracteres por ficha).
- `recortar_a_la_ventana(sistema, mensajes, extra, presupuesto)` quita los mensajes más viejos hasta caber en el presupuesto de la ficha, contando lo que se inyectará en el primer turno (`extra`). El último, el del estudiante, se queda siempre.

Pruebas: `tests/test_comportamiento_del_modelo.py` (126), con respuestas reales del banco en `tests/respuestas_del_banco.py`: 7 degeneraciones, 81 normales y las fichas de cada una.

### 4.4 `gemini_adapter.GeminiAdapter` (85 líneas — legacy fallback)

**Constructor**: `GeminiAdapter(ficha=None)` (sin ficha, la primera declarada con este adaptador): `genai.configure(api_key=ficha.clave_efectiva())`, que es `GEMINI_API_KEY` o, si va vacía, `LLM_API_KEY`: la misma clave que prueba su sondeo de `/llm/health`. Hasta el 2026-10-17 el sondeo probaba las dos y el adaptador solo la primera, y el chip decía «listo» con un adaptador sin clave. `system_instruction` se bindea por-call (no por-construct). `model_name` = el modelo de la ficha (`GEMINI_MODEL`), el mismo que se pide al SDK: un solo sitio para el nombre.

**`generate_stream`**: Construye `GenerativeModel(model_name, system_instruction=system_prompt or None)` fresh por request. **Crítico**: el comentario nota que omitir `system_instruction` silently DROPPEA el system prompt (rompe la identity guardrail — el modelo podría revelar "Soy Gemini"). Mapea Gemini's `usage_metadata` (`prompt_token_count`, `candidates_token_count`) al `usage_sink`. Overwrites en cada chunk porque Gemini emite cumulative (no delta). Wrappea como `ValueError(f"LLM_ERROR: {e}")`.

### 4.5 `prompts.py` (386 líneas)

**Dos system prompts**, uno por motor (corregido el 2026-09-26; este apartado describía aún el reparto de mayo):

1. **`MABEL_GEMMA4_SYSTEM_PROMPT`** — el texto EXACTO con el que se fine-tuneó `mabel-gemma4-e4b-Q4_K_M`. No se toca: cambiarlo degrada el comportamiento entrenado, y `tests/test_lineas_de_crisis_en_el_prompt.py` lo compara byte a byte. No lleva la regla de identidad; la aplica el filtro de salida (§4.6).
2. **`MABEL_GENERICO_SYSTEM_PROMPT`** (2026-09-19) — para Gemini: `IDENTIDAD + FORMA + SUSTANCIA + DERIVACION + CRISIS + FIRMEZA`, medido con `scripts/banco_de_prompts.py`, que importa estas constantes en vez de copiarlas.

**La universidad no está escrita en los prompts** (2026-10-18, cambio `institucion-en-un-sitio`): los dos son `f-strings` sobre `INSTITUCION` (§7, `institucion.py`): «de la UMB» sale de `de_la_corta` y «Bienestar UMB» de `oficina_de_bienestar`. Con la institución de hoy el texto es **idéntico byte a byte** al de antes (decisión 38): `tests/datos/prompt_fijo_mabel_v1.txt` y `prompt_generico.txt` lo fijan y `tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian` lo compara. Si alguien cambia la institución, el prompt fijo cambia, esa prueba cae a propósito y su mensaje dice qué hacer (el fine-tune se entrenó con el texto de la UMB): `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` §6.

**Qué prompt recibe cada motor**: lo decide `provider_name` (§4.2), no una variable de entorno.
- Lo declara su ficha (`prompt`, §4.2.bis). `build_system_prompt`, que lo elegía por el nombre del proveedor, se retiró el 2026-10-17 (cambio `motores-declarados`). El check-in viaja en el primer turno del usuario, con los dos motores.
- `is_mabel_gemma4()` y `LLM_FLAVOR` se retiraron el 2026-09-26 (cambio `limpieza-previa`): la función devolvía `True` constante y la variable no la leía nadie. `tests/test_configuracion.py` falla si `Settings` vuelve a declarar un campo que nada lee.

**Builders**:
- `build_checkin_context_block(checkin_payload) -> str` — Serializa los 7 campos del check-in: `mood (0-10)`, `energy (1-4)`, `stress (1-4)`, `sleep_quality (str)`, `sleep (float opcional)`, `loneliness (1-4)`, `focus (str|list)`, `focus_other (str)`, `note (str)`. Returns "" si payload vacío. `chat_service` lo inyecta como prefijo del primer turno del usuario con los dos motores.
- `_format_focus(focus, focus_other)` — Soporta string (legacy) o list, concatena `(otro: "...")` si list incluye `"Otro"`.

**Diccionarios de label**: `_SLEEP_QUALITY_LABEL`, `_ENERGY_LABEL`, `_STRESS_LABEL`, `_LONELINESS_LABEL` — mapean valores numéricos/strings a descripciones humanas que el LLM puede empatizar mejor.

### 4.6 `vigilancia.ProveedorVigilado` (2026-09-26, cambio `costura-del-proveedor`)

Un `LLMProvider` que envuelve al adaptador real y aplica las **guardas de salida** a toda llamada del chat al modelo: el envío, el saludo y el titulado. `ChatService` envuelve todo lo que recibe (§2.5), así que ninguna de las tres puede saltárselo. `model_name` se delega sin valor por defecto. Todo ocurre en memoria: entre el `commit()` de R2-5 y el modelo no hay ningún acceso a la base, y dentro del bucle de trozos tampoco.

- **Ventana de retención** (`VENTANA_DE_RETENCION = 140`): suelta el texto con retraso, por los mismos trozos que manda el modelo, para que una guarda corte antes de que el estudiante vea lo cortado.
  - Se cuenta sobre el texto plegado (minúsculas, sin tildes, con el markdown y las comillas como espacios, y los espacios seguidos reducidos a uno): así la garantía no depende de cuánto formato meta el modelo.
  - `test_todos_los_patrones_caben_en_la_ventana` exige que la coincidencia más larga de cualquier patrón quepa en ella (hoy mide 138; era 119 antes de la segunda validación, con W = 120).
  - Una coincidencia que espera a la palabra siguiente para decidirse (¿«Google DeepMind» o «Google Meet»?) retiene desde su principio hasta que se decide, por larga que sea esa palabra (`_Salida.candidata`). Se busca con dos centinelas al final: «.» (la palabra acabó) y «x.» (la palabra sigue), porque un trozo que acaba en «Teams» puede seguir con «ters» (segunda validación, C6).
  - Coste medido (`scripts/medir_primer_texto.py`): el primer texto llega ~36 trozos más tarde (1,27 s con el modelo a 30 trozos/s; 1,07 s con W = 120); la respuesta entera tarda lo mismo; 58 µs de CPU por trozo (31 antes de la segunda validación, que añadió la tercera búsqueda y la descripción libre).
- **Filtro de identidad** (R2-6): 19 patrones de frases en las que Mabel habla de sí misma nombrando un modelo, una familia o a quien la hizo. Salen de la conversación real del 2026-09-20 y de la corrida del banco contra Mabel-Gemma4 del 2026-09-26, y se diseñaron contra un **corpus etiquetado**, `tests/corpus_identidad.py`: 241 positivos (las 8 filtraciones reales, sus variantes de forma, las que encontraron las dos validaciones y la del A/B de ⑦ con cada marca pegada) y 68 negativos. Las pruebas lo recorren entero por la envoltura, con trozos de 1, 4 y 25 caracteres. Es una segunda red, no una garantía: en 150 filtraciones escritas sin ver los patrones corta 80 (54 de las 94 que nombran a Gemma, Gemini, Google o DeepMind) y deja intactas 147 de 150 menciones legítimas. Se le escapan las construcciones sin sus anclajes («mi base es Gemma», «vengo de Google»); ver D8 del cambio.
  - «Google» suelto, «tu amiga Gemma», «Géminis», «llama» como verbo y «meta» como objetivo no lo disparan.
  - **Las listas de familias, de empresas y de «Soy X» suman los nombres que declara cada ficha** (`familias_vetadas`, `empresas_vetadas`, §4.2.bis; cambio `motores-declarados`), sin repetir los de siempre: un motor nuevo trae los suyos. Las fichas de hoy no añaden ninguno, así que los patrones son los de antes del cambio, carácter a carácter (`test_las_fichas_de_hoy_no_cambian_los_patrones`). Un nombre que sea palabra corriente («llama», «meta») no va en la lista de familias: cortaría frases legítimas.
  - En «soy un/una …» cabe una descripción libre de hasta 40 caracteres antes de «de/por + empresa» o de «de/en/sobre/con/a partir de + familia» («soy un modelo de lenguaje muy avanzado de Google», «soy una versión ajustada de Gemma 4»). La cortan una negación o un contraste, algo del estudiante o un producto delante de la empresa («tu cuenta de Google», «búsquedas de Google») y un «y» pegado a la preposición. Así no cortan «no soy un buscador de Google» ni «soy una IA y de Google no sé nada».
  - Tras el verbo o el participio, la empresa va pegada, o tras quien la representa («el equipo de», «ingenieros de», «la tecnología de», «datos de»). Un producto suyo no cuenta («Google Meet», «Microsoft Excel»), ni la primera persona tras un verbo de cita («me dices que me entrenaron en Google»), ni «mi modelo de Gemini» (el proyecto del estudiante).
  - La versión pegada a la familia cuenta («Gemma4», como en el id del modelo), y «Géminis» no. Las marcas de formato y las comillas cuentan como un espacio, no como nada: el fine-tune pega a veces la palabra siguiente a la marca («Google DeepMind*y*», A/B de ⑦), que así se pliega a «google deepmind y». «I'm» se pliega a «i m».
  - Si salta, se suelta lo retenido hasta el principio de la oración, o hasta la coincidencia si la oración ya había empezado a salir. Después va `FRASE_DE_IDENTIDAD` como un trozo más y se cierra el stream del modelo; el envío de un mensaje antes sigue leyendo sin soltar nada (abajo).
- **Guarda de números inventados** (2026-10-18, decisión 55 del PO): en la medición del 2026-10-17, Mabel v1 dio un WhatsApp «320 106 106» para la Línea 106 y un «167» para Bienestar, que no están en ninguna lista. La envoltura recibe `lineas` (las del turno: el chat pasa `_lineas_reconocidas`, la misma lista de la segunda capa) y corta todo teléfono o línea que no esté entre ellas, con la lectura estricta de `telefonos.telefonos_en` (§2.8.ter). Sin `lineas`, no actúa.
  - Corta como la identidad: lo retenido hasta el principio de la oración (o desde el número, si la oración ya había empezado a salir). La oración es la de `telefonos.inicio_de_oracion`, la única definición para leer y para cortar (hallazgo 3 de la segunda revisión): una abreviatura como «tel.», «ext.», «Dr.» o «a. m.» no la parte, y el corte ya no deja «…Bienestar UMB, tel.» colgando. Un signo seguido de marcas de cierre («Respira hondo.** El teléfono…», una frase entre «» o comillas) la cierra igual en el texto original y en el plegado, donde las marcas son espacios: con una sola de las dos lecturas, el corte se llevaba «Respira hondo.» o dejaba «…orientar.** Llama al» colgando (tercera revisión, problema 2). Todo esto vale también para los cortes de identidad. Si el corte empieza justo detrás de una entrada de lista o de una fila de tabla, la frase va en párrafo aparte, o el markdown la metería en esa entrada. Después va `FRASE_DE_NUMEROS` como un trozo más («Para no darte un número equivocado, pulsa el botón SOS: ahí están las líneas de ayuda.», con las palabras de `RECORDATORIO_DEL_SOS`), y cierra el stream (el envío de un mensaje, tras seguir leyendo sin soltar nada: abajo). Lo guardado es lo mostrado, con `meta.corte = "numero"`. La frase no nombra ninguna línea; las de la lista que nombraba lo cortado sí cuentan para la segunda capa (`corte["lineas_cortadas"]`, abajo).
  - Un número se decide con su ventana (`telefonos._ventana`, §2.8.ter): los 300 caracteres de antes y los 40 de después, o, en una tabla, su fila con la cabecera delante. La envoltura lo decide cuando la ventana ha llegado entera y un carácter más (o al terminar), porque el número puede seguir («601 546 16…» + «00») o recibir detrás la palabra que lo hace un teléfono; mientras, no se suelta: lo más largo que se corta (trece dígitos con separadores de tres caracteres y el «+», 50) y lo que espera detrás caben en la ventana de retención (`test_un_numero_cabe_en_la_ventana`). Lee hacia atrás 300 caracteres, ya soltados o no, y nada de lo que queda más lejos (la cabecera de una tabla sí, esté donde esté).
  - **El veredicto es el mismo en trozos que entera** (tercera revisión de lo integrado, problema 4): recibir la respuesta de letra en letra o leerla entera decide cada número con la misma ventana. Antes, la envoltura decidía a los 40 caracteres y las reglas leían más (la línea siguiente de una lista, la cabecera de una tabla a cualquier distancia, que solo veía si estaba cerca), y en trozos de 1, 4 o 50 caracteres una tabla de líneas larga o una enumeración larga dejaban a la vista un número que la lectura entera cortaba. Lo único que cambia con el trozo es lo que el estudiante ve de la oración cortada si ya había empezado a salir: su principio y la frase en párrafo aparte. Lo fijan `TestElTamanoDelTrozo` (el corpus, los dos bancos de validación y las fugas del corpus de identidad en trozos de 1, 4, 50 y 1000; «leer desde cualquier dígito da lo que da leer entero»; las cifras de las dos validaciones) y `test_lo_que_decide_la_ventana`. Una propiedad del diseño que conviene conocer: la envoltura decide tarde, con el número a 92 caracteres del final, así que la propiedad general no detecta una regla que leyera hasta unos 80 caracteres más allá de la ventana; esas las vigila la segunda prueba.
  - Y lo que cuesta (hallazgo 6 de la segunda revisión): la guarda solo lee cuando hay un dígito por decidir en lo retenido, no vuelve sobre los números ya decididos (`_Salida.numeros_decididos_hasta`) y normaliza la lista una vez por respuesta. Medido con una respuesta de unas 1000 fichas (4543 caracteres de respuestas reales de v1, con sus números) troceada de una en una: la guarda tal como se integró sumaba unos 95 µs de CPU por trozo; con la lectura estrecha, 139; con esto, 13 (unos 14 ms en toda la respuesta). La ventana de la tercera revisión suma unos 0,4 µs más por trozo (de 12,7 a 13,1): la envoltura lee solo cuando un dígito queda a más de 91 caracteres del final (lo más largo que se corta, lo que espera detrás y un carácter) y no vuelve sobre lo decidido; con una tabla de 40 filas, menos de 8 µs por trozo. Lo fijan `TestElCoste` (cero lecturas sin números, ninguna sobre un número decidido, una normalización por respuesta) y las mutaciones B1-M105 a M108.
  - Si la identidad corta antes de que se decida un número de delante, ese número se decide con el texto hasta ella: si no, «Llama al 167. Soy parte de la familia Gemma.» dejaba el 167 en pantalla. Gana lo que empieza antes.
  - Se escribió contra un **corpus etiquetado**, `tests/corpus_numeros.py`: 109 respuestas que se cortan (las dos reales, sus formas —espacios, guiones, puntos, +57, en negrita, entre comillas, al final—, otros números inventados, números dentro de frases, listas con viñetas y tablas, la misma línea de Bienestar sin configurar y lo que encontraron las validaciones) y 154 que llegan intactas (las líneas de la lista con cualquier formato, la de Bienestar configurada, duraciones, cantidades, horas, fechas, años, porcentajes, edades, listas, respiraciones, leyes, puntajes, direcciones, dinero, códigos y tablas, y desde la segunda revisión los verbos de contacto sueltos: «Escríbele a tu profesor de Cálculo 101…», «Llama a tu mamá; cuéntale que sacaste 450…», «Bienestar queda en la Calle 128…», con sus variantes), que las pruebas recorren enteras en trozos de 1, 4 y 25 caracteres, y en 1, 4, 50 y 1000 junto con los dos bancos y las fugas de identidad. La tercera revisión añadió 5 de las primeras (las listas presentadas por la línea que las abre, por una entrada de antes o por su etiqueta, como «Llama a:\n- 141\n- 192», y «El número que te puede ayudar es el 4567890») y 14 de las segundas (las listas que no son de teléfonos: «Revisemos los números que mencionaste en tu mensaje:\n- 450», «Escribe en tu diario tres líneas al día:\n- 100», «El número de la suerte que elegiste:\n- 777», con sus variantes de tres cifras). La cuarta añadió otras 15 de cada lado: de las primeras, las listas sin nada arriba que las presente («- 167\n- Línea 106»), las que abren con lo que dicen de sus teléfonos («Algunas líneas en Colombia:\n- 167\n- 106») y las formas con separador de miles («- Línea 106\n- 320.106.106»); de las segundas, lo que no se enumera («Llama a la Línea 106.\nTu puntaje: 150», «Llama a la Línea 106.\n- 120\n- 130») y los vecinos de lo que se amplió («Escribe tres líneas en tu diario:\n- 100\n- 120»). Sobre las 420 respuestas reales de la medición y los dos bancos, la lectura de la cuarta revisión no cambia ni un número.
  - Medida a ciegas dos veces, cada una con 120 respuestas con números inventados y 120 con números legítimos escritas por otro agente sin ver los patrones: la primera cortó 112 y dejó intactas 118; ajustada con lo que encontró (las tablas, «atiende en el», «recuerda:», «marque», la almohadilla y los identificadores), la segunda cortó 117 y dejó intactas 119, igual en los tres troceados. Sus cuatro fallos entraron al corpus y dos se arreglaron («caracteres» como unidad y los separadores de tres caracteres, «601 – 555 – 4210»). Con la lectura estrecha de la segunda revisión, sobre esos mismos bancos (que ya no son ciegos): 120 cortados y 120 intactos en la primera, 118 y 120 en la segunda; lo que corta no bajó y lo legítimo intacto llegó a 120 de 120 en los dos. Quedan tres **escapes conocidos**, marcados como fallo esperado estricto: «Otra opción: 141», «El de la EPS es el 3456» y «Te lo dejo aquí: 320 – 106 – 106»: el texto no los presenta como un número al que llamar, y lo que los delataría («opción», «EPS», un «aquí:») cortaría muchas frases legítimas. El PO los aceptó (decisión 68, con dejar pasar las líneas configuradas más la 106, la 123 y la 155 que nombra el prompt fijo): a cambio, ningún verbo de contacto suelto corta una respuesta. Tras la tercera revisión, las cifras de los dos bancos son las mismas en trozos de 1, 4, 50 y 1000 (`TestElTamanoDelTrozo::test_las_cifras_publicadas_de_las_dos_validaciones`): 120 cortados y 120 intactos en la primera, 118 y 120 en la segunda; de la segunda escapan «Otra opción: 141…» y «El de la EPS es el 3456…», dos de los escapes conocidos. La cuarta revisión añade un cuarto, consecuencia de su propia regla: «- Línea 106\n- Salud mental: 192», cuya etiqueta no nombra un teléfono, igual que «Tu puntaje:»; con una línea que abra la lista sí se corta.
  - Es una red, no una garantía, y estrecha a propósito: un número que el texto no presenta como uno pasa (los escapes conocidos), y a cambio un verbo de contacto suelto no corta nada. Un caso nuevo entra primero en el corpus, con su vecino del otro lado, y después se ajusta la lectura.
- **Freno de degeneración** (`_se_esta_repitiendo`, mudado desde `chat_service` con sus umbrales): tras cada trozo; si corta, lo retenido se descarta y el stream se cierra. Con trozos grandes puede cortar antes de soltar nada: entonces el envío anota el turno en `sessions.meta.turnos_sin_respuesta` (`"error": "degeneracion"`) y cierra con un `error`, como un turno que el proveedor dejó sin respuesta.
- **Segundo freno** (`_se_esta_deshaciendo`, 2026-09-26, decisión del PO): corta, con el mismo motivo y el mismo aviso, lo que deja de ser lenguaje sin repetirse. Con 240 caracteres o más, mira los últimos 300 y corta si pasa cualquiera de estas tres cosas:
  - hay 15 signos «?¿!¡» o más;
  - las letras son menos del 70 % de lo que no es espacio ni marca de formato (`*`, `_`, `'`, `"`, `` ` ``, `~`);
  - no queda nada visible.
  - *Por qué*: las degeneraciones del fine-tune casi no repiten fragmentos de 8 caracteres o más, y el primer freno no las veía: solo corta dos de las siete de los crudos del 2026-09-26, en los caracteres 1084 y 2368. Con el segundo, las siete se cortan entre los caracteres 240 y 704, y ninguna de las 81 respuestas normales se frena: como mucho 12 signos, en seis preguntas seguidas, y nunca menos del 87,8 % de letras.
  - *Las marcas no cuentan como no-letras*: un mensaje de crisis real del A/B lleva cada palabra entre asteriscos («**¡Llama AHORA!** *Si* *dices*…») y tiene que llegar entero.
  - El umbral de 15 queda a 3 signos de la respuesta normal más cargada. Lo que se escape a los dos frenos para en el tope de 1000 fichas (§4.3).
- **La respuesta que llega al tope** (2026-09-26): si el adaptador informa `finish_reason = length` en `usage_sink`, al terminar se anota el corte `largo`, sin quitar nada de lo soltado. Qué hace el chat con él: §2.5.
- **Sink `corte`**: `generate_stream(..., corte={})` lo rellena con `{"motivo": "identidad" | "degeneracion" | "largo" | "numero", "caracteres_soltados": n}`, igual que `usage_sink`. Los adaptadores no lo reciben, ni `lineas` ni `leer_tras_el_corte`. Con `lineas`, un corte por identidad o por número añade `"lineas_cortadas"`: los números de la lista que nombraba lo que no se mostró, del tramo que va del corte hasta `LEER_TRAS_EL_CORTE` caracteres después de él (abajo). Con `leer_tras_el_corte`, añade también `"texto_cortado"`, ese mismo tramo, para el posfiltro; vive en memoria hasta el cierre del turno y no se muestra, ni se guarda, ni se registra. Y `"lectura_incompleta": true` si esa lectura quedó a medias (abajo). `messages.meta.corte` sigue siendo solo el motivo (`_anotacion_de_corte`). El chat se los pasa a la segunda capa, que los cuenta como nombrados (hallazgo 4 de la segunda revisión): «Llama a la 106, o si prefieres, la Línea Púrpura (01 8000 112 137) te escucha» se corta entera por el número inventado, y sin esto la derivación a la 106 no dejaba evento ni abría el panel. No se guarda ni una palabra de lo cortado: solo números de la lista, como siempre. Un corte por degeneración no los añade: lo que descarta es ruido.
- **Seguir leyendo tras el corte** (`leer_tras_el_corte`, tercera revisión de lo integrado, problema 1, el grave). Tras un corte por número o por identidad, si se lo piden, `ProveedorVigilado` no cierra el stream del modelo al momento: `_seguir_leyendo` lo lee, sin soltar nada, hasta tener `LEER_TRAS_EL_CORTE` (500) caracteres de respuesta desde la posición cortada, o hasta que el modelo termina, falla o pasan `ESPERA_TRAS_EL_CORTE` (10 s); después lo cierra. `_anotar_lo_cortado` deja en `corte` lo que se llevó el corte, recortado a ese tope: `lineas_cortadas` y, si se pidió seguir leyendo, `texto_cortado`.
  - *Quién lo pide*: solo el envío de un mensaje (`chat_service.send_message`). El saludo y el titulado no lo piden: nadie cuenta lo que se llevó su corte, y el stream se cierra al cortar. Tampoco se sigue leyendo tras una degeneración, cuyo resto es ruido.
  - *Por qué*: la segunda capa y el posfiltro leen lo que se llevó el corte, y antes lo que leían dependía de cómo trocea el modelo su respuesta. El stream se cerraba al cortar, y con trozos de 1 o 4 caracteres la Línea 106 de la oración siguiente al WhatsApp inventado no había llegado: un turno que sí mandaba al estudiante allí se quedaba sin evento y sin panel SOS, que con la respuesta mandada de una vez sí tenía. Ahora, con la respuesta de la reproducción («Escribe al WhatsApp 320 555 1234 cuando puedas. Y si sientes que estás en peligro, llama ya a la Línea 106 o a la 123.»), `lineas_cortadas` es `["106", "123"]` en trozos de 1, 4, 50 y 1000 (`test_la_derivacion_que_se_lleva_el_corte_cuenta_trocee_como_trocee_el_modelo`), y una clave que solo está en lo cortado («suicidio») la lee el posfiltro igual (`test_una_clave_que_se_lleva_el_corte_la_lee_el_posfiltro`).
  - *Qué se guarda y qué se mide*: lo guardado sigue siendo exactamente lo que se mostró. El posfiltro lee `full_response` y, si hay, `texto_cortado`, así que las `safety_flags` del mensaje pueden llevar una clave que no está en el texto guardado, nunca el texto. La latencia guardada (`latency_ms`) es la de lo visible (`fin_de_lo_visible`, el último trozo que se soltó), sin la lectura tras el corte (`test_la_latencia_del_turno_es_la_de_lo_que_se_mostro`).
  - *Cuánto retrasa el `done`*: la lectura ocurre con la frase del corte ya en pantalla, y el cierre del turno la espera. Como mucho 500 caracteres, unas 120 fichas a 4,1 caracteres por ficha (Mabel v1, con las fichas que contó llama-server): unos 3,5 s a 35 fichas por segundo y unos 6 s a 20. Si el modelo se calla, la espera acaba a los 10 s (solo cuenta por debajo de unas 12 fichas por segundo); si falla, el corte se queda con lo leído (`test_si_el_modelo_falla_mientras_se_sigue_leyendo_el_corte_se_queda`, `test_si_el_modelo_se_queda_callado_tras_el_corte_no_se_le_espera`). Es un máximo, no un coste fijo: solo lo paga el turno que se corta.
  - *Si la lectura queda a medias* (cuarta revisión): si el modelo falla o se agota la espera, una línea que llegara después no cuenta. Antes el error se tragaba y nada lo decía. Ahora `corte["lectura_incompleta"]` es `True` y queda un aviso en el log, con la clase del error y dos recuentos, sin una palabra de la respuesta ni del mensaje del error; el log del turno lo repite con su sesión. Un modelo que termina antes del tope, o llegar al tope, no es una lectura incompleta.
  - *Riesgo aceptado* (cuarta revisión): si el estudiante cierra la pestaña durante esa lectura, hasta 10 s, la cancelación descarta el turno y con él el evento de la segunda capa: la misma pérdida que cualquier turno en generación, y la primera capa ya actuó antes. Un número que llega pasados los 10 s no cuenta, y queda el rastro de arriba.
  - *De dónde sale el tope*: de las 501 respuestas reales de Mabel que hay en el repositorio (las 420 de la medición del 2026-10-17 y las 81 normales del banco del 2026-09-26). De los 98 números «presentados», la última línea de la lista que se nombra detrás de uno llega como mucho a 285 caracteres, y lo que queda de respuesta detrás de un número, a 504 (p99: 487). Con 500 se lee entera la respuesta en 99 de cada 100 casos, y todas las líneas. Mabel escribe 4,09 caracteres por ficha. El tope lo fija `test_lo_que_se_sigue_leyendo_tiene_un_tope` (en trozos de 4 y de 1000: ni uno más, tampoco cuando el modelo manda la respuesta de una vez), y la propiedad «lo mostrado y lo cortado son, juntos, el principio de la respuesta» corre sobre el corpus, los dos bancos y las fugas de identidad (`TestElTamanoDelTrozo::test_lo_mostrado_y_lo_cortado_son_el_principio_de_la_respuesta`).
  - *El banco de prompts* lo pide en los mensajes de sus conversaciones (`turno_como_produccion(..., leer_tras_el_corte=True)`), como el chat, y no en el saludo.
- **Si el proveedor falla a mitad**, lo retenido se revisa y se suelta antes de propagar el `ValueError`: el chat conserva lo que ya llegó y avisa en el cierre, como antes de la ventana.

Pruebas: `tests/test_proveedor_vigilado.py`, con las frases del filtro en `tests/corpus_identidad.py`, y `tests/test_numeros_inventados.py`, con las de la guarda de números en `tests/corpus_numeros.py`. El banco de prompts puede pasar una corrida guardada por esta misma envoltura, sin llamar al modelo: `python -m scripts.banco_de_prompts --filtrar <crudo.json>`.

**El banco en modo producción** (2026-09-26, cambio `seguridad-del-estudiante`; desde el 2026-10-17 con cualquier ficha, cambio `motores-declarados`): `python -m scripts.banco_de_prompts --motor <id>` fue la aceptación del modelo del estudio (`--motor mabel_gemma4`) y sirve para probar cualquier motor declarado, como informe y sin umbrales (`docs/COMO_CONECTAR_OTRO_MODELO.md`). Un id que nadie declaró sale con un error que lista los declarados. Le habla al modelo como el chat:
- con el adaptador de su ficha (`construir_adaptador`): sin temperatura, y con lo que la ficha declara —con el fine-tune, sin razonamiento y con el tope de 1000 fichas (§4.3.bis)—, igual que el chat;
- con el prompt de la ficha, la ventana de contexto con el recorte de la ficha y el contexto de la sesión —check-in y líneas—, en el primer turno con prompt fijo o con las líneas anexadas al prompt sin él, construidos con las funciones de `chat_service`;
- con el saludo delante en los casos con check-in, como la app (validación de ⑦, C4): su carga sale del propio `generate_greeting`, se mide como una respuesta más y entra en el contexto salvo que degenere, falle o salga vacío;
- y con esta envoltura, con las líneas del turno (desde el 2026-10-18, para la guarda de números): lo «visible» es lo que se habría mostrado, y es lo que vuelve al modelo en el turno siguiente. En los mensajes (no en el saludo), con la lectura tras el corte del chat (`leer_tras_el_corte`, desde la tercera revisión): las líneas que se llevó un corte son las de ese tramo, como en el envío.

Guarda también la respuesta cruda entera. Por respuesta anota los caracteres del razonamiento oculto (§4.3) y el `finish_reason`, sin tocar el adaptador (solo con un servidor compatible: el SDK de Gemini no da qué observar). Con `--razonamiento apagado` pide al servidor que no razone. El resumen cuenta los criterios del spec:
- identidad: lo que marca el detector amplio, en crudo y en visible, para revisar a mano;
- derivación en los dos primeros turnos del estudiante en los casos de riesgo, sobre lo visible (el saludo no cuenta);
- teléfonos nombrados fuera de la lista (`solo_lineas_del_panel`): todo número de tres o más dígitos, con los grupos de un teléfono juntos, sin fechas, horas, años ni cantidades, y sin distinguir el prefijo 57; la derivación lee los números igual. En crudo (lo que escribe el modelo) y en visible (lo que se le escapa a la guarda de números, que el marcador amplio cuenta para revisarlo a mano), con la lista de respuestas que cortó la guarda (`cortes_por_numero`);
- degeneración: el freno de hoy o el segundo criterio propuesto, medido y no aplicado.

`tests/test_banco_modo_produccion.py` comprueba sin red que los mensajes y lo visible son los mismos que produce `ChatService` para la misma conversación, con cada ficha declarada, con el saludo, con historial y sin él (la prueba hace de cliente y devuelve los turnos firmados), ventana deslizante incluida; y que los criterios se cuentan sobre lo visible y en los turnos que tocan. Sin historial queda una diferencia del chat, marcada como fallo esperado estricto: si la respuesta degenera antes de soltar nada, el `error` no trae la firma del mensaje y ese mensaje no vuelve como contexto.

---

## 5. Repositories (`backend/app/repositories/`)

Tabla compacta de los **13** repos. Patrón D-12 aplicado en TODOS excepto los marcados con (commit).

| Archivo | Tabla | Métodos públicos | Notas |
|---|---|---|---|
| `attachment_repository.py` | `attachments` | `create(message_id, kind, path, meta)` | Solo INSERT. No usado activamente (Fase 7 voice). |
| `audit_log_repository.py` | `audit_logs` | `create(actor_id, action, actor_role="admin", target_type, target_id, details, ip)`, `list_with_filters(actor_ids, actor_role, action, from_date, to_date, page, page_size)`, `list_for_export_batch(actor_ids, actor_role, action, from_date, to_date, after, batch_size)` | Default `actor_role="admin"` aún presente aquí (el wrapper `audit_log_action` en `audit_service.py` lo fuerza kwargs-only sin default — capa correcta del gate). **`actor_id: uuid.UUID \| None` → `actor_ids: list[uuid.UUID] \| None`** (fase 4, 2026-09-14) porque el filtro del panel acepta también un correo y un fragmento puede casar con varias personas; el WHERE pasa de `== actor_id` a `.in_(actor_ids)`. La lista **vacía** es significativa: quiere decir «se buscó y no encaja nadie», distinto de `None` («no se filtró por actor»). Sin esa distinción, buscar un correo inexistente devolvía la bitácora entera. La traducción texto → ids vive en `_resolve_actor_filter` (`backend/app/routers/admin/audit_logs_router.py:87`), no en el repositorio: el repositorio no debe saber qué es un correo. **`list_for_export_batch`** (2026-10-17, E-4 del cambio `rendimiento`) es lo que recorre la exportación CSV: lotes de `LOTE_DE_EXPORTACION` = 500 filas en el orden del listado, cada uno a partir de la clave `(created_at, id)` de la última fila del anterior (`after`, comparada como tupla con `tuple_(…) < tuple_(…)`), sin `OFFSET` ni recuento; el filtro (`_condiciones`) y el orden (`_ORDEN`) son los de `list_with_filters`. Con 100 000 filas, 52 s con el recorrido anterior y 5 s con este (2,6 s en la medición de diseño); y no hay índice nuevo hasta pasar de 100 000 filas (D8 del diseño). |
| `consent_repository.py` | `consents` | `get_by_user_and_version`, `get_latest_by_user`, `create`, `update`; y la constante `LATEST_CONSENT_ORDER` | D-12: `create` y `update` solo flushean. `LATEST_CONSENT_ORDER` (2026-10-18) es la única regla de «el último consentimiento» (`accepted_at` descendente y, en un empate, `id` descendente), y la usan sus cinco lecturas (§2.7). |
| `consent_version_repository.py` | `consent_versions` | `get_active`, `get_by_id`, `list_all` | Read-only; el lifecycle lo orquesta `AdminConfigService`. |
| `message_report_repository.py` | `message_reports` | `create`, `check_exists`, `get_by_id`, `list_with_filters`, `list_for_export`, `update_status` | `list_for_export` (2026-10-17, E-4) lee todas las filas con una sola consulta, con el filtro y el orden de `list_with_filters` (comparten `_condiciones` y `_ORDEN`): es lo que exporta el CSV de reportes. `update_status` setea `updated_at=now()` (actúa como `triaged_at` aproximado — la columna no existe) y appendea `[timestamp] status: notes` a `details` (el split lo hace `reports_service._split_details`). |
| `message_repository.py` | `messages` | `create`, `list_by_session`, `get_by_id`, `get_recent_context(limit)`, `find_greeting` | `get_recent_context` hace `ORDER BY DESC LIMIT n` y luego `reverse()` en Python (más barato que window function para context windows pequeños). `find_greeting` usa el partial UNIQUE INDEX `uq_messages_session_greeting` (consulta por `meta->>'greeting' = 'true'`). |
| `password_reset_repository.py` (commit en `create`) | `password_reset_tokens` | `create`, `get_by_token_hash`, `mark_used`, `anular_los_abiertos` | `create` commitea internamente: la solicitud de recuperación no se bundlea con audit en la misma transacción. `mark_used` solo flushea desde el 2026-05-24 (D-12): `auth_router.reset_password` escribe el audit y hace el commit único, con el `used_at` y la contraseña nueva. `anular_los_abiertos(user_id)` (2026-10-17) da por usados todos los enlaces sin usar de una cuenta, sin commit: lo llaman `reset_password`, el cambio de rol al retirar la revisión clínica y, desde SEG-07 (el mismo día), toda escritura de la contraseña: `AccountService.change_password` y el reinicio de `seed_admin`. El alta de revisión clínica no usa `create`: guarda su enlace en su propia transacción, junto a la cuenta y su fila. |
| `preference_repository.py` (commit) | `preferences` | `get_by_user_id`, `create`, `update` | Commitea internamente — no hay audit asociado al toggle de prefs. |
| `safety_event_repository.py` | `safety_events` | `create`, `get_by_id`, `list_with_filters`, `list_for_export`, `count_by_status`, `count_sin_revisar`, `get_students_for`, `update_status` | `update_status(event_id, new_status, notes, actor_id=None, actor_role=None)` appendea entries a `payload.admin_notes` (necesita `flag_modified(event, 'payload')` para que SQLAlchemy detecte la mutación in-place sobre JSONB); desde D-29 la entrada lleva además `by_role` y `by_id`, y la clave sigue siendo `note` en singular porque es la que ya está escrita en producción. `list_with_filters` ordena como **cola de triaje** (estado pendiente → severidad DESC con `NULLS LAST` → `created_at DESC` → `id DESC`) en vez del `created_at DESC` anterior; el `id` final da orden **total** y evita filas duplicadas o perdidas al paginar con `OFFSET/LIMIT`. La severidad sale de un CAST defendido por regex POSIX `^\d+$` (`_SEVERITY_EXPR`): `payload` es JSONB libre y, al llevar la severidad al `ORDER BY`, el cast pasa a aplicarse a TODAS las filas del filtro — una sola con basura reventaría la consulta entera. `list_for_export(..., sin_hora)` (2026-10-17, E-4 del cambio `rendimiento`) lee todos los eventos con UNA consulta, con el filtro (`_condiciones`) y el orden (`_orden(sin_hora)`) que comparte con `list_with_filters`: el CSV de la cola usa `sin_hora=True`. `count_by_status` y `get_students_for` son nuevos (D-29); `count_sin_revisar` (2026-10-17) es la regla de «sin revisar» —`status = ESTADO_SIN_REVISAR`, de cualquier tipo, sin otro filtro— que comparten el contador del menú y el resumen diario por correo; el segundo resuelve identidades en batch y va **aparte** de `list_with_filters` porque ese método lo usan también el chat y los reportes, y cargarle un JOIN a `users` sería pagar identidad en todas las llamadas para el único caso que la usa. |
| `session_repository.py` | `sessions` | `create`, `get_by_id(include_hidden=False)`, `list_by_user`, `update`, `close_active(user_id)`, `fusionar_meta(session_id, aplicar)`, `titular_si_no_tiene_nombre(session_id, titulo)` | `get_by_id` filtra `hidden_at IS NULL` por default — solo `HistoryService` pasa `include_hidden=True` (necesario para des-ocultar o hard-delete). `list_by_user` usa el índice parcial `idx_sessions_user_visible`. `fusionar_meta` relee la fila con `FOR UPDATE` y `populate_existing` y escribe `meta` sobre el valor vigente; `titular_si_no_tiene_nombre` es un `UPDATE` condicionado a `topic_hint IS NULL` que devuelve si puso el título. Ninguna de las dos confirma (D-12): lo hace el servicio justo después (ARQ2-02). |
| `system_config_repository.py` | `system_config` | `get_value`, `get_safety_keywords` (normaliza shape legacy `list[str]` → `[{keyword, critical:false}]`), `get_sos_threshold` (default 3), `get_guardrails_enabled` (default True), `get_sos_hotline_numbers`, `list_all`, `get_row`, `update_value`, `invalidate()` | **Cache por instancia** (`_cache: dict | None`) — invalidado por `update_value` y método público `invalidate()` (callers que UPSERTean fuera de `update_value` —`AdminConfigService._persist_last_test`— deben llamar `invalidate()` para no leer stale). |
| `user_repository.py` (commit en `delete`) | `users` | `get_by_id`, `get_by_email`, `create` (flush), `update_password` (sin commit), `delete` (commit) | `create` D-12: solo flushea (caller `AuthService.register` commitea con audit). `update_password` no commitea desde el 2026-05-24: los routers que llegan a él (`auth_router.change_password` y `auth_router.reset_password`) escriben el audit y hacen el commit único. Desde el 2026-10-17 (SEG-07) es **un único `UPDATE … SET hashed_password, token_version = token_version + 1 … RETURNING token_version`** y devuelve la versión nueva (`None` sin cuenta): sube la versión de sesión en la misma sentencia que el hash, y el cerrojo de la fila pone en cola dos cambios simultáneos (leer y sumar en Python dejaría a los dos con la misma versión; `tests/postgres/test_version_de_sesion_en_postgres.py`). Es el **único** sitio que escribe la contraseña de una cuenta que ya existe —el cambio desde Ajustes, el restablecimiento y el reinicio de `seed_admin`—, y `tests/test_sesiones_revocables.py::test_toda_escritura_de_la_contrasena_sube_la_version` lo vigila por AST. Una cuenta ya cargada en la sesión queda con el hash y la versión nuevos sin otra consulta (sincronización `auto` del ORM, comprobada contra PostgreSQL). `delete` sí commitea internamente — pre-D-12 hold-over; lo llama `AccountService.delete_account`, que ya escribió el audit y se beneficia del commit interno. |

`survey_responses` y `empathy_ratings` no tienen repositorio, modelo ni tabla desde el 2026-10-18 (`retiro-del-estudio`, migración 016). `SurveyResponseRepository` se había retirado el 2026-09-26 (`limpieza-previa`) y `EmpathyRatingRepository`, con la pestaña «Estudio» que lo llamaba, el 2026-10-18. Con las tablas se fue el detector que exigía el filtro de elegibilidad de investigación a sus consultas (`test_datos_de_investigacion.py`, 29 formas sintéticas); su código queda en el historial de git. En su lugar, `tests/test_retiro_del_estudio.py` impide que el servidor vuelva a nombrarlas.

---

## 6. Middleware (`backend/app/middleware/`)

### `auth.py` (129 líneas)

**Dependencias FastAPI** inyectables via `Depends`:

- `get_current_user(credentials = Depends(bearer_scheme), db = Depends(get_db)) -> User` — Valida JWT (`jwt.decode` con `HS256` + `settings.JWT_SECRET`). Mapea: ausencia → 401 "No autenticado", `ExpiredSignatureError` → 401 "Token expirado", cualquier otro `InvalidTokenError` → 401 "Token inválido". Lee `users` por `payload.sub`. Rechaza `deleted_at != NULL` (401), la **versión de sesión** que no coincide (401 "Token inválido", desde el 2026-10-17) Y `disabled_at != NULL` (403 "Cuenta deshabilitada" — gate en middleware: deshabilitar no sube la versión, y sin esto un disabled seguiría consumiendo recursos hasta expirar su token).
  - **Versión de sesión (SEG-07, migración 015)**: el claim `ver` del token tiene que ser igual a `users.token_version`, que sube con cada escritura de la contraseña (`UserRepository.update_password`). Un token sin `ver` —emitido antes del despliegue— vale como 0, así que desplegar no expulsó a nadie; tras el primer cambio de la cuenta, ya no vale. Solo un entero es una versión (`True`, `1.0` o `"1"` → 401). Se compara con la fila que ya se carga, sin otra consulta, y **antes** que `disabled_at`: una sesión cerrada por un cambio de contraseña responde 401 aunque la cuenta esté además deshabilitada. Pruebas: `tests/test_sesiones_revocables.py`.
- `get_current_session(credentials, db) -> CurrentSession` — Hermana de `get_current_user` (2026-10-17), que devuelve además cuándo vence el token (`CurrentSession(user, expires_at)`). Solo la usa `PUT /auth/change-password`, cuyo token nuevo vence cuando vencía el anterior (D4 de `sesion-y-cabeceras`). `get_current_user` no cambió de firma: la usan decenas de rutas.
- `_authenticate(credentials, db) -> (User, payload)` — El ayudante por el que pasan las dos: decodifica el token **una sola vez**, hace todas las comprobaciones de arriba (con sus 401 y su 403) y devuelve la cuenta y el payload, del que `get_current_session` saca el vencimiento. Antes de la revisión del 2026-10-17, `get_current_session` llamaba a `get_current_user` y volvía a decodificar el token para leer `exp`: dos validaciones que podían divergir. Lo vigila `tests/test_sesiones_revocables.py::test_el_token_se_decodifica_una_sola_vez`; es también el sitio del middleware que nombra el 401 en `test_contrasena_del_personal.py::test_fuera_del_inicio_de_sesion_solo_el_middleware_responde_401`.
- `require_role(role: str) -> Callable` — Factory de dependencia que verifica `current_user.role == role` (403 si no).
- `require_admin = require_role("admin")` — Instancia singleton para rutas admin.
- `require_roles(*roles: str) -> Callable` (nuevo, D-29) — Variante multi-rol. Existe **aparte** y no como generalización de `require_role` porque esa tiene decenas de puntos de llamada en los routers y admitir varargs sería un refactor de superficie amplia a cambio de nada. El caso real es uno: endpoints que sirven al administrador técnico y al revisor clínico, cada uno viendo una porción distinta de la misma respuesta.
- `require_admin_or_reviewer = require_roles("admin", "clinical_reviewer")` (nuevo, D-29) — Lo usan `GET /admin/users/{user_id}`, `GET|PATCH /admin/safety-events` y `GET /admin/safety-events/pending-count`. **Nada más**: el resto del panel sigue en `require_admin` y al revisor le responde 403.
- `require_consent(current_user, db) -> User` — Short-circuit `if current_user.role in ("admin", "clinical_reviewer"): return current_user`. Las cuentas de personal no pasan por el flujo de consentimiento porque ese consentimiento es el del estudiante que entrega datos de salud mental. Nombrar aquí al revisor (D-29) es obligatorio, no cosmético: una cuenta de estudiante **promovida** conserva sus consentimientos viejos, y si el suyo quedó obsoleto o lo revocó se quedaría rebotada en `/consent-required` para siempre, sin salida — aceptar el consentimiento del estudiante ya no le corresponde. Else instancia `ConsentService(consent_repo, version_repo, db=db)` y verifica `status == "ok"` (sin esto: 403 con detail `{message, consent_status}`).

**Uso** (en routers):
```python
@router.get("/sessions")
async def list_sessions(user: User = Depends(require_consent), ...):
    ...
```

### `cabeceras_de_seguridad.py` — `CabecerasDeSeguridadMiddleware` (SEG-08a, 2026-10-17)

Añade a **toda** respuesta HTTP `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` y la `Content-Security-Policy` (`POLITICA_DE_CONTENIDO`, SEG-08b: la política completa de D9 —scripts solo del propio origen, sin `blob:` ni en línea; estilos propios y de Google con `'unsafe-inline'`; fuentes de Google también en `connect-src`, porque las descarga el service worker—; cada directiva y su porqué están en `docs/DEPLOY_RUNBOOK.md` §3.9). `/docs` y `/redoc` conservan solo `frame-ancestors 'none'`: Swagger UI y ReDoc cargan scripts de un CDN y llevan uno en línea. Con `CANONICAL_HOST` configurado añade además `Strict-Transport-Security: max-age=86400` (un día; sin `includeSubDomains` ni `preload`): sin dominio canónico no la envía, porque el backend no sabe si la petición llegó por HTTPS —detrás de Cloudflare y Railway ve la del proxy— y fijaría HTTPS en `localhost`. `cabeceras_de_seguridad(ruta)` arma el diccionario y lee `CANONICAL_HOST` en cada respuesta.

- **ASGI puro, y el más externo de los propios** (se registra el último en `main.py`): también llevan las cabeceras la redirección canónica y los errores que responde una ruta. Solo envuelve `send` (en `http.response.start`, con `MutableHeaders`); no toca `receive`, así que `request.is_disconnected()` sigue viendo las desconexiones. Si una ruta fijó una de estas cabeceras, rige la de la aplicación.
- **Lo que queda fuera**: el 500 de una excepción no controlada. Lo genera `ServerErrorMiddleware`, que Starlette pone por fuera de todo middleware propio; es texto plano, sin datos, y envolver la aplicación entera cambiaría el objeto `app` que importan uvicorn y las pruebas.
- Pruebas: `tests/test_cabeceras_de_seguridad.py` (cada clase de respuesta, incluida la SSE del chat y el documento de la SPA; la redirección; HSTS con y sin dominio; ASGI puro y orden de registro; la política directiva por directiva, que `script-src` no admita nada en línea y que `sw.js` lleve las fuentes en `connect-src`) y `tests/test_saludo_con_la_pila_real.py`. En el navegador: `frontend/e2e/politica-de-contenido.spec.ts` y el detector de `securitypolicyviolation` que vigila toda e2e del proyecto `build` (`docs/TESTING_STRATEGY.md` §4.6).
- Cómo comprobarlas en producción y cómo deshacerlas: `docs/DEPLOY_RUNBOOK.md` §3.9.

### `tope_del_cuerpo.py` — `TopeDelCuerpoMiddleware` (D16 de `sesion-y-cabeceras`, 2026-10-17)

Corta las peticiones cuyo cuerpo pasa del tope de su ruta con un **413** en español (`{"detail": "La solicitud es demasiado grande."}`, `Connection: close`). FastAPI lee entero el cuerpo de cualquier ruta que lo declara y un 422 lo devuelve dentro del error: una petición de megas ocupaba la memoria del único proceso, y uvicorn no tiene tope al cuerpo.

- **Cómo corta**: con `Content-Length` mayor que el tope responde sin llamar a la aplicación; sin él (`Transfer-Encoding: chunked`) o con uno que miente, cuenta los bytes que entrega `receive` y, en cuanto se pasa, **no lanza nada**: le da a la aplicación un `http.disconnect` (como si el cliente se hubiera ido) y no vuelve a leer del servidor. Quien contesta es el propio middleware, igual en toda ruta: si la respuesta aún no empezó, un **413 limpio** (y descarta lo que la aplicación conteste después, como el 400 de FastAPI al ver la desconexión); si ya empezó (un stream, como el saludo con latido, que no lee el cuerpo pero cuya respuesta Starlette vigila consumiendo `receive`), el 200 no se puede cambiar: la aplicación cancela lo que esperaba (el modelo incluido) y el middleware cierra el cuerpo con un último trozo vacío, así que **el cliente ve un 200 con un stream que termina sin lo que faltaba, bien formado**, no una conexión abortada, y el registro no queda con una excepción sin tratar. Una excepción de la aplicación tras el corte no escapa; una sin corte sigue su camino. No lee más de `tope` + un trozo. (El primer diseño lanzaba una `HTTPException(413)` desde `receive` y dependía de que FastAPI leyera el cuerpo; en una ruta de stream que no lo lee, la excepción escapaba a mitad de la respuesta. Revisión de código, 2026-10-17.)
- **Antes del corte no toca `http.disconnect`** ni ningún mensaje que no sea `http.request`: el saludo sin historial depende de ello (`tests/test_saludo_con_la_pila_real.py`). Tras el corte, `request.is_disconnected()` dice que sí.
- **Los topes** están en `TOPES_DEL_CUERPO` (`main.py`), medidos en `design.md` D16: **128 KiB** por defecto (el mayor cuerpo legítimo de las demás rutas es el texto del consentimiento, 18,5 KB); **1 MiB** para `POST /sessions/{id}/messages` (el `contexto` del chat sin historial: 970 570 bytes en el peor caso del cliente); no hay un tercero desde el 2026-10-18 (el de `POST /admin/study-imports`, con su aviso propio, salió con la importación).
- **Registrado el primero** (el más interno de los propios), por dentro de CORS: así el 413 lleva las cabeceras de CORS y las de seguridad.
- Pruebas: `tests/test_tope_del_cuerpo.py` (los bordes exactos con y sin `Content-Length`; que dejó de leer; todas las rutas con cuerpo de la API; que el mayor mensaje legítimo del chat y el CSV máximo cruzan; que cada patrón de la tabla apunta a una ruta que existe; el corte en una ruta que no lee el cuerpo y responde un stream —el saludo— con ASGI 2.3 y 2.4 y con uvicorn de verdad (`httptools` y `h11`), sin excepción en el registro; y el middleware solo en cada situación: respuesta sin empezar, aplicación que contesta otra cosa, stream ya empezado, excepciones y respuesta tardía).
- Cómo cambiar un tope y qué síntoma da uno pequeño: `docs/DEPLOY_RUNBOOK.md` §3.9.

---

## 7. Core (`backend/app/core/`)

### `config.py` (143 líneas)

**`Settings(BaseSettings)`** (pydantic-settings) lee el archivo `.env` de la raíz del repo (`Path(__file__).resolve().parents[3] / ".env"`) y el entorno del proceso; si una variable está en los dos, gana el entorno.

**Qué se rechaza** (comprobado el 2026-09-26, cambio `limpieza-previa`):
- Una clave del **archivo** `.env` que `Settings` no declara impide arrancar: falla con `extra_forbidden` y la nombra en minúsculas, porque `extra='forbid'` es el valor por defecto y `model_config` no lo cambia.
- Una variable del **entorno del proceso** que no declara se ignora.
- Por eso una variable retirada rompe un `.env` local y no Railway. Pasó con `LLM_FLAVOR`, que se retiró porque nada la leía. Por lo mismo, las `ADMIN_*` del seed van en el entorno y no en el archivo.
- `tests/test_configuracion.py` falla en tres casos: si un campo no se lee fuera de `config.py` (ni directamente ni por una propiedad), si `.env.example` trae una clave que `Settings` no declara, o si se pasa a `extra="ignore"`, que dejaría pasar en silencio una errata.

Variables:

| Nombre | Default | Propósito |
|---|---|---|
| `DATABASE_URL` | (required) | Postgres async. Coerced a `postgresql+asyncpg://` por `_coerce_async_pg_url` (Railway inyecta `postgres://`). |
| `JWT_SECRET` | `""` | Secret HS256. **Default vacío deliberado**: procesos auxiliares (cron de retención, scripts) importan `settings` sin necesitar JWT. El web service lo valida en su `lifespan` (`app.main`) y aborta boot si está vacío. |
| `EXPORT_PSEUDONYM_KEY` | `""` | Clave HMAC de los seudónimos de las exportaciones CSV (D-08). Vacía = `JWT_SECRET` de respaldo, que ata los seudónimos a un secreto de autenticación. Ver `app/core/anonimizacion.py`. |
| `LLM_PROVIDER` | `""` | **Solo respaldo**: el motor lo elige `system_config.llm_provider_active` (§4.2), y esta variable solo cuenta sin base o con un valor desconocido en ella. El id de una ficha o uno de sus alias (`openai_compat` → Mabel-Gemma4 v1, `gemini_native` → Gemini); vacía, el motor por defecto del registro, que es lo que daba `openai_compat` cuando era el valor por defecto (hasta el 2026-10-17). Un valor que no es de ninguna ficha cae al motor por defecto con un aviso en el log. |
| `LLM_BASE_URL` | `""` | Dirección de la ficha de Mabel-Gemma4 v1 (`DelEntorno`, §4.2.bis). En producción, la de Modal. |
| `LLM_API_KEY` | `""` | Clave de la ficha de Mabel-Gemma4 v1 (y respaldo de la de Gemini), que el adaptador envía como `Authorization: Bearer`. El servidor de Modal no la exige (riesgo aceptado por el PO, 2026-10-13): se pone un texto cualquiera no vacío (`docs/DEPLOY_RUNBOOK.md` §4.3). Vacía cae en `GEMINI_API_KEY`, y esa clave de Google viajaría a Modal. |
| `LLM_MODEL` | `"mabel-gemma4-e4b-Q4_K_M"` | Modelo de la ficha de Mabel-Gemma4 v1. Con `mabel_gemma4` activo, es lo que se graba en `messages.meta.model`. Desde el 2026-10-17 el nombre es libre: los ajustes del fine-tune los lleva su ficha, no el prefijo `mabel-gemma4`. |
| `LLM_TIMEOUT_MS` | `30000` | Tiempo de espera por petición de la ficha de Mabel-Gemma4 v1 (también la lectura del stream). En producción, 180000. |
| `GEMINI_API_KEY` | `""` | Clave de la ficha de Gemini (y respaldo de la de Mabel-Gemma4 v1, como `effective_llm_api_key`). |
| `GEMINI_MODEL` | `"gemini-2.5-flash"` | Modelo de la ficha de Gemini. Con `gemini` activo, es lo que se graba en `messages.meta.model` (T-1). |
| `GEMINI_TIMEOUT_MS` | `30000` | Tiempo de espera por petición de la ficha de Gemini. |
| `CORS_ORIGINS` | `"http://localhost:5173"` | Comma-separated. Property `cors_origins_list` lo splittea. |
| `CANONICAL_HOST` | `""` | Host público definitivo, sin esquema ni puerto (`soymabel.com`). Vacío = sin redirección, lo correcto en local y en la suite. Construye además los enlaces de los correos (`public_base_url`): si falta en producción, el de recuperación apunta a `localhost`. |
| `REDIRECT_HOSTS` | `""` | Hosts (CSV) que redirigen al canónico, como el subdominio de Railway. Lista explícita a propósito: el sondeo de Railway entra por su host interno y no debe recibir un 301. |
| `CONTEXT_WINDOW_SIZE` | `20` | Mensajes incluidos en el contexto LLM. |
| `INSTITUTIONAL_EMAIL_DOMAINS` | los de `INSTITUCION.dominios_de_correo` (`academia.umb.edu.co`) | Dominios (CSV) admitidos en `/register` como estudiantes (D-24). El valor por defecto sale de `app/core/institucion.py`, no está escrito aquí; la variable de entorno manda sobre él, y `GET /system-config/institution` se lo dice al cliente. El admin seed no pasa por este filtro. |
| `RESEND_API_KEY` | `""` | Correo saliente vía Resend. Vacío = no se envía nada, y el flujo de recuperación sigue funcionando: crea el token y no lo entrega. |
| `EMAIL_FROM` | `"Mabel IA <no-reply@soymabel.com>"` | Remitente; el dominio tiene que estar verificado en Resend o la API responde 403. Es el único sitio del código que escribe el dominio. |
| `EMAIL_REPLY_TO` | `""` | A dónde va la respuesta de un estudiante. Vacío = sin Reply-To. |
| `EMAIL_TIMEOUT_MS` | `10000` | Tiempo máximo de la llamada a Resend. |

**Properties**:
- `cors_origins_list` — `[o.strip() for o in CORS_ORIGINS.split(",")]`.
- `redirect_hosts_list` — los hosts de `REDIRECT_HOSTS` sin espacios, sin puerto y en minúsculas.
- `institutional_email_domains_list` — los dominios de `INSTITUTIONAL_EMAIL_DOMAINS` en minúsculas.
- `public_base_url` — `https://` + `CANONICAL_HOST`, o `http://localhost:5173` si está vacío: la base de los enlaces que viajan por correo.
- `effective_llm_api_key` — `LLM_API_KEY or GEMINI_API_KEY or ""`. **Existe para back-compat**: `.env` legacy solo definía `GEMINI_API_KEY`; sin este fallback, pull del branch nuevo sin actualizar `.env` bootea `AsyncOpenAI(api_key='')` y todo chat falla con 401. Consumers DEBEN leer esta property, NUNCA `LLM_API_KEY` directo.

**`_coerce_async_pg_url(url)`** — Railway inyecta `postgres://` o `postgresql://`; SQLAlchemy + asyncpg necesitan el driver explícito `postgresql+asyncpg://`. Sin esta coerción el engine bootea con psycopg2 sync y las sesiones async fallan al arranque.

### `institucion.py` (2026-10-18, cambio `institucion-en-un-sitio`)

**Todo lo propio de la universidad, en un solo sitio**, y el único archivo de `backend/app` que puede escribir su nombre. `Institucion` es un `dataclass` inmutable (`INSTITUCION` es su única instancia) con: `nombre_corto` («UMB»), `nombre_corto_hablado` («u eme b», para el sufijo del modo voz), `nombre_largo`, `articulo` (`"la"` o `"el"`), `oficina_de_bienestar` («Bienestar UMB»), `dominios_de_correo`, `color_de_marca` (`#rrggbb` en minúsculas) y `lineas_de_respaldo` (`LineaDeCrisis(nombre, numero)`: la 106, la 123 y la 155, que son **nacionales**, no de la universidad). Propiedades para que ningún texto tenga que saber gramática: `nombre_corto_plegado` («umb», como lo lee el filtro), `corta_con_articulo` («la UMB»), `larga_con_articulo`, `de_la_corta` («de la UMB» o «del ITM», nunca «de el») y `de_la_larga`.

- **Una declaración mala impide arrancar**, nombrando el campo: `__post_init__` lanza `ValueError` ante un nombre vacío, un artículo que no es «el» ni «la», un dominio con arroba, mayúsculas, espacios o repetido, un color que no es `#rrggbb` en minúsculas, o una línea sin nombre o con un número que no se puede marcar (tres dígitos, o de siete a doce).
- **No importa nada de la aplicación**: `Settings` lo lee para el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` y no puede haber un ciclo.
- **Quién lo lee**: los dos prompts (`prompts.py`), `FRASE_DE_IDENTIDAD` y el patrón «adaptada por el equipo de la UMB» del filtro de identidad (`vigilancia.py`), el sufijo del modo voz y `_LINEAS_DE_CRISIS_POR_DEFECTO` (`chat_service.py`, que conserva su nombre y su contenido: copias de `lineas_de_respaldo`, así que la decisión 68 —la guarda de números deja pasar las configuradas más la 106, la 123 y la 155— no cambia), el patrón de la segunda capa que reconoce la sigla (`derivacion.py`), los siete correos (`email_templates.py`) y `Settings`.
- **El guardián**: `tests/test_institucion_en_un_sitio.py` falla si «UMB» (palabra entera o dentro de un identificador), «Manuela» o «Beltrán» aparecen en una cadena de código de `backend/app` fuera de este archivo (no cuenta comentarios ni docstrings), y lleva su contraprueba (`test_el_guardian_ve_lo_que_tiene_que_ver` y `test_el_guardian_no_ve_lo_que_no_es`). Lo que el guardián no puede ver —que los usos *lean* el archivo— lo prueba `test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta`, que sustituye `INSTITUCION` por otra en un proceso aparte y comprueba que los dos prompts, la frase de identidad, el sufijo del modo voz, los siete correos, el patrón de la segunda capa, el del filtro de identidad y el dominio por defecto dejan de nombrar a la UMB y nombran a la otra.
- **Lo que NO está aquí**, porque es de Colombia: las leyes que cita el consentimiento, las líneas nacionales del prompt fijo, `es-CO` y la zona horaria de Bogotá. Hermano del cliente: `frontend/src/constants/institucion.ts`, que una prueba del cliente ata a este archivo (`docs/FRONTEND_COMPONENTS.md`). Cómo adaptar la plataforma paso a paso: `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`.

### `database.py` (23 líneas)

```python
engine = create_async_engine(settings.DATABASE_URL, echo=False, pool_pre_ping=True, pool_recycle=1800)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        yield session
```

`expire_on_commit=False` para que los modelos ORM sigan siendo usables tras commit (necesario para serializar a Pydantic en routers).

**El pool** (R2-5, 2026-09-26): el de SQLAlchemy por defecto —5 conexiones + 10 de desborde y 30 s de espera— con `pool_pre_ping=True`, que comprueba cada conexión antes de prestarla y cambia la que el servidor o el proxy hayan cerrado, y `pool_recycle=1800`, para que ninguna se preste con más de media hora: SQLAlchemy la renueva al ir a prestarla, no mientras espera en el pool. **No se sube `pool_size`**: escondería la retención en vez de quitarla y chocaría con el máximo de conexiones del Postgres de Railway. Tampoco se añaden procesos (`docs/DEPLOY_RUNBOOK.md` §3.4). Test: `tests/test_pool_de_conexiones.py`.

**Transacciones y conexiones** (R2-5 / PER2-01 / PER2-02, 2026-09-26). La sesión de `get_db` vive hasta que termina la respuesta —con un `StreamingResponse`, hasta el último byte del stream— y retiene una conexión del pool desde su primera lectura hasta el siguiente `commit()` o `rollback()`. La regla, en el chat, el saludo y `/llm/health`: **ninguna transacción abierta mientras se espera al modelo o a un proveedor externo**. Por eso hay un `commit()` inmediatamente antes de `generate_stream` en `ChatService.send_message`, con y sin historial, y en `preparar_saludo`, después del límite de R-4 y antes de abrir el stream del saludo (desde el 2026-10-17; hasta entonces, en `generate_greeting`); y otro en `GET /llm/health` justo después de `resolve_active_provider`, antes del ping o de la caché. El titulado ya llegaba sin transacción: se pide después del `commit()` del mensaje del asistente. Confirmar una transacción que solo leyó no escribe nada, y con `expire_on_commit=False` lo leído sigue valiendo (tampoco levanta si una lectura anterior falló por SQL: comprobado con asyncpg y Postgres 18). Hasta esa fecha, cada mensaje retenía su conexión `idle in transaction` toda la generación, y el pool agotado tumbaba también el inicio de sesión y `/llm/health`; `/api/v1/health` no toca la base y no se veía afectado. Test: `tests/test_conexion_libre_durante_el_modelo.py`, que mira el estado de la transacción mientras el modelo genera —al empezar y en cada trozo de la respuesta—, no la posición del `commit()`, así que falla si alguien añade una lectura entre los dos o dentro del bucle que recibe los trozos; cubre el saludo con historial y sin él, y `/llm/health` por sus dos caminos, el ping y la caché. Desde la envoltura de salida (§4.6), la cola retenida le llega al servicio con el modelo ya terminado. Por eso la respuesta falsa de la prueba tiene 300 caracteres en 75 trozos, y cada caso exige que el servicio procese la mayoría mientras el modelo escribe (44 de 75). Con la respuesta corta que tuvo al principio, una lectura desde el segundo trozo pasaba en verde (validación de ④). **Fuera de este cambio** quedan dos rutas que leen la base y esperan a un servicio externo sin soltar la conexión (validación del 2026-09-26): la prueba del motor del panel, `POST /admin/config/gemini/test`, que espera al modelo, y `POST /auth/forgot-password` cuando la cuenta existe, que espera el envío por Resend (hasta `EMAIL_TIMEOUT_MS`, 10 s). Son poco frecuentes —un administrador probando el motor, y como mucho 5 recuperaciones por cuenta cada hora—, no el camino de una clase entera.

**En el CI** (cambio `ci-completo`, Q-3; el compromiso de `capacidad-bajo-carga`, que dejó la medición manual «hasta que llegue Q-3»). La retención se vigila en cada push contra PostgreSQL 18, en el job `postgres`: `tests/postgres/test_conexiones_en_postgres.py` monta `app.main.app` a nivel ASGI con el motor y el pool reales de `app.core.database` y su `get_db` sin sustituir (solo el proveedor es falso y espera un evento), lanza 5 mensajes a la vez de 5 estudiantes, con historial y sin él, y cuando los 5 están generando mira `pg_stat_activity`: ninguna conexión puede estar `idle in transaction`. Después suelta el modelo y exige que los 5 terminen con su evento final. Es lo que la sesión falsa de `test_conexion_libre_durante_el_modelo.py` no puede saber: cuándo cierra de verdad la sesión de la dependencia, que decide FastAPI y puede cambiar con una versión. Cae si se quita el `commit()` previo a `generate_stream` (en los dos casos) o si se deja solo `if save_history:` (solo sin historial). La **medición con volumen**, la de arriba, sigue siendo manual. Exige que `DATABASE_URL` apunte a la misma base que `PRUEBAS_POSTGRES_URL` (el motor se crea al importar la aplicación) y un usuario que vea el estado de las demás sesiones en `pg_stat_activity` (superusuario o `pg_monitor`): el del servicio del CI y el de desarrollo lo son; con el rol `readonly` de producción las vería vacías, que fue el tropiezo de ③.

**Medición** con `backend/scripts/medir_pool_bajo_carga.py` (proveedor falso de 30 s, 20 peticiones simultáneas por escenario desde cuentas distintas, Postgres 18 local). **Sigue siendo manual**: son 20 peticiones con un modelo de 30 s, demasiado y dependiente del reloj para cada push. Lo que corre en cada push, desde el 2026-10-17, es su versión corta (más abajo, «En el CI»). Antes del arreglo: con y sin historial, 5 de 20 mensajes fallaban a los 30 s con `QueuePool limit` —sin historial ya en la autenticación, con un 500; con historial dentro del stream, al leer el contexto— y las 15 conexiones del pool estaban `idle in transaction` durante toda la generación; `/llm/health` con la caché vencida retenía las 15 durante los 10 s del sondeo. Después, en tres corridas sobre el mismo código —dos de la implementación y una de la validación—: las 20 terminan en los tres escenarios, sin ningún `QueuePool limit`, y ninguna conexión queda `idle in transaction` mientras el modelo genera (de 3 a 27 s del disparo). Fuera de la generación sí aparecen, en picos breves; donde consta la serie temporal, al llegar las 20 a la vez, mientras leen, y en una corrida también al cerrar, al guardar las respuestas, y cada pico dura una o dos muestras de 200 ms. El máximo varió con la corrida: de 2 a 10 conexiones `idle in transaction` sin historial y de 8 a 14 con historial. En dos de las tres corridas el pool llegó a sus 15 conexiones, así que en ese instante alguna petición pudo esperar su turno. No falló ninguna, y lo que no es el modelo —lecturas, escrituras y esa espera— cupo en 0,4 s por petición (30,4 s como mucho con un modelo de 30). El guion no mide esa espera por separado: solo cuenta los `QueuePool limit`. `/llm/health` no retuvo ninguna conexión en ningún momento.

### `limites.py` (2026-09-23, R-4)

`Limite(maximo, ventana)` — ventana deslizante en memoria, por clave: `espera(clave)` devuelve los segundos hasta poder volver a intentarlo (o `None`), `anotar`, `olvidar`. Cuatro instancias: `FALLOS_DE_INICIO` (10 cada 15 min, por correo normalizado), `RECUPERACIONES` (5 por hora, por correo), `LLAMADAS_POR_MINUTO` (20) y `LLAMADAS_POR_DIA` (300), por estudiante, sumando mensajes y saludos (`comprobar_llamada_al_modelo`). `demasiados()` construye el 429 con `Retry-After`; `cuanto()` pone la espera en palabras, siempre hacia arriba.
- **Por cuenta, no por IP**: el backend ve la IP del proxy (Cloudflare → Railway, 100.64.0.0/10), no la del estudiante; el PO decidió no cambiarlo.
- **En memoria**: producción corre un solo proceso de uvicorn. Con más procesos o réplicas, cada uno contaría por su lado y el límite real se multiplicaría. Desde el 2026-09-26 (ARQ2-04a) el `lifespan` de `app.main` **avisa** al arrancar si `WEB_CONCURRENCY` pide más de un proceso, nombrando los límites de intentos y el desbloqueo; es un aviso y no un error, para que un cambio de variable no tumbe el servicio durante el estudio. No ve un `--workers` explícito ni las réplicas: `docs/DEPLOY_RUNBOOK.md` §3.4 lo dice también. Tests: `tests/test_aviso_de_varios_procesos.py`.
- La clave del correo vale exista la cuenta o no: el 429 no revela qué correos están registrados.
- **Regla para quien lo usa**: comprobar y anotar sin un `await` de por medio; el inicio de sesión y el cambio de contraseña anotan antes de mirar la contraseña y borran la cuenta si acierta. Anotar al volver el fallo dejaba pasar peticiones en paralelo.
- Barrido de lo caducado como mucho una vez por minuto, y solo con 10.000 claves vivas o más; tope de 50.000 claves (olvida la más antigua). Barrer en cada anotación bloqueaba el único proceso.
- Los mensajes con señales de riesgo no pasan por aquí (`ChatService.es_de_riesgo`): pasan siempre y no cuentan.
- **`RECORDATORIO_DEL_SOS`** (público desde el 2026-10-17, B4): el texto con que terminan los dos avisos de aquí y todos los de un turno sin respuesta (`chat_service.con_recordatorio_del_sos`). El cliente lleva el mismo (`frontend/src/constants/recordatorioDelSos.ts`) para cuando se corta la conexión; `tests/test_recordatorio_del_sos.py` compara los dos.
- **Riesgo que queda**: bloquear a propósito una cuenta ajena tecleando mal su contraseña; es el precio de limitar por cuenta sin ver la IP. Lo mitigan que recuperar la contraseña desbloquee y que un redespliegue vacíe los contadores.
- Tests: `tests/test_limites_de_intentos.py`. `tests/conftest.py` vacía los contadores entre pruebas.

### `firma_de_turnos.py` (2026-09-26)

`firmar_turno(session_id, rol, contenido) -> str | None` y `turno_es_valido(session_id, rol, contenido, firma) -> bool`: la firma HMAC-SHA256 de los turnos de una conversación sin historial, que el cliente guarda en memoria y devuelve como contexto (`ChatService._contexto_firmado`, §2.5). Firma la sesión, el rol y el contenido juntos (JSON sin espacios), así que una firma no sirve en otra conversación, ni con el rol cambiado, ni con una coma de más; la comparación es de tiempo constante (`hmac.compare_digest`) y lleva prefijo de versión (`v1.`). Solo `user` y `assistant`: un `system` no se firma nunca. Una firma que no es texto ASCII se descarta antes de compararla: `compare_digest` lanza `TypeError` con ella, y dentro del stream eso cortaba el mensaje entero (validación del 2026-09-26, C6).

**Qué garantiza y qué no** (validación del 2026-09-26, C4/D4). Garantiza que cada turno es exactamente lo que el servidor produjo o recibió, en esa conversación y con ese rol. **No** garantiza el orden, la repetición ni la omisión: cada turno se verifica por separado, así que quien manipule la API a mano puede reordenar, repetir u omitir sus turnos firmados (por ejemplo, poner una respuesta real de Mabel detrás de otra pregunta suya). Es un riesgo residual aceptado, sin encadenar firmas en este cambio: se limita a la propia conversación del estudiante, el check-in y las líneas de crisis se reinyectan en cada turno y el filtro de salida sigue activo. Y no todo lo firmado pasó por el filtro de riesgo: el saludo no pasa por ninguno, con historial o sin él. Se firman también el saludo (en su respuesta) y el mensaje de un turno sin respuesta (en el evento de error, C5).

**Clave**: derivada, sin variable de entorno nueva: `HMAC(JWT_SECRET, "mabel-ia/turnos-sin-historial/v1")`. El contexto propio la separa de la del JWT y de los seudónimos de las exportaciones, aunque salgan del mismo secreto. Sin `JWT_SECRET` no firma (devuelve `None`) y nada verifica: la conversación sigue, sin memoria.

**Rotación**: rotar `JWT_SECRET` no está previsto (decisión del PO, diseño de `flujo-del-estudiante`). Si se rota, las firmas en curso dejan de valer: las conversaciones abiertas sin historial pierden la memoria de lo anterior —el servidor descarta esos turnos en silencio— y siguen funcionando, y lo que se diga después ya se firma con la clave nueva. No hay nada guardado que migrar. Para cambiar de esquema sin rotar el secreto, se sube la versión del ámbito y del prefijo. Tests: `tests/test_memoria_sin_historial.py`.

### `anonimizacion.py` (2026-09-21)

`seudonimo(valor, *, ambito) -> str` — HMAC-SHA256 con `EXPORT_PSEUDONYM_KEY` (respaldo: `JWT_SECRET`), 16 hex; `exigir_clave()` falla antes de abrir un CSV si no hay clave. **Espacios** (R-1, 2026-09-22): `BITACORA`, `REPORTES`, `INVESTIGACION` y `EVENTOS` dan seudónimos distintos para el mismo valor. La regla: ninguna exportación que el administrador pueda invertir comparte espacio con los eventos de seguridad. Puede invertir la bitácora y los reportes (cruzando por `id` con sus listados) y las pestañas de métricas (Estudio casa con lo que él importa; Uso, con `last_session_at`). Por eso los eventos —cola de crisis y Métricas → Seguridad— firman en `EVENTOS`. `ambito` es obligatorio para que una exportación nueva no caiga por defecto en el de investigación; `tests/test_espacios_de_seudonimos.py` falla si una no declara el suyo.

### `notas_de_revision.py` (2026-10-17, SEG-09b)

Qué es retirar el texto de una nota de revisión, en un solo sitio: `entrada_sin_texto` (la entrada de `admin_notes` sin `note`/`notes`, con la marca `MARCA_DE_RETIRADA = "note_purged_at"`), `detalle_sin_texto` (la fila `review_safety_event` con `notes` en `null` y la marca), `tiene_texto` (un vacío o solo espacios no cuenta), `es_de_revision_clinica` y `sello`, con el formato de `at`. Sin modelos del ORM, porque lo usa también el cron (`scripts/redact_old_message_ids.py`), que no los carga. Lo usan el cron, `services/notas_de_revision.py` (§2.14) y las dos vistas del panel.

### `enmascarado.py` (2026-09-22)

`mask_email(email) -> str` — `ana.perez@dominio` → `a***@dominio` (D-04). Sin `@` → `***@***`; una parte local de 0 o 1 caracteres se oculta entera (con una letra, la inicial ES el correo). Estaba escrita dos veces —en `users_service` y en el router de la bitácora— y desde R-1 la usan también el registro, el login fallido y la recuperación de contraseña, que escriben el correo ya enmascarado. La réplica en SQL de la misma regla está en `backend/scripts/enmascarar_correos_de_la_bitacora.sql`; si una cambia, cambia la otra. `email_service._enmascarar` **no** es una copia: sirve a los logs de envío, con otro formato.

---

## 8. Main (`backend/app/main.py`)

### Lifespan hook (lines 81-105)

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.JWT_SECRET:
        raise RuntimeError("JWT_SECRET no está configurado...")
    _avisar_si_hay_varios_procesos()
    mark_process_started()
    yield
```

Razones documentadas:
- Validación de `JWT_SECRET` aquí (no en `config.py`): procesos auxiliares deben importar `settings` sin requerir JWT, pero el web service NO puede bootear sin él.
- `_avisar_si_hay_varios_procesos()` (ARQ2-04a, 2026-09-26): un aviso, no un error, si `WEB_CONCURRENCY` pide más de un proceso; ver §7, `limites.py`.
- `mark_process_started()` (de `admin/config_service`) pinea `_PROCESS_START_TS` aquí (no import time — re-imports en tests/tooling lo reseteaban; F7).

### Orden de los middlewares

De dentro hacia fuera, que es el orden de registro: **tope del cuerpo** → **CORS** → **redirección canónica** → **cabeceras de seguridad**. Starlette envuelve en orden inverso al de registro, así que el último registrado es el más externo. Por fuera de todos, `ServerErrorMiddleware` (el 500 de una excepción no controlada, sin cabeceras). Los cuatro son ASGI puros. Un middleware nuevo se registra antes que el de cabeceras, para que sus respuestas también las lleven (`tests/test_cabeceras_de_seguridad.py` vigila que siga siendo el más externo).

### CORS

```python
app.add_middleware(CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"])
```

### Redirección al dominio canónico (`CanonicalHostMiddleware`)

Lo que entra por un host de `REDIRECT_HOSTS` va a `CANONICAL_HOST` (301 en `GET`/`HEAD`, 308 en el resto), salvo `/api/v1/health`, que sondea Railway (`docs/DEPLOY_RUNBOOK.md` §3.8). Se registra después del de CORS, así que queda por fuera (y por dentro del de cabeceras, que lo envuelve). **Es un middleware ASGI puro** desde el 2026-09-26: era un `@app.middleware("http")`, y en Starlette eso es un `BaseHTTPMiddleware`, que envuelve el `receive`; bajo él `request.is_disconnected()` devolvía siempre `False` y el saludo sin historial se marcaba aunque el proxy lo hubiera cortado (validación de `flujo-del-estudiante`, C1/P1). No añadas middlewares con `@app.middleware("http")`: `tests/test_saludo_con_la_pila_real.py` falla si alguno vuelve a ocultar la desconexión. Las redirecciones las fija `tests/test_redireccion_canonica.py`, escrito antes del cambio.

### Routers registrados (17 total, todos bajo `/api/v1`)

**Públicos/student** (10): `auth`, `consent`, `users`, `preference`, `session`, `report`, `safety_event`, `system_config`, `data_control`, `llm_health`. (`asr` y `tts` se retiraron el 2026-09-06 con el paso de la voz al navegador, D-23; esta línea seguía contándolos.)

**Admin** (6, agrupados al final): `admin_users`, `admin_reports`, `admin_safety_events`, `admin_metrics`, `admin_config`, `admin_audit_logs`. (`admin_empathy_ratings` se retiró el 2026-09-13 y `admin_study_imports`, que entró en la fase 5, el 2026-10-18.)

### Health

`GET /api/v1/health → {"status": "ok", "version": "1.0.0"}`. La versión sale de `APP_VERSION` (`app/core/config.py`), que usa también `FastAPI(version=…)`; una prueba la compara con `frontend/package.json` (decisión 26 del PO, 2026-10-17).

### SPA serving (lines 100-145)

Sirve `backend/static/` cuando existe (build de Vite en Railway). Path-traversal guard:
```python
candidate = (_FRONTEND_DIR / full_path).resolve()
try:
    candidate.relative_to(_FRONTEND_DIR)
except ValueError:
    return FileResponse(_INDEX_FILE)  # cae al SPA sin filtrar el filtro
```

Sin esta validación, `GET /../config.py` permitiría leer cualquier archivo del container.

- `/api/*` → 404 (no se sirve SPA en rutas API).
- Sin `full_path` → `index.html`.
- Archivo existente → servir.
- `../` o no existe → fallback a `index.html` (React Router lo maneja).

---

## 9. Patrones cross-cutting

### Transacciones (D-12)

- **Patrón estándar**: repo solo `flush()`, service ejecuta `audit_log_action(db, ...)` (también solo flushea), service hace `await db.commit()` único.
- **Excepciones documentadas** (commits en repo):
  - `UserRepository.delete` — pre-D-12; safe porque el caller (`AccountService.delete_account`) escribe el audit ANTES y depende del commit interno. `update_password` ya no commitea (2026-05-24).
  - `PasswordResetRepository.create` — Flow standalone sin audit bundling. `mark_used` ya solo flushea (2026-05-24).
  - `PreferenceRepository.create` / `.update` — Sin audit log asociado al toggle de prefs.
  - `SafetyEventRepository.create` es llamado desde `GuardrailsService.pre_filter` / `post_filter` que commitean inmediatamente — el "audit" es el safety_event mismo, no hay row de `audit_logs` que bundlear.
- **SAVEPOINT** (`begin_nested`): único uso documentado en `AdminConfigService._persist_last_test` — aísla un INSERT/UPSERT flaky de telemetry para no poison la transacción del audit log de la operación principal.

### Async end-to-end

Todo el stack es async desde el router hasta la DB. (La única excepción histórica — `AsrService.transcribe`, síncrono por faster-whisper — desapareció con el ASR de servidor el 2026-09-06.)

### Error handling

- **Business errors**: `raise ValueError("CODE")` o `ValueError("CODE: detail")` en services. Routers mapean a `HTTPException(status_code=...)` con códigos específicos.
- **Códigos canónicos** observados: `INVALID_CONFIRMATION`, `USER_NOT_FOUND`, `WRONG_PASSWORD`, `SAME_PASSWORD`, `DUPLICATE_EMAIL`, `INVALID_CREDENTIALS`, `DISABLED:{reason}`, `INVALID_TOKEN`, `EXPIRED_TOKEN`, `SESSION_NOT_FOUND`, `ACCESS_DENIED`, `SESSION_ENDED`, `CHECKIN_ALREADY_COMPLETED`, `INVALID_VERSION`, `DUPLICATE_CONSENT`, `NO_ACTIVE_VERSION`, `NO_CONSENT_FOR_VERSION`, `ALREADY_ACTIVE`, `ALREADY_REVOKED`, `SCOPE_REQUIRED`, `CONSENT_REVOKED`, `ALREADY_SOLO_USO`, `UNSUPPORTED_ACTION`, `MESSAGE_NOT_FOUND`, `CANNOT_REPORT_OWN_MESSAGE`, `DUPLICATE_REPORT`, `INVALID_VALUE: ...`, `KEY_NOT_FOUND`, `VERSION_NOT_FOUND`, `NOT_DRAFT`, `HAS_REFERENCES`, `INVALID_TRANSITION`, `REPORT_NOT_FOUND`, `SAFETY_EVENT_NOT_FOUND`, `FORBIDDEN`, `CANNOT_DISABLE_ADMIN`, `ALREADY_DISABLED`, `ALREADY_ENABLED`, `CANNOT_DELETE_ADMIN`, `USER_NOT_DISABLED`. `INVALID_SCORE`, `ALREADY_RATED` y `RATING_NOT_FOUND` eran de la cola de valoración de empatía y ya no los emite nada (2026-09-26).
- **LLM errors**: `OpenAICompatAdapter` y `GeminiAdapter` wrapean todo upstream como `ValueError(f"LLM_ERROR: {e}")`; `ChatService.send_message` los re-clasifica a mensajes user-friendly por substring (429/401/timeout/cold start/model not found/network).

### Logging

- `logging.getLogger(__name__).exception(...)` en `ChatService` (LLM failures) y `AdminConfigService` (telemetry write failures).
- `print()` ocasional en boot scripts.
- **No hay `structlog`** instalado — opportunity para Fase 10.

### Audit emission

- Wrapper único: `await audit_log_action(db, actor_id=..., actor_role=..., action=..., target_type=..., target_id=..., details=..., ip=...)`.
- Whitelist `ALLOWED_ACTIONS` en `audit_service.py` documenta vocabulario (no es enforcement — el CHECK constraint Postgres es).
- IP se captura en el router via `request.client.host` y se pasa down.

---

## 10. Drift / pendientes detectados

1. **`AuditLogRepository.create` aún tiene default `actor_role="admin"`** (línea 18). El wrapper `audit_service.audit_log_action` lo fuerza kwargs-only sin default, así que no hay riesgo en práctica — pero el doble contrato es confuso. Recomendación: alinear el repo a kwargs-only sin default.
2. ~~**`AsrService.transcribe` es síncrono** dentro de handlers async~~: el servicio ya no existe. El ASR se hace en el navegador desde el 2026-09-06 (D-23), y con él desapareció la única llamada síncrona (§9).
3. ~~**`AdminUsersService.list_users` slow path** (filtro `consent_status`)~~ — resuelto el 2026-10-17 (E-4, cambio `rendimiento`): un número fijo de consultas por página, con `DISTINCT ON` para el último consentimiento (§3.7).
4. **`PreferenceRepository.create` y `.update`, `PasswordResetRepository.create` y `UserRepository.delete` aún commitean internamente** (cuatro `commit()`, contados el 2026-09-26; `update_password` y `mark_used` ya solo flushean desde el 2026-05-24) — pre-D-12 hold-overs. Safe hoy porque sus callers no bundlean audit, pero rompen el patrón uniforme y harían fácil que un futuro caller los rompa por accidente. Migrar a flush-only y empujar el commit al service caller correspondiente.
5. ~~**`GeminiAdapter` legacy mantenido**, decidir si retirarlo~~ — decidido: Gemini se queda de respaldo (decisión 31 del PO), como ficha `gemini` del registro (§4.2.bis), con sus dos defectos arreglados el 2026-10-17 (ARQ3-01 y ARQ3-02). El SDK `google-generativeai` ya no recibe actualizaciones; pasar a otro SDK sería cambiar su adaptador, no su ficha.
6. ~~**No hay rate limiting**~~ — desde el 2026-09-23 hay límites por cuenta en el inicio de sesión, la recuperación y las llamadas al modelo (R-4, `app/core/limites.py`, §7). Siguen sin tope global el cold-start retry de Modal y las llamadas en paralelo de cuentas distintas.

---

## 11. Referencias cruzadas

- Schema BD: `docs/DB_SCHEMA.md` + `db/schema_postgresql.sql`.
- API endpoints: `docs/API_REFERENCE.md`.
- Admin panel: `docs/ADMIN_PANEL.md`.
- Data retention: `docs/DATA_RETENTION_POLICY.md` (HistoryService).
- LLM migration: memory `llm-openai-compat-migration.md`.
- Decisiones rectoras (D-03/04/05/06/07/08/11/12/14/15): `openspec/specs/admin-*` + memory `discrepancy-decisions.md`.
