## MODIFIED Requirements

### Requirement: El saludo tiene un contrato de respuesta declarado
`POST /sessions/{id}/greeting` SHALL responder un stream de eventos (`text/event-stream`) con latidos (requisito siguiente) y un único evento `data:` cuyo contenido es un `GreetingResponse` en JSON: `{"greeting": null}` o `{"greeting": {id, role, content, created_at, firma}}`; o, si el saludo no llega, un `FalloDelSaludo`, `{"error": …}`, que no cuenta como dado. `id` es anulable (nulo cuando no se guardó), `role` es `assistant`, `created_at` es una fecha en ISO 8601 y `firma` solo llega sin historial. El formato de `created_at` SHALL ser el mismo con y sin historial. La ruta SHALL declararlo en OpenAPI como `text/event-stream`, con un `itemSchema` cuyo `data` es JSON de `GreetingResponse`.

La sesión inexistente o ajena (404 y 403) y el límite de llamadas al modelo (429, R-4) SHALL decidirse antes de abrir el stream y responderse con su código y su `detail` en JSON, como en `POST /sessions/{id}/messages`.

#### Scenario: Saludo guardado
- **GIVEN** un estudiante con `save_history=true`
- **WHEN** pide el saludo de una conversación sin mensajes
- **THEN** el evento trae `id` no nulo y `created_at` en ISO 8601
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_saludo_guardado_con_fecha_iso`

#### Scenario: Saludo sin guardar
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** pide el saludo
- **THEN** el evento trae `id` nulo y `created_at` en el mismo formato ISO 8601
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_saludo_sin_guardar_con_el_mismo_formato`

#### Scenario: No hay saludo que dar
- **WHEN** la conversación ya tiene mensajes guardados o está terminada
- **THEN** el stream trae un solo evento, `{"greeting": null}`, y no se llama al modelo
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_sin_saludo_responde_null`

#### Scenario: El saludo no llega
- **WHEN** el proveedor falla, o el modelo degenera, llega a su tope o no dice nada
- **THEN** el stream trae un solo evento, `{"error": …}`, no se guarda ni se marca nada, y el siguiente intento lo genera
- **Verificado por**: `backend/tests/test_saludo_que_falla.py::TestPorHttp::test_llega_un_fallo_y_no_un_saludo_dado` y `::TestElSaludoQueNoLlega::test_por_http_llega_un_fallo_y_no_un_saludo_dado`

#### Scenario: Un solo evento, en un stream
- **WHEN** se pide el saludo de una conversación con check-in y sin mensajes
- **THEN** la respuesta es 200 con `text/event-stream`, y su cuerpo tiene exactamente un evento `data:`, el `GreetingResponse`
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestElFlujoDelSaludo::test_el_saludo_llega_como_flujo_de_eventos`

#### Scenario: Los errores van antes del stream
- **WHEN** se pide el saludo de una conversación ajena o inexistente, o con el límite de R-4 agotado
- **THEN** la respuesta es 403, 404 o 429 con su `detail` en JSON, no un 200 con un stream, y el modelo no se llama
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestLosErroresVanAntesDelFlujo::test_una_sesion_ajena_o_inexistente_responde_con_su_codigo` y `::test_el_limite_de_r4_responde_429_sin_abrir_el_flujo`

#### Scenario: El contrato está en OpenAPI
- **WHEN** se lee el esquema OpenAPI de la ruta
- **THEN** su 200 es `text/event-stream` con un `itemSchema` cuyo `data` remite a `GreetingResponse`, y `GreetingResponse` está entre los componentes con `greeting` anulable, `id` anulable y `created_at` como fecha
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_el_contrato_esta_declarado`

#### Scenario: Guarda invertida
- **WHEN** el servicio vuelve a serializar `created_at` con `str()`, la ruta vuelve a devolver JSON, la sesión o el límite se comprueban dentro del stream, o se quita la declaración de OpenAPI
- **THEN** falla la prueba del caso correspondiente
- **Verificado por**: mutación M3 del diseño de `flujo-del-estudiante`, y B2-M1, B2-M6, B2-M7 y B2-M21 del diseño de `saludo-con-latido`

## ADDED Requirements

### Requirement: El saludo y los mensajes llevan latido mientras el modelo no responde
`POST /sessions/{id}/greeting` y `POST /sessions/{id}/messages` SHALL emitir un comentario SSE (`: keepalive`) cada `SSE_KEEPALIVE_SECONDS` (15 s) mientras el modelo no entrega nada, de modo que el proxy de producción, que corta a los 125 s una respuesta sin tráfico, no corte un arranque en frío (139-201 s medidos). Las dos rutas SHALL usar la misma función para ello. Esa función espera al modelo sin cancelarlo al vencer el intervalo. El cliente SHALL ignorar los latidos: solo lee las líneas `data:`.

#### Scenario: Saludo en frío
- **GIVEN** un modelo que tarda en dar el saludo más de dos intervalos de latido
- **WHEN** se pide el saludo
- **THEN** el cuerpo trae al menos dos `: keepalive` antes del evento del saludo, y el saludo llega entero
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestElLatido::test_mientras_el_modelo_no_responde_el_saludo_lleva_latido`

#### Scenario: Mensaje en frío
- **GIVEN** un modelo que tarda en dar la primera palabra más de dos intervalos de latido
- **WHEN** el estudiante envía un mensaje
- **THEN** el cuerpo trae al menos dos `: keepalive` antes del primer `token`, y la respuesta termina con su `done`
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestElLatido::test_mientras_el_modelo_no_responde_el_mensaje_lleva_latido`

#### Scenario: El cliente ignora los latidos
- **GIVEN** el cuerpo de un saludo con latidos delante del evento
- **WHEN** el cliente lo lee
- **THEN** obtiene el saludo del evento, sin tomar ningún latido por un evento
- **Verificado por**: `frontend/src/stores/__pruebas__/saludo-con-latido.test.ts` › «lee el saludo del evento, con los latidos delante»

#### Scenario: Guarda invertida
- **WHEN** la función deja de emitir el latido, o la ruta del saludo genera antes de abrir el stream
- **THEN** fallan las pruebas del latido
- **Verificado por**: mutaciones B2-M2 y B2-M3 del diseño
