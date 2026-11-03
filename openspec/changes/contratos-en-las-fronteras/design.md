## Context

Todo lo que sigue se verificó el 2026-09-27 sobre `ef68825`, con las versiones que fijó `fijar-dependencias`: FastAPI 0.141.1, Pydantic 2.13.5, Starlette 1.7.0 y scipy 1.17.1 (Python 3.11) o 1.18.1 (Python ≥ 3.12). Donde dice «medido», se ejecutó. Las líneas pueden moverse antes de implementar, porque ⑧ grupo 7 y ⑩-⑯ tocan los mismos archivos: el grupo 1 de `tasks.md` las vuelve a comprobar.

**Inventario de rutas, medido.** Desde FastAPI 0.141, `app.routes` no aplana los routers incluidos: son objetos `_IncludedRouter`, y el CI ya cuenta desde OpenAPI por eso. Recorriendo `original_router.routes` salen 73 rutas:

| Clase | Nº | Cuáles |
|---|---|---|
| Con modelo Pydantic | 44 | — |
| `list[str]` explícito | 1 | `/admin/users/cohorts` |
| Modelo genérico inferido de la anotación | 8 | las 6 de métricas (`dict[str, Any]`), `/llm/health` (`dict`) y `pending-count` (`dict[str, int]`) |
| Sin modelo | 14 | 11 rutas de acción, `/api/v1/health` y 2 que responden 204 |
| Stream o archivo | 6 | el chat, 4 CSV y la exportación ARCO |

OpenAPI 3.1.0: 79 esquemas en `components`. El documento serializado con sangría 2 pesa 199 219 bytes.

**El documento es determinista, medido**: el mismo sha256 (`2f60915f…`) con Python 3.11.15 y 3.14.0, y con distintas `PYTHONHASHSEED`. El venv de 3.11 se montó sin red, desde `requirements.lock`.

**Cómo serializa hoy FastAPI 0.141, medido:**
- Con la anotación `-> dict[str, Any]`, infiere un modelo genérico y serializa con Pydantic: un `NaN` sale como `null` con HTTP 200.
- Sin anotación, pasa por el `JSONResponse` de Starlette (`allow_nan=False`) y el `NaN` da un 500.
- Las seis rutas de métricas están anotadas: su comportamiento ante `NaN` no cambia al declarar un modelo.
- Pydantic convierte `2.0` en `2` en un campo `int` y rechaza `2.5`.
- `json_schema_serialization_defaults_required=True` marca como requeridos, en modo serialización, los campos con valor por defecto.
- En OpenAPI hoy no lo están: `UserAdminDetail` solo exige 6 de sus 24 campos, aunque el servidor envía siempre los 24.

**scipy diverge en un caso degenerado, medido.** Con 12 pares de diferencia constante, `shapiro` da `p = 1.0` con scipy 1.17.1 (el Python 3.11 de producción) y `NaN` con 1.18.1. Por eso `_compute_paired_block` devuelve `shapiro_p = 1.0` en producción y `null` en la pierna 3.14 del CI. La prueba T-3 de ⑧ ya lo tolera (`test_estadistica_de_la_tesis.py:131-148`). La caracterización de T-2 no debe fijar ese valor.

**Vocabularios (ARQ2-05).** Los CHECK de los modelos cierran nueve vocabularios:

| Vocabulario | CHECK |
|---|---|
| Rol | `chk_users_role` |
| Rol del actor | `chk_audit_logs_actor_role` |
| Estado del evento | `chk_safety_events_status` |
| Estado y motivo del reporte | `chk_message_reports_status`, `chk_message_reports_reason` |
| Alcance del consentimiento | `chk_consents_scope` |
| Estado de la versión | `chk_consent_versions_status` |
| Rol del mensaje | `chk_messages_role` |
| Modo de chat | `chk_preferences_chat_mode` |

Otros los produce solo el código dentro de la misma petición:
- el estado del consentimiento, de `consent_service`;
- el motivo de un enlace inválido: `invalid` o `expired` (`auth_service.py:241-244`);
- el estado de un servicio: `ok`, `fail`, `warn` o `na`;
- el proveedor activo: `resolve_active_provider` solo devuelve `mabel_gemma4` o `gemini`;
- el estado del modelo: `warm`, `cold` o `down`;
- la prueba estadística y el motivo de no hacerla;
- los tramos fijos de las distribuciones.

Quedan abiertos:
- `safety_events.event_type`, que no tiene CHECK (`models/safety_event.py:29`, «free text»);
- `audit_logs.action`, cerrado en código solo para escribir (`ALLOWED_ACTIONS`, `audit_service.py:21`), mientras la bitácora conserva filas antiguas;
- los estados y roles de las notas, leídos de texto libre (`message_reports.details`) o de JSONB (`payload.admin_notes`);
- `focus_category` y `quality` de Bienestar, salidos del JSONB del check-in, con `unknown` y valores heredados;
- el `reason` de `/llm/health`, que es el nombre de una excepción.

**Métricas (T-2).** Los servicios devuelven diccionarios con forma fija:

| Ruta | Método del servicio |
|---|---|
| Resumen | `dashboard_kpis`, `metrics_service.py:313-474` |
| Uso | `:514-617` |
| Bienestar | `:623-840` |
| Técnicas | `:930-1022` |
| Seguridad | `:1028-1187` |
| Estudio | `:1193-1236` |

La única clave que aparece o no es `safety_hidden_for_cohort` (`:471-473`). Las pruebas de R2-1 la comprueban sobre el servicio y sobre la función de la ruta, llamada sin HTTP (`test_seguridad_sin_filtro_de_grupo.py:156-195`). Ninguna comprueba la respuesta HTTP.

**`/llm/health`.** `_visible_para` quita `provider` a quien no pasa `is_admin` (`llm_health_router.py:149-170`), y sus cinco pruebas lo llaman como función (`test_llm_provider_hidden.py:34-98`). Un modelo de respuesta con `provider: str | None = None` serializado entero le daría al estudiante `"provider": null` por HTTP, sin que fallara ninguna.

**El sobre SSE (A-1).** Tiene cuatro formas, que se distinguen por qué claves traen:

| Evento | Claves | Lo emite |
|---|---|---|
| riesgo | `risk_detected: true`, `severity: int` | el prefiltro, antes de los tokens (`chat_service.py:752`) |
| token | `token: str` | lo que suelta el proveedor vigilado (`:883`) |
| error | `error: str`, y `firma_usuario` solo sin historial | un turno sin respuesta: fallo del proveedor, degeneración o tope sin texto (`:346-358`, `:983`, `:1020`). También el router, ante un `ValueError` a mitad del stream, sin firma (`session_router.py:44-60`, `:309`) |
| cierre | `done: true`, `message_id` (siempre, `null` sin historial) y `latency_ms` (siempre); más `risk_detected`, `topic_hint`, `aviso`, `firma_usuario` y `firma_respuesta` solo cuando aplican | `:1098-1113` |

- Las claves del cierre van en ese orden, con los separadores por defecto de `json.dumps` y escapando lo que no es ASCII (`_json_str`, `:1494`). El `_evento_error` del router, en cambio, usa `ensure_ascii=False`.
- El router pone `data: ` (`:313`) y un latido `: keepalive` cada 15 s mientras no hay nada que emitir (`:295`). Espera cada trozo en una tarea para no cancelar el generador (`:287-319`).
- OpenAPI describe la ruta como `application/json` con un esquema vacío.

**Consumidores del sobre:**
- 9 archivos de pytest consumen el generador del servicio, y 7 lo leen con `json.loads`: `test_cierre_del_turno.py:233`, `test_proveedor_vigilado.py:170`, `test_escrituras_de_la_sesion.py:272`, `test_memoria_sin_historial.py`, `test_comportamiento_del_modelo.py`, `test_lineas_de_crisis_en_el_prompt.py` y `test_banco_modo_produccion.py`;
- dos scripts: `smoke_tokens_capture.py:67` y `medir_primer_texto.py:97`;
- `medir_pool_bajo_carga.py:359-364`, por HTTP;
- `chatStore.ts:405-555`, que despacha por la presencia de claves;
- `chatStore.test.ts`;
- dos e2e que fabrican el cuerpo a mano. `voz-y-silencio.spec.ts:186` manda un cierre parcial, `{done: true, message_id: null}`, sin `latency_ms`.

**FastAPI 0.141 trae SSE nativo** (`fastapi/sse.py`: `EventSourceResponse` y `ServerSentEvent`):
- valida cada elemento contra el tipo anotado;
- manda `: ping` cada 15 s (`_PING_INTERVAL`) desde una tarea productora;
- añade `Cache-Control: no-cache` y `X-Accel-Buffering: no`;
- documenta `itemSchema`, que es de OpenAPI 3.2.

Para usarlo, el cuerpo de la ruta tiene que ser el generador, y ese cuerpo solo corre después de enviar el 200.

**Frontend (A-5):**
- 85 llamadas de axios y 1 `fetch` en 40 archivos: 49 en `pages/`, 22 en `components/`, 11 en `stores/`, 2 en `hooks/` y 1 en `guards/`.
- 225 declaraciones de tipo en páginas, componentes, stores y hooks, 78 de ellas `Props`.
- `tsconfig.json` solo incluye `src/`, y con `skipLibCheck`.
- ESLint solo ignora `dist`, y no hay `.prettierignore`.
- El Dockerfile construye el frontend en una etapa aparte (`npm ci` y `npm run build`): una dependencia de desarrollo no llega a la imagen.
- El documento OpenAPI ya lo sirve la aplicación: `main.py:109` no toca `docs_url` ni `openapi_url`. No se comprobó contra producción.

**Herramienta de tipos**, consultada en Context7 (`/websites/openapi-ts_dev`):
- `openapi-typescript` convierte OpenAPI 3.0/3.1 en tipos sin ningún código de ejecución;
- tiene API de Node (`openapiTS` y `astToString`) y una opción `--check` que falla si el archivo generado no está al día;
- traduce `oneOf` a una unión y `enum` a una unión de literales.

## Actualización del 2026-11-03 (sobre `ca89dc8`)

Lo de arriba sigue siendo el porqué; esto es lo que cambió en el código y cómo se adapta cada decisión. Las cifras de hoy, en `proposal.md`, «Estado al 2026-11-03».

- **D2.** `ProveedorActivo` **no** se cierra: desde `motores-declarados` el id del motor solo se escribe en `services/llm/motores.py`, y un `Literal` con los ids lo copiaría en el contrato y en los tipos del cliente (`test_motores_declarados.py`). `LLMInfoResponse.provider` y el `provider` de `/llm/health` siguen como texto, y `test_vocabularios.py` lo vigila como abierto. Se añaden `AlApagarElHistorial` y `AccionMasiva`, que ya estaban copiados. Las dos bases de D3 viven en `schemas/contrato.py`. **El alcance del consentimiento sigue como texto en las respuestas**: el código aún trata un valor heredado, `uso_investigacion`, que `chk_consents_scope` excluye desde la migración inicial (`HistoryService._scope_allows_retention`), y cinco pruebas lo ejercitan con dobles; con `ScopeEnum` en la respuesta caían. Cerrarlo es retirar ese valor muerto y esas pruebas, en otro cambio. Las peticiones siguen cerrándolo con `ScopeEnum`.
- **D4.** Cinco rutas (sin Estudio). La caracterización no usa un `capturar_metricas.py` aparte: la prueba durable sirve por la ruta real diccionarios con las formas exactas del servicio y exige los mismos bytes que daba la anotación `dict[str, Any]`, y una prueba `postgres` hace lo mismo con lo que devuelve el servicio de verdad sobre filas sembradas. Con eso la comparación de antes y después es la de cada ejecución, no una captura. Como no queda Estudio, el caso del `NaN` deja de ser `shapiro_p`: se fija con una media.
- **D5.** 13 rutas, no 14.
- **D6.** Cinco eventos: `FirmaEvent` (`{"firma_usuario": …}` solo, el primero sin historial) se suma a los cuatro. El discriminador decide por claves en el orden del cliente: `done`, `error`, `token`, `risk_detected` y, por último, la firma sola.
- **D7.** El serializador sigue en el router, y `_con_latido` lo recibe como parámetro: el saludo conserva su `model_dump_json()` (otro stream, con otro formato, que no es de este cambio).
- **D9.** Los tipos van en `esquema.d.ts` y no en `esquema.ts`: son solo tipos, y la prueba de ortografía del cliente lee como texto de pantalla todo `.ts` salvo los `.d.ts`. Se generan con `--default-non-nullable false`: con el valor por defecto, un campo con valor por defecto que puede faltar (el `risk_detected` del cierre, el `safety_hidden_for_cohort` del Resumen) salía como si llegara siempre. Instalar `openapi-typescript` sube `js-yaml` de 4.1.1 a 4.3.2, una dependencia transitiva de ESLint, compatible.
- **D11.** `leerEvento` mira las claves en el orden en que `chatStore` las miraba antes (riesgo sin cierre, texto, cierre, error, firma) y con las mismas comprobaciones de verdad: para los eventos del servidor da lo mismo que el orden del discriminador del servidor, y para lo que fabrican las e2e o un servidor de otra versión, lo mismo que antes. Devuelve el evento con una etiqueta local (`tipo`) que no viaja.
- **D10 y la regla de ESLint.** ⑪ parte `pages/` y `components/` en paralelo: este cambio no toca esas carpetas. Hace `src/api/tipos.ts`, `types/admin.ts` como alias de los generados, los mapas de `constants/` y la unión de `authStore`. La capa por dominio, la migración de las llamadas y `no-restricted-imports` quedan pendientes hasta que ⑪ entre (tasks, grupos 8 a 10). **Hecho el 2026-11-03, con ⑪ dentro** (tasks, grupos 8 a 10): diez módulos del estudiante y ocho del panel en `src/api/`, `no-restricted-imports` y una guarda en `capa-de-api.test.ts` sin excepciones. Dos desviaciones de la lista de D10: `saludo.ts` (el lector del saludo y su error, que vivían en `chatStore`) e `institucion.ts` (`/system-config/institution`, que no era de ningún dominio de la lista), y `listados.ts`, `exportaciones.ts` y `bitacora.ts` en `admin/` (el `GET` genérico de los cuatro listados, la descarga CSV y las rutas de la bitácora); `importaciones.ts` no se hizo, porque Estudio se retiró.

## Goals / Non-Goals

**Goals:**
- Que cada vocabulario cerrado exista una sola vez en el backend, y que un cambio en él rompa la compilación del frontend donde falte tratarlo.
- Que toda respuesta JSON tenga contrato publicado y validado en la salida, empezando por las seis rutas de las que salen los números de la tesis, sin cambiar ni un número.
- Que el sobre SSE tenga modelos y un solo serializador, sin cambiar ni un byte en los caminos del servicio.
- Que el frontend hable con la API solo a través de una capa tipada con tipos generados, y que el CI falle si el contrato y los tipos se separan.
- Que la privacidad que hoy se prueba sobre funciones se pruebe también por HTTP, donde el contrato podría romperla: R2-1 en el Resumen y el motor en `/llm/health`.

**Non-Goals:**
- Cambiar el protocolo SSE, adoptar el SSE nativo de FastAPI o sacar el `fetch` del chat de `chatStore`.
- Cerrar `event_type`, `action` o cualquier vocabulario que la base no cierre.
- Tocar el cálculo de las métricas, las exportaciones o `metrics_service.py` (A-2b en ⑩, A-7 en ⑪).
- Validar respuestas en el cliente en tiempo de ejecución, o cambiar axios y su interceptor.
- Corregir textos de error (C-2) o el casado de centinelas (A-8), que son de ⑯.

## Decisions

### D1. El contrato se publica en el repositorio desde el primer commit; los tipos TypeScript, solo en A-5

`backend/scripts/exportar_openapi.py` escribe `frontend/src/api/generado/openapi.json`: sangría 2, `ensure_ascii=False`, el orden natural de las claves y un salto de línea final. `backend/tests/test_contrato_publicado.py::test_el_contrato_publicado_coincide_con_la_aplicacion` falla si difiere, y su mensaje dice cómo regenerarlo. Desde ese commit, cada cambio de la API lleva su diff del contrato, lo que hace revisables T-2 y A-1. No contradice la regla de la auditoría: lo que empeoraría el contrato es generar tipos antes de ARQ2-05, no exportar el documento.
- *Descartado*: publicarlo al final, en A-5. Se pierde el diff por commit justo en los pasos más delicados.
- *Descartado*: generarlo en el CI sin guardarlo. El job de frontend y la etapa de build del Dockerfile necesitarían Python y las dependencias del backend, y la revisión no vería el diff.
- *Descartado*: ordenar las claves (`sort_keys`). Da un diff estable, pero desordena los campos de cada modelo en los tipos generados. El orden natural ya es determinista (medido).

### D2. Solo se cierra lo que cierra la base o lo que produce solo el código

`backend/app/schemas/vocabularios.py` declara los alias. Es un módulo nuevo de dominio, así que va en español:

| Alias | Valores | Lo cierra | Lo usan |
|---|---|---|---|
| `Rol`, y `RolAsignable` | `student`, `admin`, `clinical_reviewer`; `RolAsignable`, sin `admin` | `chk_users_role` | `UserResponse`, `UserAdminListItem`, `UserAdminDetail` y `ChangeUserRoleRequest` |
| `RolDeActor` | los de `Rol` más `system` | `chk_audit_logs_actor_role` | `AuditLogItem` y el filtro que hoy está en `audit_logs_router.py:66` |
| `EstadoDeEvento`, y `TransicionDeEvento` | `active`, `reviewed`, `resolved`; `TransicionDeEvento`, sin `active` | `chk_safety_events_status` | `SafetyEventAdminItem`, `SafetyEventResponse`, los dos filtros y `SafetyEventStatusUpdate` |
| `EstadoDeReporte`, y `TransicionDeReporte` | `open`, `triaged`, `resolved`, `dismissed`; `TransicionDeReporte`, sin `open` | `chk_message_reports_status` | `ReportAdminItem`, `ReportResponse`, los dos filtros y `ReportStatusUpdate` |
| `MotivoDeReporte` | sus 5 valores | `chk_message_reports_reason` | `CreateReportRequest`, `ReportResponse`, `ReportAdminItem` y los dos filtros |
| `ScopeEnum`, el que ya existe | `solo_uso`, `uso_mejora_anon` | `chk_consents_scope` | las peticiones de hoy, más `ConsentResponse`, `ConsentStatusResponse` y `UserAdminDetail` |
| `EstadoDeVersion` | `draft`, `active`, `archived` | `chk_consent_versions_status` | `ConsentVersionResponse` y `ConsentVersionItem` |
| `RolDeMensaje` | `system`, `user`, `assistant` | `chk_messages_role` | `MessageResponse`. `TurnoFirmado` conserva su subconjunto |
| `ModoDeChat` | `chat`, `avatar` | `chk_preferences_chat_mode` | la petición y `PreferencesResponse` |
| `EstadoDeConsentimiento` | `ok`, `no_consent`, `revoked`, `new_version_required` | `consent_service` | `ConsentStatusResponse`, `UserAdminListItem`, `UserAdminDetail` y el filtro de `users_router.py:61` |
| `MotivoDeEnlaceInvalido` | `invalid`, `expired` | `auth_service` | `TokenValidationResponse` |
| `EstadoDeServicio` | `ok`, `fail`, `warn`, `na` | `config_service` | `ServiceCheck` |
| `ProveedorActivo` | `mabel_gemma4`, `gemini` | `resolve_active_provider` | `LLMInfoResponse` y `/llm/health` |
| `EstadoDelModelo` | `warm`, `cold`, `down` | `llm_health_router` | `/llm/health` |
| `FocoDelCheckin`, `CalidadDeSueno` | 8 y 4 valores | el esquema de la petición | `CheckinPayload`, que deja de repetir la lista (`chat.py:90`, `:93`) |

Una prueba compara cada alias con el texto de su CHECK en `__table_args__`. Otras comprueban que las transiciones son subconjuntos de su vocabulario, que OpenAPI publica un `enum` en cada respuesta cerrada y `string` en las abiertas. La precedente es la prueba de `proveedor-llm`, que lee `chk_users_role`.
- *Descartado*: cerrar también `event_type` y `action`. Una fila antigua con un valor retirado daría 500 en la cola de crisis o en la bitácora, que son las dos pantallas que siempre tienen que abrir. Contarlos en producción podría justificarlo más adelante, en otro cambio.
- *Descartado*: clases `Enum` nuevas. El proyecto usa `Literal`. `ScopeEnum` ya existe y se reutiliza tal cual: no se renombra por estilo.
- *Descartado*: dejar `str` y documentar ejemplos en la descripción. Es el estado que ARQ2-05 señala.

Antes de desplegar el hito 1, el orquestador compara con el usuario de solo lectura los CHECK de producción (`pg_constraint`, vía `pg_catalog`) con los de los modelos, y cuenta los valores distintos de cada columna cerrada. Solo lee.

### D3. En el esquema publicado, «requerido» significa «llega siempre»

- Una base `Respuesta` con `json_schema_serialization_defaults_required=True`, para toda respuesta que se serializa entera: las 44 de hoy y las nuevas. Solo cambia el esquema, no lo que se envía.
- Una base `RespuestaConClavesOpcionales`, sin esa opción, para las únicas respuestas con claves que pueden faltar. Son el Resumen (`safety_hidden_for_cohort`), `/llm/health` (`provider` y las claves de diagnóstico) y los eventos del SSE. Sus rutas declaran `response_model_exclude_unset=True`, y el router serializa los eventos con `exclude_unset`.
- Dos pruebas de `test_contrato_publicado.py` vigilan el emparejamiento. Con esto, el tipo generado dice la verdad de lo que llega: requerido, anulable u opcional.
- *Descartado*: no tener base. Los tipos generados marcarían opcionales (`?:`) decenas de campos que llegan siempre, y el panel seguiría llenándose de `??` defensivos.
- *Descartado*: `exclude_none`. Quitaría del Resumen con grupo las cinco cifras de seguridad nulas, que el spec `privacidad-d29` exige presentes.

### D4. T-2: el contrato va en la ruta y el servicio no se toca

- Los modelos viven en un módulo nuevo, `schemas/metricas.py`, porque `admin.py` ya pasa de 500 líneas y ⑪ vigila el tamaño de los archivos.
- Las rutas declaran `response_model=`, y el Resumen además `response_model_exclude_unset=True`.
- El servicio sigue devolviendo diccionarios. Así no cambian las pruebas que llaman a la ruta como función (`test_un_grupo_vacio_es_sin_grupo`) ni el código que ⑩ y ⑪ van a mover.
- Los modelos nuevos llevan `extra="forbid"`: una clave que el servicio añada sin contrato hace fallar las pruebas, en vez de desaparecer de la respuesta.
- Los tipos numéricos son exactamente los que produce el servicio: `int` para los recuentos, y `float` para medias, porcentajes y latencias medias.
- Los tramos fijos son `Literal`: `1-2`…`10+`, `0-25`…`75-100` y las cinco caritas de `mood_distribution_30d`, que pasa a un modelo con sus cinco campos.
- *Caracterización*: antes de tocar nada, `backend/scripts/capturar_metricas.py` siembra una base local propia (el patrón de `medir_pool_bajo_carga.py --preparar`) y guarda las respuestas de las seis rutas, más el Resumen con grupo, en `backend/tests/datos/respuestas_de_metricas.json`. La prueba sirve cada diccionario por la ruta real y exige el mismo JSON antes y después. La misma captura se repite contra la base local después del cambio.
- *Descartado*: que el servicio devuelva modelos. Tocaría 1 719 líneas que dos cambios posteriores refactorizan, y rompería pruebas que no hablan del contrato.
- *Descartado*: `extra="ignore"`. Es la deriva en el otro sentido: la clave nueva no llega y nadie se entera.

### D5. T-2b: toda ruta JSON declara su contrato, con un trinquete

- Cada una de las 14 rutas recibe su modelo. Las rutas de acción devuelven formas distintas (`message`, `ok` y `changed`, `status` y `user_id`, `id` y `cohort`), así que cada forma lleva el suyo.
- `/llm/health` usa `SaludDelModelo(RespuestaConClavesOpcionales)` con `response_model_exclude_unset=True`, y `_visible_para` queda igual.
- `test_toda_ruta_json_declara_su_contrato` recorre el documento publicado y exige que la respuesta JSON de cada operación sea una referencia a un esquema, una lista de referencias o una lista de escalares.
- Las exentas son exactamente ocho: 6 streams o archivos y 2 que responden 204. Van en una lista con su motivo, y añadir una exige editar la prueba.
- Antes de T-2b, la tarea 2.2 la monta como trinquete con las 22 rutas de hoy. Solo puede bajar.
- *Descartado*: un `MensajeResponse` genérico para todas. Ocultaría las formas reales.
- *Descartado*: dejarlas sin contrato. A-5 las tiparía a mano.

### D6. A-1: cuatro modelos y un discriminador por claves, sin clave nueva

`TokenEvent`, `RiskEvent`, `DoneEvent` y `ErrorEvent` van en `schemas/chat.py`. Sus nombres, en inglés como los demás DTO de ese archivo, son los de la auditoría. Heredan de `RespuestaConClavesOpcionales`, y sus campos siguen el orden de las claves de hoy.
- `ChatEvent` es la unión con un `Discriminator` que decide por las claves: `done` es un cierre, `error` un error, `token` un token y `risk_detected` sin `done` un aviso de riesgo.
- `message_id` es requerido y anulable. Las claves que solo a veces aparecen tienen valor por defecto y no se envían si nadie les dio valor: el servicio construye el cierre con un constructor que solo pasa las que aplican.
- *Descartado*: una clave `tipo`. Es un cambio de protocolo. Un cliente nuevo que dependiera de ella se rompería contra un servidor revertido, y la PWA guarda clientes viejos en caché.
- *Descartado*: el campo `event:` de SSE. El cliente solo lee las líneas `data:`, y cambiarían su lector y las dos e2e que fabrican el sobre.
- *Descartado*: la unión «inteligente» de Pydantic sin discriminador. El cierre y el aviso de riesgo comparten `risk_detected`, y la elección sería implícita.

### D7. A-1: un solo serializador, en el router, con los mismos bytes

- `serializar_evento(evento) -> str`, en `session_router.py`, hace `json.dumps(evento.model_dump(mode="json", exclude_unset=True))`: los mismos separadores, el mismo escape y el mismo orden que hoy.
- El servicio emite modelos. `_evento_error` pasa a construir un `ErrorEvent`, con los mismos textos, y el error de un `ValueError` a mitad del stream sale por la misma función. Solo cambia el escape de ese camino, que pasa a ser `ensure_ascii` como los demás: el mismo JSON.
- `_json_str` y las f-strings desaparecen del servicio.
- `tests/support.py` gana `eventos_del_chat(generador)`, que convierte cada evento con ese serializador y `json.loads`. Los siete ayudantes de las pruebas y los dos scripts lo usan, sin tocar ninguna aserción.
- *Descartado*: `model_dump_json()`. Sale compacto y en UTF-8, equivalente para `JSON.parse` pero con otros bytes, y no gana nada.
- *Descartado*: que el servicio siga serializando. Es justo lo que A-1 señala: el servicio decide el formato de cable.

### D8. A-1: se conserva el bucle SSE del router; el nativo de FastAPI queda para otro cambio

El router conserva su latido de 15 s y su tarea pendiente, y la validación y el límite de R-4 corren antes de construir la respuesta (`session_router.py:216-258`). Para OpenAPI, la ruta declara `response_class=RespuestaSSE`, una subclase de `StreamingResponse` con `media_type="text/event-stream"`, y `responses={200: {"model": ChatEvent, …}}`. Así la unión entra en `components`. `test_el_contrato_describe_el_stream_del_chat` comprueba el resultado; el mecanismo exacto se confirma con Context7 al implementar.
- *Descartado ahora*: `EventSourceResponse`. Da validación por elemento, latido propio y cabeceras anti-búfer, pero el cuerpo de la ruta correría después del 200:
  - los 404, 403, 409 y 429 tendrían que pasar a una dependencia, y romperla devolvería el incidente de «un 200 y un stream que se cierra sin una sola línea `data:`» que arregló `validate_send`;
  - cambiarían el latido y la maquinaria de cancelación en la ruta más usada;
  - un evento que no validara cortaría la respuesta a medias.

  Si se hace, que sea un cambio propio, medido con `medir_pool_bajo_carga.py` y con `test_send_message_status.py`.

### D9. A-5: tipos generados, sin código de ejecución, sobre el `apiClient` de siempre

- `openapi-typescript` entra como dependencia de desarrollo. Los scripts son `api:tipos` (genera `src/api/generado/esquema.ts`, que solo contiene tipos) y `api:comprobar` (lo mismo con `--check`).
- `src/api/generado/` queda fuera de ESLint (`globalIgnores`) y de Prettier (un `.prettierignore` nuevo).
- El job `frontend` ejecuta `npm run api:comprobar` tras `npm ci`.
- *Descartado*: `openapi-fetch`. Sustituiría axios y el interceptor que ⑥ acaba de unificar (`atenderErrorDeSesion`).
- *Descartado*: `@hey-api/openapi-ts`, orval u openapi-generator. Generan clientes enteros, con código de ejecución y convenciones propias, y diffs grandes en cada regeneración.
- *Descartado*: zod en el cliente. Añade peso y valida por segunda vez lo que el servidor ya valida al salir.

### D10. A-5: la capa por dominio y los alias con nombre

- `src/api/tipos.ts` reexporta los tipos con nombre, por ejemplo `export type FichaDeUsuario = components['schemas']['UserAdminDetail']`, junto con los alias de vocabulario. Las páginas nunca tocan rutas de `components[...]` ni los sufijos que pueda añadir el generador.
- Los módulos por dominio son `sesiones.ts`, `cuenta.ts`, `consentimiento.ts`, `preferencias.ts`, `reportes.ts`, `controlDeDatos.ts`, `sos.ts` y `salud.ts`, y en `admin/`: `usuarios.ts`, `reportes.ts`, `eventos.ts`, `metricas.ts`, `configuracion.ts`, `bitacora.ts` e `importaciones.ts`.
- Cada función usa `apiClient` y devuelve datos tipados. Las rutas, los parámetros y las cabeceras son exactamente los de hoy.
- `useListadoAdmin` conserva su firma (`ruta`, `construirParametros`), así que el requisito de `admin-ui` y su prueba no cambian. Cada página le pasa el tipo generado de su listado.
- Los mapas de etiquetas de vocabularios cerrados pasan a `Record<Alias, string>`, y las uniones locales se vuelven alias de las generadas: `authStore.ts:21`, `SafetyEvents.tsx:23`, `Reports.tsx:21` y `constants/estadosDeEventos.ts:14`. Un valor nuevo sin etiqueta rompe `tsc`.
- La ficha usa un solo tipo, y `types/admin.ts` se retira.
- Al final, una regla `no-restricted-imports` prohíbe importar `apiClient` fuera de `src/api/`. `atenderErrorDeSesion` sigue disponible para `chatStore`.
- *Descartado*: un `api/index.ts` único. Tendría unas mil líneas, contra el techo que vigila ⑪.
- *Descartado*: tipar las llamadas en las páginas sin crear la capa. Las rutas seguirían dispersas, y eso es justo A-5.

### D11. A-5: el cliente del chat interpreta el sobre con los tipos generados, sin moverse

- `src/api/eventosDelChat.ts` exporta `leerEvento(dato: unknown): ChatEvent | null`, con guardas por clave en el mismo orden que el discriminador del servidor.
- Es tolerante en ejecución: acepta cierres parciales como el de `voz-y-silencio.spec.ts:186` e ignora lo que no reconoce, como hoy.
- `chatStore` conserva el `fetch`, la lectura con `pendiente` y el trato de errores de sesión. Solo cambia el despacho, que pasa a ser sobre la unión tipada. Los specs `cliente-del-chat` e `historial-opcional` siguen siendo literalmente ciertos.
- `frontend/src/api/__pruebas__/eventos-del-chat.test.ts` lee el casete del backend, `backend/tests/datos/sobre_del_chat.json`, como `roles.test.ts` ya lee `users_service.py`. Es la prueba de contrato en los dos lados que pide el plan.
- *Descartado ahora*: llevar el `fetch` a un generador en `api/chat.ts`. Es más limpio, pero modifica dos specs y mueve sus pruebas; puede ir en su propio cambio.
- *Descartado*: validar en ejecución. Rechazaría los eventos parciales de las e2e.

### D12. Tres hitos, en commits separados

1. Hito 1, contratos del backend: grupos 1-5.
2. Hito 2, el sobre SSE, solo en el backend: grupo 6. El cliente no cambia, y si algo falla, falla en el servidor.
3. Hito 3, la capa `api/`: grupos 7-10.

El PO decide si se despliegan por separado **(PO)**. Recomiendo que sí, cada uno con su comprobación en producción y su marcha atrás independiente.

## Risks / Trade-offs

- **[Una respuesta real no cabe en el contrato y da 500 en Métricas, en la cola de crisis o en la bitácora]** → Mitigación:
  - `Literal` solo donde la base o el código cierran el vocabulario (D2), y `extra="forbid"` solo en los modelos nuevos de métricas;
  - la caracterización con datos sembrados en Postgres local;
  - la comparación de los CHECK de producción con solo lectura antes del hito 1;
  - si aparece un `ResponseValidationError` tras el despliegue, se revierte el hito.
- **[T-2 cambia un número de la tesis]** → El servicio no se toca y los modelos no redondean. El JSON tiene que ser igual antes y después, en las pruebas y contra Postgres local. Los tipos numéricos son los que produce el servicio, el `NaN` ya sale como `null` (medido) y los CSV no se tocan.
- **[Aparece una clave que hoy no llega (`"safety_hidden_for_cohort": false`, `"provider": null`)]** → `response_model_exclude_unset`, más pruebas por HTTP (M9-M11) que hoy no existen.
- **[El sobre cambia de bytes o de reglas de presencia]** → El serializador reproduce los bytes (D7). Hay casetes por camino (JSON) y en casos fijos (bytes), y la prueba del frontend lee el mismo casete.
- **[El chat vuelve a retener la conexión mientras el modelo genera (③)]** → El bucle no cambia (D8). `test_conexion_libre_durante_el_modelo.py` sigue en verde, y se repite la medición de `medir_pool_bajo_carga.py`.
- **[Cambia el latido o la cancelación]** → No se toca el bucle. `test_send_message_status.py` y las e2e de chat y voz, en verde.
- **[La migración de las 86 llamadas rompe una pantalla]** → Se migra por dominio, con las mismas rutas y parámetros. `tsc`, vitest y las e2e del área (51 del panel, con axe) en cada paso.
- **[El documento OpenAPI deja de ser determinista tras una actualización de bibliotecas]** → La prueba falla con el comando para regenerar. Las versiones están fijadas (①b).
- **[Los tipos generados entran en el bundle]** → Solo `import type`, y `esquema.ts` no tiene código. El tamaño del build se mide antes y después, y `comprobar-carga-inicial.mjs` sigue pasando.
- **[Los archivos generados meten avisos de ESLint o de Prettier]** → Quedan fuera de los dos (D9), y el techo de 20 avisos no se mueve.
- **[Choca con ⑧ grupo 7 o con ⑩-⑯ en los mismos archivos]** → El orden propuesto y el grupo 1, que vuelve a verificar cada línea antes de tocar nada.
- **[scipy diverge en el caso de varianza cero]** → La caracterización no fija `shapiro_p` en ese caso: da 1,0 con scipy 1.17.1 y `null` con 1.18.1.
- **[El contrato publicado expone algo sensible]** → El documento describe formas, no datos, y la aplicación ya lo sirve en `/openapi.json` (`main.py:109`).

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite afectada entera: `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, `npx vitest run`, `npx tsc --noEmit`, `npx eslint . --max-warnings=20` o `npm run api:comprobar`. Se comprueba que cae la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Añadir un valor a un alias sin tocar su CHECK, o al revés | `test_vocabularios.py::test_cada_vocabulario_coincide_con_su_check[<alias>]` |
| M2 | Volver a declarar `role: str` en `UserAdminListItem` | `test_vocabularios.py::test_las_respuestas_publican_el_vocabulario_cerrado` |
| M3 | Cerrar `event_type` con un `Literal` | `test_vocabularios.py::test_los_vocabularios_abiertos_siguen_como_texto` |
| M4 | Cambiar un modelo sin volver a exportar | `test_contrato_publicado.py::test_el_contrato_publicado_coincide_con_la_aplicacion` |
| M5a | Quitar la opción de la base `Respuesta` | `test_contrato_publicado.py::test_lo_que_llega_siempre_es_requerido` |
| M5b | Quitar `response_model_exclude_unset` de una ruta cuyo modelo tiene claves opcionales | `test_contrato_publicado.py::test_las_claves_que_pueden_faltar_se_declaran_opcionales` |
| M6 | Quitar el `response_model` de una ruta de métricas | `test_contrato_de_metricas.py::test_cada_ruta_de_metricas_publica_su_modelo[<ruta>]` y `test_toda_ruta_json_declara_su_contrato` |
| M7 | Declarar `int` un campo con decimales, o redondear en el modelo | `test_contrato_de_metricas.py::test_la_respuesta_no_cambia_con_el_contrato` |
| M8 | `extra="ignore"` en un modelo de métricas | `test_contrato_de_metricas.py::test_una_clave_nueva_del_servicio_hace_fallar_la_respuesta` |
| M9 | Quitar `response_model_exclude_unset` del Resumen | `test_contrato_de_metricas.py::test_el_resumen_sin_grupo_no_trae_por_http_la_marca` |
| M10 | `response_model_exclude_none` en el Resumen | `test_contrato_de_metricas.py::test_el_resumen_con_grupo_trae_por_http_las_cifras_de_seguridad_nulas` |
| M11 | Quitar `response_model_exclude_unset` de `/llm/health` | `test_llm_provider_hidden.py::test_por_http_quien_no_es_administrador_no_recibe_la_clave_provider` |
| M12 | Quitar el modelo de una ruta de T-2b | `test_contrato_publicado.py::test_toda_ruta_json_declara_su_contrato` |
| M13 | Que un camino del servicio vuelva a emitir texto | `test_sobre_del_chat.py::test_el_servicio_emite_eventos_y_no_texto` |
| M14 | Que el router vuelva a serializar por su cuenta el error de un `ValueError` | `test_sobre_del_chat.py::test_todo_evento_pasa_por_el_mismo_serializador` y `::test_un_error_a_mitad_del_stream_sale_por_el_mismo_serializador` |
| M15 | Serializar con `model_dump_json()` | `test_sobre_del_chat.py::test_los_bytes_del_sobre_no_cambian` |
| M16 | Construir el cierre con `aviso=None` explícito | `test_sobre_del_chat.py::test_cada_camino_emite_el_sobre_de_siempre[<camino>]` |
| M17 | Firmar el turno con historial, o quitar la firma sin él | `test_sobre_del_chat.py::test_las_firmas_solo_viajan_sin_historial`; en el segundo caso, también `test_memoria_sin_historial.py` |
| M18 | Que `leerEvento` mire `risk_detected` antes que `done` | `eventos-del-chat.test.ts`, caso «un cierre con riesgo es un cierre, no un aviso de riesgo» |
| M19 | Importar `apiClient` en una página | `npx eslint . --max-warnings=20` (`no-restricted-imports`) |
| M20 | Retirar del backend un campo que usa el panel (por ejemplo `total_messages`), exportar y regenerar | `npx tsc --noEmit`, en su consumidor |
| M21 | En una copia, añadir un rol al alias y al CHECK, exportar y regenerar | `npx tsc --noEmit`, en `ROLE_LABEL` |
| M22 | Regenerar `openapi.json` sin regenerar `esquema.ts` | `npm run api:comprobar`, también en la reproducción del job `frontend` en una copia limpia |
| M23 | Volver a declarar a mano una interfaz retirada (`RawUserDetail`) | `capa-de-api.test.ts`, caso «no quedan tipos de respuesta escritos a mano» |
| M24 | Volver a indexar `ROLE_LABEL` con `Record<string, string>` | `capa-de-api.test.ts`, caso «los mapas de vocabularios cerrados usan el alias generado» |
| M25 | Quitar del job `frontend` el paso `npm run api:comprobar` | `test_contrato_publicado.py::test_el_ci_comprueba_el_contrato_y_los_tipos` |

Los caminos del casete del sobre (`backend/tests/datos/sobre_del_chat.json`) se graban con el código de hoy, antes de tocar nada:

| Camino | Qué debe verse |
|---|---|
| Respuesta normal, con y sin historial | Sin historial, el cierre trae `message_id: null` y las dos firmas |
| Primer intercambio con título | `topic_hint` en el cierre |
| Riesgo en el prefiltro y en el posfiltro | El aviso de riesgo al principio, o `risk_detected` en el cierre |
| Fallo del proveedor sin texto, con y sin historial | Solo el error; sin historial, con `firma_usuario` |
| Fallo del proveedor tras el texto | `aviso` en el cierre |
| Degeneración y tope, sin texto y con texto | Un error, o un cierre con `aviso` |
| Corte por identidad | La frase fija en los tokens |
| `ValueError` a mitad del stream | El error del router |

Los valores dinámicos (`message_id`, `latency_ms` y las firmas) se comparan por forma. Los bytes se comparan en casos fijos de cada tipo de evento.

**Mediciones:**
- **Métricas.** `capturar_metricas.py` contra la base local sembrada, antes y después: el mismo JSON en las seis rutas y en el Resumen con grupo.
- **Conexión (③).** `medir_pool_bajo_carga.py` después del hito 2, en los mismos tres escenarios de ③. El resultado tiene que seguir siendo 20 de 20, sin ningún `QueuePool limit` y sin conexiones `idle in transaction` durante la generación.
- **Bundle.** El tamaño del build, antes y después del hito 3: los tipos no pesan.
- **Contrato.** El sha256 de `openapi.json`, igual en Python 3.11 y 3.14.

**En producción**, tras cada despliegue que pida el PO. Nada de esto escribe en la base:
- el sha256 de `https://soymabel.com/openapi.json`, si se sirve, coincide con el del repositorio;
- el PO abre el Resumen con y sin grupo y las seis pestañas de Métricas, y envía un mensaje con historial y otro sin él;
- los registros de Railway no muestran ningún `ResponseValidationError`;
- tras el hito 3, el PO recorre el panel y el chat.

## Migration Plan

- Sin migraciones de datos ni escrituras en producción. No hay SQL que ejecutar: la única consulta a producción es la de solo lectura de D2.
- Tres hitos en commits separados (D12). Cada uno se despliega cuando el PO pide el merge, y se comprueba en producción como dice el plan de validación.
- La nueva dependencia de desarrollo solo vive en la etapa de build del frontend.
- **Marcha atrás:** revertir el commit del hito.
  - El sobre conserva sus bytes, así que un cliente de la PWA en caché funciona con el servidor de antes y con el de después.
  - Revertir el hito 3 no afecta al backend, y revertir los hitos 1 o 2 no rompe un cliente del hito 3: los tipos son de compilación y en ejecución el cliente es tolerante (D11).

## Open Questions

- **(PO, bloquea el cierre)** ¿Se despliega por hitos o de una vez? Recomiendo por hitos (D12).
- **(PO, no bloquea la ventana C)** ¿Se adelantan a la ventana B las tres piezas que son solo pruebas (tareas 2.1, 2.2 y 6.1)? Recomiendo que sí: no cambian el comportamiento, y durante la congelación harían fallar cualquier cambio de API o del sobre que se colara sin querer.

## Observaciones fuera de alcance

- `/llm/health` entrega al estudiante `reason`, `http_status` y `detail`. Este último es el texto de la excepción, hasta 200 caracteres (`llm_health_router.py:137-146`). No se comprobó si puede contener el host del proveedor. El contrato de T-2b conserva lo que se envía hoy; conviene un arreglo aparte que deje el diagnóstico solo para el administrador, y lo decide el PO.
- `/docs` y `/openapi.json` se sirven en producción según el código. Si conviene cerrarlos es cosa de ⑭, no de este cambio.
