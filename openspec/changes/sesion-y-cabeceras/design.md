## Context

Verificado el 2026-09-27 sobre `ef68825` (`release/testing`), con las versiones fijadas de hoy: FastAPI 0.141.1, Starlette 1.7.0, SQLAlchemy 2.1.1, PyJWT 2.15.0, Alembic 1.20.0, uvicorn 0.54.0, Workbox 7.4.1 (`vite-plugin-pwa` 1.3.0), axios 1.13.6, vitest 3.2.7 y Playwright 1.63.0. Las rutas y líneas son de ese día; la tarea 1 las vuelve a comprobar antes de tocar nada, porque el cambio va después del estudio.

**Sesiones (SEG-07)**
- `AuthService.create_jwt` (`auth_service.py:82-94`) firma `sub`, `role` y `exp`, y nada que cambie al cambiar la contraseña. La vigencia es de 24 h, o de 7 días con «recordarme» (`:26-27`).
- `get_current_user` (`middleware/auth.py:21-57`) decodifica el token, carga la fila del usuario por clave primaria (`:39-40`) y corta la cuenta eliminada (401) o deshabilitada (403). No hay nada más que revocar.
- Dos caminos cambian el hash después de crear la cuenta: `UserRepository.update_password` (`user_repository.py:35-44`, leer-modificar-escribir en Python, sin commit por D-12), que usan el cambio (`account_service.py:129-140`) y el restablecimiento (`auth_service.py:248-269`); y el reinicio del administrador en `seed_admin.py:135-150`.
- Restablecer marca como usado solo el enlace que se usó (`:267`, `password_reset_repository.py:30-39`). Los demás enlaces pendientes siguen valiendo hasta su hora (`get_by_token_hash` filtra por `used_at IS NULL`, `:21-28`).
- En el navegador, el token vive en `localStorage['mabel_token']`, y los tres clientes lo leen en cada petición (`api/client.ts:9`, `stores/chatStore.ts:364`, `hooks/useLlmPrewarm.ts:77`). Sustituirlo allí basta para todas las pestañas del dispositivo.
- El emisor de tokens de las e2e usa `create_jwt` (`scripts/token_de_prueba.py:76`), y las pruebas del middleware firman tokens a mano (`tests/test_role_guards.py:324-367`).

**Comprobado el 2026-10-17 (tarea 1.1, sobre `c8f7f43`)**. Lo de arriba sigue siendo cierto, con estas diferencias:
- Las líneas se movieron: `create_jwt` está en `auth_service.py:103-115`, `reset_password` en `:268-293`, el cambio de contraseña en `auth_router.py:245-307` y el reinicio de `seed_admin.py` en `:176-191` (la asignación del hash, en `:179`). `middleware/auth.py:21-57`, `user_repository.py:35-44`, `account_service.py:129-140`, `token_de_prueba.py:76` y las tres lecturas del token en el navegador siguen donde estaban; los tokens a mano de `test_role_guards.py`, en `:323-328`.
- **Restablecer ya no gasta solo su enlace**: desde el 2026-10-17 (A3b, `alcances-del-admin`) `reset_password` llama a `PasswordResetRepository.anular_los_abiertos(user_id)` tras `mark_used`, con filas de verdad en `tests/postgres/test_enlaces_de_contrasena_en_postgres.py`. D5 estaba hecho en el restablecimiento; faltaba en el cambio desde Ajustes y en el reinicio de `seed_admin`, que reutilizan esa misma función. También la llama el cambio de rol al retirar la revisión clínica.
- **Más creaciones de cuenta con hash**: `UsersService.create_clinical_reviewer` (`users_service.py:682`, A3b), con el hash de un secreto que nadie conoce, y los guiones de humo `smoke_admin_bulk_action.py` y `smoke_admin_delete_user.py`, con `"x" * 60`. Son creaciones: la prueba AST de D3 las admite. Asignaciones a una cuenta que ya existe, solo dos: `user_repository.py:43` y `seed_admin.py:179`, las del diseño.
- Los 401 del middleware llevan tilde desde C-2: «Token inválido» (el spec decía «Token invalido»).
- El 403 de la contraseña actual errónea (D6) está hecho desde el 2026-10-13: la ruta sigue respondiendo 403 (`tests/test_contrasena_del_personal.py`).
- La base local de desarrollo corre en PostgreSQL 18.1 (Homebrew, puerto 5432); el contenedor `postgres:16` del `docker-compose.yml` no está levantado, y el 5433 lo ocupa otro proyecto. La 015 se probó en las dos versiones: la 18.1 nativa y un 16.15 en un contenedor temporal.

**El 401 del cambio de contraseña (hallazgo nuevo)**
- `PUT /auth/change-password` respondía 401 «Contrasena actual incorrecta» (`auth_router.py:285-289`) hasta el 2026-10-13. **Resuelto ese día**: D6 se adelantó con «Cambiar contraseña» del panel de administración, y la ruta responde 403. Lo que sigue describe cómo estaba.
- El interceptor exime del tratamiento de sesión caducada solo cuatro rutas (`client.ts:29-34`). Cualquier otro 401 guarda el borrador, borra el token y el usuario, y abre el aviso «Tu sesión ha expirado» (`:84-99`, `App.tsx:118-145`).
- Resultado: quien se equivoca al escribir su contraseña actual en Ajustes sale de la sesión. Las pruebas de R-4 fijan hoy ese 401 (`test_limites_de_intentos.py:531-585`, clase `TestCambioDeContrasena`). Ninguna e2e cambia la contraseña.

**Lo que el navegador guarda de una sesión (hallazgo nuevo)**
- El service worker guarda `GET /api/v1/sessions*` con `NetworkFirst`: si la red no responde en 5 s, sirve la caché. Guarda hasta 100 entradas durante 7 días (`vite.config.js:137-149`).
- La caché casa por URL (`StrategyHandler.cacheMatch` pasa `matchOptions` a `caches.match`), y el listado `/api/v1/sessions` tiene la misma URL para todas las cuentas.
- Nada la borra: `caches.` no aparece en `frontend/src`, y ni `authStore.login`/`logout` (`authStore.ts:143-158`) ni el borrado de cuenta la tocan.
- El borrador que se guarda al caducar la sesión (`client.ts:90-92`) se restaura en el chat de quien entre después, sin mirar la cuenta (`Chat.tsx:482-487`).
- `DeleteAccountModal` borra el almacenamiento, pero no cierra el store (`DeleteAccountModal.tsx:31-43`).
- Lo que no aparece: ni `sessionStorage` ni IndexedDB propios. Los metadatos de caducidad de Workbox guardan URL y fecha, sin contenido.

**Comprobado de nuevo el 2026-10-17 (tarea 1.2, segunda parte), sobre `c8f7f43`.** El hallazgo sigue en pie, con las rutas movidas:
- La regla `NetworkFirst` de `mabel-sessions-history` está ahora en `vite.config.js:117-136` (`cacheName` en `:129`, `networkTimeoutSeconds: 5` en `:130`); sigue siendo la única regla que casa una ruta de `/api/`. Las otras dos (`mabel-google-fonts`, `mabel-static-images`) no guardan nada de la API.
- `caches.` sigue sin aparecer en `frontend/src`. `login()` está en `authStore.ts:143` y `logout()` en `:154`, sin purga. `useLlmPrewarm.ts:77` y `chatStore.ts:364` siguen leyendo el token en cada petición.
- El borrador se guardaba en `client.ts:91` sin cuenta y se restauraba en `Chat.tsx:483-486` sin mirarla. `DeleteAccountModal.tsx:35-37` seguía vaciando el almacenamiento sin cerrar el store.
- Lo único nuevo: Workbox sigue en 7.4.1, como decía el diseño (`NetworkFirst._getTimeoutPromise` cae a la caché al pasar el plazo), así que la exposición sigue **deducida del código y sin reproducir en un navegador** (hacía falta el build servido por FastAPI, el service worker y dos cuentas con la red limitada). La purga se justifica igual por el borrador y por la supresión.
- Otros sitios con contenido de la persona en `localStorage` o `sessionStorage`: ninguno. `mabel_sidebar_open`, `mabel_avatar_visible`, `mabel_barge_in` y el silencio de la lectura en voz son interruptores; `sessionStorage` solo lo usa `cargaDiferida` para su guarda de recargas.
- El selector del borrador del interceptor (`textarea[placeholder*="mensaje"]`, `client.ts:151`) sigue sin casar con el marcador habitual del chat; ya estaba anotado como pendiente en `docs/FRONTEND_COMPONENTS.md` y no es de este cambio. El borrador que guarda `sendMessage` llega por su propio camino, con el texto.

**Cabeceras (SEG-08)**
- Medido en producción el 2026-09-27 a las 05:26 UTC con `curl`. El documento (`GET /`), la API (`/api/v1/health`) y `sw.js` no llevan `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` ni `Content-Security-Policy`. HTTP → HTTPS lo hace el borde con un 301. Las respuestas llevan `vary: Origin` (CORS).
- `main.py` registra CORS (`:111-117`) y `CanonicalHostMiddleware` (`:152-188`), un middleware ASGI puro, porque `BaseHTTPMiddleware` oculta las desconexiones (regla de `CLAUDE.md` desde el 2026-09-26, vigilada por `tests/test_saludo_con_la_pila_real.py`).
- Lo que el build necesita de una CSP:
  - **Scripts**: `/assets/index-*.js` y `/registerSW.js`, ninguno en línea. El worklet del medidor de voz se crea desde `blob:` (`useVoiceActivity.ts:139-140`); si no carga, el `catch` mide con un analizador cada 60 ms (`:151-169`).
  - **Estilos**: `/assets/*.css`, las fuentes de Google (`index.html:10-15`) y cuatro `<style>` en línea con un `@keyframes spin` en modales del panel (`BulkActionModal.tsx:678`, `ChangeRoleModal.tsx:580`, `DisableUserModal.tsx:419`, `EnableUserModal.tsx:381`). Los `style={}` de React van por CSSOM, que la CSP no limita.
  - **Imágenes**: todas del propio origen, y ninguna URI `data:` en el CSS ni en el JS construidos. El avatar es `<img>` sobre SVG propios.
  - **Service worker**: descarga las fuentes de Google con `fetch` (`CacheFirst`, `vite.config.js:151-166`), y lo que le deja hacer es la CSP de la respuesta de `sw.js`.
  - **Descargas**: con `blob:` en un enlace (`ExportCsvButton.tsx:55`, `ArcoExportModal.tsx:48`), que no gobierna ninguna directiva.
- Las e2e corren contra el servidor de Vite (`playwright.config.ts:25`), así que una CSP puesta por FastAPI no la ejercita ninguna. El backend sirve el build desde `backend/static` (`main.py:223-295`), que no existe en local.

**Notas de revisión (SEG-09b)**
- Cada nota se añade a `safety_events.payload.admin_notes` como `{at, status, note, by_role, by_id}` (`safety_event_repository.py:173-216`), con `at` en formato `%Y-%m-%dT%H:%M:%SZ`.
- Se copia además en la fila `review_safety_event` de la bitácora: `details={"status", "notes", "previous_status"}` (`safety_events_service.py:278-285`). Sin nota, se escribe `"notes": null`.
- El administrador lee las dos copias, en la cola y en la bitácora. El enmascarado de la bitácora deja el texto de las notas tal cual, a propósito (`bitacora_para_el_administrador.py:42-46`).
- El cron L2 solo quita `message_id` (`redact_old_message_ids.py:80-87`). Es el único guion que el `.dockerignore` deja pasar además del seed, y lo lanza `railway.cron.toml` cada día a las 03:00 UTC y una vez en cada despliegue.
- Al borrar una cuenta, `safety_events.user_id` pasa a `NULL` y las notas se quedan.
- **Comprobado el 2026-10-17 (tarea 1.4, parte de SEG-09b)**: las dos copias y el cron siguen igual, en otras líneas: la nota se añade en `safety_event_repository.py:197-244` (la entrada, en `:225-239`, y solo si hay texto), la copia de la bitácora en `safety_events_service.py:372-387` (`"notes"` en `:383`), y el cron solo quita `message_id` (`redact_old_message_ids.py:80-87`). **Lo que cambió después del 27 de septiembre**, y este diseño no tenía:
  - desde `eventos-sin-llaves` (A2, 2026-10-13) el administrador **ya no lee el texto de las notas de revisión clínica**: en la cola recibe `note: null` y `note_hidden: true` (`_notas_para_el_administrador`), y en la bitácora, `notes_present` en vez de `notes` (`bitacora_para_el_administrador.py:155-160`). Lee el texto solo de las que escribió un administrador. Así que la frase de arriba («el administrador lee las dos copias… a propósito») ya no es cierta, y tampoco el aviso que proponía D13;
  - desde `eventos-sueltos` (A3a, 2026-10-13, decisiones 32 y 33) el administrador no recibe la conversación de ningún evento, y hay una propiedad que vigila una prueba: **nada de lo que el administrador recibe de un evento cambia cuando un estudiante borra su conversación o su cuenta** (`test_eventos_sueltos.py::TestBorrarNoCambiaNada`). Retirar notas al borrar la cuenta es justo un cambio así, y D13 tiene que respetarla (abajo, «Cómo quedó»).

**Bitácora (R-1 residual)**
- Inventario AST del 2026-09-27: 41 llamadas a `audit_log_action` en `backend/app`, 38 con `details`, y 2 de ellas con un `details` no literal (`consent_service.py:175`, `config_router.py:121`). Escriben 53 claves distintas. `seed_admin.py` escribe además `source`.
- `_CLAVES_IDENTIFICADORAS` (`audit_service.py:156-165`) tiene 8 claves y cubre 5 de las 53. El resto no está clasificado en ningún sitio.
- La limpieza (`:168-223`) busca por actor, por el correo en claro (`:208`, criterio transitorio) y por los `user_login_failed` cuyo destino es la cuenta.
- **Comprobado el 2026-10-17 (tarea 1.4, parte de R-1)**: 42 llamadas en `backend/app` (39 con `details`) y 3 en `backend/scripts` (las dos `grant_admin` y el `password_changed` de `seed_admin.py`, con `source`, `previous_role` y `new_account`). La llamada nueva es el alta de revisión clínica (A3b, `users_service.create_clinical_reviewer`), que trae la clave `new_account`. Las dos no literales son las mismas (`config_router.py:121`, en `patch_admin_config`; `consent_service.py:175`, en `_audit_consent_change`). Se escriben 53 claves distintas de primer nivel, 5 clasificadas: la prueba nueva cayó con 48 sin clasificar, las que preveía el diseño. La lista estaba en `audit_service.py:162-171`, la limpieza en `:174-229` y el criterio del correo en `:214`. Fuera de la prueba AST queda una escritura a mano: `scripts/lineas_de_crisis_de_produccion.sql` inserta un `change_config` con `key`, `old_value` y `new_value`, las claves de `config_router.py`.

**Supresión**
- `DELETE /users/me/messages` (`data_control_router.py:219-245`) borra todas las sesiones de la cuenta. Con ellas caen en cascada los mensajes, las valoraciones, los reportes de mensajes y sus valoraciones de empatía; los eventos de seguridad pierden la sesión (`SET NULL`). La ruta no pide confirmación.
- No tiene consumidor en `frontend/src`. «Mis datos» (`Settings.tsx:1246-1287`) ofrece ver los datos, revocar el consentimiento e ir a Cuenta.
- Los diálogos destructivos ya usan `useDialogoModal` y una palabra: `ConfirmDeleteSessionModal` pide «CONFIRMAR» y `DeleteAccountModal`, «ELIMINAR», que el backend también exige (`schemas/preferences.py:29-35`).

**Evento del panel SOS (SEG-11)**
- `create_safety_event` guarda `session_id=body.session_id` sin mirar de quién es (`safety_event_router.py:21`).
- El panel lee la sesión de la URL (`StudentLayout.tsx:44`), y el POST no espera respuesta: `.catch(() => {})` (`SosPanel.tsx:65-74`).
- `SessionRepository.get_by_id` excluye por defecto las conversaciones ocultas (`session_repository.py:22-38`).
- **Comprobado el 2026-10-17 (tarea 1.6)**: la ruta seguía igual (`safety_event_router.py:12-30`, el `session_id` en `:21`); el panel lee ahora la sesión en `StudentLayout.tsx:45` y envía el POST en `SosPanel.tsx:69-74`. El 500 se reprodujo contra PostgreSQL local con `tests/postgres/test_evento_del_panel_sos_en_postgres.py::test_una_sesion_inexistente_no_da_500` sobre el código anterior: `IntegrityError` (`ForeignKeyViolationError` en `safety_events_session_id_fkey`), respuesta 500 y ningún evento guardado. Un `session_id` que no es un UUID no llega a la base: lo para la validación con 422.

**Servidor del modelo (SEG-13)**
- `.env.example:32-33` publica la URL de Modal y `LLM_API_KEY=not-used`, mientras `DEPLOY_RUNBOOK.md:133-134` y §4.3 dicen que la clave es obligatoria.
- `OpenAICompatAdapter` y `/llm/health` ya envían `settings.effective_llm_api_key` como `Authorization: Bearer`. Si `LLM_API_KEY` está vacía, envían `GEMINI_API_KEY` (`config.py:108-124`).
- No está comprobado qué exige hoy la función de Modal ni qué valor tiene la variable en Railway. **Resuelto por decisión (2026-10-17)**: el servidor se queda sin clave (D14), así que ya no importa lo primero; lo segundo se documenta (qué valor poner) en vez de comprobarse.

## Goals / Non-Goals

**Goals:**
- Que cambiar o restablecer la contraseña deje fuera toda sesión anterior y todo enlace de recuperación pendiente, sin sacar al dispositivo que la cambió y sin expulsar a nadie al desplegar.
- Que equivocarse de contraseña actual no parezca una sesión caducada.
- Que lo que el navegador guarda de una sesión (el historial en caché y el borrador) no pase a la cuenta que entre después, y que salir o suprimir lo borre.
- Que toda respuesta lleve las cabeceras básicas y una política de contenido que no rompa la SPA, el service worker, la voz ni el panel.
- Que el estudiante pueda borrar todas sus conversaciones desde Ajustes, con confirmación y diciéndole la verdad sobre qué se borra.
- Que el evento del panel SOS no se atribuya a una conversación ajena y no se pierda por una sesión que ya no existe.
- Que una clave nueva en la bitácora no pueda escapar a la clasificación, y que la limpieza deje de buscar por el correo en claro cuando sea seguro.
- Que el texto de las notas de revisión tenga plazo y desaparezca con la cuenta del estudiante, en sus dos copias.
- Que el repositorio no publique la dirección del servidor del modelo y que su falta de clave, aceptada por el PO, esté documentada con su cota y sin contradicciones.

**Non-Goals:**
- Rotar `JWT_SECRET` (SEG-12, riesgo aceptado), pasar R-4 a por IP, mover el token a una cookie `httpOnly` o acortar «recordarme».
- Un botón de «cerrar todas mis sesiones», o revocar al deshabilitar una cuenta.
- Retirar las notas de Reportes, cambiar qué ve el administrador (D-29) o tocar el consentimiento (R-3).
- `Permissions-Policy`, COOP, COEP, HSTS `preload` o `includeSubDomains`, y una ruta de informes de CSP.
- Tocar el repositorio `Gemma4-Mabel`. Lo hace su dueño, y este cambio documenta qué necesita.

## Decisions

### D1. Una versión de sesión por cuenta, no una fecha ni una lista de revocación

Columna `users.token_version INTEGER NOT NULL DEFAULT 0`, con `CHECK (token_version >= 0)`. Claim `ver` en el JWT. El middleware rechaza con 401 si `ver` no coincide con la versión de la cuenta.
- **Sin índice**: se lee con la fila que el middleware ya carga por clave primaria, así que no añade consultas.
- **Migración `015_users_token_version`**, aditiva, sobre `014_clinical_reviewer_role`. En PostgreSQL ≥ 11, `ADD COLUMN … NOT NULL DEFAULT 0` con un valor constante no reescribe la tabla; toma un bloqueo breve. La bajada es `DROP COLUMN`. Se diseña con el skill `database-schema-designer`, como manda `CLAUDE.md`, y su nombre sigue el idioma del módulo: el modelo `User` y sus columnas están en inglés.
- *Descartado*: `password_changed_at` comparado con `iat`. `iat` tiene resolución de segundos, así que el token emitido en el mismo segundo del cambio quedaría dentro o fuera según el redondeo. Además ata la revocación a la contraseña, y no serviría para un futuro «cerrar todas las sesiones».
- *Descartado*: una lista de revocación por `jti`. Es una tabla nueva, una consulta más en cada petición y una limpieza de caducados.
- *Descartado*: un sello aleatorio (UUID) en vez de un entero. Revoca igual, pero un token sin claim no se puede casar con «nunca rotado» sin otra marca, y el entero lo da gratis (D2). Su ventaja, que quien tenga `JWT_SECRET` no pueda adivinarlo, hoy no vale: la copia filtrada del `.env` también da la base de datos (SEG-12).
- *Descartado*: tokens cortos con renovación. Cambia el flujo entero del cliente.

### D2. Un token sin `ver` vale como versión 0

Nadie sale al desplegar: todas las cuentas empiezan en 0, y los tokens emitidos antes siguen valiendo hasta su vencimiento, como hoy. Tras el primer cambio de una cuenta, sus tokens sin `ver` dejan de valer. Un `ver` que no sea un entero se rechaza como token inválido.
- *Descartado*: exigir `ver` desde el primer despliegue. Expulsaría a todos, estudiantes incluidos si ocurre durante el estudio.

### D3. La versión sube en el mismo `UPDATE` que escribe el hash

`UserRepository.update_password` pasa a un único `UPDATE users SET hashed_password = :h, token_version = token_version + 1 WHERE id = :id RETURNING token_version`, sin commit (D-12), y devuelve la versión nueva. El reinicio de `seed_admin` hace lo mismo en su propia sesión, y solo cuando de verdad cambia el hash (`not password_matches and reset`).
- *Descartado*: `user.token_version += 1` en Python. Con dos cambios simultáneos, los dos leerían la misma versión y el token nuevo del que pierde la carrera seguiría valiendo. El `UPDATE` bloquea la fila y los serializa.
- Una prueba AST recorre `backend/app` y `backend/scripts`. Falla si aparece una asignación a `hashed_password` fuera de la creación de la cuenta y de estos dos caminos.

### D4. El dispositivo que cambia la contraseña sigue dentro, con el mismo vencimiento

`PUT /auth/change-password` devuelve un modelo declarado con `access_token` y `token_type`. El token nuevo lleva la versión nueva y el mismo `exp` que el token con el que se hizo la petición. Para leer ese `exp` hay una dependencia hermana de `get_current_user` que devuelve también la vigencia; `get_current_user` no cambia de firma, porque tiene decenas de puntos de llamada. El modal guarda el token con una acción del store que sustituye el token sin tocar el usuario.
- Restablecer no emite token: quien restablece no tiene sesión y entra después con la contraseña nueva.
- *Descartado*: un token nuevo de 24 h, que acortaría a quien entró con «recordarme», o de 7 días, que alargaría a quien no.
- *Descartado*: cerrar también la sesión actual. Obligaría a entrar otra vez justo después de cambiar la contraseña, sin ninguna ganancia.

### D5. Cambiar o restablecer anula todos los enlaces de recuperación pendientes

Un `UPDATE password_reset_tokens SET used_at = now() WHERE user_id = :u AND used_at IS NULL`, sin commit, en la misma transacción que el hash, la versión y la bitácora.
- *Descartado*: atar cada enlace a la versión de la cuenta. Sería otra columna para el mismo efecto.

### Cómo quedó el grupo 7 (2026-10-17)

Hecho según D1 a D5, con estas diferencias, ninguna de producto:
- **D3: un solo camino de escritura, no dos.** El reinicio de `seed_admin` ya no asigna el hash por su cuenta: llama a `UserRepository.update_password` y a `PasswordResetRepository.anular_los_abiertos`, en su propia sesión. Así la versión sube en el mismo `UPDATE` también ahí, y la prueba AST (`test_toda_escritura_de_la_contrasena_sube_la_version`) admite una única escritura del hash en una cuenta que ya existe, la de `update_password`, y comprueba que esa llamada lleva también `token_version`. El spec pide anular los enlaces en toda escritura de la contraseña, así que el reinicio los anula; solo cuando el hash cambia de verdad, como la versión.
- **D4: las dos dependencias comparten un ayudante, `_authenticate`**, que decodifica el token una sola vez, hace todas las comprobaciones y devuelve la cuenta y el payload; `get_current_session` saca de ahí el vencimiento y devuelve `CurrentSession(user, expires_at)`. Así quedó tras la revisión de código del 2026-10-17: la primera versión llamaba a `get_current_user` y volvía a decodificar el token (sin mirar la vigencia) para leer `exp`, dos validaciones que podían divergir el día que cambiara cómo se valida. La prueba que fija dónde se nombra el 401 (`test_contrasena_del_personal.py`) nombra ahora a `_authenticate`, que sigue en el middleware.
- **D4: la respuesta conserva `message`** además de `access_token` y `token_type` (`ChangePasswordResponse`), para el cliente anterior.
- **`create_jwt` exige `version`** (argumento con nombre, sin valor por defecto): olvidarla es un error al llamar, no un token que expulsa a quien cambió su contraseña. `expires` sustituye a la vigencia de `remember_me`.
- **El middleware compara la versión antes que la cuenta deshabilitada**: una sesión cerrada por un cambio de contraseña responde 401 aunque la cuenta esté además deshabilitada. Un `ver` que no es un entero se rechaza antes de leer la cuenta; `True` y `1.0` también, porque en Python valen 1.
- **Restablecer con una cuenta que ya no existe** (`update_password` no encuentra la fila, solo posible si se borra a mitad de la petición) responde 400 «Token inválido».
- **Las pruebas sin base atraviesan el `UPDATE` de verdad**: `FakeAsyncSession` (`tests/support.py`) aplica ahora los `UPDATE` de `users` y `password_reset_tokens` —evalúa su WHERE, con `IS NULL`, escribe sus `SET`, también `columna + n`, y devuelve su `RETURNING`— y sirve los enlaces de recuperación. Por eso M23 cae sin PostgreSQL.
- **La base desechable compartida de la marca `postgres`** (`mabel_flujo_pruebas`) tenía `users` del modelo anterior, y `create_all` no añade columnas: se le aplicó el mismo DDL de la 015, con `IF NOT EXISTS`. El código de quien no tenga este cambio la ignora.

### Trasladado de A3b: el rol real en la bitácora de la recuperación (2026-10-17)

`alcances-del-admin` (A3b) dejó anotado que `/auth/forgot-password` y `/auth/reset-password` escribían sus filas (`password_reset_requested`, `password_reset_completed`) con `actor_role="student"` también para el personal, y lo trasladó aquí porque este cambio toca esas dos rutas. Con el alta de revisión clínica, la primera acción de esa cuenta —elegir su contraseña con el enlace— quedaba en la bitácora como de un estudiante.
- `AuthService.forgot_password` y `reset_password` devuelven la cuenta, que ya tenían cargada, y la ruta escribe su rol. Sin una consulta más, que es lo que pedía el comentario del «hueco conocido» que había en la ruta.
- Sin cuenta, como antes: `forgot-password` no escribe nada (la respuesta es la misma exista el correo o no), y un enlace inválido no llega a la bitácora. Los tres roles caben en el CHECK `chk_audit_logs_actor_role` desde la migración 014.
- Cambia lo que se escribe desde el despliegue; las filas anteriores no se tocan.
- El administrador ve esas filas como antes: su destino es la propia cuenta, que no se oculta (`destino_para_el_administrador`).

### D6. Una contraseña actual errónea responde 403, no 401

`PUT /auth/change-password` responde **403** cuando la contraseña actual no coincide, y sigue contando para el límite de R-4 igual que hoy. El modal trata el 403 como hoy trata el 401. Un 401 en esa ruta vuelve a significar solo que la sesión no vale, que con D1 puede ocurrir de verdad. El interceptor no toca los 403 cuyo `detail` es texto: solo actúa con el objeto de `consent_status` (`client.ts:100-136`).
- *Descartado*: eximir la ruta en `AUTH_PATHS_WITHOUT_TOKEN`. Con D1, un 401 ahí puede ser una sesión revocada de verdad, y el estudiante leería «contraseña incorrecta» con la sesión muerta.
- *Descartado*: distinguir por el texto del `detail`. C-2 (⑯) va a cambiar esos textos, y A-8 retira justo los casamientos por texto.
- *Descartado por ahora*: añadir `WWW-Authenticate: Bearer error="invalid_token"` a los 401 de sesión y que el interceptor solo actúe con ella. Es lo correcto según RFC 6750, pero obliga a tocar los dos caminos del cliente (axios y el `fetch` del chat) para arreglar una sola ruta. Queda anotado como mejora posible.
- *Hecha el 2026-10-13*, antes que el resto del cambio (grupo 2 de las tareas). Dos residuos, aceptados:
  - En esta ruta el 403 con `detail` de texto tiene ahora dos lecturas: la contraseña incorrecta y la «Cuenta deshabilitada» del middleware. El modal pinta las dos como contraseña incorrecta, porque distinguir por el texto está descartado arriba. Una cuenta deshabilitada con la sesión aún abierta leería ese aviso; el resto de la aplicación ya le responde 403 en cada petición. Lo cierra de raíz un código en el `detail` o la cabecera de arriba.
  - Un cliente anterior al cambio, servido desde la caché del service worker, no conoce el 403 y pinta el `detail` tal cual. Por eso lleva tilde. Ya no cierra la sesión, que era lo grave.

### D7. Entrar, salir y suprimir borran lo que el navegador guarda del historial

Un módulo de `utils/` expone la purga, que nunca lanza y no hace nada sin `caches` (jsdom, HTTP, navegadores sin service worker). Borra las cachés de la API (`mabel-sessions-history`). La llaman:
- `authStore.login()`, porque cubre el dispositivo compartido aunque quien estaba antes no saliera;
- `logout()`, que cubre a quien sale y, con él, al borrado de cuenta, que pasa a llamarlo;
- el 401 de `atenderErrorDeSesion`;
- la supresión (D11).

El borrador va aparte, porque tiene que sobrevivir a la salida: se guarda con el id de su cuenta, `login()` lo borra si es de otra cuenta, y el chat solo lo restaura a la suya. Así sigue sirviendo para lo que existe: volver a entrar tras caducar la sesión sin perder lo escrito. Una prueba lee `vite.config.js` y falla si una regla guarda `/api/` con un `cacheName` que la purga no conoce.
- *Descartado*: `Vary: Authorization` en las respuestas de la API. Workbox caduca las entradas borrando por URL y, con `Vary`, no las encuentra (lo avisa su propio `StrategyHandler.cachePut`), así que la caché crecería sin caducar.
- *Descartado*: dejar de guardar el historial en caché. La lectura sin conexión forma parte de la PWA decidida en D-15, con el alcance que fijó la revisión CR-04 del 2026-05-25.
- *Descartado*: purgar desde el service worker al activarse. El modo `generateSW` no admite código propio sin pasar a `injectManifest`.
- *Descartado*: borrar el borrador al salir. Rompería justo el caso para el que existe: el aviso de sesión caducada pasa por `logout()` antes de volver a entrar.
- **Hecho el 2026-10-17** (grupo 3), en `utils/sesionEnElDispositivo.ts`. Tres detalles que el diseño no fijaba:
  - **Dos 401 a la vez.** El primero borra `mabel_user` del almacenamiento y el segundo, que trae el texto del borrador (el envío del chat y otra petición caducan juntos; `chatStore.test.ts` ya lo fijaba), ya no encontraría de quién es. `cuentaConSesion()` recuerda en memoria la cuenta que leyó; `login()` la renueva y `logout()` la suelta. Sin cuenta, el borrador no se guarda: guardarlo sin dueña sería dárselo a quien entre después.
  - **Formato.** `mabel_draft` pasa de texto suelto a `{"cuenta", "texto"}`. Un texto suelto de una versión anterior (por ejemplo, de un cliente servido desde la caché del service worker) no tiene dueña: no se restaura a nadie y `login()` lo borra.
  - **Dónde se mira la cuenta del chat.** `Chat.tsx` la toma del store (`useAuthStore.getState().user?.id`), no del almacenamiento. Un borrador de otra cuenta no se devuelve y tampoco se borra: es de su dueña, y quien lo borra es el `login()` de la siguiente.
- **El borrado de cuenta termina en `/login`, no en `/`.** `DeleteAccountModal` pasa por `logout()` y luego `navigate('/')`, pero el cambio del store llega antes que la navegación (el router la envuelve en una transición) y `ProtectedRoute` manda a `/login` a quien deja de tener sesión. Es lo que ya hacen «Salir» de `Consent` y de `ConsentRejected`, y la prueba lo reproduce con las guardas de verdad. Antes de este cambio el store seguía con sesión, así que `PublicRoute` devolvía a quien acababa de borrar su cuenta a su inicio, donde cada petición daba un 401. Si el PO prefiere la portada, haría falta una navegación completa (`window.location`), que además vaciaría la memoria de la aplicación; no se decide aquí.
- **No se hizo**: reproducir en navegador la exposición de la caché (tarea 1.2); y la purga no espera al borrado en `login()` ni en `logout()` (la hace en segundo plano y nunca falla), solo la espera quien la pide con `await` (la supresión, grupo 5).

### D8. Las cabeceras básicas, en un middleware ASGI puro que envuelve todo

`CabecerasDeSeguridadMiddleware` vive en `app/middleware/` y se registra el último, así que es el más externo. En `http.response.start` añade `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` y `Content-Security-Policy: frame-ancestors 'none'`. Solo con `CANONICAL_HOST` configurado añade también `Strict-Transport-Security`: `max-age=86400` en el primer despliegue y `max-age=31536000` tras una semana sin incidencias, en un commit aparte, sin `includeSubDomains` ni `preload`. Solo envuelve `send`: no toca `receive`, así que `request.is_disconnected()` sigue funcionando. Al ser el más externo de los propios, también las lleva la redirección canónica. Hay una excepción: el 500 de una excepción no controlada lo genera `ServerErrorMiddleware`, que Starlette pone por fuera de todo middleware propio, así que sale sin estas cabeceras. Es texto plano, sin datos, y se documenta en vez de envolver la aplicación entera, que cambiaría el objeto `app` que importan uvicorn y las pruebas.
- *Hecho el 2026-10-17* (`app/middleware/cabeceras_de_seguridad.py`). La pila queda, de fuera hacia dentro: cabeceras de seguridad, redirección canónica, CORS y el tope al cuerpo de D16. Las pruebas cruzan `app.main.app` entera, y el documento de la SPA y `sw.js` se prueban ejecutando `main.py` otra vez con `static/` apuntando a una carpeta temporal, porque en un clon limpio `backend/static` no existe y crearlo ensuciaría el repositorio y chocaría con el build del proyecto `build` de las e2e.
- *Descartado*: `@app.middleware("http")`. Es un `BaseHTTPMiddleware`, que oculta las desconexiones y ya rompió el saludo sin historial.
- *Descartado*: ponerlas en Cloudflare (reglas de transformación o HSTS del panel). Quedan fuera del repositorio, sin pruebas ni historial. Es la alternativa si el PO la prefiere.
- *Descartado*: `<meta http-equiv>`. No admite `frame-ancestors` ni HSTS.
- *Descartado*: HSTS en toda respuesta. El backend no sabe si la petición llegó por HTTPS, porque detrás de Cloudflare y Railway ve la del proxy. Los navegadores ignoran HSTS recibido por HTTP, así que en producción basta con enviarlo siempre, y en local no aporta nada.
- `same-origin` y no `strict-origin-when-cross-origin`: las rutas llevan el id de la conversación (`/session/<uuid>/chat`), las respuestas de Mabel pueden traer enlaces externos (`Markdown.tsx:53`), y lo único que se pide a otro origen son las fuentes.

### D9. La política de contenido completa, sin scripts en línea

La misma cabecera de D8 pasa a:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src 'self' https://fonts.gstatic.com; img-src 'self';
connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com;
worker-src 'self'; manifest-src 'self'; media-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- **`connect-src` lleva los orígenes de las fuentes** porque el service worker las descarga con `fetch`, y la política que le aplica es la de la respuesta de `sw.js`. Sin ellos, la PWA se quedaría sin sus fuentes.
- **`'unsafe-inline'` solo en estilos**, por los cuatro `<style>` del panel. Quitarlo es mover ese `@keyframes spin` a `index.css`, y puede hacerlo ⑪ o ⑬ al consolidar los modales.
- **`script-src 'self'` sin `blob:`**: el worklet del medidor pasa a un archivo estático del propio origen. Hoy el `catch` haría de red, pero sería una degradación en segundo plano, no un arreglo.
- *Descartado*: `Content-Security-Policy-Report-Only` con una ruta de informes. Exige una ruta pública sin autenticación que recibiría URL con ids de conversación, y una semana de tráfico real que después del estudio no habrá. La validación es la serie e2e contra el build servido por FastAPI con un detector de violaciones; la marcha atrás, revertir un commit aislado.
- *Descartado*: nonces o hashes. El HTML lo sirve `FileResponse` estático, y no hay scripts en línea que firmar.
- *Hecho el 2026-10-17* (`cabeceras_de_seguridad.py`, `public/rms-meter-worklet.js`, `useVoiceActivity.ts`, el proyecto `build` y el detector de las e2e). Lo que apareció al hacerlo, y que la propuesta no veía:
  - **`/docs` y `/redoc` no abren con esta política**: Swagger UI y ReDoc cargan sus scripts de un CDN y llevan uno en línea. Ya sin la política completa en esas rutas (y en `/docs/oauth2-redirect`), que conservan solo `frame-ancestors 'none'`. La documentación de la API se sirve también en producción (`FastAPI(...)` con las rutas por defecto); apagarla es otra decisión, y queda anotada.
  - **Chromium no informa de un worklet bloqueado.** Un `addModule` con una URL `blob:` falla con `AbortError`, pero no dispara `securitypolicyviolation` en el documento (la violación ocurre en el ámbito del worklet) ni escribe nada en la consola, medido con una sonda. Un detector de violaciones no puede vigilar el medidor de voz, justo lo que el `catch` del hook esconde. Por eso la e2e del modo voz mira la llamada real del hook a `audioWorklet.addModule` (la URL que pide y si el navegador la acepta) y exige `/rms-meter-worklet.js` con `ok: true`; y por eso el worklet se prueba también con la vitest.
  - **`page.addScriptTag` crea un `<script>` en línea**, que `script-src 'self'` bloquea: las dos e2e que inyectaban axe así fallarían en el proyecto `build`. Se sustituye por `page.evaluate(fuente)` (`inyectarAxe` en `e2e/apoyo.ts`), que va por el protocolo del navegador y funciona igual contra Vite.
  - **El detector es una fixture automática** (`e2e/fixtures.ts`): toda e2e recoge los `securitypolicyviolation` de cada documento (por una función expuesta, que sobrevive a las navegaciones) y los avisos de la consola de Chromium que nombran la política, y falla si hay alguno. Las 21 specs existentes importan `test` de ahí en vez de `@playwright/test`. En Vite no hay política y la lista sale vacía. No ve los workers ni el service worker: `politica-de-contenido.spec.ts` comprueba el del service worker aparte, con un `fetch` dentro del worker y un `securitypolicyviolation` escuchado allí, y una contraprueba contra un origen no admitido.
  - **El proyecto `build` solo existe con `E2E_BUILD=1`** y lleva los service workers bloqueados: con uno activo, `page.route` no ve lo que el service worker contesta (el historial y las fuentes), y varias e2e simulan justo eso. `politica-de-contenido.spec.ts` los permite, porque es lo que mide, y el proyecto `chromium` la ignora.
  - **El inventario de la tarea 1.3** no encontró nada más que admitir. Sí encontró un `Function("return this")` en el trozo de gráficas del panel, tras un `||` que ningún navegador alcanza; si alguna vez se ejecutara, el detector lo vería.

### D10. El evento del panel SOS guarda la sesión solo si es del estudiante

Si la sesión es del propio estudiante, incluida una oculta, se guarda con ella (`get_by_id(…, include_hidden=True)`). Si es de otra persona o no existe, el evento se registra igual, pero sin sesión, y la respuesta sigue siendo 201. En ese caso queda un aviso en el registro, sin identificadores.
- *Descartado*: 403 con una sesión ajena, como proponía la ronda 1. El panel sí se mostró, así que perder el evento perdería una señal de seguridad; el mismo estudiante puede registrar eventos sin sesión de todos modos. Lo único dañino era la atribución a la conversación de otra persona.
- *Descartado*: 404 con una sesión inexistente. La produce, sin manipular nada, la URL de una conversación recién borrada, y hoy acaba en un 500 por la clave foránea.

### D11. Supresión: botón en «Mis datos», confirmación en los dos lados

En «Mis datos» hay una fila nueva, «Borrar todas tus conversaciones», que abre un diálogo con `useDialogoModal`.
- **Qué dice**: qué se borra (todas las conversaciones, con sus mensajes, su check-in y su valoración) y qué se conserva (la cuenta, las preferencias, el consentimiento y los avisos de seguridad, sin la conversación). No se puede deshacer.
- **Confirmación**: exige escribir «CONFIRMAR», como borrar una conversación. El backend pasa a exigir `{"confirmation": "CONFIRMAR"}` y responde 422 sin ella, como `DELETE /users/me` exige «ELIMINAR». La ruta no tiene consumidor, así que no rompe a nadie.
- **Después**: purga (D7), vacía el store del chat, avisa con el número de conversaciones borradas y vuelve a Inicio.
- La UI se hace con el skill `frontend-design`, y el texto final lo aprueba el PO.
- *Descartado*: reutilizar `DeleteAccountModal`. Es otra acción, con otra palabra.
- *Descartado*: ponerlo en «Privacidad», junto al interruptor del historial. Mezclaría ocultar y borrar, que la política distingue (`DATA_RETENTION_POLICY.md` §5).
- *Descartado*: dejar la ruta sin confirmación. Un cliente con un fallo borraría todo el historial de una cuenta.
- **Hecho el 2026-10-17** (grupo 5). El PO aprobó el texto del diálogo tal cual (decisión 39 del plan de cierre): título «Borrar todas tus conversaciones»; cuerpo «Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones. Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación. No se puede deshacer.»; campo «Escribe CONFIRMAR para continuar»; botones «Cancelar» y «Borrar todo»; aviso «Se borraron N conversaciones.». Lo que se adaptó o se añadió, y hay que decirle al PO:
  - **Concordancia del aviso** (permitida): con 1, «Se borró 1 conversación.»; con 0, «No había conversaciones que borrar.».
  - **El cuerpo se reparte en tres párrafos** con las mismas palabras: lo que se borra, lo que se conserva y «No se puede deshacer.» (en negrita y en el rojo de peligro). Es solo maquetación; el diálogo lo declara como su descripción (`aria-describedby`).
  - **Textos que no estaban en lo aprobado**: el botón de la fila de «Mis datos» («Borrar conversaciones»; la etiqueta de la fila, «Borrar todas mis conversaciones», sí estaba aprobada, y la fila no lleva ayuda: el diálogo lo dice todo y una frase corta dejaba el texto de la fila estrecho en móvil, que `ajustes-estructura.spec.ts` vigila), el título del grupo («Borrar»), «Borrando…» mientras la petición viaja y el aviso de error «No pudimos borrar tus conversaciones. Inténtalo de nuevo.» (si el servidor da un motivo, se enseña ese).
  - **Dónde queda**: un grupo propio, «Borrar», entre «Consentimiento» y «Otros derechos». No va en una zona de peligro ni con el botón rojo: la fila es igual que las demás de la sección y el peso lo lleva el diálogo.
  - **Después de borrar**: espera a que la purga termine, vacía el chat en memoria con la acción `vaciarHistorial()` del almacén (revisión de código: el diálogo enumeraba ocho campos en un `setState`, se le quedaban `isLoadingSessions` e `isLoadingMessages`, y un campo nuevo habría quedado con datos; ahora la acción vuelve todo al estado inicial salvo `saveHistoryEnabled`, que es una preferencia), avisa, cierra Ajustes y navega a `/home`. Si el servidor falla, no se limpia nada y el diálogo sigue abierto para reintentar.
  - **Mientras borra** no se cierra (ni `Esc`, ni la ×, ni «Cancelar», ni el fondo): la persona no sabría si se borró o no.
  - Una conversación que Mabel esté respondiendo en ese momento (el flujo en curso) no se cancela; el borrado sigue siendo del servidor y el aviso lo dice con el número real.
  - El backend: `DeleteHistoryRequest` junto a `DeleteAccountRequest`; la palabra se compara exacta y responde 422 (no 400 como la cuenta, que en la práctica nunca llega a su 400: Pydantic rechaza antes).

### D12. Tres listas de claves, vigiladas por AST, y el correo en claro fuera cuando no quede ninguno

`audit_service.py` suma a `_CLAVES_IDENTIFICADORAS` otras dos listas:
- **`_CLAVES_IDENTIFICADORAS`** dice quién es el actor, y se borra con su cuenta.
- **`_CLAVES_SIN_DATOS_PERSONALES`**: estados, recuentos, filtros, formatos, versiones.
- **`_CLAVES_DE_TEXTO_LIBRE`**: lo que el personal escribe sobre otra persona (`notes`, `reason`, `disabled_reason`, `previous_reason`, los `old`/`new` de un grupo). Su regla es la retención (D13), no el borrado del actor.

Una prueba recorre con AST las llamadas a `audit_log_action` en `backend/app` y `backend/scripts`, y falla, nombrando la clave y su `archivo:línea`, si una clave escrita no está en exactamente una lista. También falla si aparece un `details` no literal fuera de los dos revisados.
- El criterio del correo en claro (`audit_service.py:208`) y el parámetro `email` se retiran solo si una lectura de producción, hecha por el orquestador con el usuario de solo lectura, da 0 filas con `detail ? 'email'`, y lo mismo en las bases locales. Si no da 0, se para y se decide con el PO.
- El runbook añade que, al restaurar una copia anterior al 2026-09-22, hay que correr `enmascarar_correos_de_la_bitacora.sql` antes de reabrir el servicio.
- *Descartado*: invertir la regla, con una lista blanca de lo que se conserva. Borraría más de lo que hoy se conserva a propósito, como el rastro del administrador.
- *Descartado*: validar las claves en tiempo de ejecución dentro de `audit_log_action`. Una clave nueva daría un 500 en una acción del estudiante.
- **Cómo quedó (2026-10-17)**:
  - `_LLAMADAS_REVISADAS` identifica cada llamada por `archivo::función` y no por línea, que se mueve. Donde las claves se pueden leer del código —un parámetro que llega literal desde quien llama, o un diccionario que se arma en la misma función—, la prueba comprueba además que la lista declarada no se queda corta.
  - Las claves sin una regla obvia: `student_ids` y `event_ids` van con las que no tienen datos personales, como referencias a filas igual que `target_id` (no dicen quién es el actor, y su sitio es el rastro del privilegio clínico); `cohort` y `filename`, con el texto libre del personal; `from` y `to` siguen siendo identificadoras (los nombres de `profile_updated`), aunque en la exportación de Métricas sean fechas, porque esa fila es de un administrador y la limpieza no la alcanza.
  - El recuento de 8.4: producción, 0 (el orquestador, con el usuario de solo lectura). En local, la base de desarrollo (`mabel_ia`, la de las e2e) tenía **141** filas de antes de R-1; se le pasó `enmascarar_correos_de_la_bitacora.sql`, primero en ensayo y después aplicado, y quedó en 0. Las otras cinco bases locales de Mabel daban 0.
  - Con el criterio se retiró la prueba que lo fijaba (`test_el_intento_fallido_de_login_tambien_pierde_el_correo`: una fila con el correo en claro, sin actor ni destino); `TestSoloPorLaCuenta::test_la_limpieza_no_compara_correos` la sustituye por los tres caminos de borrado.
  - El runbook (§7.2.bis) dice «anterior al 2026-09-23» y no «al 2026-09-22»: las filas viejas se enmascararon en producción al día siguiente del despliegue de R-1, así que una copia del 22 todavía las trae. La regla que da es el recuento, que vale para cualquier copia.

### D13. Retención de las notas: cada una desde su fecha, en el cron L2 y al borrar la cuenta

- **Qué se quita**: el texto, es decir, `note` en cada entrada de `admin_notes` y `notes` en la fila `review_safety_event`.
- **Qué se conserva**: la fecha, el estado, el rol y el autor, más una marca `note_purged_at` para que el panel diga «nota retirada» y no «se cambió el estado sin dejar nota». Los nombres de clave siguen el idioma del payload, que está en inglés.
- **Desde cuándo**: cada nota desde su propia fecha (`at`, y la fila de la bitácora desde su `created_at`), no desde el evento. Una nota escrita tarde sobre un evento viejo cumple su plazo entero. Una fecha ilegible no detiene la corrida: esa entrada se deja y se cuenta en el registro.
- **Dónde**: el mismo guion `redact_old_message_ids.py`, en la misma transacción, con su propia constante de días y una línea de registro por cada copia.
- **Al borrar la cuenta**: los dos caminos retiran las notas de los eventos del estudiante y sus copias en la bitácora, sin plazo, antes del `DELETE` y en la misma transacción que `anonimizar_bitacora`. Con pocos eventos por cuenta, basta el ORM, así que se prueba con los dobles.
- **Aviso en el campo de notas de la cola**: la administración técnica también lee la nota (D-29), así que no hay que escribir el nombre ni datos que identifiquen al estudiante, y se borra a los N días.
- *Descartado*: un guion y un servicio cron nuevos. Habría que permitirlo en `.dockerignore` y en `test_despliegue.py`, y crear otro servicio en Railway.
- *Descartado*: borrar la entrada entera. Se perdería quién revisó y cuándo, que es el rastro de rendición de cuentas.
- *Descartado*: un SQL de escritura manual para las notas antiguas. Lo hace el código desplegado, con un ensayo de solo lectura antes de la primera corrida.
- **Cómo quedó (2026-10-17)**. El PO ya había decidido (decisión 18, 2026-10-13): «Notas clínicas: 180 días y retiradas al eliminar la cuenta». Tres cosas del diseño de arriba se adaptaron a lo que entró después:
  - **Al borrar la cuenta se retiran las notas de revisión clínica**, en las dos copias y con una sola regla: `es_de_revision_clinica(rol)`, aplicada a `by_role` en la entrada y a `actor_role` en la fila. La primera versión tenía dos (en la entrada, «sin `by_role` es clínica»; en la bitácora, `actor_role != 'admin'`), y la revisión de código del 2026-10-17 vio que una nota anterior a la migración 014 perdía el texto en el evento y lo conservaba en la bitácora: su entrada no lleva `by_role` y su fila dice `actor_role='admin'`. Antes de la 014 no existía otro rol, así que esas notas son del administrador y esperan a su plazo en las dos copias. La vista del administrador sigue ocultándole el texto de esas entradas antiguas, que es lo prudente al mostrar y no cambia qué se retira; en producción no hay ninguna (la nota más antigua es del 2026-09-20). Lo fija `test_las_dos_copias_de_una_nota_corren_la_misma_suerte`. **Las que escribió un administrador esperan a su plazo de 180 días.** El administrador lee el texto de las suyas, en la cola y en la bitácora: si desaparecieran al borrar una cuenta, comparar dos lecturas le diría de quién era el evento, que es lo que cerraron las decisiones 32 y 33. Esa nota, además, no puede nombrar al estudiante, porque el administrador no ve su identidad (D-29). Coincide con la letra de la decisión 18, que habla de «notas clínicas». Lo fija `test_notas_al_eliminar_la_cuenta.py::test_la_nota_de_un_administrador_espera_a_su_plazo`. **A confirmar por el PO.** La alternativa es retirarlas todas y que el administrador deje de leer también las suyas, que cambia lo que A2 dejó a la vista.
  - **El administrador no recibe la marca de retirada de una nota clínica**: en la cola, `note_purged_at` llega en `null`, igual que el texto; en la bitácora, `notes_present` sigue en verdadero y la marca no sale. Para él, una nota clínica se ve igual antes y después de borrar la cuenta. Lo comprueba como propiedad `test_retirar_las_notas_no_cambia_lo_que_ve_el_administrador`, con las seis salidas: la cola, su CSV, el Resumen, el CSV de Seguridad, la bitácora y el PATCH. Sin el cambio en la bitácora, caía: `notes_present` pasaba a falso. Por lo mismo, la frase que el panel le enseña de una nota clínica cambia de «Su texto solo lo ve quien atiende el caso», que tras la retirada sería falsa, a «Su texto no se muestra a la administración», que vale en los dos casos. La marca de las notas de un administrador sí le llega: solo las retira el plazo, que depende de su fecha.
  - **El aviso del campo de notas** ya no puede decir que la administración técnica lee la nota: desde A2 no la lee. Dice la verdad de hoy, distinta según quién escribe. A revisión clínica: «Solo revisión clínica lee esta nota. Su texto se borra a los 180 días.» Al administrador: «Esta nota la leen la administración y revisión clínica. Su texto se borra a los 180 días.» Va como descripción accesible del campo. El texto lo aprueba el PO; el número sale de `DIAS_DEL_TEXTO_DE_UNA_NOTA` (`frontend/src/constants/notasDeRevision.ts`), que una vitest compara con `NOTE_RETENTION_DAYS` del cron.
- **Detalles de la implementación**:
  - Qué es retirar una nota se define una vez, en `backend/app/core/notas_de_revision.py`, sin modelos del ORM porque el cron no los carga. Lo usan el cron, los caminos de borrado (`app/services/notas_de_revision.py::retirar_notas_clinicas`) y las dos vistas. La entrada pierde `note` (y la clave antigua `notes`); la fila de la bitácora conserva `notes`, en `null`, como una revisión sin nota, y la marca es lo que dice que hubo una. Un texto vacío o de solo espacios no cuenta como nota: no se retira ni se marca.
  - En el cron, las dos copias se leen con `SELECT … FOR UPDATE` y se reescriben en Python con esas funciones, no la de la bitácora con un `UPDATE` en SQL: así «una nota con texto» significa lo mismo en las dos. El plazo cuenta desde `at` (con `datetime.fromisoformat`; sin zona, se toma por UTC) y desde `created_at` de la fila.
  - **Solo se leen y se bloquean las vencidas** (revisión de código del 2026-10-17). La primera versión filtraba el plazo de las entradas en Python, así que leía y bloqueaba todo evento con alguna nota con texto: el trabajo y los cerrojos crecían con cada nota de los últimos seis meses, y un PATCH del revisor sobre cualquiera de esos eventos esperaba al commit del cron. Ahora lo filtra el SQL (`NOTE_CANDIDATES_SQL`), con un cast protegido: compara solo las fechas con el formato exacto que escribe `update_status`, y solo si `pg_input_is_valid` dice que son una fecha (PostgreSQL 16 o posterior: producción tiene la 18.6, el CI previsto la 18 y la compose de desarrollo la 16). Lo que no sabe leer —ilegible u otro formato ISO— pasa a Python (`ELSE TRUE`), que lo retira, lo cuenta o lo deja: el SQL nunca deja fuera una nota que Python habría tocado. Cada corrida bloquea las notas vencidas desde la anterior y las fechas ilegibles, si las hay. Lo fijan `test_el_cron_solo_bloquea_los_eventos_con_notas_vencidas` (con la transacción del cron abierta, otra conexión bloquea con `NOWAIT` el evento en plazo), `test_lo_que_el_sql_deja_fuera_python_no_lo_habria_tocado` y `test_una_nota_vencida_en_otro_formato_iso_tambien_se_retira`.
  - El panel deduce por qué se retiró una nota comparando su fecha con la de la retirada: «a los 180 días de escribirse» o «al eliminarse la cuenta del estudiante». Una nota que ya había cumplido su plazo cuando se borró la cuenta, antes de que pasara el cron, se anuncia como retirada por el plazo, que también es cierto.
  - Corrida completa del guion (`python -m scripts.redact_old_message_ids`) contra la base desechable, con una nota de hace 200 días y otra de hace 10: la primera corrida retiró 1 de cada copia y la segunda, 0; la de hace 10 días se quedó entera.

### D14. SEG-13: el servidor se queda sin clave (decisión 9 del PO), y la plantilla y el runbook lo dicen

> Reescrita el 2026-10-17. La versión de la propuesta del 25 exigía una clave en Modal y la ponía en Railway, en ese orden. El PO decidió (decisión 9 de `docs/PLAN_DE_CIERRE_2026-10-13.md`, §2 y §3) que **el servidor del modelo en Modal se queda sin clave**: riesgo aceptado.

- **Qué se acepta**: un tercero que conozca la dirección puede gastar GPU u ocupar las cuatro ranuras mientras los estudiantes usan el modelo. **Su cota**: `max_containers=2`, unos 28 US$ al día en el peor caso (cifra del plan, §3).
- **En Modal y en Railway no hay nada que hacer**: las tareas 11.2 y 11.3 pasan a «no aplica».
- **El backend no cambia**: ya envía `Authorization: Bearer <LLM_API_KEY>`. Un servidor sin clave la ignora; si algún día se exige, basta con poner la clave en Railway y exigirla en Modal, en ese orden (§4.3 del runbook).
- **Qué valor lleva `LLM_API_KEY`**: un texto cualquiera, no vacío y que no sea un secreto (`sin-clave`). Vacía, `effective_llm_api_key` cae en `GEMINI_API_KEY` y esa clave de Google viajaría a Modal en cada petición. Dos pruebas fijan ese comportamiento, que el runbook afirma.
- **En este repositorio**: `.env.example` pasa a marcadores (`https://<workspace>--<app>-serve.modal.run/v1` y `<clave-del-servidor-del-modelo>`), con un comentario que dice lo anterior; el runbook (§3.4 y §4.3) deja de decir que Modal exige un token y pasa a decir que no lo exige, por qué, con qué cota y qué poner; y `test_la_plantilla_no_publica_el_servidor_del_modelo` vigila la plantilla (M48).
- **El runbook mandaba pegar en `LLM_API_KEY` el token de la cuenta de Modal** (`modal token new`), que es la credencial del workspace y no la del endpoint. Se retira y se avisa de no hacerlo.
- **Pendiente de comprobar por el dueño de `Gemma4-Mabel`** (no se ve desde aquí): si los endpoints de estado de `llama-server` (`/props`, `/slots`) están abiertos y qué devuelven. Si `/slots` devolviera el prompt en curso, sería el turno de un estudiante, y la cota de gasto no cubre esa exposición. Se anota en el runbook; no se actúa sin decisión del PO.
- *Descartado*: la autenticación por proxy de Modal (`Modal-Key`/`Modal-Secret`). El cliente OpenAI no envía esas cabeceras sin tocar el adaptador, y la decisión es no exigir nada.
- *Descartado*: cambiar el nombre del endpoint para sacar la URL del historial de git. Con el servidor sin clave la dirección es lo único que lo separa de un tercero, así que sería lo útil; pero la decisión 9 es dejarlo, y se documenta.

### D15. Un commit por grupo, y la CSP en su propio merge

Cada grupo se puede revertir solo. Los merges a `master` los pide el PO por bloques: los adelantables que decida, después SEG-11, SEG-07, R-1 y SEG-09b, después SEG-08b sola, y SEG-13, que desde la decisión 9 del PO (2026-10-13) no espera a nadie.

### D16. Un tope al cuerpo de las peticiones, en tres escalones y en un middleware ASGI puro

Nace de la revisión de `arreglos-de-la-ronda-3` (tarea 13.11): FastAPI lee entero el cuerpo de cualquier ruta que lo declara, y un 422 lo devuelve dentro del error. Una petición de megas ocupaba la memoria del único proceso mientras se leía y se volvía a pagar al responder. El correo del inicio de sesión ya tiene su tope de 254 caracteres (PER3-01), pero lo aplica el validador, es decir, después de leer. Uvicorn no ofrece un tope al cuerpo: solo `h11_max_incomplete_event_size`, que mide la línea y las cabeceras.

- **Dónde**: `TopeDelCuerpoMiddleware` en `app/middleware/tope_del_cuerpo.py`, registrado el primero, es decir, el más interno de los propios. Queda por dentro de CORS, así el 413 lleva sus cabeceras (el navegador del desarrollo habla con el 8000 desde el 5173 y, sin ellas, vería un fallo de red en vez del 413), y por dentro de D8, así lleva también las de seguridad. Orden, de fuera hacia dentro: cabeceras de seguridad, redirección canónica, CORS, tope.
- **Cómo corta**, según lo que la petición diga de sí misma:
  - con `Content-Length` mayor que el tope, responde el 413 sin llamar a la aplicación: no lee el cuerpo ni espera a que llegue;
  - sin `Content-Length` (`Transfer-Encoding: chunked`), o con uno que miente, cuenta lo que entrega `receive`. En cuanto se pasa **no lanza nada**: le da a la aplicación un `http.disconnect` (lo que le daría un cliente que se fue) y deja de leer del servidor. Quien contesta es el propio middleware, igual en toda ruta (corregido tras la revisión de código del 2026-10-17, ver abajo):
    - si la respuesta **aún no empezó**, un 413 limpio, y se descarta lo que la aplicación conteste después (FastAPI, al ver la desconexión mientras lee el cuerpo, responde un 400 «There was an error parsing the body»);
    - si **ya empezó** (un stream, como el saludo con latido), el 200 salió y no se puede cambiar: la aplicación ve la desconexión, deja de generar y cancela lo que esperaba, y el middleware cierra el cuerpo con un último trozo vacío. **El cliente ve un 200 con un stream que termina sin lo que faltaba, bien formado**, no una conexión abortada; el registro no queda con una excepción sin tratar;
    - una excepción de la aplicación después del corte no escapa; una sin corte sigue su camino.
  - El 413 lleva `Connection: close` (un cliente que mandó de más puede seguir mandando), un mensaje en español y no repite nada de lo enviado.
- **Antes del corte no toca `http.disconnect`** ni ningún mensaje que no sea `http.request`: solo suma los bytes del cuerpo. El saludo sin historial pregunta `request.is_disconnected()` sin haber leído el cuerpo, y `test_saludo_con_la_pila_real.py` atraviesa esta misma pila. Tras el corte, `is_disconnected()` dice que sí.
- **Por qué no se lanza una excepción desde `receive`** (el primer diseño, que la revisión de código encontró roto): dependía de que FastAPI estuviera leyendo el cuerpo y relanzara la `HTTPException` (`routing.py`: «If a middleware raises an HTTPException, it should be raised again»). Una ruta que nunca lo lee y devuelve un `StreamingResponse` —`POST /sessions/{id}/greeting`— tiene a Starlette consumiendo esos mensajes en `listen_for_disconnect`, dentro del grupo de tareas de la respuesta: el 200 ya había empezado y la excepción escapaba a mitad del stream (`RuntimeError: Caught handled exception, but response already started`), con el cliente viendo un stream abortado y una excepción sin tratar en el registro. Con ASGI 2.4, donde nadie escucha la desconexión, un `request.is_disconnected()` de la ruta (el latido del saludo) habría lanzado en medio de la ruta. Decir «el cliente se fue» no depende de quién lea.
- **Los números** (inventario del 2026-10-17 sobre `app.openapi()`: 28 rutas con cuerpo, 27 de JSON y una multipart; la mayoría de sus campos de texto no tiene `max_length`, así que el esquema no da un techo y hubo que medir):

  | Rutas | Mayor cuerpo legítimo | Tope |
  |---|---|---|
  | Todas las demás | El texto de un consentimiento nuevo (`POST /admin/consent-versions`): 18,5 KB la v3.1. Le siguen la acción masiva y el grupo masivo (500 identificadores, unos 21 KB) y el vocabulario de riesgo (`PATCH /admin/config/safety_keywords`, 17 entradas hoy, menos de 1 KB) | **128 KiB**, unas siete veces el mayor |
  | `POST /sessions/{id}/messages` | Con historial, 2 000 caracteres. Sin historial lleva `contexto`: **108 KB** con 40 turnos reales (la respuesta más larga de las 81 medidas del banco, 945 caracteres, y mensajes de 2 000); el techo del cliente (`chatStore.ts`: 40 turnos de 8 000 unidades UTF-16, a 3 bytes por unidad, texto BMP no latino) es de **970 570 bytes**; el del esquema en español (50 turnos de 8 000 caracteres a 2 bytes) es de 809 700 | **1 MiB** (1 048 576), que cubre los dos techos. Con 3 bytes por carácter el esquema admitiría hasta 1 211 700, pero ningún cliente lo produce, y la prueba nombra el día en que el esquema o el cliente cambien |
  | `POST /admin/study-imports` | El CSV de hasta `MAX_UPLOAD_BYTES` (1 MiB), más las fronteras del multipart (unos cientos de bytes) | `MAX_UPLOAD_BYTES` + 64 KiB. Lo que pasa de 1 MiB pero cabe lo rechaza la ruta con su propio aviso; lo que pasa de ahí, el middleware, con el mismo texto |

- **La tabla es de `main.py`** (`TOPES_DEL_CUERPO`), junto al registro, y dos pruebas la vigilan: que el mayor cuerpo legítimo de cada ruta con tope propio cabe, y que cada patrón casa con exactamente una ruta de la API. Un renombrado no puede dejar al chat con el tope de 128 KiB sin que nada caiga.
- *Descartado*: leer el cuerpo entero antes de llamar a la aplicación y reponerlo después. Consume el primer `http.request` aunque la ruta no lo pida, así que el `request.is_disconnected()` del saludo ve ese mensaje en vez de la desconexión.
- *Descartado*: un `@app.middleware("http")`, por lo mismo que en D8.
- *Descartado*: un solo tope de 1 MiB para todo. Dejaría que el inicio de sesión leyera y devolviera un cuerpo de un mega, que es lo que se quiere evitar.
- *Descartado*: el límite de Cloudflare (del orden de 100 MB en la documentación pública de sus planes gratuitos) o de Railway. No se configura por ruta y queda fuera del repositorio.
- *Descartado*: bajar `max_length` en cada esquema. Protege después de leer y no cubre las rutas sin esquema de texto.
- *Descartado*: cortar la conexión sin responder. Un cliente legítimo que se pasara no sabría por qué.
- **Queda fuera**: el tiempo que tarda un cliente en enviar (un cuerpo lento) y el 500 de una excepción no controlada, que sale sin cabeceras (D8).
- **Efecto sobre el estudio**: ninguno. El mayor mensaje que puede producir el cliente cabe con holgura.

## Risks / Trade-offs

- **[El despliegue expulsa a todos]** → D2: sin `ver` vale 0, y lo fija una prueba.
- **[Un cliente anterior, servido desde la caché del service worker, no guarda el token nuevo]** → Tras cambiar la contraseña, su siguiente petición recibe un 401 y abre «Sesión expirada»; se vuelve a entrar con la contraseña nueva. Es una molestia, no un riesgo, y dura lo que tarde el service worker en servir el cliente nuevo. Anotado el 2026-10-17.
- **[«¿No la recuerdas?» dice «Tu sesión seguirá abierta»]** → Es verdad al enviar el enlace, pero usarlo cierra todas las sesiones, también la de ese diálogo (D3). El texto no se tocó: cambiarlo es del PO. Anotado el 2026-10-17.
- **[El dispositivo que cambia la contraseña queda fuera por no guardar el token nuevo]** → Una vitest del modal y una e2e con dos contextos de navegador.
- **[El reinicio de `seed_admin` cierra las sesiones del administrador en cada despliegue]** → Solo incrementa cuando cambia el hash. El runbook ya manda quitar `ADMIN_RESET_PASSWORD` tras un despliegue.
- **[Carrera entre dos cambios]** → D3, probado contra PostgreSQL.
- **[Bajar la migración resucita tokens revocados]** → Tras un `DROP COLUMN` todas las cuentas vuelven a 0. Revertir el código no obliga a bajar la migración: el código viejo ignora la columna y el claim. El runbook dice que no se baje antes de 7 días.
- **[HSTS fija HTTPS si algún día falla el certificado]** → Primero un día y sin subdominios; los certificados los gestiona Cloudflare.
- **[`nosniff` bloquea un recurso servido con un tipo erróneo]** → La serie e2e contra el build. `.webmanifest` ya está registrado (`main.py:45`).
- **[La CSP rompe las fuentes, la voz, el service worker o el panel]** → Worklet estático, `connect-src` con las fuentes, `'unsafe-inline'` en estilos, e2e contra el build con detector, merge aislado y revertir. Tras el despliegue, el PO lo comprueba en un iPhone y en un Android.
- **[El middleware nuevo vuelve a ocultar las desconexiones]** → ASGI puro, y `test_saludo_con_la_pila_real.py` en cada corrida.
- **[El tope al cuerpo rechaza un mensaje legítimo y el estudiante lo pierde]** → Los topes salen de una medición (D16), con 1 MiB para el chat frente a un máximo del cliente de 970 570 bytes. Tres pruebas lo vigilan: que el mayor cuerpo legítimo de cada ruta con tope propio cabe, que el patrón de cada una sigue apuntando a una ruta que existe (un renombrado no puede dejar al chat con 128 KiB) y que el esquema no cambió sus topes sin remedir. El 413 deja un aviso en el registro, sin identificadores.
- **[La purga al entrar borra la lectura sin conexión del mismo estudiante]** → Aceptado: al entrar hay red, y la caché se vuelve a llenar.
- **[SEG-11 esconde una manipulación]** → Un aviso en el registro, sin identificadores.
- **[La supresión borra datos del estudio]** → Decisión explícita del PO (2026-10-17, decisiones 18 y 39): entra antes del estudio. La bitácora conserva `user_messages_hard_delete` con los recuentos, y «Efecto sobre los datos del estudio» dice qué queda de quien la use.
- **[La primera corrida del cron borra de golpe el texto de las notas antiguas]** → Antes del merge, un ensayo de solo lectura: cuántas notas, de cuántos eventos y cuál es la más vieja, en las dos copias. El PO lo aprueba y confirma que Railway tiene una copia de la base. Hecho el 2026-10-17 por el orquestador: 1 nota con texto en `admin_notes` (la más antigua, del 2026-09-20) y 1 fila `review_safety_event` con `notes`; ninguna pasa de 180 días, así que la primera corrida no retira nada.
- **[Retirar las notas al borrar una cuenta le dice al administrador de quién era el evento]** → Solo se retiran en el acto las clínicas, cuya retirada el administrador no ve; las suyas esperan al plazo (D13, «Cómo quedó»). Lo vigila una prueba de la propiedad.
- **[Se restaura una copia de la base anterior a una retirada]** → La copia trae los textos de vuelta. El cron los vuelve a retirar en su siguiente corrida si pasan de 180 días; los que se retiraron al borrar una cuenta vuelven con la cuenta, que también vuelve: es el problema general de restaurar una copia después de una supresión, no uno de este cambio.
- **[El contrato de claves se vuelve un trámite]** → La prueba nombra la clave y su `archivo:línea`, y clasificarla es una línea.
- **[Se retira el criterio del correo y después se restaura una copia vieja]** → El guion de enmascarado no se retira, y el runbook dice cuándo correrlo.
- **[Un tercero usa el servidor del modelo sin clave]** → Aceptado por el PO (D14). Lo acota `max_containers=2`: unos 28 US$ al día en el peor caso. La dirección ya no está en `.env.example`.
- **[`LLM_API_KEY` vacía manda la clave de Google a Modal]** → El runbook manda un texto no vacío, y dos pruebas fijan la caída en `GEMINI_API_KEY`.
- **[Conflictos con ⑧ grupo 7, ⑪, ⑬ y ⑯]** → El orden de la propuesta, y la tarea 1 comprueba qué entró antes.
- **[Ninguna e2e cambia la contraseña ni borra historial o cuenta]** → e2e nuevas con cuentas creadas para la prueba, nunca la compartida. Siguen siendo solo locales hasta que ⑫ dé las e2e sembradas.

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite completa (`PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, o `npx vitest run`, o la e2e nombrada). Se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original. Las pruebas de `tests/postgres/` corren con `PRUEBAS_POSTGRES_URL` apuntando a una base desechable, y en el CI si ⑫ ya entró.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | La contraseña actual errónea vuelve a responder 401 (hecha el 2026-10-13) | `backend/tests/test_contrasena_del_personal.py::test_la_contrasena_actual_incorrecta_no_parece_una_sesion_caducada` y los de `test_limites_de_intentos.py::TestCambioDeContrasena` |
| M2 | El modal deja de tratar el 403 (hecha el 2026-10-13) | vitest `components/settings/__pruebas__/cambio-de-contrasena.test.tsx` › «una contraseña actual errónea no cierra la sesión y lo dice» |
| M3 | Se exime `/auth/change-password` en el interceptor (hecha el 2026-10-13) | vitest `cambio-de-contrasena.test.tsx` › «un 401 al cambiar la contraseña sí cierra la sesión» |
| M4 | `logout()` no purga | vitest `stores/__pruebas__/sesion-en-el-dispositivo.test.ts` › «salir borra las cachés de la API» |
| M5 | `login()` no purga | ídem › «entrar borra las cachés de la API» |
| M6 | El 401 no purga | vitest `api/__pruebas__/errores-de-sesion.test.ts` › «un 401 borra las cachés de la API» |
| M7 | El borrado de cuenta no pasa por `logout()` | vitest `components/settings/__pruebas__/eliminar-cuenta.test.tsx` › «borrar la cuenta cierra el store y borra las cachés» |
| M8 | Una regla nueva guarda `/api/` con un `cacheName` que la purga no conoce | vitest `sesion-en-el-dispositivo.test.ts` › «toda caché de la API está en la purga» |
| M9 | El borrador se restaura sin mirar la cuenta, o `login()` deja el de otra cuenta | vitest `pages/__pruebas__/borrador-de-otra-cuenta.test.tsx` › «el borrador de otra cuenta no se restaura» |
| M10 | Se quita el registro del middleware de cabeceras | `backend/tests/test_cabeceras_de_seguridad.py::test_toda_respuesta_lleva_las_cabeceras_basicas` |
| M11 | HSTS sin la condición de `CANONICAL_HOST` | `::test_sin_dominio_canonico_no_hay_hsts` |
| M12 | El middleware se registra antes que la redirección canónica | `::test_la_redireccion_tambien_las_lleva` |
| M13 | El middleware se reescribe como `@app.middleware("http")` | `tests/test_saludo_con_la_pila_real.py` y `::test_el_middleware_es_asgi_puro` |
| M14 | El backend borra el historial sin confirmación | `backend/tests/test_supresion_del_historial.py::test_sin_confirmacion_no_se_borra_nada` |
| M15 | El botón se habilita sin la palabra | vitest `pages/__pruebas__/supresion-del-historial.test.tsx` › «no se puede borrar sin escribir CONFIRMAR» |
| M16 | La supresión no purga | ídem › «tras borrar se vacía la caché de la API» |
| M17 | La supresión no deja su fila en la bitácora | `test_supresion_del_historial.py::test_deja_su_fila_en_la_bitacora` |
| M18 | Se quita la comprobación de la sesión del evento | `backend/tests/test_evento_del_panel_sos.py::test_una_sesion_ajena_se_registra_sin_sesion` y `::test_una_sesion_inexistente_se_registra_sin_sesion` |
| M19 | Se comprueba sin `include_hidden` | `::test_una_sesion_propia_se_registra_con_su_sesion[oculta]` |
| M20 | Se rechaza con 403 en vez de registrar sin sesión | `::test_una_sesion_ajena_se_registra_sin_sesion` |
| M21 | El middleware no compara la versión | `test_sesiones_revocables.py::test_un_token_de_una_version_anterior_es_401` |
| M22 | Un token sin `ver` vale siempre | `::test_un_token_sin_version_no_vale_tras_un_cambio` |
| M23 | `update_password` no incrementa | `::test_cambiar_la_contrasena_cierra_las_demas_sesiones` y `::test_restablecer_la_contrasena_cierra_todas_las_sesiones` |
| M24 | El incremento pasa a Python (leer, sumar, escribir) | `tests/postgres/test_version_de_sesion_en_postgres.py::test_dos_cambios_simultaneos_dejan_versiones_distintas` |
| M25 | El cambio no devuelve token, o lo firma con la versión vieja | `::test_el_dispositivo_que_cambia_recibe_un_token_nuevo` y vitest › «tras cambiarla, el dispositivo guarda el token nuevo» |
| M26 | El token nuevo con 24 h fijas | `::test_el_token_nuevo_conserva_el_vencimiento` |
| M27 | No se anulan los enlaces pendientes | `::test_restablecer_anula_los_demas_enlaces` y `::test_cambiar_anula_los_enlaces_pendientes` |
| M28 | `seed_admin` reinicia sin incrementar | `backend/tests/test_seed_admin.py::test_el_reinicio_cierra_las_sesiones_del_administrador` |
| M29 | Una asignación nueva a `hashed_password` fuera de los caminos conocidos | `test_sesiones_revocables.py::test_toda_escritura_de_la_contrasena_sube_la_version` |
| M30 | `token_de_prueba` sin versión | `backend/tests/test_token_de_prueba.py::test_el_token_lleva_la_version_de_la_cuenta` |
| M31 | Una clave nueva sin clasificar en una llamada | `backend/tests/test_claves_de_la_bitacora.py::test_toda_clave_escrita_esta_clasificada`, que la nombra con su `archivo:línea` |
| M32 | Una clave en dos listas | `::test_ninguna_clave_esta_en_dos_listas` |
| M33 | Una llamada nueva con `details` no literal | `::test_las_llamadas_no_literales_son_las_revisadas` |
| M34 | Tras retirar el criterio, la limpieza vuelve a comparar el correo | `test_bitacora_tras_eliminar_cuenta.py::test_la_limpieza_no_compara_correos` |
| M35 | El cron no retira las notas | `tests/postgres/test_retencion_de_notas.py::test_las_notas_vencidas_pierden_su_texto` |
| M36 | El cron retira también las que están en plazo | `::test_las_notas_dentro_del_plazo_se_conservan` |
| M37 | Solo retira una de las dos copias (dos mutaciones) | `::test_las_notas_vencidas_pierden_su_texto` o `::test_la_copia_de_la_bitacora_tambien_pierde_el_texto` |
| M38 | Borra la entrada entera | `::test_la_entrada_conserva_fecha_estado_y_rol` |
| M39 | Cuenta el plazo desde el evento y no desde la nota | `::test_una_nota_reciente_de_un_evento_viejo_se_conserva` |
| M40 | Una fecha ilegible detiene la corrida | `::test_una_fecha_ilegible_no_detiene_la_corrida` |
| M41 | Un camino de borrado no retira las notas (una mutación por camino) | `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_los_caminos_de_borrado_retiran_las_notas` |
| M42 | El panel pinta «sin nota» para una nota retirada | vitest `estados-de-eventos-en-el-panel.test.tsx` › «una nota retirada se anuncia como retirada» |
| M43 | `script-src` admite `'unsafe-inline'`, `'unsafe-eval'` o `blob:` (tres mutaciones) | `test_cabeceras_de_seguridad.py::test_la_politica_no_admite_scripts_en_linea` y `::test_la_politica_es_la_de_d9`; con `'unsafe-inline'`, también las cinco de `politica-de-contenido.spec.ts` que miran las cabeceras y «un script en línea es una violación» |
| M44 | Se quitan las fuentes de `connect-src` | `::test_el_service_worker_puede_descargar_las_fuentes` y, en el navegador, `politica-de-contenido.spec.ts` › «se activa bajo la política y puede pedir las fuentes de Google» |
| M45 | El worklet vuelve a `blob:` | vitest `hooks/__pruebas__/medidor-de-voz.test.ts` › «el worklet se carga desde el propio origen» y, con el hook real y el build reconstruido, `politica-de-contenido.spec.ts` › «al hablar Mabel, el medidor carga su procesador…» (pide `blob:…` y falla con `AbortError`). El detector no lo ve: Chromium no informa de los worklets |
| M46 | Se quita `'unsafe-inline'` de estilos sin mover los `<style>` | `test_cabeceras_de_seguridad.py::test_las_fuentes_y_los_estilos_de_google_se_admiten_donde_se_usan` y, en el navegador, los dos diálogos de `politica-de-contenido.spec.ts` (los que llevan `<style>`) |
| M47 | Se quita `https://fonts.googleapis.com` de `style-src` | ídem; en el navegador, nueve pruebas de `politica-de-contenido.spec.ts`, en cualquier pantalla |
| M61 | `/docs` y `/redoc` pierden su política mínima | `test_cabeceras_de_seguridad.py::test_la_documentacion_de_la_api_conserva_su_politica_minima` |
| M62 | La excepción de la documentación cubre también `/api` | `::test_la_politica_es_la_de_d9` y otras tres |
| M48 | La plantilla vuelve a publicar la URL o `not-used` | `backend/tests/test_configuracion.py::test_la_plantilla_no_publica_el_servidor_del_modelo` |
| M13 bis | El middleware de cabeceras envuelve `receive` | `test_cabeceras_de_seguridad.py::test_no_envuelve_receive` |
| M49 | Se quita el registro del tope al cuerpo | `test_tope_del_cuerpo.py::test_un_cuerpo_declarado_de_mas_no_entra_en_la_app`, `::test_toda_ruta_con_cuerpo_responde_413_si_se_pasa` (las 28 rutas) y `test_tope_del_correo.py::test_un_correo_de_megas_se_corta_antes_de_leerse` |
| M50 | El tope no mira el `Content-Length` declarado | `::test_un_cuerpo_declarado_de_mas_no_entra_en_la_app` y los dos de uvicorn «sin esperar el cuerpo» |
| M51 | El tope no cuenta el cuerpo troceado | `::test_sin_content_length_se_corta_en_cuanto_se_pasa`, la de cada ruta con cuerpo y las dos de uvicorn troceado |
| M52 | El borde cuenta un byte de más (dos mutaciones: declarado y troceado) | `::test_el_ultimo_byte_del_tope_pasa_y_el_siguiente_no` y `::test_la_cuenta_del_cuerpo_troceado_tambien_es_exacta` |
| M53 | El tope esconde la desconexión (la convierte en un `http.request`) | `::test_http_disconnect_pasa_intacto` y `test_saludo_con_la_pila_real.py::test_si_el_cliente_se_va_mientras_mabel_saluda_no_se_marca`. *La versión que la esconde siempre cuelga la suite entera* (`listen_for_disconnect` gira para siempre): se mutó solo la primera vez |
| M54 | El chat con el tope pequeño (128 KiB) | `::test_el_chat_admite_el_mayor_mensaje_legitimo` (los dos techos) |
| M55 | La importación sin margen para el multipart, o con un tope de 100 MiB | `::test_la_importacion_admite_un_csv_del_tamano_que_acepta_su_ruta` y `::test_el_tope_de_la_importacion_deja_margen_para_el_multipart`; el segundo, `::test_la_importacion_rechaza_lo_que_pasa_de_su_tope` |
| M56 | El 413 sin `Connection: close` | `::test_el_413_cierra_la_conexion` y los de uvicorn |
| M57 | El patrón del chat deja de casar con su ruta (renombrado) | `::test_cada_tope_propio_apunta_a_una_ruta_que_existe` |
| M58 | (sustituida) Desde `receive` sale otra excepción en vez de `HTTPException(413)`: el diseño ya no lanza | ver M64 a M72 |
| M64 | Tras el corte, `receive` sigue leyendo del servidor | `::test_tras_el_corte_receive_dice_siempre_que_el_cliente_se_fue_sin_volver_a_leer` |
| M65 | El corte vuelve a lanzar una excepción desde `receive` | `::test_un_cuerpo_troceado_de_mas_al_saludo_corta_el_stream_sin_excepcion` y las demás del saludo, incluidas las de uvicorn con `httptools` y `h11` |
| M66 | Sin 413 cuando la aplicación no responde tras el corte | `::test_si_la_respuesta_no_ha_empezado_el_corte_es_un_413_limpio` |
| M67 | Se deja pasar lo que conteste la aplicación tras el corte (el 400) | `::test_si_la_aplicacion_contesta_otra_cosa_tras_el_corte_vale_el_413` |
| M68 | El stream ya empezado no se cierra | `::test_si_la_respuesta_ya_empezo_el_corte_la_termina_sin_excepcion` y las del saludo |
| M69 | El middleware se traga toda excepción, con o sin corte | `::test_una_excepcion_sin_corte_sigue_su_camino` |
| M70 | La excepción de la aplicación tras el corte escapa | `::test_una_excepcion_de_la_aplicacion_tras_el_corte_no_escapa` |
| M71 | Un `send` tardío tras el cierre llega al servidor | `::test_lo_que_una_tarea_suelta_envie_despues_del_cierre_se_descarta` |
| M72 | El 413 sin `Connection: close` | `::test_si_la_respuesta_no_ha_empezado_el_corte_es_un_413_limpio` |
| M59 | El tope por defecto sube a 10 MiB | `::test_un_cuerpo_declarado_de_mas_no_entra_en_la_app` y `::test_toda_ruta_con_cuerpo_responde_413_si_se_pasa` (las rutas de JSON) |
| M60 | El tope se registra por fuera de CORS | `::test_el_tope_esta_por_dentro_de_cors` |

**Mediciones:**
- Las cabeceras en producción con `curl`, antes y después (la de antes ya está tomada, en Context).
- La serie e2e completa contra el build servido por FastAPI: un proyecto de Playwright con `baseURL` en el 8000 y un detector que acumula los eventos `securitypolicyviolation` de cada página y exige cero. Se corre sin CSP primero, como línea base, y después con ella.
- El ensayo de solo lectura de la retención: notas por antigüedad en las dos copias.

**En producción, tras cada despliegue que pida el PO:**
- `curl -sD -` sobre `/`, `/api/v1/health` y `/sw.js`: las cabeceras están.
- `alembic_version` en `015_users_token_version` (solo lectura).
- El PO cambia su contraseña con dos navegadores abiertos: el otro recibe «sesión expirada» y el suyo sigue dentro.
- La línea del cron de las 03:00 UTC con los dos recuentos, y el mismo ensayo de solo lectura, que tiene que dar cero notas vencidas.
- Una cuenta de prueba suprime su historial: la bitácora gana `user_messages_hard_delete` y la cuenta sigue.
- Las filas nuevas de `redirect_shown`: cada `session_id` pertenece a su `user_id` (solo lectura).
- El PO abre la app en un iPhone y en un Android con la CSP puesta: fuentes, avatar, voz, SOS y panel.

## Efecto sobre los datos del estudio

- **No cambian cómo se recogen ni cómo se leen**:
  - SEG-07: la columna nueva no entra en ninguna exportación, que enumeran sus columnas;
  - SEG-08a y SEG-08b, R-1, SEG-13 y los dos hallazgos nuevos.
- **SEG-11** solo cambia el `session_id` de los eventos `redirect_shown` que llegaban con una conversación ajena o inexistente. La métrica de conversaciones con el panel SOS mostrado deja de contar esas atribuciones falsas; su definición no cambia.
- **La supresión sí los toca.** Si un participante la usa, desaparecen sus conversaciones, sus mensajes, las respuestas de su check-in y sus valoraciones. Quedan sus instrumentos pre y post (`survey_responses`), sus eventos de seguridad sin conversación y la fila de la bitácora con los recuentos.
  - Hoy eso ya es posible conversación a conversación o borrando la cuenta; el botón solo lo hace fácil.
  - **Decisión del PO (2026-10-17, decisiones 18 y 39): el botón entra ya, antes del estudio.** El diseño recomendaba esperar a la exportación definitiva; el PO prefirió dar el derecho de supresión desde el primer día, y asume el efecto: **un participante que lo use quita sus conversaciones, sus check-ins y sus valoraciones de los datos** (también los de una conversación oculta). Para la tesis quedan de esa persona sus instrumentos pre y post, y la fila de la bitácora con los recuentos (`user_messages_hard_delete`: cuántas conversaciones y cuántos mensajes, sin texto).
  - Las cifras que se calculan de nuevo ya no incluyen esas conversaciones, y las que ya se exportaron no cambian. Las exportaciones definitivas de la tesis (`checkins_de_la_tesis.py`, las cifras de seguridad) se corren una sola vez al cierre sobre lo que haya entonces: una supresión anterior las deja sin esas filas, y la bitácora es la única constancia de que existieron.
  - Los eventos de seguridad no cambian de número: pierden la conversación y se quedan (`SET NULL`).
- **SEG-09b** retira el texto de las notas de revisión pasado el plazo. No es un dato de los criterios de éxito, y las cifras de eventos por tipo y estado no cambian. Si la tesis pensara analizar ese texto, habría que exportarlo antes de la primera corrida.

## Migration Plan

- **Grupos 2 a 6** (sin migración): cada uno es un commit; su marcha atrás es revertirlo.
- **Grupo 7 (SEG-07)**:
  - El `Dockerfile` aplica `alembic upgrade head` antes de arrancar uvicorn, y el cron también lo hace. La migración añade la columna sin reescribir la tabla.
  - Mientras Railway cambia de contenedor, el viejo ignora la columna y el claim. El nuevo acepta los tokens emitidos antes (D2).
  - Antes del merge, el orquestador comprueba con solo lectura que producción está en `014_clinical_reviewer_role`.
  - **Marcha atrás**: revertir el commit. La columna puede quedarse; si se baja, no antes de 7 días (Risks).
- **Grupo 9 (SEG-09b)**: ensayo de solo lectura y aprobación del PO antes del merge. La primera corrida ocurre en el despliegue mismo, porque `railway.cron.toml` lanza el guion una vez por despliegue. **Marcha atrás**: revertir el commit. Lo ya retirado no vuelve, por eso el PO confirma antes que hay una copia.
- **Grupo 10 (SEG-08b)**: merge propio. **Marcha atrás**: revertir ese commit, sin tocar el resto.
- **HSTS**: el primer despliegue con un día y, una semana después sin incidencias, un commit que lo sube a un año. **Marcha atrás**: `max-age=0` durante un día antes de retirar la cabecera, para deshacer lo que ya recordaron los navegadores.
- **Grupo 11 (SEG-13)**: solo el repositorio (plantilla, runbook y una prueba); nada en Modal ni en Railway. **Marcha atrás**: revertir el commit.
- **Ninguna escritura manual en producción.** Lo único de SQL es de solo lectura: `alembic_version`, el recuento de `detail ? 'email'`, el ensayo de la retención y la comprobación de los `redirect_shown`.

## Open Questions

Solo las que bloquean algo:

1. **(PO) El plazo de retención del texto de las notas de revisión.** Bloquea el grupo 9. Recomendación: **180 días desde que se escribe cada nota**, un semestre académico de seguimiento; el registro oficial es de Bienestar. Alternativas: 30 días, como L2, o 90.
2. **(PO) Retirar las notas al borrar la cuenta del estudiante.** Bloquea la parte del grupo 9 que va en los caminos de borrado. Recomendación: **sí**, en las dos copias, conservando la fecha, el estado y el rol. Es lo que pide la supresión efectiva (Ley 1581, art. 8 lit. e).

   **Decididas las dos el 2026-10-13** (decisión 18 del plan de cierre): 180 días desde cada nota, y retiradas al eliminar la cuenta. Hechas el 2026-10-17, con la adaptación de D13 («Cómo quedó»): al borrar la cuenta se retiran las clínicas, y las del administrador esperan a su plazo.
3. **(PO) El botón de supresión.** *Resuelta el 2026-10-17 (decisiones 18 y 39)*: **sí**, en «Mis datos», con «CONFIRMAR» y el texto aprobado de D11, y **antes del estudio**, no después de la exportación definitiva.
4. **(PO) Adelantar grupos.** No bloquea el diseño, pero hay que decidirlo antes del 2026-10-01 si se quiere algo en A o en B. Recomendación:
   - los grupos 2 y 3 en la ventana B: son arreglos pequeños, y el 3 cierra una exposición en dispositivos compartidos durante el estudio;
   - el 4, si el PO lo quiere, en B;
   - el 5, en C.
5. ~~Dos datos que no se pueden ver desde aquí: si la función de Modal exige hoy una clave y qué valor tiene `LLM_API_KEY` en Railway~~ **Resuelta el 2026-10-17** por la decisión 9 del PO: el servidor se queda sin clave (D14). Lo que sigue sin verse desde aquí es el estado de `/slots` y `/props` de `llama-server`.
