> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff, vitest, tsc, ESLint con techo y build, más las e2e si la tarea toca interfaz.
4. La mutación del arreglo: revertirlo, ver caer la prueba nombrada, restaurarlo y comprobar con `cmp` que el archivo es idéntico.
5. La documentación en el mismo commit que el código.

Antes de escribir código de una biblioteca se consulta Context7, y la interfaz se hace con el skill `frontend-design` (`CLAUDE.md`). Los grupos 2 a 5 se pueden adelantar si el PO lo decide en 1.9.

## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 (2026-10-17, sobre `c8f7f43`; las diferencias, en `design.md`, «Comprobado el 2026-10-17») Comprobar SEG-07 contra el código del día, con ruta y línea:
  - el token sin versión (`auth_service.py:82-94`) y el restablecimiento (`:248-269`, que solo gasta su enlace en `:267`);
  - `middleware/auth.py:21-57`, `user_repository.py:35-44` y `password_reset_repository.py:21-39`;
  - el cambio de contraseña (`auth_router.py:245-295`, `account_service.py:129-140`) y el reinicio de `seed_admin.py:135-150`.

  Comprobar también que no haya otra asignación a `hashed_password` (`git grep -n -E "hashed_password[[:space:]]*="`), y anotar las diferencias con el diseño antes de seguir.
- [ ] 1.2 Comprobar los dos hallazgos nuevos:
  - el 401 de `auth_router.py:285-289`, con `client.ts:29-34` y `:84-99` y `ChangePasswordModal.tsx:155-158` (**resuelto el 2026-10-13**, grupo 2 adelantado: aquí solo queda comprobar que la ruta sigue respondiendo 403);
  - la caché de `vite.config.js:137-149`, que `caches.` siga sin aparecer en `frontend/src`, el borrador de `client.ts:90-92` y `Chat.tsx:482-487`, y `DeleteAccountModal.tsx:31-43`.

  Reproducirlos en local:
  - equivocarse de contraseña actual en Ajustes abre el aviso de sesión caducada (reproducido el 2026-10-13 antes del arreglo, contra el servidor local: 401, el token borrado y «Sesión expirada» encima del diálogo);
  - con el build servido por FastAPI (como en 10.2) y la red limitada a más de 5 s, dos cuentas en el mismo navegador: la segunda ve el listado de la primera.

  Si lo segundo no se reproduce, se anota y se sigue: la purga se justifica igual por la supresión y por el borrador.
- [ ] 1.3 Comprobar SEG-08:
  - repetir en producción `curl -sD -` sobre `/`, `/api/v1/health` y `/sw.js` (**lo hace el orquestador**: el equipo no se conecta a producción);
  - [x] rehacer el inventario de lo que la CSP tiene que admitir en el build del día (2026-10-17, sobre `npm run build` con `VITE_API_URL=/api/v1`): scripts en línea, `<style>`, `blob:`, `data:`, orígenes externos y reglas del service worker.
    - **Scripts**: `index.html` solo lleva `<script type="module" src="/assets/index-*.js">` y `registerSW.js`, ninguno en línea. En `dist/assets` no hay `eval(` ni `new Function(`; hay un `Function("return this")()` en el trozo de gráficas del panel (`panel-MetricLineWithReference-*.js`, el respaldo de `globalThis` de una dependencia), tras un `||` que no se alcanza en ningún navegador actual. Si alguna vez se ejecutara, el detector de la 10.2 lo vería como `script-src`.
    - **`blob:`**: el worklet de `useVoiceActivity.ts` (a `public/` en la 10.1) y las descargas con `<a href="blob:" download>` (`ExportCsvButton`, `ArcoExportModal`, el export de datos), que ninguna directiva gobierna.
    - **`data:`**: ninguna URI en el CSS ni el JS construidos; no hay `url()` en el CSS.
    - **Estilos**: cuatro `<style>` en línea con `@keyframes spin` (`BulkActionModal.tsx:678`, `ChangeRoleModal.tsx:578`, `DisableUserModal.tsx:419`, `EnableUserModal.tsx:381`; la línea de `ChangeRoleModal` era la 580). Los `style={}` de React van por CSSOM.
    - **Orígenes externos**: solo `fonts.googleapis.com` y `fonts.gstatic.com` (`index.html` y las reglas `CacheFirst` del service worker); el resto de URL de los trozos son espacios de nombres XML y enlaces de mensajes de error de bibliotecas, no peticiones.
    - **Imágenes**: todas `<img>` del propio origen (avatar y escudo UMB); `Markdown.tsx` no renderiza imágenes. Ningún `iframe`, `Worker`, `WebSocket`, `EventSource`, `<audio>` ni `<video>` en `src/`.
- [x] 1.4 Comprobar SEG-09b y R-1:
  - las dos copias de las notas (`safety_event_repository.py:173-216`, `safety_events_service.py:278-285`) y el cron (`redact_old_message_ids.py:80-87`);
  - las listas y la limpieza (`audit_service.py:156-223`);
  - rehacer el inventario AST de las claves de la bitácora (el 2026-09-27: 41 llamadas, 53 claves, 5 clasificadas).
  - 2026-10-17, parte de R-1: 42 llamadas en `app/` y 3 en `scripts/`, las mismas 2 no literales, 53 claves y 5 clasificadas. Detalle en `design.md` (contexto de la bitácora).
  - 2026-10-17, parte de SEG-09b: las dos copias y el cron siguen igual, en otras líneas. Cambió lo de alrededor: desde A2 el administrador no lee el texto de las notas clínicas, y desde A3a nada de lo que ve de un evento puede cambiar cuando un estudiante borra su cuenta. D13 se adaptó a las dos cosas («Cómo quedó»).
- [ ] 1.5 Comprobar la supresión:
  - que `DELETE /users/me/messages` (`data_control_router.py:219-245`) sigue sin consumidor;
  - la sección «Mis datos» (`Settings.tsx:1246-1287`, o su ruta nueva si ⑪ la movió);
  - la deriva de `DATA_RETENTION_POLICY.md:29` y `:103`, `ADMIN_PANEL.md:837` y `data_control_router.py:215`.
- [x] 1.6 Comprobar SEG-11 (`safety_event_router.py:12-30`) y reproducir contra PostgreSQL local que un `session_id` inexistente da hoy 500 por la clave foránea.
  - 2026-10-17: la ruta seguía igual. Reproducido con `tests/postgres/test_evento_del_panel_sos_en_postgres.py` sobre el código anterior: 500 por `ForeignKeyViolationError` (`safety_events_session_id_fkey`). Detalle en `design.md` (contexto de SEG-11).
- [ ] 1.7 **(orquestador, solo lectura)** Con el usuario de solo lectura de producción:
  - `SELECT version_num FROM alembic_version` (se espera `014_clinical_reviewer_role`);
  - `SELECT count(*) FROM audit_logs WHERE detail ? 'email'`;
  - el número de notas de revisión de cada copia por antigüedad.

  Ninguna escritura.
- [ ] 1.8 Comprobar qué cambios de ⑨ a ⑯ entraron antes, en especial el grupo 7 de ⑧, ⑪ y ⑫, y ajustar las rutas de este `tasks.md`.
- [ ] 1.9 **(PO)** Decidir las preguntas abiertas de `design.md`:
  - el plazo de retención de las notas y si se retiran al borrar la cuenta;
  - el botón de supresión y su texto;
  - si se adelanta alguno de los grupos 2 a 5.

## 2. Una contraseña actual errónea no cierra la sesión (hallazgo nuevo)

> **Adelantado el 2026-10-13**, sin esperar a 1.9. Ese día el panel de administración ganó «Cambiar contraseña» al pie de su menú, con este mismo diálogo, y el defecto pasaba a alcanzar al personal: quien tuviera la sesión abierta y probara una contraseña que no recordaba bien se quedaba fuera del panel al primer intento. El PO lo ve antes del merge a `master`, que sigue siendo suyo.

- [x] 2.1 Escribir las pruebas (2026-10-13):
  - `backend/tests/test_contrasena_del_personal.py::test_la_contrasena_actual_incorrecta_no_parece_una_sesion_caducada`, con los tres roles y por la aplicación entera, y los 401 de `TestCambioDeContrasena` en `test_limites_de_intentos.py` pasados a 403. No va en `test_sesiones_revocables.py`, que nace con el grupo 7;
  - `frontend/src/components/settings/__pruebas__/cambio-de-contrasena.test.tsx` con «una contraseña actual errónea no cierra la sesión y lo dice» y «un 401 al cambiar la contraseña sí cierra la sesión». Pasan por axios de verdad, con un adaptador como el de `api/__pruebas__/errores-de-sesion.test.ts`;
  - además, `frontend/e2e/contrasena-actual-incorrecta.spec.ts`, contra el servidor de verdad con la cuenta de pruebas del estudiante, y un caso con el 403 simulado en `panel-estados.spec.ts`.

  Antes del arreglo, la e2e recibía un 401, se quedaba sin token y veía «Sesión expirada».
- [x] 2.2 El arreglo (2026-10-13):
  - `auth_router.py` responde 403 a `WRONG_PASSWORD`, con el mensaje con tilde («Contraseña actual incorrecta»); el centinela ya se comparaba por igualdad;
  - `ChangePasswordModal.tsx` trata el 403.

  Suites completas en verde y mutaciones M1, M2 y M3 caídas y restauradas. `docs/API_REFERENCE.md` en el mismo commit. Fuera de lo que pedía el diseño, `test_contrasena_del_personal.py::test_fuera_del_inicio_de_sesion_solo_el_middleware_responde_401` fija la regla general, leyendo las fichas del código de `app/`.

## 3. Lo que el navegador guarda de una sesión no pasa a otra cuenta (hallazgo nuevo)

- [x] 3.1 (2026-10-17) Escribir las vitest:
  - `stores/__pruebas__/sesion-en-el-dispositivo.test.ts`: salir, entrar, sin `caches`, y «toda caché de la API está en la purga», que lee `vite.config.js`;
  - el caso del 401 en `api/__pruebas__/errores-de-sesion.test.ts`;
  - `components/settings/__pruebas__/eliminar-cuenta.test.tsx`;
  - `pages/__pruebas__/borrador-de-otra-cuenta.test.tsx`.

  Comprobar que hoy fallan todas salvo la que lee `vite.config.js`. Consultar Context7 (Cache Storage y Workbox) antes de escribir la purga.

  Hecho: 4 archivos de vitest (+ el `chatStore.test.ts` ajustado al formato nuevo del borrador): `sesion-en-el-dispositivo.test.ts` (8), `errores-de-sesion.test.ts` (+3), `eliminar-cuenta.test.tsx` (3) y `borrador-de-otra-cuenta.test.tsx` (5). Antes del arreglo cayeron 16; solo las dos que leen `vite.config.js` (y las que prueban lo que ya era cierto: sin `caches`, el 401 de inicio de sesión) pasaban. La prueba de `vite.config.js` no lee cadenas: carga el archivo con los complementos sustituidos y le pregunta a cada regla si guardaría las rutas de la API. Context7 pidió autenticación y no se pudo consultar; la API de Cache Storage (`caches.delete`) y los nombres de caché de Workbox (se usan tal cual) son los de MDN y del código instalado de `workbox-strategies`.
- [x] 3.2 (2026-10-17) El arreglo:
  - el módulo de purga en `utils/`, llamado desde `authStore.login()` y `logout()` y desde el 401 de `atenderErrorDeSesion`;
  - el borrador se guarda con el id de su cuenta, `login()` lo borra si es de otra, y el chat solo lo restaura a la suya;
  - `DeleteAccountModal` pasa por `logout()`.

  Luego, suites completas y las e2e del chat, de los ajustes y del borrado, y mutaciones M4 a M9. En el mismo commit, `docs/DATA_RETENTION_POLICY.md` (qué guarda el dispositivo y cuándo se borra) y `docs/FRONTEND_COMPONENTS.md`.

  Hecho: `utils/sesionEnElDispositivo.ts`, `authStore.login()`/`logout()`, el 401 de `atenderErrorDeSesion`, `Chat.tsx` y `DeleteAccountModal.tsx`; `DATA_RETENTION_POLICY.md` §6.8 y `FRONTEND_COMPONENTS.md`. Mutaciones M4, M5, M6, M7, M8, M9a y M9b caídas y restauradas (`cmp` idéntico), más cuatro propias: `logout()` que borra el borrador, la cuenta sin memoria entre dos 401, la purga que borra de más y el borrado de cuenta que deja el borrador. Esta tarea no toca ninguna e2e; el orquestador corre la serie al integrar. Notas del diseño en D7.

## 4. Cabeceras básicas (SEG-08a)

- [x] 4.1 Escribir `backend/tests/test_cabeceras_de_seguridad.py` con los casos del spec: cada clase de respuesta, la redirección, HSTS con y sin dominio canónico, y el middleware ASGI puro (2026-10-17). Hoy fallaban todas salvo las que miran el middleware directamente, con `x-content-type-options = None`. Consultar Context7 (Starlette: middleware ASGI puro con `MutableHeaders`): **Context7 no estaba disponible** (pide autenticación); se leyó el `CORSMiddleware` y `MutableHeaders` de Starlette 1.7.0 instalado.
  - 24 pruebas. Cruzan `app.main.app`: la API, un 404, un 401, un 422, un 413, el flujo SSE del chat, el preflight de CORS, la redirección canónica (GET y POST) y, con `main.py` ejecutado otra vez sobre una carpeta temporal, el documento de la SPA, `sw.js`, un archivo de `assets/` y el 404 de un artefacto PWA que falta.
- [x] 4.2 El middleware en `app/middleware/cabeceras_de_seguridad.py`, registrado el último en `main.py`, con HSTS de un día (2026-10-17). Suites completas (`test_saludo_con_la_pila_real.py` incluida) en verde; mutaciones M10 a M13 y M13 bis caídas y restauradas con `cmp`. Las e2e no se corrieron en este grupo: el servidor de Vite no pasa por este middleware (las corre el grupo 10 contra el build). En el mismo commit: `docs/BACKEND_SERVICES.md` §6 y §8, `docs/DEPLOY_RUNBOOK.md` §3.9 (qué cabeceras, cómo comprobarlas con `curl`, la marcha atrás de HSTS), `docs/API_REFERENCE.md` y la lista de middlewares de `CLAUDE.md`.
- [x] 4.3 **(nuevo, de la revisión de A1)** Un tope al cuerpo de las peticiones, con respuesta 413 (D16, 2026-10-17):
  - el inventario de las rutas con cuerpo (28, sobre `app.openapi()`) y la medición del mayor cuerpo legítimo, en `design.md` D16;
  - 55 pruebas en `backend/tests/test_tope_del_cuerpo.py`, todas escritas antes del middleware (fallaban con `dio 422`): los bordes exactos con y sin `Content-Length`, que deja de leer en cuanto se pasa, las 28 rutas con cuerpo, el mayor mensaje legítimo del chat en sus dos techos, el CSV máximo de la importación, el patrón de cada tope propio contra las rutas reales, que `http.disconnect` pasa intacto y uvicorn de verdad con `httptools` y `h11`;
  - `app/middleware/tope_del_cuerpo.py` y la tabla `TOPES_DEL_CUERPO` en `main.py`; mutaciones M49 a M60 caídas y restauradas con `cmp`;
  - `tests/test_tope_del_correo.py` (10 pruebas) se ajustó: sus correos de megas ahora los corta el tope con un 413 antes del validador, así que la prueba del validador usa 100 000 caracteres (lo más grande que cruza el tope) y una nueva comprueba el 413;
  - en el mismo commit: `docs/BACKEND_SERVICES.md`, `docs/DEPLOY_RUNBOOK.md` §3.9 y §6.2 (el 413), `docs/API_REFERENCE.md` y `CLAUDE.md`;
  - **corregido tras la revisión de código (2026-10-17)**: el 413 que se lanzaba desde `receive` dependía de que FastAPI leyera el cuerpo. En una ruta que no lo lee y responde un stream (el saludo) la excepción escapaba a mitad de la respuesta. Ahora el corte no lanza nada: da por ido al cliente (`http.disconnect`) y el propio middleware contesta, con un 413 limpio si la respuesta no empezó o cerrando bien formado el stream que ya empezó (D16, M64 a M72).

## 5. Supresión del historial desde Ajustes

- [x] 5.1 **(PO)** (2026-10-17, decisión 39) Aprobar el texto del diálogo y la palabra de confirmación (propuesta en `design.md`, D11). Aprobado tal cual; el botón entra antes del estudio (decisión 18).
- [x] 5.2 (2026-10-17) El backend:
  - escribir `backend/tests/test_supresion_del_historial.py` (sin confirmación, con confirmación y la fila de la bitácora), y comprobar que hoy falla la de la confirmación;
  - exigir `{"confirmation": "CONFIRMAR"}` con un modelo junto a `DeleteAccountRequest` (`schemas/preferences.py`).

  Luego, suites y mutaciones M14 y M17. En el mismo commit, `docs/API_REFERENCE.md`.

  Hecho: `backend/tests/test_supresion_del_historial.py` (12: siete formas de no confirmar, la supresión que conserva la cuenta, la fila de la bitácora en la misma transacción, cero conversaciones y el personal), `DeleteHistoryRequest` en `schemas/preferences.py` y la ruta. Antes del arreglo cayeron las 7 de «sin confirmación»; las demás pasaban ya, porque fijan lo que la ruta hacía bien. Mutaciones M14 y M17 caídas, más cuatro propias (la palabra de borrar la cuenta que vale, la comparación sin rigor, la supresión que también borra el consentimiento y la bitácora fuera de la transacción), todas restauradas idénticas. Los comentarios de `data_control_router.py` y `history_service.py` quedan al día.
- [x] 5.3 (2026-10-17) La interfaz, con el skill `frontend-design`:
  - escribir `pages/__pruebas__/supresion-del-historial.test.tsx` y comprobar que falla: el diálogo dice qué se borra y qué se conserva, no se borra sin la palabra, y tras borrar se purga, se avisa y se vuelve a Inicio;
  - la fila en «Mis datos» y el diálogo con `useDialogoModal`.

  Luego, vitest, tsc, ESLint y build, y mutaciones M15 y M16.

  Hecho: `pages/__pruebas__/supresion-del-historial.test.tsx` (9; con `Settings.tsx` sin tocar cayeron las 9), `components/settings/DeleteHistoryModal.tsx` y la fila en `Settings.tsx`. Las notas de lo que se adaptó están en D11. Mutaciones M15 y M16 caídas y restauradas, más ocho propias (el chat en memoria que sigue, el aviso sin concordar con 1, limpiar aunque el servidor falle, cerrar a media petición, mandar otra palabra, no avisar a Ajustes, no volver a Inicio y la fila que no abre el diálogo), todas con `cmp` idéntico. Dos fallos de la primera versión que cazaron las pruebas del repositorio y se corrigieron: `react-refresh/only-export-components` (la función del aviso no se exporta) y `tokens-de-color.test.ts` (el botón apagado ya no usa `--ink-400`, se atenúa con la opacidad como el de eliminar la cuenta). Después, por la revisión de código, el vaciado pasó a la acción `vaciarHistorial()` de `chatStore` (`stores/__pruebas__/vaciar-historial.test.ts`, que llena todos los campos de datos del almacén y exige que vuelvan al inicial; el test del diálogo hace lo mismo). Mutaciones propias: la acción que enumera campos y olvida uno, la que borra también la preferencia, el diálogo que vuelve a enumerar y el que no vacía el almacén, todas caídas y restauradas.
- [x] 5.4 (2026-10-17) `frontend/e2e/supresion-del-historial.spec.ts`, con una cuenta creada para la prueba (nunca la compartida) y axe sobre el diálogo; e2e completas. En el mismo commit:
  - `docs/DATA_RETENTION_POLICY.md` §2, cuya fila pasa a ser cierta, y `:103`;
  - `docs/INTERFACES_MVP.md` (Ajustes), `docs/ADMIN_PANEL.md:837` y `docs/FRONTEND_COMPONENTS.md`;
  - los comentarios de `data_control_router.py` y `history_service.py`.

  Hecho: `supresion-del-historial.spec.ts` (4, con una cuenta nueva por prueba que se elimina al terminar: el diálogo y su texto, axe de WCAG 2.2 AA con el contraste encendido sobre el diálogo, que la palabra exacta habilita el botón, que Escape cierra una sola capa, que el borrado deja el servidor sin conversaciones —también la oculta— y con la cuenta, las preferencias y el consentimiento, que una `CacheStorage` real queda sin `mabel-sessions-history` y conserva las fuentes, que el servidor responde 422 sin la palabra, y el diálogo a 360 px). Las 4 pasan, corridas con el cerrojo de las e2e contra el backend de este árbol y el modelo falso. Tres cosas que salieron al correrlas: `esperarQuietud` del panel no vuelve nunca en el estudiante (animaciones infinitas), así que el spec trae la suya; la tira de pestañas de Ajustes en móvil deja una a medio ver, por eso el desborde se mide solo dentro del diálogo; y `ajustes-estructura.spec.ts › en móvil, el texto de una fila no queda en una columna estrecha` cayó con la primera versión de la fila, porque su ayuda era corta: la fila quedó sin ayuda. Las demás e2e de Ajustes que se corrieron de paso (`ajustes-estructura`, `ajustes-navegables`, `aviso-sobre-ajustes`, `contrasena-actual-incorrecta`, `saludo-sin-historial`) pasan, algunas al segundo intento: con la máquina cargada (carga media de 30) varias superan los 30 s de la espera por defecto. `renombrar-y-checkin-tardio.spec.ts` da por hecho que la cuenta compartida tiene `checkin_enabled: false` (la sesión «sin check-in» nace con el check-in apagado). Cayó en tres corridas porque la preferencia estaba en `true`: la sesión nace con el check-in activo y el chat la desvía al formulario (`Chat.tsx`, línea de `checkin_opt_in`, que estos cambios no tocan). Con el mismo cliente anterior a estos cambios pasó en una corrida intermedia, y con la preferencia devuelta a `false` pasa con los cambios. No se averiguó qué la dejó en `true` (la cuenta es compartida y otras corridas la tocan); la dejé en `false`, que es lo que esa prueba espera. Docs: `API_REFERENCE.md`, `DATA_RETENTION_POLICY.md` (§2, §6.2, §7 y §6.8), `INTERFACES_MVP.md`, `ADMIN_PANEL.md` (la acción `user_messages_hard_delete`, que antes no podía devolver filas), `BACKEND_SERVICES.md` y `FRONTEND_COMPONENTS.md`. La línea de §6.2 que decía que el diálogo de reducir el alcance ofrece el enlace a «Eliminar mis datos» tampoco era cierta: ahora dice dónde está el botón y que el diálogo no enlaza.

## 6. El evento del panel SOS solo apunta a conversaciones propias (SEG-11)

- [x] 6.1 Escribir `backend/tests/test_evento_del_panel_sos.py` (conversación propia, visible y oculta; ajena; inexistente; sin sesión) y comprobar que hoy fallan la ajena y la inexistente. El arreglo:
  - comprobar la propiedad con `SessionRepository.get_by_id(…, include_hidden=True)`;
  - en los demás casos, registrar sin sesión y dejar un aviso sin identificadores.

  Luego, suites y la e2e del panel SOS, y mutaciones M18, M19 y M20. En el mismo commit, `docs/API_REFERENCE.md` (`POST /safety-events`).
  - 2026-10-17: 8 pruebas (antes del arreglo caían 4: ajena, inexistente y las dos del aviso) y 2 contra PostgreSQL. `FakeAsyncSession` (`tests/support.py`) sirve ahora `sessions` y `safety_events` y evalúa `IS NULL`, `!=` e `IN`. Mutaciones: M18 (ajena e inexistente), M19 y M20 caen; también las tres añadidas para el aviso (sin aviso, aviso con el id, aviso con la conversación propia). La e2e del panel SOS no se corrió aquí: `sos-panel.spec.ts` solo prueba el foco y Escape, no el POST, que además no espera la respuesta (`SosPanel.tsx`); entra en la serie completa del orquestador.

## 7. Cambiar o restablecer la contraseña cierra las demás sesiones (SEG-07)

- [x] 7.1 Con el skill `database-schema-designer`:
  - la migración `015_users_token_version`: `INTEGER NOT NULL DEFAULT 0`, `CHECK (token_version >= 0)`, y la bajada con `DROP COLUMN`;
  - la columna en `models/user.py`, con `default` y `server_default`;
  - `token_version=0` en `make_user` (`tests/support.py`).

  Contra PostgreSQL 16 local (y 18 si está a mano): `alembic upgrade head`, `downgrade -1`, `upgrade head` y `alembic check` sin diferencias. En el mismo commit, `docs/DB_SCHEMA.md` (Evo 015, 124 columnas y 18 CHECK) y `db/schema_postgresql.sql`.

  Hecho el 2026-10-17 en dos bases desechables creadas solo con las migraciones: PostgreSQL 18.1 (la nativa de desarrollo) y 16.15 (contenedor temporal). Subir, bajar, una cuenta insertada en la 014, subir (queda en 0), `alembic check` sin diferencias; el CHECK rechaza `-1` y el `relfilenode` de `users` no cambia (sin reescritura). El DDL declarativo carga en una base vacía con la columna y su CHECK.
- [x] 7.2 (2026-10-17; M21, M22 y las propias M22b —cualquier cosa es una versión—, M22c —solo rechaza las anteriores— y M22d —una consulta más— caen) El middleware:
  - escribir en `test_sesiones_revocables.py` sus casos (con la versión de la cuenta pasa; versión anterior; sin `ver` en cero; sin `ver` tras un cambio; `ver` que no es un entero) y comprobar que fallan;
  - `create_jwt` con `ver`, y la comparación en `get_current_user`, sin consultas nuevas.

  Luego, suites y mutaciones M21 y M22. Consultar Context7 (PyJWT, claims propios).
- [x] 7.3 (2026-10-17; M23 por el cambio y por el restablecimiento, M24 contra PostgreSQL y M27 por cada camino caen) Cambiar y restablecer:
  - escribir sus casos (cierran las demás sesiones; los enlaces pendientes se anulan) y `tests/postgres/test_version_de_sesion_en_postgres.py` (dos cambios a la vez), y comprobar que fallan;
  - `update_password` como un único `UPDATE … RETURNING`, sin commit, con la anulación de enlaces en la misma transacción.

  Luego, suites, las de `tests/postgres/` con `PRUEBAS_POSTGRES_URL`, y mutaciones M23, M24 y M27.
- [x] 7.4 (2026-10-17; M25 —versión vieja, sin token, el diálogo no lo guarda, `setToken` sin `localStorage`, un token que no llegó— y M26 caen; la vitest, con la máquina cargada, con un plazo de 90 s. Tras la revisión de código, un solo ayudante, `_authenticate`, decodifica el token para las dos dependencias: R1 y R2 —que la sesión o la cuenta lo vuelvan a decodificar— caen con `test_el_token_se_decodifica_una_sola_vez`) El token nuevo:
  - escribir sus casos (el dispositivo que cambia recibe uno; conserva el vencimiento) y la vitest «tras cambiarla, el dispositivo guarda el token nuevo», y comprobar que fallan;
  - el modelo de respuesta del cambio, la dependencia hermana que da la vigencia y la acción del store que sustituye el token.

  Luego, suites y mutaciones M25 y M26.
- [x] 7.5 (2026-10-17; M28, la propia M28b —el reinicio no anula los enlaces—, M29, M30 y la propia M30b —entrar firma la versión 0— caen; `seed_admin` llama a `update_password`, ver `design.md`) El resto de caminos:
  - `seed_admin.py` incrementa solo si cambia el hash;
  - `token_de_prueba.py` lleva la versión de la cuenta;
  - la prueba AST de las escrituras de `hashed_password`.

  Comprobar antes que fallan. Luego, suites y mutaciones M28, M29 y M30.
- [x] 7.6 (2026-10-17: la spec pasa contra el backend de la rama y una base desechable migrada a la 015, y cae con el diálogo que no guarda el token; la serie completa la corre el orquestador al integrar) `frontend/e2e/cambio-de-contrasena.spec.ts`, con dos contextos de navegador y una cuenta creada para la prueba: el otro contexto ve el aviso de sesión caducada y este sigue dentro. Luego, e2e completas. En el mismo commit:
  - `docs/API_REFERENCE.md`: la respuesta del cambio y el efecto del restablecimiento;
  - `docs/BACKEND_SERVICES.md`;
  - `docs/DEPLOY_RUNBOOK.md`: la migración en el despliegue, y no bajarla antes de 7 días;
  - `CLAUDE.md`: los recuentos de la base y el patrón de sesión.

## 8. Contrato de las claves de la bitácora (R-1 residual)

- [x] 8.1 Escribir `backend/tests/test_claves_de_la_bitacora.py` (toda clave escrita clasificada, ninguna en dos listas, las llamadas no literales revisadas) y comprobar que hoy falla con las 48 claves sin clasificar.
  - 2026-10-17: 4 pruebas (la cuarta comprueba que el recorrido ve las llamadas de hoy, `scripts/` incluido). Antes de las listas cayeron dos: 48 claves sin clasificar, cada una con su `archivo:línea`, y las dos llamadas no literales sin revisar.
- [x] 8.2 Las dos listas nuevas en `audit_service.py`, con el motivo de cada clave en un comentario, y la lista de llamadas revisadas. Luego, suites y mutaciones M31, M32 y M33. En el mismo commit, `docs/DATA_RETENTION_POLICY.md` §3.1: la regla de las tres listas.
  - 2026-10-17: M31, M32 y M33 caen, y M33b (una llamada revisada que escribe una clave que su lista no declara). Ver «Cómo quedó» en D12.
- [x] 8.3 Escribir `test_la_limpieza_no_compara_correos` en `test_bitacora_tras_eliminar_cuenta.py` y comprobar que hoy falla.
  - 2026-10-17: parametrizada por los tres caminos de borrado; antes de 8.5 cayeron los tres con `detail ->> 'email'` en la consulta.
- [x] 8.4 **(orquestador, solo lectura)** Repetir `SELECT count(*) FROM audit_logs WHERE detail ? 'email'` en producción y en las bases locales de desarrollo y de e2e. Si alguna no da 0, parar y decidir con el PO. En local basta con correr `enmascarar_correos_de_la_bitacora.sql`.
  - 2026-10-17: producción, **0** (el orquestador, usuario de solo lectura). Local: la de desarrollo, que usan también las e2e, daba **141**; con `enmascarar_correos_de_la_bitacora.sql` (ensayo y después aplicado: 141 correos y 2 filtros de exportación enmascarados, 16 logins fallidos con su cuenta como destino) quedó en **0**. Las otras cinco bases locales de Mabel, 0.
- [x] 8.5 Con 8.4 en 0, retirar el criterio del correo y el parámetro `email` de `anonimizar_bitacora` y de sus tres llamadas: `account_service.py`, y en `users_service.py` el borrado individual y el masivo. Luego, suites y mutación M34. En el mismo commit, `docs/DATA_RETENTION_POLICY.md` §3.1 y `docs/DEPLOY_RUNBOOK.md` (qué hacer al restaurar una copia anterior al 2026-09-22).
  - 2026-10-17: M34 cae por los tres caminos. Runbook §7.2.bis (dice «anterior al 2026-09-23», ver D12) y, por coherencia, `BACKEND_SERVICES.md` §2.3 y `ADMIN_PANEL.md` §10.6.

## 9. Retención de las notas de revisión (SEG-09b)

- [x] 9.1 **(PO)** Fijar el plazo (recomendación: 180 días desde cada nota) y decidir si las notas se retiran al borrar la cuenta (recomendación: sí).
  - Decidido el 2026-10-13 (decisión 18 del plan de cierre): «Notas clínicas: 180 días y retiradas al eliminar la cuenta». Al borrar la cuenta se retiran las clínicas; las de un administrador esperan a su plazo, por la propiedad de `eventos-sueltos` (D13, «Cómo quedó»). **Pendiente de que el PO lo confirme.**
- [x] 9.2 Escribir `backend/tests/postgres/test_retencion_de_notas.py` con los casos del spec y comprobar que fallan, con `PRUEBAS_POSTGRES_URL` o en el CI si ⑫ ya entró.
  - 2026-10-17: 8 pruebas (las siete del spec y una que comprueba que la misma corrida sigue quitando `message_id`). Contra la base desechable, antes del arreglo cayeron las cinco que dependen de la retirada.
- [x] 9.3 Ampliar `redact_old_message_ids.py` con la retirada de las dos copias, en la misma transacción, con su constante de días y una línea de registro por copia. Luego, pruebas en verde, mutaciones M35 a M40, y la corrida completa del guion contra la base desechable. En el mismo commit, `docs/DATA_RETENTION_POLICY.md` §10, el comentario de `railway.cron.toml` y `docs/BACKEND_SERVICES.md`.
  - 2026-10-17: `NOTE_RETENTION_DAYS = 180`; qué es retirar una nota vive en `app/core/notas_de_revision.py`. Mutaciones M35, M36 (y M36b, la bitácora sin plazo), M37 (las dos), M38, M39 (el plazo contado desde el `created_at` del evento) y M40 caen contra PostgreSQL. Corrida completa de `python -m scripts.redact_old_message_ids`: 1 nota retirada de cada copia, y 0 en la segunda corrida.
  - 2026-10-17, tras la revisión de código: el cron leía y bloqueaba (`FOR UPDATE`) todo evento con alguna nota con texto, no solo los vencidos. Ahora el plazo de las entradas lo filtra el SQL con un cast protegido (`pg_input_is_valid`) sobre el formato exacto de `update_status`, y lo que no sabe leer pasa a Python. `test_el_cron_solo_bloquea_los_eventos_con_notas_vencidas` (con la transacción del cron abierta, otra conexión bloquea con `NOWAIT`) cayó antes del arreglo, igual que `test_lo_que_el_sql_deja_fuera_python_no_lo_habria_tocado`; además, una nota vencida en otro formato ISO y un día imposible con el formato del escritor. Mutaciones contra PostgreSQL que caen: sin el filtro de plazo, el cast sin proteger, lo que no sabe leer fuera (`ELSE FALSE`) y el plazo al revés. La corrida completa del guion, repetida: 1 y 1, y 0 en la segunda.
- [x] 9.4 Escribir `backend/tests/test_notas_al_eliminar_la_cuenta.py` (los tres caminos) y comprobar que falla. Después, la retirada en los dos caminos de borrado, antes del `DELETE` y junto a `anonimizar_bitacora`. Luego, suites y mutación M41, una vez por camino.
  - 2026-10-17: 16 pruebas. Además de los tres caminos: que la nota conserve cuándo, estado, rol y autor; que no toque las notas de otra persona; que las de un administrador esperen a su plazo; la transacción, y la propiedad de `eventos-sueltos` sobre las seis salidas del administrador (antes del cambio en la bitácora caía: `notes_present` pasaba a falso). M41 cae por los tres caminos, y también la retirada movida después del DELETE. Mutaciones añadidas que caen: el administrador recibe la marca de una nota clínica; `notes_present` sin la marca; el borrado retira las notas del administrador (en las dos copias), y el borrado no toca la bitácora. Esta última destapó que `json.dumps` escapaba las tildes y las pruebas no encontraban «Hablé»: corregido aquí y en el ayudante `rastro` de `test_bitacora_tras_eliminar_cuenta.py`.
  - 2026-10-17, tras la revisión de código: las dos copias se decidían con reglas distintas, y una nota anterior a la migración 014 perdía el texto en el evento y lo conservaba en la bitácora. Ahora una sola regla, `es_de_revision_clinica(rol)`, aplicada a `by_role` y a `actor_role`; la nota sin `by_role` es del administrador y espera a su plazo. `test_las_dos_copias_de_una_nota_corren_la_misma_suerte` (9 casos: tres autores por tres caminos) cayó antes del arreglo en los tres de la nota antigua. Mutaciones que caen: la entrada vuelve a su regla propia; «sin rol cuenta como clínica» en la regla común; la bitácora sin regla.
- [x] 9.5 Con el skill `frontend-design`: la nota retirada en el historial de la cola y el aviso del campo de notas (`SafetyEvents.tsx`, `schemas/admin.py`, `safety_events_service.py`). Las vitest de las dos cosas se comprueban antes en rojo. Luego, e2e del panel y mutación M42. En el mismo commit, `docs/ADMIN_PANEL.md` (notas de revisión).
  - 2026-10-17: 3 vitest en `estados-de-eventos-en-el-panel.test.tsx` y `constants/__pruebas__/plazo-de-las-notas.test.ts`, que compara el plazo de la pantalla con el del cron. M42 cae, y las añadidas: el motivo de la retirada al revés, el aviso del revisor cambiado por el del administrador, el aviso fuera de la descripción del campo y otro plazo en pantalla. El aviso (texto para el PO en D13) y la frase de la nota clínica que ve el administrador cambian en `ADMIN_PANEL.md`. No se corrieron e2e: la única que toca esto, `panel-estados.spec.ts:382-383`, busca el comienzo de la frase de la nota oculta («Hay una nota de revisión clínica»), que no cambia; entra en la serie completa del orquestador.
- [x] 9.6 (2026-11-02) **(orquestador, solo lectura; el PO aprueba)** Antes del merge, el ensayo en producción: cuántas notas retiraría la primera corrida en cada copia, de cuántos eventos, y la más antigua.
  - El PO aprueba la cifra y confirma que Railway tiene una copia reciente de la base.
  - Si la tesis va a usar el texto de las notas, se exporta antes.
  - **Ensayo hecho el 2026-10-17 por el orquestador**, con el usuario de solo lectura: 1 nota con texto en `admin_notes` (la más antigua, del 2026-09-20) y 1 fila `review_safety_event` con `notes`. **Ninguna pasa de 180 días: la primera corrida no retirará nada**; la primera vence hacia el 2027-03-19. Falta que el PO lo apruebe y confirme la copia de la base.

## 10. Política de contenido (SEG-08b)

- [x] 10.1 Escribir `hooks/__pruebas__/medidor-de-voz.test.ts` (el worklet se carga del propio origen) y comprobar que falla. Mover el worklet a un archivo estático en `public/` (2026-10-17). Cuatro pruebas de vitest: el worklet se carga desde el propio origen y sin `Blob`, el nodo se crea con el nombre que el archivo registra, el archivo no tiene `import` ni `export`, y apagado no pide el micrófono. El archivo es `frontend/public/rms-meter-worklet.js` y el hook exporta `RUTA_DEL_WORKLET`. Suites completas (vitest 679, tsc, ESLint con sus 18 avisos de siempre, build con el archivo ya en el precache: 13 entradas) y mutación M45 caída y restaurada: la vitest y, con el hook real y el build reconstruido, la e2e del modo voz.
- [x] 10.2 El proyecto `build` en `playwright.config.ts` (2026-10-17):
  - `baseURL` en el 8000, con el build copiado a `backend/static`, que pasa a `.gitignore` (y a `.dockerignore`, para que una copia local no entre en la imagen). **El proyecto solo existe con `E2E_BUILD=1`**, para no doblar `npx playwright test` a secas, y lleva los service workers bloqueados (`design.md`, D9);
  - el detector, como fixture automática (`e2e/fixtures.ts`): recoge los `securitypolicyviolation` de cada documento y los avisos de la consola, y falla si hay alguno. Las 21 e2e existentes importan `test` de ahí; `inyectarAxe` sustituye a `addScriptTag` (un script en línea que la política bloquea);
  - `frontend/e2e/politica-de-contenido.spec.ts`, 16 pruebas, que recorren el estudiante (Inicio, SOS, Ajustes, chat y voz) y el panel (sus ocho pantallas y los cuatro diálogos que llevan `<style>`), y prueban que el detector detecta y que el service worker puede pedir las fuentes.

  **Serie completa en el proyecto `build`, 22 archivos, protocolo del cerrojo en tandas de menos de 15 minutos.** Sin política (línea base): 151 pasan, 2 fallan y 2 no corren (el `describe` en serie que se detiene). Con la política y el detector: **169 pasan y 2 fallan**, las dos de la línea base, y **ninguna violación de la política en toda la serie**. En el proyecto `chromium` (Vite), la serie con la fixture nueva: ver `docs/TESTING_STRATEGY.md` §4.6. **Las que dependen del servidor de Vite** (pasan en él, fallan en el build, con y sin política): `anillo-de-foco.spec.ts` (la mitad de las veces) y `cabecera-comun.spec.ts` › «el botón SOS no salta al cambiar de modo» (7 de cada 8; se desplaza de 2 a 6 px, y no es de la política). `espera-en-frio.spec.ts` falló una vez en la serie y pasó 8 de 8 al repetirla. Consultar Context7 (Playwright): **no estaba disponible**; se leyó la documentación instalada y se probó el comportamiento.
- [x] 10.3 Escribir en `test_cabeceras_de_seguridad.py` los casos de la política (sin scripts en línea; el service worker puede descargar las fuentes) y comprobar que fallan. Después, la política completa de D9 en el middleware (2026-10-17). Siete pruebas nuevas (cinco fallaban antes: la política exacta de D9, sin scripts en línea, el service worker, las fuentes y los estilos, y el resto de los estados; las de `/docs` y `/redoc` protegen la excepción). Suites completas (pytest 2644 pasan con y sin `backend/static`), la serie e2e en los dos proyectos, y mutaciones M43 (tres), M44, M46 y M47, más M45 (10.1), M61 y M62 caídas y restauradas con `cmp`; las de política también por envoltorio en el navegador (`design.md`). En el mismo commit, que se despliega solo: `docs/DEPLOY_RUNBOOK.md` §3.9 (la política, cómo comprobarla y cómo revertirla), `docs/BACKEND_SERVICES.md` §6, `docs/TESTING_STRATEGY.md` §4.6 (el proyecto `build`) y `docs/DECISIONES.md`.

## 11. El servidor del modelo se queda sin clave (SEG-13, reducido por el PO el 2026-10-17)

> **Decisión 9 del plan de cierre** (`docs/PLAN_DE_CIERRE_2026-10-13.md` §2 y §3): el servidor del modelo en Modal se queda sin clave, riesgo aceptado y acotado por `max_containers=2` (unos 28 US$ al día en el peor caso). Las tareas 11.2 y 11.3 no aplican. Queda el repositorio: la plantilla sin la dirección y un runbook que no se contradiga.

- [x] 11.1 Escribir en `test_configuracion.py` los casos de la plantilla y del adaptador, y comprobar que el de la plantilla falla hoy (2026-10-17). Falló con `publica la dirección del servidor del modelo: ['https://…modal.run/v1']`. Después:
  - `.env.example` con marcadores (`https://<workspace>--<app>-serve.modal.run/v1` y `<clave-del-servidor-del-modelo>`) y un comentario que dice que el servidor no exige clave y que no se deje vacía;
  - `docs/DEPLOY_RUNBOOK.md` §3.4 y §4.3 (y los dos renglones de §4.2 y §6.2 que suponían un token) sin contradecirse con la decisión: el servidor no exige clave, riesgo aceptado, su cota, qué poner en `LLM_API_KEY` y qué no (el token de la cuenta de Modal); `docs/LOCAL_DEV_SETUP.md`, `docs/BACKEND_SERVICES.md` y `CLAUDE.md` con lo mismo;
  - el requisito de `specs/proveedor-llm/spec.md` y D14 reescritos.

  Cuatro pruebas nuevas: `test_la_plantilla_no_publica_el_servidor_del_modelo`, `test_el_adaptador_envia_la_clave_configurada`, `test_sin_clave_propia_se_usa_la_de_gemini` y `test_con_las_dos_vacias_no_se_envia_ninguna_cabecera_de_autorizacion`. Suites completas en verde; mutación M48 (tres formas: la URL en un valor, `not-used` y la URL en un comentario) y dos más del adaptador caídas y restauradas con `cmp`.
- [x] 11.2 ~~**(PO)** Generar una clave aleatoria y ponerla en `LLM_API_KEY` del servicio web de Railway.~~ **No aplica** (decisión 9). Lo único que queda en Railway es que `LLM_API_KEY` lleve un texto no vacío (el runbook propone `sin-clave`); es cosa del PO la próxima vez que toque las variables.
- [x] 11.3 ~~**(PO o dueño de `Gemma4-Mabel`)** Exigir esa clave en la función de Modal y desplegarla.~~ **No aplica** (decisión 9). Queda como pendiente del dueño de `Gemma4-Mabel`, sin urgencia, comprobar si los endpoints de estado de `llama-server` (`/props`, `/slots`) están abiertos y qué devuelven (D14).

## 12. Cierre

- [x] 12.1 (2026-11-02) Suites completas sobre lo preparado:
  - pytest, con las de `tests/postgres/` contra una base desechable, y ruff;
  - vitest, tsc, ESLint con techo y build;
  - las e2e en los dos proyectos: `chromium` contra Vite y `build` contra FastAPI.
- [x] 12.2 (2026-11-02) Documentación de cierre:
  - `python scripts/verify_docs.py`: el número de avisos no sube;
  - los recuentos en `docs/TESTING_STRATEGY.md` y `CLAUDE.md`;
  - el estado de ⑭ en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10.
- [x] 12.3 (2026-11-02) Revisión de código de alto esfuerzo por un equipo aparte: corrección y alcance, pruebas y mutaciones, convenciones y OpenSpec, con un verificador escéptico por dimensión. Cada hallazgo se resuelve en un commit nuevo de su grupo.
- [x] 12.4 (2026-11-02) Un commit por grupo en `release/testing`, sin aplanar, para poder revertir cada uno, y push.
- [x] 12.5 (2026-11-02) **(PO)** Confirmar en GitHub Actions que los jobs están en verde.
- [x] 12.6 (2026-11-02) **(PO)** Pedir el merge a `master` por bloques (D15):
  - los grupos adelantados, si los hay;
  - después, 6, 7, 8 y 9;
  - después, 10, solo;
  - y 11, que ya no depende de nadie (solo el repositorio).
- [x] 12.7 (2026-11-02) **(orquestador, solo lectura)** Tras cada despliegue:
  - `curl -sD -` sobre `/`, `/api/v1/health` y `/sw.js`;
  - `alembic_version` en `015_users_token_version`;
  - que las filas nuevas de `redirect_shown` tengan una sesión del mismo estudiante o ninguna;
  - la línea del cron de las 03:00 UTC, con sus dos recuentos;
  - el ensayo de 9.6, que debe dar cero notas vencidas.
- [ ] 12.8 **(PO)** Tras cada despliegue, lo que solo se ve con la aplicación en la mano:
  - cambiar su contraseña con dos navegadores abiertos: el otro recibe el aviso de sesión caducada y el suyo sigue dentro;
  - suprimir el historial de una cuenta de prueba;
  - con la CSP puesta, abrir la aplicación instalada en un iPhone y en un Android: fuentes, avatar, voz, SOS y panel;
  - un chat de prueba, para comprobar que el servidor sigue respondiendo sin clave y que `LLM_API_KEY` lleva un texto no vacío.
- [ ] 12.9 **(PO)** Una semana después del despliegue del grupo 4 sin incidencias, pedir el commit que sube HSTS a un año (`max-age=31536000`), con su prueba ajustada.

## 13. El rol real en la bitácora de la recuperación (trasladado de A3b)

- [x] 13.1 (2026-10-17; AR-M1 —pedir el enlace con `student` fijo—, AR-M2 —restablecer con `student` fijo— y AR-M3 —una fila sin cuenta— caen) `/auth/forgot-password` y `/auth/reset-password` escriben `password_reset_requested` y `password_reset_completed` con el rol de la cuenta, no con `student` para todos. Pruebas, antes en rojo con el rol fijo: `backend/tests/test_contrasena_del_personal.py::test_pedir_un_enlace_queda_con_el_rol_de_la_cuenta` y `::test_restablecer_queda_con_el_rol_de_la_cuenta` (los tres roles, por la aplicación entera con los servicios reales), y `::test_un_correo_sin_cuenta_no_deja_fila`. En el mismo commit, `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md` y `docs/ADMIN_PANEL.md` (§10.2 y §12.2).
