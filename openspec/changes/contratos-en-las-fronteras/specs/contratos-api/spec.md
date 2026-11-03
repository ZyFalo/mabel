## ADDED Requirements

### Requirement: Cada vocabulario cerrado se declara una sola vez y vale igual en peticiones y respuestas
Todo vocabulario que cierra un CHECK de la base, o que solo produce el código dentro de la misma petición, SHALL declararse una sola vez: en `backend/app/schemas/vocabularios.py`, o en el `Enum` que ya existe (`ScopeEnum`). SHALL usarse en las peticiones, en las respuestas y en los parámetros de los routers que lo nombran. Un alias ligado a un CHECK SHALL tener exactamente sus valores, y cada transición (`RolAsignable`, `TransicionDeEvento`, `TransicionDeReporte`) SHALL ser un subconjunto de su vocabulario.

Los vocabularios que la base no cierra NO SHALL cerrarse, y SHALL publicarse como texto: `safety_events.event_type`, `audit_logs.action`, los estados y roles leídos de texto libre o de JSONB, y las categorías del check-in que salen del JSONB. Una fila antigua con un valor fuera del alias daría 500 en la cola de crisis o en la bitácora.

#### Scenario: Cada alias coincide con su CHECK
- **GIVEN** los CHECK declarados en `__table_args__` de los modelos
- **WHEN** se compara cada uno con su alias
- **THEN** el alias tiene exactamente los valores del CHECK, ni uno más ni uno menos
- **Verificado por**: `backend/tests/test_vocabularios.py::test_cada_vocabulario_coincide_con_su_check` (parametrizada por alias)

#### Scenario: Las transiciones son subconjuntos de su vocabulario
- **WHEN** se comparan `RolAsignable`, `TransicionDeEvento` y `TransicionDeReporte` con `Rol`, `EstadoDeEvento` y `EstadoDeReporte`
- **THEN** cada una es un subconjunto estricto de su vocabulario
- **Verificado por**: `backend/tests/test_vocabularios.py::test_las_transiciones_son_subconjunto_de_su_vocabulario`

#### Scenario: Las respuestas publican el vocabulario cerrado
- **WHEN** se lee el contrato publicado
- **THEN** cada campo de respuesta con vocabulario cerrado es un `enum` con los valores de su alias: por ejemplo, `role` en `UserResponse`, `UserAdminListItem` y `UserAdminDetail`, `status` y `reason` en los reportes, `status` en los eventos, `consent_status` y `scope`
- **Verificado por**: `backend/tests/test_vocabularios.py::test_las_respuestas_publican_el_vocabulario_cerrado`

#### Scenario: Los vocabularios abiertos siguen como texto
- **WHEN** se lee el contrato publicado
- **THEN** `event_type`, `action` y los estados y roles de las notas son `string`, sin `enum`
- **Verificado por**: `backend/tests/test_vocabularios.py::test_los_vocabularios_abiertos_siguen_como_texto`

#### Scenario: Guarda invertida
- **WHEN** se añade un valor a un alias sin tocar su CHECK, un campo de respuesta vuelve a ser `str`, o se cierra `event_type` con un `Literal`
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M1, M2 y M3 del diseño

### Requirement: El contrato publicado es el que sirve la aplicación
`frontend/src/api/generado/openapi.json` SHALL ser idéntico al documento que genera `app.openapi()`, serializado con sangría 2, `ensure_ascii=False`, el orden natural de las claves y un salto de línea final, en Python 3.11 y en 3.14 con las versiones fijadas. Todo cambio de la API SHALL llevar su diff del contrato en el mismo commit.

#### Scenario: Un cambio de la API sin exportar
- **GIVEN** un modelo de respuesta cambiado
- **WHEN** corre pytest sin volver a exportar el contrato
- **THEN** la prueba falla y su mensaje dice cómo regenerar el contrato y los tipos
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_el_contrato_publicado_coincide_con_la_aplicacion`

#### Scenario: Las dos versiones de Python del CI
- **WHEN** el job `backend` del CI corre con Python 3.11 y con 3.14
- **THEN** la prueba pasa en las dos, porque el documento es el mismo byte a byte (medido el 2026-09-27: el mismo sha256 con 3.11.15 y 3.14.0)
- **Verificado por**: el job `backend` del CI en sus dos versiones, que confirma el PO

#### Scenario: Guarda invertida
- **WHEN** se cambia un modelo y no se exporta
- **THEN** falla la prueba del contrato
- **Verificado por**: mutación M4 del diseño

### Requirement: En el contrato publicado, «requerido» significa «llega siempre»
Toda respuesta que se serializa entera SHALL heredar de `Respuesta`, cuyos campos con valor por defecto se publican como requeridos. Las respuestas con claves que pueden faltar SHALL heredar de `RespuestaConClavesOpcionales`. Son el Resumen del panel, `/llm/health` y los eventos del sobre SSE. Sus rutas SHALL declarar `response_model_exclude_unset=True`, y los eventos SHALL serializarse con `exclude_unset`. Así, el tipo generado distingue lo requerido, lo anulable y lo opcional tal como llega.

#### Scenario: Lo que llega siempre se publica como requerido
- **WHEN** se lee el esquema publicado de `UserAdminDetail`
- **THEN** sus 24 campos son requeridos (hoy lo son 6), y los anulables lo siguen siendo
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_lo_que_llega_siempre_es_requerido`

#### Scenario: Lo que puede faltar se declara opcional
- **WHEN** se recorren las rutas
- **THEN** toda ruta cuyo modelo hereda de `RespuestaConClavesOpcionales` declara `response_model_exclude_unset=True`, y ninguna otra lo declara
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_las_claves_que_pueden_faltar_se_declaran_opcionales`

#### Scenario: Guarda invertida
- **WHEN** se quita la opción de la base `Respuesta`, o se quita `response_model_exclude_unset` de una ruta con claves opcionales
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M5a y M5b del diseño

### Requirement: Las rutas de métricas declaran su contrato sin cambiar su respuesta
`GET /api/v1/admin/dashboard` y `GET /api/v1/admin/metrics/usage`, `…/wellbeing`, `…/technical` y `…/safety` (sin `…/study`, que se retiró el 2026-10-18, decisión 63) SHALL declarar `response_model`, con modelos de `backend/app/schemas/metricas.py` que prohíben las claves no declaradas (`extra="forbid"`). Para los mismos datos, SHALL responder el mismo JSON que antes del cambio: las mismas claves, presentes en los mismos casos y con los mismos valores. El servicio (`metrics_service.py`) NO SHALL cambiar ni devolver modelos. Un `NaN` SHALL seguir saliendo como `null`.

#### Scenario: Cada ruta publica su modelo
- **WHEN** se lee el contrato publicado
- **THEN** la respuesta 200 de cada una de las cinco rutas es una referencia a su modelo, no un objeto con `additionalProperties`
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_cada_ruta_de_metricas_publica_su_modelo` (parametrizada por ruta)

#### Scenario: El mismo JSON que antes
- **GIVEN** diccionarios con las formas exactas que arma el servicio, y lo que servía con ellos una ruta anotada `-> dict[str, Any]`, como las cinco antes del cambio
- **WHEN** el servicio entrega esos mismos diccionarios a la ruta con contrato y se pide por HTTP
- **THEN** la respuesta es la misma, byte a byte
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_la_respuesta_no_cambia_con_el_contrato` (parametrizada por ruta, más el Resumen con grupo)

#### Scenario: Contra PostgreSQL local, antes y después
- **GIVEN** una base PostgreSQL con conversaciones, mensajes, eventos, valoraciones y un reporte sembrados
- **WHEN** se piden las cinco rutas, el Resumen con grupo y Uso con grupo por HTTP
- **THEN** cada respuesta es byte a byte lo que servía la anotación `dict[str, Any]` con el diccionario que devolvió el servicio de verdad
- **Verificado por**: `backend/tests/postgres/test_contrato_de_metricas_en_postgres.py::test_con_filas_de_verdad_cada_ruta_responde_lo_mismo_que_antes`

#### Scenario: Una clave nueva no desaparece en silencio
- **GIVEN** un servicio que añade una clave que el modelo no declara
- **WHEN** se pide la ruta
- **THEN** la respuesta falla con un error de validación, en vez de perder la clave sin que nadie lo vea
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_una_clave_nueva_del_servicio_hace_fallar_la_respuesta`

#### Scenario: Un NaN sigue saliendo como null
- **GIVEN** una media igual a `NaN` en la pestaña Uso
- **WHEN** se pide por HTTP
- **THEN** la respuesta es 200 y el valor llega como `null`, como hoy
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_un_nan_sigue_saliendo_como_null`

#### Scenario: Guarda invertida
- **WHEN** se quita el `response_model` de una ruta, un campo con decimales se declara `int` o se redondea en el modelo, o un modelo pasa a `extra="ignore"`
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M6, M7 y M8 del diseño

### Requirement: El contrato del Resumen conserva por HTTP lo que exige R2-1
Por HTTP, `GET /api/v1/admin/dashboard?cohort=<grupo>` SHALL traer presentes y nulas las cinco cifras de seguridad: `safety_events_24h`, `safety_events_active`, `safety_events_by_type_30d`, `guardrails_activations_14d` y `last_5_safety_events`. SHALL traer además `safety_hidden_for_cohort: true`. Sin `cohort`, SHALL traer las cinco cifras con su valor, y NO SHALL traer `safety_hidden_for_cohort`, ni siquiera como `false`. Este requisito comprueba en la respuesta HTTP lo que el spec `privacidad-d29` exige al servicio y a la función de la ruta (decisión del PO del 2026-09-25).

#### Scenario: El Resumen con grupo
- **GIVEN** un administrador autenticado
- **WHEN** pide `/api/v1/admin/dashboard?cohort=grupo-a` por HTTP
- **THEN** las cinco cifras de seguridad llegan como `null`, y `safety_hidden_for_cohort` es `true`
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_el_resumen_con_grupo_trae_por_http_las_cifras_de_seguridad_nulas`

#### Scenario: El Resumen sin grupo
- **WHEN** lo pide sin grupo por HTTP
- **THEN** las cinco cifras llegan con su valor, y la clave `safety_hidden_for_cohort` no aparece en el JSON
- **Verificado por**: `backend/tests/test_contrato_de_metricas.py::test_el_resumen_sin_grupo_no_trae_por_http_la_marca`

#### Scenario: Las pruebas de R2-1 siguen como están
- **WHEN** corre `backend/tests/test_seguridad_sin_filtro_de_grupo.py`
- **THEN** pasa sin cambiar ninguna aserción
- **Verificado por**: esa suite

#### Scenario: Guarda invertida
- **WHEN** se quita `response_model_exclude_unset` del Resumen, o se cambia por `response_model_exclude_none`
- **THEN** falla la prueba sin grupo, o la prueba con grupo
- **Verificado por**: mutaciones M9 y M10 del diseño

### Requirement: Toda ruta JSON declara su contrato
Toda ruta que responde JSON con cuerpo SHALL declarar un modelo cuyo esquema publicado sea una referencia a un modelo, una lista de referencias o una lista de escalares. Solo SHALL quedar exentas las seis rutas de stream o archivo y las dos que responden 204, cada una con su motivo en la lista de la prueba. Las seis son `POST /sessions/{id}/messages`, los cuatro CSV y la exportación ARCO; las dos 204, `DELETE /sessions/{id}` y `DELETE /admin/consent-versions/{id}`.

#### Scenario: El inventario completo
- **WHEN** la prueba recorre el contrato publicado
- **THEN** toda operación con respuesta JSON cumple la regla, y las exentas son exactamente las ocho de la lista
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_toda_ruta_json_declara_su_contrato`

#### Scenario: Una ruta nueva sin contrato
- **GIVEN** una ruta nueva que devuelve un diccionario sin modelo
- **WHEN** corre la prueba
- **THEN** falla nombrando la ruta
- **Verificado por**: mutación M12 del diseño

#### Scenario: Guarda invertida
- **WHEN** se quita el modelo de una ruta de métricas o de cualquier ruta de T-2b
- **THEN** la prueba del inventario falla
- **Verificado por**: mutaciones M6 y M12 del diseño

### Requirement: El contrato de /llm/health no le da el motor a quien no es administrador
`GET /api/v1/llm/health` SHALL declarar su modelo de respuesta. Su respuesta HTTP a quien no pasa `is_admin` NO SHALL contener la clave `provider`, ni con valor ni como `null`, tanto si sirve la caché como si hace el ping. El administrador SHALL seguir recibiéndola. Las demás claves SHALL ser las que se envían hoy. Aplica D-29 y la decisión del PO del 2026-09-26 sobre A-9: la ocultación decide con `is_admin`, la misma definición que `require_admin`.

#### Scenario: Quien no es administrador
- **GIVEN** un estudiante o un revisor clínico autenticado
- **WHEN** pide `/api/v1/llm/health` por HTTP, con la caché fresca y con la caché vencida
- **THEN** la respuesta no contiene la clave `provider`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_por_http_quien_no_es_administrador_no_recibe_la_clave_provider` (parametrizada por rol y por estado de la caché)

#### Scenario: El administrador
- **WHEN** un administrador pide la misma ruta
- **THEN** la respuesta trae `provider`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_por_http_el_administrador_recibe_el_motor`

#### Scenario: Guarda invertida
- **WHEN** se quita `response_model_exclude_unset` de la ruta, y el estudiante empieza a recibir `"provider": null`; o `_visible_para` deja de filtrar
- **THEN** falla la prueba de quien no es administrador y, en el segundo caso, también las pruebas existentes de `_visible_para`
- **Verificado por**: mutación M11 del diseño

### Requirement: El sobre SSE del chat tiene contrato y un solo serializador
`ChatService.send_message` SHALL emitir objetos `TokenEvent`, `RiskEvent`, `DoneEvent` o `ErrorEvent` (la unión `ChatEvent`), nunca texto. `serializar_evento`, en `session_router.py`, SHALL ser la única función que convierte un evento en su línea `data:`, también el error que emite el router ante un `ValueError` a mitad del stream. El contrato publicado SHALL describir la respuesta 200 de `POST /api/v1/sessions/{session_id}/messages` como `text/event-stream`, con la unión.

#### Scenario: El servicio emite objetos
- **WHEN** se recorre cada camino del casete del sobre
- **THEN** cada elemento que emite el servicio es una instancia de uno de los cuatro modelos
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_el_servicio_emite_eventos_y_no_texto`

#### Scenario: Cada evento valida contra su modelo
- **WHEN** cada evento del casete se valida contra `ChatEvent`
- **THEN** el discriminador elige el modelo de su tipo, y un cierre con `risk_detected` es un cierre
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_cada_evento_valida_contra_su_modelo`

#### Scenario: Un solo serializador
- **GIVEN** el serializador sustituido por uno que marca lo que serializa
- **WHEN** se recorre el stream por HTTP, también con un `ValueError` a mitad
- **THEN** toda línea `data:` lleva la marca
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_todo_evento_pasa_por_el_mismo_serializador` y `::test_un_error_a_mitad_del_stream_sale_por_el_mismo_serializador`

#### Scenario: El contrato describe el stream
- **WHEN** se lee el contrato publicado
- **THEN** la respuesta 200 de la ruta es `text/event-stream`, y su esquema es la unión de los cuatro eventos
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_el_contrato_describe_el_stream_del_chat`

#### Scenario: Guarda invertida
- **WHEN** un camino del servicio vuelve a emitir texto, o el router vuelve a serializar por su cuenta el error de un `ValueError`
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M13 y M14 del diseño

### Requirement: El sobre SSE no cambia para el cliente
En cada camino del chat, los eventos SHALL conservar las mismas claves, presentes en los mismos casos y con los mismos valores que antes del cambio. En los caminos del servicio SHALL conservar además los mismos bytes. `message_id` y `latency_ms` van siempre en el cierre, y las demás claves solo cuando aplican. `firma_usuario` y `firma_respuesta` SHALL viajar solo sin historial, con las reglas de hoy: el flujo sin historial lo aprobó el PO el 2026-09-26. Mientras el modelo no emite nada, el latido SHALL seguir siendo `: keepalive` cada 15 s, sin cancelar la espera del trozo en curso.

#### Scenario: Cada camino emite el sobre de siempre
- **GIVEN** el casete `backend/tests/datos/sobre_del_chat.json`, grabado con el código anterior al cambio
- **WHEN** se recorre cada camino de la tabla del diseño
- **THEN** los eventos son iguales. `message_id`, `latency_ms` y las firmas se comparan por su forma
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_cada_camino_emite_el_sobre_de_siempre` (parametrizada por camino)

#### Scenario: Los mismos bytes
- **WHEN** se serializan los casos fijos de cada tipo de evento
- **THEN** los bytes son los de antes del cambio
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_los_bytes_del_sobre_no_cambian`

#### Scenario: Las firmas solo viajan sin historial
- **GIVEN** un turno con historial y otro sin él, con respuesta y sin ella
- **WHEN** termina cada turno
- **THEN** sin historial, el cierre trae `firma_usuario` y `firma_respuesta` (esta, si hubo respuesta), y el error trae `firma_usuario`; con historial, ningún evento trae firmas
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_las_firmas_solo_viajan_sin_historial` y `backend/tests/test_memoria_sin_historial.py` (existente)

#### Scenario: El latido de siempre
- **GIVEN** un modelo que tarda más que el intervalo del latido, reducido en la prueba
- **WHEN** se recorre el stream por HTTP
- **THEN** llega `: keepalive` antes del primer evento, y la respuesta termina completa
- **Verificado por**: `backend/tests/test_sobre_del_chat.py::test_el_latido_sigue_siendo_el_de_siempre`

#### Scenario: Los consumidores de hoy siguen igual
- **WHEN** corren las nueve pruebas que consumen el generador del servicio, a través de `tests/support.py::eventos_del_chat`
- **THEN** pasan sin cambiar ninguna aserción
- **Verificado por**: la suite completa de pytest

#### Scenario: Guarda invertida
- **WHEN** se serializa con `model_dump_json()`, el cierre se construye con `aviso=None` explícito, o se firma un turno con historial o se quita la firma sin él
- **THEN** falla la prueba de los bytes, la del camino afectado o la de las firmas
- **Verificado por**: mutaciones M15, M16 y M17 del diseño

### Requirement: El frontend habla con la API solo a través de una capa tipada con tipos generados
Todo el código de `frontend/src/` fuera de `src/api/` SHALL llamar a la API a través de las funciones de `src/api/`, cuyos tipos SHALL salir de `src/api/generado/esquema.ts` por los alias de `src/api/tipos.ts`. Ese código NO SHALL importar `apiClient`. Los tipos de respuesta escritos a mano SHALL retirarse: `types/admin.ts`, `RawUserDetail`, `StudentFileDetail`, `DashboardResponse` y las interfaces de respuesta de `Metrics.tsx`. La ficha del estudiante SHALL usar un solo tipo. Los tipos generados NO SHALL añadir código al bundle.

#### Scenario: Importar el cliente fuera de la capa
- **GIVEN** una página que importa `apiClient`
- **WHEN** corre ESLint
- **THEN** falla con `no-restricted-imports`
- **Verificado por**: `npx eslint . --max-warnings=20` y la mutación M19 del diseño

#### Scenario: Un campo retirado del backend
- **GIVEN** un campo que usa el panel, retirado del modelo del backend, con el contrato exportado y los tipos regenerados
- **WHEN** corre `tsc`
- **THEN** falla en el archivo que lo consume
- **Verificado por**: `npx tsc --noEmit` y la mutación M20 del diseño

#### Scenario: No quedan tipos de respuesta escritos a mano
- **WHEN** se buscan en `frontend/src/` las interfaces retiradas
- **THEN** no existe ninguna
- **Verificado por**: `frontend/src/api/__pruebas__/capa-de-api.test.ts`, caso «no quedan tipos de respuesta escritos a mano»

#### Scenario: Los tipos no pesan
- **WHEN** se construye el frontend antes y después de la capa
- **THEN** el JS de la carga inicial no crece, y `scripts/comprobar-carga-inicial.mjs` pasa
- **Verificado por**: la medición del build de la tarea 10.2

#### Scenario: Guarda invertida
- **WHEN** se importa `apiClient` en una página, se retira del backend un campo en uso o se vuelve a declarar a mano una interfaz retirada
- **THEN** falla ESLint, `tsc` o la prueba de la capa
- **Verificado por**: mutaciones M19, M20 y M23 del diseño

### Requirement: Un valor nuevo de un vocabulario cerrado obliga a etiquetarlo en el frontend
Los mapas de etiquetas del frontend para vocabularios cerrados SHALL indexarse con el alias generado (`Record<Alias, string>`). Son los de roles, estados de evento y de reporte, motivos de reporte, y estado y alcance del consentimiento. Cada vocabulario SHALL tener una sola unión en el frontend, la generada: se retiran `EventStatus` (`SafetyEvents.tsx`), `ReportStatus` (`Reports.tsx`) y las copias de `authStore.ts` y `constants/estadosDeEventos.ts`. Las etiquetas visibles NO SHALL cambiar: incluido «Sin revisar / Revisado / Resuelto», decidido por el PO el 2026-09-25.

#### Scenario: Un rol nuevo sin etiqueta
- **GIVEN** en una copia, un rol añadido al alias y al CHECK, con el contrato exportado y los tipos regenerados
- **WHEN** corre `tsc`
- **THEN** falla en `ROLE_LABEL` hasta que el rol tiene etiqueta
- **Verificado por**: mutación M21 del diseño

#### Scenario: Una sola unión por vocabulario
- **WHEN** se buscan en `frontend/src/` las uniones locales retiradas
- **THEN** no existe ninguna, y el mapa de estados de evento sigue en su único módulo con sus tres claves
- **Verificado por**: `frontend/src/api/__pruebas__/capa-de-api.test.ts`, caso «no quedan tipos de respuesta escritos a mano», y `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts` (existente)

#### Scenario: Los mapas usan el alias generado
- **WHEN** se leen los módulos de los mapas de etiquetas de vocabularios cerrados
- **THEN** ninguno se indexa con `Record<string, string>`
- **Verificado por**: `frontend/src/api/__pruebas__/capa-de-api.test.ts`, caso «los mapas de vocabularios cerrados usan el alias generado»

#### Scenario: Guarda invertida
- **WHEN** un mapa de un vocabulario cerrado vuelve a indexarse con `string`. Con eso, un valor nuevo del vocabulario ya no haría fallar `tsc`
- **THEN** falla el caso anterior
- **Verificado por**: mutación M24 del diseño

### Requirement: El cliente del chat interpreta el sobre con los tipos generados y tolera lo parcial
`leerEvento`, en `frontend/src/api/eventosDelChat.ts`, SHALL clasificar cada evento como token, aviso de riesgo, cierre o error con la misma regla que el servidor: un evento con `done` es un cierre aunque traiga `risk_detected`. SHALL aceptar eventos parciales como los que fabrican las e2e, y SHALL devolver `null` ante lo que no reconoce, que `chatStore` ignora como hoy. `chatStore` SHALL conservar el `fetch`, la lectura del stream que recompone los eventos partidos y el trato de los errores de sesión: los requisitos de `cliente-del-chat` e `historial-opcional` siguen siendo ciertos tal como están escritos.

#### Scenario: El casete del servidor
- **GIVEN** el casete del backend `backend/tests/datos/sobre_del_chat.json`
- **WHEN** cada evento pasa por `leerEvento`
- **THEN** su tipo es el mismo que eligió el servidor
- **Verificado por**: `frontend/src/api/__pruebas__/eventos-del-chat.test.ts`, caso «clasifica cada evento del casete del servidor»

#### Scenario: Eventos parciales
- **WHEN** llega `{"done": true, "message_id": null}`, sin `latency_ms`
- **THEN** es un cierre
- **Verificado por**: `eventos-del-chat.test.ts`, caso «tolera los eventos parciales que fabrican las e2e», y `frontend/e2e/voz-y-silencio.spec.ts` (existente)

#### Scenario: Un cierre con riesgo
- **WHEN** llega un cierre con `risk_detected: true`
- **THEN** es un cierre, y `chatStore` activa el aviso de riesgo como hoy
- **Verificado por**: `eventos-del-chat.test.ts`, caso «un cierre con riesgo es un cierre, no un aviso de riesgo», y los casos existentes de `frontend/src/stores/__pruebas__/chatStore.test.ts`

#### Scenario: Lo que no reconoce
- **WHEN** llega un objeto sin ninguna de las claves del sobre
- **THEN** `leerEvento` devuelve `null`
- **Verificado por**: `eventos-del-chat.test.ts`, caso «ignora lo que no reconoce»

#### Scenario: Guarda invertida
- **WHEN** `leerEvento` mira `risk_detected` antes que `done`
- **THEN** falla el caso del cierre con riesgo
- **Verificado por**: mutación M18 del diseño
