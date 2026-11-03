Ventana C. Tres hitos (design, D12): el 1 son los grupos 1-5, el 2 el grupo 6 y el 3 los grupos 7-10. El grupo 11 cierra cada hito si el PO decide desplegar por separado.

**Protocolo de cada tarea de código:**
1. La prueba que fija el comportamiento se escribe primero y se comprueba si falla.
2. El arreglo.
3. Las suites completas: pytest con Python 3.11 y 3.14, ruff `app tests scripts`, vitest, `tsc`, ESLint con techo, build, y las e2e si toca interfaz.
4. La mutación: revertir, ver caer la prueba con el mensaje esperado, restaurar y comprobar con `cmp`.
5. La documentación, en el mismo commit.

**Actualización del 2026-11-03** (decisión 88: el cambio se hace ahora, con producción congelada). Hoy trabajan en paralelo ⑩ (`services/`, `repositories/`, `core/limites.py`) y ⑪ (la partición de `pages/` y `components/`). Este cambio se queda en los routers, `schemas/`, los eventos del chat, `src/api/`, `constants/`, `types/` y la lectura del sobre en `chatStore`; donde toca `chat_service.py` (A-1), lo mínimo. Las tareas 8.2-8.4, 9.1-9.5 y 10.1, que migran las llamadas de `pages/` y `components/`, esperan a que ⑪ entre.

## 1. Verificar los hallazgos contra el código actual (hito 1)

- [x] 1.1 (2026-11-03, sobre `ca89dc8`: 22 campos y las listas de `proposal.md`, «Estado al 2026-11-03»; el id del motor ya no se cierra) ARQ2-05. El autor lo verificó el 2026-09-27 sobre `ef68825`; hay que repetirlo con `git grep`, porque ⑧ grupo 7 y ⑩-⑯ pueden haber movido las líneas. Confirmar:
  - los 23 campos de respuesta cerrados tipados como `str`: `schemas/admin.py:27, :30, :79, :86, :93, :145, :147, :211, :235, :402, :463, :492`; `auth.py:197, :204`; `chat.py:163, :212, :215`; `consent.py:30, :33, :41, :51`; `guardrails.py:54`; `preferences.py:24`;
  - los seis abiertos: `admin.py:128, :188, :190, :208, :237`; `guardrails.py:52`;
  - las listas copiadas: `chat.py:90, :93, :204`; `admin/reports_router.py:41, :43, :72, :74`; `admin/safety_events_router.py:64, :117`; `admin/users_router.py:60-61`; `admin/audit_logs_router.py:66`;
  - los nueve CHECK: `models/user.py:20`, `audit_log.py:14`, `safety_event.py:14`, `message_report.py:14-25`, `consent.py:14`, `consent_version.py:14`, `message.py:14` y `preference.py:13`;
  - que `event_type` sigue sin CHECK (`models/safety_event.py:29`).
- [x] 1.2 (2026-11-03: 73 rutas, 46 con contrato, el saludo con el de su evento, 18 JSON sin contrato —5 de métricas y 13 de T-2b— y 8 que no devuelven JSON; sin Estudio) T-2 y T-2b. Confirmar:
  - el inventario de 73 rutas: 44 con modelo, 1 `list[str]`, 8 con modelo genérico inferido, 14 sin modelo y 6 streams o archivos. Se cuenta recorriendo `_IncludedRouter.original_router.routes`, porque en FastAPI 0.141 `app.routes` no aplana los routers;
  - las seis rutas `-> dict[str, Any]` (`admin/metrics_router.py:81-153`) y sus servicios (`metrics_service.py:313, :514, :623, :930, :1028, :1193`);
  - la clave `safety_hidden_for_cohort` (`:471-473`);
  - `/llm/health` (`llm_health_router.py:96-170`) y que sus pruebas solo llaman a `_visible_para` (`test_llm_provider_hidden.py:34-98`).
- [x] 1.3 (2026-11-03: cinco formas, con la firma sola; productores y líneas en `proposal.md`) A-1. Confirmar:
  - los productores del sobre: `chat_service.py:346-358, :752, :883, :983, :1020, :1098-1113, :1494` y `session_router.py:44-60, :295, :309, :313`;
  - el orden de las claves del cierre;
  - sus consumidores: los nueve archivos de pytest del diseño, `scripts/smoke_tokens_capture.py:67`, `scripts/medir_primer_texto.py:97`, `scripts/medir_pool_bajo_carga.py:359-364`, `stores/chatStore.ts:405-555`, `chatStore.test.ts`, `e2e/espera-en-frio.spec.ts:245-249` y `e2e/voz-y-silencio.spec.ts:181-187`.
- [x] 1.4 (2026-11-03: 73 llamadas de axios en 37 archivos más el `fetch`; ⑧ grupo 7 entró; Estudio e importaciones, retirados) A-5. Confirmar:
  - las 85 llamadas de axios y el `fetch` en 40 archivos, contadas con una expresión que admita la llamada partida en dos líneas (`apiClient\s*\.\s*(get|post|put|patch|delete)`);
  - los tipos escritos a mano: `types/admin.ts`, `StudentFilePanel.tsx:29-48`, `UserDetailDrawer.tsx:36-65`, `Dashboard.tsx:46-186` y `Metrics.tsx:186-191, :288-316, :783-796, :974-988, :1173-1199`;
  - las uniones duplicadas: `authStore.ts:21`, `SafetyEvents.tsx:23`, `Reports.tsx:21` y `constants/estadosDeEventos.ts:14`;
  - los mapas indexados con `string`: `constants/roles.ts:28, :41`, `constants/reportReasons.ts:20`, `components/admin/consentLabels.ts:18, :26` y `Reports.tsx:118`;
  - que ⑧ grupo 7 ya está en `release/testing`: ni `update_system_config` en `AuditLogs.tsx` y `audit_service.py`, ni `TrendIcon`. Si no, parar: este cambio migra esos archivos.
- [ ] 1.5 (orquestador, solo lectura) Con el usuario de solo lectura de producción, comparar los CHECK de `pg_constraint` (`pg_get_constraintdef`, vía `pg_catalog`) con los nueve de los modelos, y contar los valores distintos de cada columna cerrada. Si algo no coincide, parar y decidirlo con el PO antes del grupo 3. No se escribe nada.

## 2. El contrato publicado, como línea base (hito 1)

- [x] 2.1 (2026-11-03: el mismo documento con Python 3.11.15 y 3.14.0 y con otra `PYTHONHASHSEED`; M4 cae; `frontend/.prettierignore` deja fuera `src/api/generado/`) **(PO)** Adelantable a la ventana B: es solo una prueba y un script.
  - Escribir `backend/tests/test_contrato_publicado.py::test_el_contrato_publicado_coincide_con_la_aplicacion`, con un mensaje que diga cómo regenerar, y comprobar que hoy falla porque no existe el archivo.
  - Escribir `backend/scripts/exportar_openapi.py`: sangría 2, `ensure_ascii=False`, orden natural y salto final. Exportar a `frontend/src/api/generado/openapi.json`.
  - Comprobar el mismo sha256 con Python 3.11 y 3.14. Suites.
  - Mutación M4.
  - El comando, en `docs/LOCAL_DEV_SETUP.md` y `docs/TESTING_STRATEGY.md`.
- [x] 2.2 (2026-11-03: 18 pendientes y 8 exentas; quitar el modelo de `/system-config/institution` la hace caer) **(PO)** Adelantable a la ventana B.
  - `test_contrato_publicado.py::test_toda_ruta_json_declara_su_contrato`, en forma de trinquete: la lista de hoy (las 22 rutas JSON sin contrato más las 8 exentas) solo puede bajar.
  - Comprobar que una ruta añadida a propósito, sin contrato, la hace fallar. Restaurar y `cmp`.

## 3. ARQ2-05: los vocabularios (hito 1)

- [x] 3.1 (2026-11-03: cayeron 24 sobre el código de entonces) Escribir `backend/tests/test_vocabularios.py` con sus cuatro pruebas: el CHECK se lee de `__table_args__`, las transiciones son subconjuntos, las respuestas publican `enum` y los abiertos, `string`. Comprobar que hoy fallan: el módulo no existe y las respuestas publican `string`.
- [x] 3.2 (2026-11-03: diff del contrato revisado, sin rutas ni componentes nuevos o renombrados; el alcance del consentimiento sigue como texto en las respuestas, design, actualización) Crear `backend/app/schemas/vocabularios.py` con los alias de la tabla de D2 y usarlos:
  - en las respuestas y en las peticiones;
  - en los routers: `reports_router.py:41, :43, :72, :74`, `safety_events_router.py:64, :117`, `users_router.py:60-61` y `audit_logs_router.py:66`;
  - en el check-in: `chat.py:90, :93`.

  Volver a exportar el contrato y revisar su diff campo a campo: solo cambia `string` por `enum`.
- [x] 3.3 (2026-11-03: en `schemas/contrato.py`; el diff solo añade `required`) Las bases `Respuesta` y `RespuestaConClavesOpcionales` (D3).
  - Escribir antes sus dos pruebas en `test_contrato_publicado.py` (`test_lo_que_llega_siempre_es_requerido` y `test_las_claves_que_pueden_faltar_se_declaran_opcionales`) y verlas fallar.
  - Aplicar las bases a los 44 modelos de respuesta.
  - Exportar y revisar el diff: solo cambia `required`.
- [x] 3.4 (2026-11-03: M1, M2, M3, M5a, más un router que vuelve a copiar una lista y un modelo sin base: caen todas; M3 tumba además 12 pruebas de la vista del administrador, la regresión que D2 evita) Suites completas.
  - Mutaciones M1, M2, M3 y M5a. La M5b espera al grupo 4, cuando exista la primera ruta con claves opcionales. Restaurar y `cmp`.
  - Documentación, en el mismo commit: los vocabularios y las bases en `docs/BACKEND_SERVICES.md`, y los valores de cada campo en `docs/API_REFERENCE.md`.

## 4. T-2: el contrato de las seis rutas de métricas (hito 1)

- [x] 4.1 (2026-11-03: sustituido, design, actualización D4: la caracterización compara cada ejecución con lo que daba la anotación de antes, sin captura; con filas de verdad, `tests/postgres/test_contrato_de_metricas_en_postgres.py`) Escribir `backend/scripts/capturar_metricas.py`.
  - Crea y migra una base local propia. Se niega a correr si el `.env` no apunta a un Postgres local, o si la base es la de desarrollo, como `medir_pool_bajo_carga.py`.
  - Siembra estudiantes elegibles y no elegibles, sesiones, check-ins, mensajes con latencia, eventos, encuestas y valoraciones.
  - Guarda el JSON de las seis rutas y del Resumen con grupo.

  Capturar **antes** de tocar nada, en `backend/tests/datos/respuestas_de_metricas.json`.
- [x] 4.2 (2026-11-03: cayeron la publicación ×5 y la clave nueva ×5; pasaban las 15 de caracterización) Escribir `backend/tests/test_contrato_de_metricas.py`: la publicación, el mismo JSON, la clave nueva, el `NaN` y el Resumen con y sin grupo por HTTP. Comprobar qué falla hoy:
  - caen la publicación y la clave nueva;
  - pasan el mismo JSON, el `NaN` y las dos del Resumen, porque fijan el comportamiento de hoy.
- [x] 4.3 (2026-11-03: sin `mood_distribution_30d`, que se retiró con la decisión 35) `backend/app/schemas/metricas.py`: el modelo del Resumen y sus piezas (`mood_distribution_30d` con sus cinco campos, las series y los últimos eventos), con `extra="forbid"` y la base `RespuestaConClavesOpcionales`. `response_model=` y `response_model_exclude_unset=True` en `metrics_router.py:81`.
- [x] 4.4 (2026-11-03: Bienestar es solo `session_rating_summary`) Los modelos de Uso, Bienestar y Técnicas, con los tipos numéricos que produce el servicio y los tramos fijos como `Literal`. `focus_category` y `quality` siguen como texto.
- [x] 4.5 (2026-11-03: sin Estudio, decisión 63) Los modelos de Seguridad y de Estudio, con `PruebaPareada` y `MotivoSinPrueba` como `Literal`, y `event_type` y `keyword` como texto.
- [x] 4.6 (2026-11-03: M5b, M6, M7 —cae con un `ResponseValidationError`: 87.5 no cabe en un `int`—, M7b float en un recuento, M7c orden de los campos, M8, M9 y M10 caen; la prueba `postgres` cae con `avg_ms: float`) Suites completas.
  - La captura otra vez contra la base local, **después**, comparada con la de antes. Tienen que ser iguales, salvo `shapiro_p` con varianza cero, que depende de scipy.
  - Mutaciones M5b, M6, M7, M8, M9 y M10. Restaurar y `cmp`.
  - Exportar el contrato.
  - Documentación, en el mismo commit: `docs/ADMIN_PANEL.md` §6 y el contrato de cada pestaña en `docs/API_REFERENCE.md`.

## 5. T-2b: el resto de rutas JSON y el trinquete (hito 1)

- [x] 5.1 (2026-11-03: 30 pruebas por HTTP —por rol, caché fresca y vencida, y las seis formas del sondeo byte a byte—, que pasaban antes del modelo; M11 cae) `/llm/health`.
  - Escribir en `test_llm_provider_hidden.py` las dos pruebas por HTTP, por rol y con la caché fresca y vencida. Comprobar que hoy pasan: la guarda existe, pero solo se probaba como función.
  - Declarar `SaludDelModelo`, con `response_model_exclude_unset=True`, y volver a correrlas.
  - Mutación M11. Restaurar y `cmp`.
- [x] 5.2 (2026-11-03: 10 rutas de acción, no 11 —`change-password` ya tenía modelo—; `test_contrato_de_las_rutas_pequenas.py`; diff: 13 rutas con su modelo y 11 componentes nuevos) Los modelos de `pending-count`, de `/api/v1/health` y de las 11 rutas de acción: `auth_router.py:207, :245`; `users_router.py:51`; `data_control_router.py:49, :102, :138, :219`; `admin/users_router.py:169, :215, :253, :472`. Antes de cada uno, una prueba de su forma. Exportar y revisar el diff.
- [x] 5.3 (2026-11-03: la lista de pendientes desaparece; M12 cae) Reducir el trinquete de la tarea 2.2 a las ocho exentas, cada una con su motivo. Suites completas. Mutación M12; restaurar y `cmp`. Documentación en el mismo commit: `docs/API_REFERENCE.md` y `docs/BACKEND_SERVICES.md`.

## 6. A-1: el sobre SSE, solo en el backend (hito 2)

- [x] 6.1 (2026-11-03: 15 caminos grabados con el código de antes, sin la tabla del diseño por completo —falta el `ValueError` del router, que se mira aparte— y con dos de más: la respuesta vacía y la respuesta guardada al reintentar; pasaban todas) **(PO)** Adelantable a la ventana B: son solo pruebas.
  - Escribir `backend/tests/test_sobre_del_chat.py` con las pruebas de caracterización: `test_cada_camino_emite_el_sobre_de_siempre`, `test_los_bytes_del_sobre_no_cambian`, `test_las_firmas_solo_viajan_sin_historial` y `test_el_latido_sigue_siendo_el_de_siempre`.
  - Grabar el casete `backend/tests/datos/sobre_del_chat.json` con el código de hoy, en todos los caminos de la tabla del diseño. Las cuatro tienen que pasar hoy.
- [x] 6.2 (2026-11-03: caían al importar, sin `serializar_evento`; cinco eventos, con `FirmaEvent`) Escribir `test_cada_evento_valida_contra_su_modelo`, `test_el_servicio_emite_eventos_y_no_texto`, `test_todo_evento_pasa_por_el_mismo_serializador`, `test_un_error_a_mitad_del_stream_sale_por_el_mismo_serializador` y `test_el_contrato_describe_el_stream_del_chat`, y comprobar que hoy fallan. Declarar `TokenEvent`, `RiskEvent`, `DoneEvent`, `ErrorEvent` y `ChatEvent` en `schemas/chat.py` (D6), con el orden de claves de hoy.
- [x] 6.3 (2026-11-03: en `chat_service.py`, lo mínimo —zona de ⑩—: 51 líneas) Que el servicio emita modelos y el router serialice:
  - el servicio emite modelos en `chat_service.py:752, :883, :346-358` y `:1098-1113`, con un constructor del cierre que solo pasa las claves que aplican;
  - `serializar_evento` va en `session_router.py` (D7), `_evento_error` construye un `ErrorEvent` y `_json_str` se retira.
- [x] 6.4 (2026-11-03: 12 archivos de pruebas y los dos guiones; los dobles que emitían texto por la ruta emiten modelos; `test_lineas_de_crisis_en_el_prompt.py` lee el texto de cable con `serializar_evento` y conserva sus aserciones) `tests/support.py::eventos_del_chat`, y los siete ayudantes que hoy hacen `json.loads` pasan por él, sin tocar ninguna aserción. También `scripts/smoke_tokens_capture.py` y `scripts/medir_primer_texto.py`, que consumen el generador del servicio.
- [x] 6.5 (2026-11-03: Context7 no estaba disponible en la sesión; el mecanismo se confirmó en el código de FastAPI 0.141.1 instalado y es el del saludo, `_FlujoDeEventos` con `response_model` e `itemSchema`; diff: la ruta y 5 componentes) `RespuestaSSE` y `responses={200: …}` en la ruta (D8), confirmando en Context7 el mecanismo de FastAPI 0.141. Exportar el contrato y revisar su diff.
- [x] 6.6 (2026-11-03: pytest y PostgreSQL con la red; las e2e y `medir_pool_bajo_carga.py` las corre el orquestador; mutaciones en la línea de abajo) Suites completas y e2e.
  - pytest con 3.11 y 3.14, incluidas `test_conexion_libre_durante_el_modelo.py`, `test_send_message_status.py`, `test_memoria_sin_historial.py` y `test_proveedor_vigilado.py`;
  - las e2e del chat, la voz, el saludo y la espera en frío;
  - mutaciones M13, M14, M15, M16 y M17; restaurar y `cmp`;
  - repetir `medir_pool_bajo_carga.py` en los tres escenarios de ③. Tiene que dar 20 de 20, sin `QueuePool limit` ni conexiones `idle in transaction` mientras el modelo genera.
- [x] 6.7 (2026-11-03) Documentación, en el mismo commit que 6.3-6.6:
  - las secciones SSE de `docs/API_REFERENCE.md` (`:302-324` y `:990-1030`), corrigiendo `:992`, que dice que se usa `EventSourceResponse`, y `:1115`, que dice que no hay latido;
  - el sobre y su serializador en `docs/BACKEND_SERVICES.md`;
  - «SSE streaming» en los Key Patterns de `CLAUDE.md`.

## 7. A-5: las herramientas (hito 3)

- [x] 7.1 (2026-11-03: Context7 no estaba disponible; la ayuda de la CLI y el README de la 7.13.0. `esquema.d.ts` y no `esquema.ts`: es solo tipos, y la prueba de ortografía del cliente lee todo `.ts` salvo los `.d.ts`. Con `--default-non-nullable false`: si no, un campo con valor por defecto que puede faltar —`risk_detected` del cierre, `safety_hidden_for_cohort`— se generaba como si llegara siempre. La dependencia sube `js-yaml` 4.1.1 → 4.3.2, transitiva de ESLint) Consultar `openapi-typescript` en Context7.
  - Añadirlo como dependencia de desarrollo, con su `package-lock.json`.
  - Los scripts `api:tipos` y `api:comprobar` en `package.json`. Generar `src/api/generado/esquema.ts`.
  - `src/api/generado/` en `globalIgnores` de `eslint.config.js` y en un `.prettierignore` nuevo.
  - `npx eslint . --max-warnings=20`, `tsc` y el build, en verde.
- [x] 7.2 (2026-11-03: M22 —el contrato cambia sin regenerar los tipos: `api:comprobar` falla— y M25 caen; reproducir el job en una copia limpia queda para el orquestador) El paso del CI.
  - Escribir `test_contrato_publicado.py::test_el_ci_comprueba_el_contrato_y_los_tipos` y verla fallar.
  - Añadir el paso «Contrato de la API al día» (`npm run api:comprobar`) al job `frontend` de `ci.yml`, después de `npm ci` y antes de `tsc`.
  - Reproducir el job `frontend` en una copia limpia, con `esquema.ts` desfasado (falla el paso) y al día (verde); y el job `backend`, con un modelo sin exportar (falla).
  - Mutaciones M22 y M25; restaurar y `cmp`.
- [x] 7.3 (2026-11-03: los vocabularios, las respuestas que el cliente ya tipa y los cinco eventos del chat; el resto, cuando se migren sus llamadas) `src/api/tipos.ts`, con los alias con nombre de todas las respuestas y de los vocabularios (D10). `tsc` en verde. Documentación, en el mismo commit:
  - la capa en `docs/FRONTEND_COMPONENTS.md` (`:408` y `:1313`);
  - cómo regenerar, en `docs/LOCAL_DEV_SETUP.md`;
  - `openapi-typescript` en `docs/TECH_STACK.md`.

## 8. A-5: el lado del estudiante (hito 3)

En las migraciones, la red son `tsc`, los vitest y las e2e del área, en verde antes y después. Las rutas, los parámetros y las cabeceras no cambian. Las mutaciones de la capa están en el grupo 10.

- [x] 8.1 (2026-11-03: cayó sin `leerEvento`; el despacho de `chatStore` conserva el orden y las comprobaciones de antes, 93 pruebas de los stores en verde; M18 y un texto vacío aceptado caen) El sobre en el cliente.
  - Escribir `frontend/src/api/__pruebas__/eventos-del-chat.test.ts`, que lee el casete del backend, y verlo fallar.
  - `src/api/eventosDelChat.ts::leerEvento` (D11).
  - `chatStore.ts` despacha sobre la unión tipada, sin mover el `fetch` ni la lectura del stream.
  - vitest, con `chatStore.test.ts`, y `tsc`. Mutación M18; restaurar y `cmp`.
- [x] 8.2 (2026-11-03, sobre `07e0ccb` con ⑪ dentro: `sesiones.ts`, `reportes.ts` y `saludo.ts` —el saludo salió de `chatStore` con su lector y su error—; las llamadas de `chatStore`, `CheckIn`, `HeartRating`, `ReportModal`, `StudentSidebarV3`, `SessionDetail` y `mensajesDelHilo`; `Chat.tsx` y `Voice.tsx` no llamaban a la API: solo cambia de dónde importan el saludo. Sin cambios de ruta, de parámetros ni de cabeceras: las 1 289 pruebas de antes pasan sin tocar ninguna aserción) `src/api/sesiones.ts` y `src/api/reportes.ts`: las 7 llamadas de `chatStore.ts`, y las de `Chat.tsx`, `Voice.tsx`, `SessionDetail.tsx`, `CheckIn.tsx`, `HeartRating.tsx`, `ReportModal.tsx` y `StudentSidebarV3.tsx`. `tsc` y vitest.
- [x] 8.3 (2026-11-03: `cuenta.ts`, `consentimiento.ts`, `preferencias.ts`, `controlDeDatos.ts`, `sos.ts`, `salud.ts` y, aparte de la lista, `institucion.ts` —`/system-config/institution` no era de ninguno de los ocho—; `Login`, `Register`, `ForgotPassword`, `ResetPassword`, `Consent`, `ConsentRequired`, `ConsentGuard`, `CuentaSection`, los cuatro modales de ajustes y el de exportar, `preferencesStore`, `institucionStore`, `useHistorialYAlcance`, `useLlmPrewarm` y `SosPanel`. Se conservan las ramas tolerantes del estudiante: `useLlmPrewarm` y `institucionStore` leen con `unknown` lo que podría no llegar de un servidor viejo o de un proxy, y `ChangePasswordModal` el token que un servidor anterior no devolvía) `src/api/cuenta.ts`, `consentimiento.ts`, `preferencias.ts`, `controlDeDatos.ts`, `sos.ts` y `salud.ts`: `Login`, `Register`, `ForgotPassword`, `ResetPassword`, `Consent` (6 llamadas), `Settings` (4), los cuatro modales de ajustes, `preferencesStore` (2), `useLlmPrewarm` y el guard que llama a la API. `tsc` y vitest.
- [x] 8.4 (2026-11-03: vitest 149 archivos y 1 335 pruebas (46 nuevas: los dos casos de `capa-de-api.test.ts`, que cae sobre el código de antes con los 49 archivos y baja con cada grupo, y `llamadas-del-estudiante.test.ts`, que fija método, ruta, cuerpo, opciones y retorno de cada función), `tsc`, ESLint en 17 avisos, `api:comprobar`, build y `verify_docs`; las e2e del estudiante las corre el orquestador al integrar. La carga inicial pasa de 597,9 a 602,9 KiB (176,4 a 177,8 con gzip): las funciones de los módulos. Mutaciones del grupo (G1-M1 a G1-M7): la ruta de ocultar, el tope de cambiar la contraseña, el `blob` del CSV, el id sin codificar, el evento del panel, una página que importa el cliente y un pendiente que ya no lo es: caen las siete, con restauración idéntica) Suites completas y las e2e del estudiante. Documentación, en el mismo commit: `docs/FRONTEND_COMPONENTS.md`.

## 9. A-5: el panel (hito 3)

- [x] 9.1 (2026-11-03: `api/admin/usuarios.ts` y, aparte, `api/admin/listados.ts` —`leerListado<T>`, el `GET` genérico que lee `useListadoAdmin` sin cambiar su firma—; `Users.tsx`, `UserDetailDrawer`, `StudentFilePanel` y `useListadoAdmin`. `RawUserDetail`, `StudentFileDetail` y `types/admin.ts` retirados: la ficha es un solo tipo, `FichaDeUsuario`, que ya trae `notifications_email`; los fixtures de `cajon-de-usuario` y de `ficha-con-acciones-agrupadas` ganaron los campos que el contrato exige (`email`, `notifications_email`…) y `consent_status: 'ok'` en vez de un `'active'` que el servidor nunca manda, sin tocar ninguna aserción. Las rutas de la ficha llevan el id codificado: son UUID y no cambian. Las e2e de usuarios las corre el orquestador) (`types/admin.ts` ya es alias de los generados) `src/api/admin/usuarios.ts`, para el listado y la ficha:
  - `Users.tsx` (2 llamadas) y `useListadoAdmin` con el tipo generado, sin cambiar su firma;
  - `UserDetailDrawer.tsx` y `StudentFilePanel.tsx`, con un solo tipo que ya trae `notifications_email`.

  Retirar `RawUserDetail`, `StudentFileDetail` y `types/admin.ts`. `tsc`, vitest (`cajon-de-usuario.test.tsx`) y las e2e de usuarios.
- [x] 9.2 (2026-11-03: `BulkActionModal`, `ChangeEmailModal`, `ChangeRoleModal`, `DisableUserModal`, `EnableUserModal`, y también `CreateReviewerModal` y `CohortField`, con las funciones de `admin/usuarios.ts`; se retiran `BulkActionResponse` y `RespuestaDelAlta`. Mutaciones del grupo (G2-M1 a G2-M6, más una de contrato): la ruta de deshabilitar, el motivo que viaja siempre en el lote, `RawUserDetail` que vuelve, el listado sin `params`, el id sin codificar y un modal que importa el cliente caen; renombrar `total_messages` en el contrato cae `tsc` en `FichaDeLaCuenta`) Los modales de usuarios, con las funciones de `src/api/admin/usuarios.ts`: `BulkActionModal`, `ChangeEmailModal`, `ChangeRoleModal`, `DisableUserModal` y `EnableUserModal`. `tsc`, vitest y las e2e de usuarios.
- [x] 9.3 (2026-11-03: `api/admin/reportes.ts`, `eventos.ts`, `bitacora.ts` —solo las rutas: no tiene más llamada que su listado y su CSV, que pasan por `leerListado` y `descargarCsv`—, `exportaciones.ts` y, por `adminStore`, `metricas.ts` (el Resumen). `Reports.tsx` (3 llamadas), el formulario de la cola, `adminStore` (2) y `ExportCsvButton`, cuya descarga sigue siendo un archivo. Las páginas ya no escriben las rutas del listado ni del CSV: las importan del módulo. Se retiran `ReportAdminItem`, `ReportsListResponse`, `ReportNoteEntry`, y `SafetyEventAdminItem` & co. pasan a alias del contrato; las uniones locales de estado y motivo son los alias generados, y los mapas de `Reports.tsx` y de `consentLabels.ts` llevan `satisfies Record<Alias, …>`. Cada función se prueba también contra `generado/openapi.json`: la ruta tiene que existir. Mutaciones del grupo (G3-M1 a G3-M6): una errata en la ruta de reportes, en `pending-count`, el CSV sin `blob`, la nota del evento que no viaja —que primero no cayó, porque `notes: undefined` y la clave ausente son iguales para `toHaveBeenCalledWith`; se añadió el caso con nota—, una interfaz de reportes que vuelve y la bitácora que importa el cliente: caen las seis) `src/api/admin/reportes.ts` y `eventos.ts`: `Reports.tsx` (3 llamadas), `SafetyEvents.tsx` (1), `adminStore.ts` (2) y `ExportCsvButton.tsx`, cuya descarga sigue siendo un archivo. `tsc`, vitest y las e2e de la cola y de reportes.
- [x] 9.4 (2026-11-03: `api/admin/metricas.ts` —el Resumen, `leerMetricas<T>` y las rutas de las cuatro pestañas—; `Dashboard.tsx`, `Metrics.tsx` (los grupos, por `leerGrupos`) y `useTabFetch` con `ResumenDelPanel`, `MetricasDeUso`, `MetricasDeBienestar`, `MetricasTecnicas` y `MetricasDeSeguridad`. Retiradas las interfaces `DashboardKpis`, `SessionsSeriesPoint`, `LatencySeriesPoint`, `SafetyTypePoint`, `GuardrailsPoint`, `UsageResponse`, `WellbeingResponse`, `TechnicalResponse` y `SafetyResponse`; `DashboardResponse` y `SafetyEventMini` son alias. Ramas muertas quitadas, con el contrato y las pruebas: las cifras anidadas en `kpis` (`pickKpis`), las series `sessions_per_day` y `latency_per_day` sin sufijo y el `type` del evento; ninguna prueba ni el servidor las emiten (`ResumenDelPanel` es plano, con `*_30d` y `EventosPorTipo.event_type`). `MoodDistribution` y `user_id_truncated` ya no estaban en el código (comprobado buscándolos en `src`). Se conservan los `?? 0` de las cifras del Resumen: las pruebas del Resumen mandan respuestas parciales y una cifra ausente no es un cero. Antes, `resumen-y-metricas-con-el-contrato.test.tsx` —el Resumen y las cuatro pestañas con la forma exacta que emite el servidor; sin los datos de 4.1, que se sustituyó por la caracterización—, y pasa igual contra el código de antes de tipar. El contrato dio un hallazgo: los percentiles de latencia admiten `null`; la ficha de un solo día pintaba un `0,00 s` por `null / 1000` y ahora pinta «—» (con un día en la lista siempre hay tiempos, así que no cambia nada visible). Mutaciones (G5-M1 a G5-M6, más una de contrato): la ruta técnica con errata, el Resumen que lee la serie sin sufijo, Seguridad sin sus expresiones, una pestaña que importa el cliente, `TechnicalResponse` que vuelve y los parámetros de métricas sin `params`: caen las seis; renombrar `sessions_per_day_30d` en el contrato cae `tsc` en `Dashboard.tsx`. Hallazgo aparte, sin tocar: Bienestar escribe «calificaciónes en el rango» (`TabWellbeing.tsx`, `calificación` + `es`)) `src/api/admin/metricas.ts`: `Dashboard.tsx` y `Metrics.tsx` (`useTabFetch`) con los tipos generados.
  - Retirar las interfaces escritas a mano.
  - De las ramas defensivas, solo las que el contrato demuestra muertas: `MoodDistribution` en forma de lista y de `{bajo, medio, alto}`, `SafetyTypePoint.type`, `user_id_truncated`, `kpis`, `sessions_per_day` y `latency_per_day`.
  - Antes, un vitest del Resumen y de cada pestaña que fija lo que se pinta con los datos capturados en 4.1.
  - Las e2e de Métricas.
- [x] 9.5 (2026-11-03: `api/admin/configuracion.ts` (las claves, el consentimiento, el estado de los servicios y el modelo) sin `importaciones.ts`, porque Estudio se retiró, y `bitacora.ts` ya hecho en 9.3. `Config.tsx` ya no tiene las 15 llamadas de entonces —⑪ las repartió en secciones—: las del grupo de detección, las líneas, el consentimiento, el estado del sistema y el modelo salen de sus secciones. `SystemConfigItem`, `ConsentVersion`, `ServicesHealth` y `ServiceCheck` son alias del contrato; `FichaDelMotor` e `InfoDelModelo` se reexportan de él (la copia no nombraba `missing`). Ramas quitadas con el contrato en la mano: `/admin/config` y `/admin/consent-versions` publican `list[...]`, y ninguna prueba ni ningún servidor los devuelve en un `{items}`; el `catch` que pide la versión activa pública se queda, porque cubre un fallo de la ruta de administración. Mutaciones (G4-M1 a G4-M5): la cabecera del bloqueo que viaja siempre, la clave del motor, `UltimaPrueba` que vuelve, otra ruta de publicar y una sección que importa el cliente: caen las cinco) (sin `importaciones.ts`: Estudio se retiró) `src/api/admin/configuracion.ts`, `bitacora.ts` e `importaciones.ts`: `Config.tsx` (15 llamadas), `AuditLogs.tsx` y `StudyImports.tsx` (1). `tsc`, vitest y las e2e de configuración, bitácora e importaciones.
- [x] 9.6 (2026-11-03: los de `constants/` y `authStore`, antes de ⑪, y ahora `consentLabels.ts` y `Reports.tsx` —`satisfies Record<Alias, …>`, que conserva el índice por texto de sus consumidores—; en la cola de crisis, `EventStatus` es `EstadoDeEvento` y `SafetyEvents.tsx` no escribe uniones de estado; `Reports.tsx` ya no declara `ReportStatus` ni `ReportReason`. Los dos casos de `capa-de-api.test.ts` («no quedan tipos de respuesta escritos a mano» y «los mapas de vocabularios cerrados usan el alias generado») cubren ahora todos; mutaciones M24 y G6-M1 a G6-M3: `ROLE_LABEL` sin el alias, las etiquetas de consentimiento sin él y la unión local de reportes que vuelve, caen; las etiquetas visibles no cambian) Los mapas de etiquetas.
  - Escribir antes los casos «no quedan tipos de respuesta escritos a mano» y «los mapas de vocabularios cerrados usan el alias generado» de `frontend/src/api/__pruebas__/capa-de-api.test.ts`, y verlos fallar.
  - Indexar con los alias generados `constants/roles.ts:28, :41, :91`, `constants/reportReasons.ts:20`, `components/admin/consentLabels.ts:18, :26`, `constants/estadosDeEventos.ts:16`, `Reports.tsx:118, :177` y `SafetyEvents.tsx:172`.
  - Convertir las uniones locales en alias de las generadas. Las etiquetas visibles no cambian.
- [x] 9.7 (2026-11-03: vitest 151 archivos y 1 459 pruebas (de 148 y 1 289 al empezar la capa), `tsc`, ESLint en 17 avisos, `api:comprobar`, build y `verify_docs` en verde; las 51 e2e del panel con axe las corre el orquestador al integrar —no se corrieron aquí—. `docs/ADMIN_PANEL.md` (§3.3, §3.4 y §6) y `docs/FRONTEND_COMPONENTS.md` actualizados) Suites completas y las 51 e2e del panel, con axe. Documentación, en el mismo commit: `docs/ADMIN_PANEL.md` y `docs/FRONTEND_COMPONENTS.md`.

## 10. A-5: el cierre de la capa (hito 3)

- [x] 10.1 (2026-11-03: la prueba primero —`capa-de-api.test.ts` con la lista de los 49 archivos que importaban el cliente, que cayó sobre el código de entonces y fue bajando a 0 con cada grupo—; después la regla en `eslint.config.js`, con `allowImportNames: ['atenderErrorDeSesion', 'setOnSessionExpired']`, que prohíbe también el `import *`, y con las pruebas fuera. `npx eslint . --max-warnings=17` en verde. Mutaciones: M19 en `Home.tsx` —`import apiClient from '../api/client'`— cae con «'default' import from '../api/client' is restricted…», y con `import * as` también, mientras que `atenderErrorDeSesion` pasa; G1-M6, G2-M6, G3-M6, G4-M5 y G5-M4 hacen lo mismo contra la prueba; G6-M4 quita la regla del archivo y cae el caso que la exige; M23 y M24 son G2-M3 y G6-M1; restauradas con `cmp`) La regla `no-restricted-imports` en `eslint.config.js`: el `apiClient` por defecto solo se importa desde `src/api/`. `npx eslint . --max-warnings=20` en verde. Mutaciones M19, M23 y M24; restaurar y `cmp`.
- [x] 10.2 (2026-11-03: M20 con `email_masked` del listado, que lee `Users.tsx`, y M21 con un rol nuevo: `tsc` cae en `ROLE_HOME` y `ROLES_RECONOCIDOS`. El build: la carga inicial pasa de 597,5 a 597,9 KiB —176,3 a 176,4 con gzip—, el `leerEvento`; los tipos no pesan) Las mutaciones M20 y M21, en una copia: retirar `total_messages` y añadir un rol, y ver caer `tsc` en su consumidor. Medir el build antes y después del hito (el tamaño de los trozos y `comprobar-carga-inicial.mjs`) y anotarlo. **Después del hito (2026-11-03, con la capa `api/` entera)**: la carga inicial, 603,0 KiB (177,8 con gzip), contra 597,9 (176,4) con `leerEvento` solo: +5,1 KiB (+1,4 con gzip), las funciones de los diez módulos del estudiante que viajan en la entrada; los de `api/admin/` van dentro de los trozos del panel. Los trozos del panel: `panel-Users` 74,9 KB, `panel-Config` 53,9, `panel-SafetyEvents` 32,2, `panel-Metrics` 21,5, `panel-Dashboard` 14,9, `panel-Reports` 14,9, `panel-AdminLayout` 14,2 y `panel-AuditLogs` 12,8 (en bruto); `comprobar-carga-inicial.mjs` en verde.

## 11. Cierre (una vez por hito si el PO decide desplegar por separado)

- [ ] 11.1 La documentación general, en el commit del cierre:
  - `CLAUDE.md`: en Architecture, `schemas/vocabularios.py`, `schemas/metricas.py` y la capa `api/`; en Development Commands, `python -m scripts.exportar_openapi` y `npm run api:tipos`; en Tech Stack, `openapi-typescript`; y los recuentos de pruebas en Development State;
  - los recuentos en `docs/TESTING_STRATEGY.md`;
  - la fila ⑨ de `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10.
- [ ] 11.2 Revisión de código de alto esfuerzo por un equipo aparte sobre lo preparado, una por hito si se despliega por separado, y resolución de sus hallazgos.
- [ ] 11.3 Suites completas: pytest con Python 3.11 y 3.14, ruff `app tests scripts`, vitest, `tsc`, ESLint con techo, `npm run api:comprobar`, el build y la serie e2e completa.
- [ ] 11.4 Commit en `release/testing` y push. Lo hace el orquestador.
- [ ] 11.5 **(PO)** Confirmar en GitHub Actions que los jobs están en verde.
- [ ] 11.6 **(PO)** Decidir si el merge a `master` es por hitos o de una vez, y pedirlo.
- [ ] 11.7 **(PO)** Tras cada despliegue, sin escribir nada en la base:
  - el orquestador compara el sha256 de `/openapi.json` servido con el del repositorio;
  - el PO abre el Resumen con y sin grupo y las seis pestañas, y envía un mensaje con historial y otro sin él;
  - tras el hito 3, el PO recorre el panel;
  - en los registros de Railway no aparece ningún `ResponseValidationError`.
