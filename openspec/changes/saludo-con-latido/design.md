## Context

Verificado el 2026-10-17 sobre `c8f7f43` (`master`), con las versiones fijadas: FastAPI 0.141.1, Starlette 1.7.0, uvicorn 0.54.0 (`httptools` en producción), openai 1.109.1, httpcore del lock y axios 1.13.6.

**Cómo se sirve el saludo hoy**
- `POST /sessions/{id}/greeting` (`session_router.py:180-210`) espera a `ChatService.generate_greeting` y devuelve `{"greeting": …}` con `response_model=GreetingResponse`, como JSON. Hasta tener el saludo entero no envía ni un byte.
- `generate_greeting` (`chat_service.py:1239-1511`):
  - lee la sesión, sus mensajes, las preferencias y las líneas de crisis;
  - devuelve `None` sin llamar al modelo si la conversación terminó, ya tiene mensajes o, sin historial, ya tiene `saludo_generado_at`;
  - llama a `antes_del_modelo` (el límite de R-4, que lanza el 429) y hace `commit()` para soltar la conexión (R2-5, `:1382-1391`);
  - llama al modelo a través de `ProveedorVigilado` (`:1397-1405`). Un `ValueError` del proveedor da `None`; una degeneración, el tope o un saludo sin texto, también.
  - Con historial guarda el mensaje con `meta = {model, provider, greeting: true, corte?}`, `latency_ms` y fichas (`:1430-1450`), con la carrera de StrictMode resuelta por `uq_messages_session_greeting`.
  - Sin historial anota la hora en `sessions.meta.saludo_generado_at` solo si el cliente sigue ahí (`_anotar_saludo`, `:634-667`, con `request.is_disconnected` del router) y devuelve el saludo firmado.
- El cliente lo pide con axios desde `Chat.tsx:440-470` y `Voice.tsx:240-282`. Lee `res.data?.greeting` y, sin historial, lo añade al hilo en memoria (`anadirSaludoEnMemoria`). Con un error, avisa (con el texto del servidor si es un 429). La espera la cuentan `awaitingFirstResponse` y `useEsperaDelModelo`.
- Lo usan además el banco de prompts (`scripts/banco_de_prompts.py:992`) y unas cuarenta pruebas que llaman a `ChatService.generate_greeting`.

**Cómo llevan el latido los mensajes**
- `send_message` (`session_router.py:216-320`) valida antes de abrir el stream (`validate_send`) y aplica R-4. Después devuelve `StreamingResponse(sse_generator(), media_type="text/event-stream")`.
- `sse_generator` espera cada trozo del servicio como una tarea (`asyncio.wait`, no `wait_for`, que cancelaría la generación al vencer). Cada `SSE_KEEPALIVE_SECONDS = 15` sin trozo emite `": keepalive\n\n"`. Un `ValueError` tardío se convierte en `{"error": …}`, y el `finally` cancela la tarea pendiente.
- El cliente (`chatStore.sendMessage`) lee con `fetch` y descarta toda línea que no empiece por `data: `.
- Ninguna prueba fijaba el latido.

**Qué pasa cuando el cliente se va (medido el 2026-10-17)**
- Con uvicorn de verdad, `httptools` y `h11`, y un modelo falso que tarda, se cerró el socket a mitad de la generación. El mensaje recibió `CancelledError`; el saludo se generó entero.
- Por qué: `StreamingResponse.__call__` (Starlette 1.7.0) escucha `http.disconnect` en paralelo y cancela el cuerpo **solo si el servidor anuncia ASGI < 2.4**, y uvicorn anuncia `2.3` (`httptools_impl.py:228`, `h11_impl.py:210`). Con 2.4 confía en que `send` falle, y uvicorn descarta en silencio lo que se envía a una conexión cerrada (`httptools_impl.py:467`). La prueba ASGI de `test_saludo_con_la_pila_real.py` usa `spec_version` 2.4: con ella nadie cancela nada.
- Una cancelación llega al adaptador: el `CancelledError` interrumpe la lectura del stream del modelo, y `PoolByteStream` de httpcore cierra la conexión en su `except BaseException`, protegida de la propia cancelación (`connection_pool.py:401-420`). El stream de openai no tiene `finally` propio (`_streaming.py:154-205`). Si el servidor del modelo deja de generar al perder la conexión es cosa suya: no está comprobado en Modal.

**Las cifras de latencia**
- `messages.latency_ms` es el turno entero, desde la llamada al modelo hasta el último trozo. El saludo guardado lleva la suya, con el arranque en frío dentro.
- Lo leen:
  - el Resumen: la media de 30 días (`metrics_service.py:351-365`) y la serie por día (`_latency_per_day`, `:1200-1223`);
  - la pestaña Técnica: los percentiles por día y los turnos bajo 20 s (`:704-735`);
  - su CSV (`:1052-1086`);
  - y `scripts/medir_latencias_del_estudio.py`, que separa caliente y frío por el hueco anterior y comprueba el criterio de la tesis (mediana ≤ 20 s en caliente).
- Ninguno mira `meta.greeting`. El consumo de fichas por día suma todos los mensajes del rango.
- La medición base del 21 al 27 de septiembre (`PLAN_DE_MITIGACION_2026-09-24.md`, ⑤ 7.6) se hizo con este guion, así que sus «arranques en frío probables» pueden incluir saludos.

## Goals / Non-Goals

**Goals:**
- Que un saludo en frío llegue: que el proxy reciba algo antes de los 125 s, igual que con un mensaje.
- Que 404, 403 y 429 sigan siendo códigos HTTP, y que el contrato del saludo (`GreetingResponse`) no cambie de forma ni de formato.
- Que ni el saludo ni un mensaje sigan generando cuando quien los pidió ya no está, con cualquier servidor ASGI.
- Que ninguna cifra de latencia, del panel o de la tesis, cuente un saludo, sin perder el dato.
- Que el estudiante no note nada: la misma espera, los mismos avisos.

**Non-Goals:**
- Tener el modelo encendido, cambiar `max_inputs` o el servidor del modelo.
- Mandar el saludo palabra a palabra.
- Cambiar la espera, sus cortes o sus textos, o medir la primera palabra.
- Cambiar la tasa de respuestas con señal de riesgo (ver Risks).

## Decisions

### D1. El saludo viaja como los mensajes: un stream de eventos con latido

`POST /sessions/{id}/greeting` responde `text/event-stream`. Mientras el modelo no responde, cada `SSE_KEEPALIVE_SECONDS` (15 s) emite `: keepalive`. Al final emite un solo evento: `data: <GreetingResponse en JSON>`. El JSON es el de siempre: `{"greeting": null}` o el saludo con `id`, `role`, `content`, `created_at` (ISO 8601) y `firma`. Lo serializa el mismo modelo Pydantic, así que el formato de la fecha no cambia (ARQ2-01).

El bucle de `sse_generator` sale de `send_message` a `_con_latido(eventos, cliente_se_fue)`, en el mismo módulo, y lo usan las dos rutas. El saludo le pasa un generador de un solo elemento, que espera a `generar_saludo` y produce el `GreetingResponse`. Las dos rutas devuelven `_FlujoDeEventos`, un `StreamingResponse` con `media_type = "text/event-stream"`.

- *Descartado*: mandar el saludo palabra a palabra, como un mensaje. Un saludo que degenera o llega al tope se descarta entero (ARQ2-03a), y lo que ya se pintó no se puede retirar. Además cambiaría cómo lo pintan Chat y Voz.
- *Descartado*: el SSE nativo de FastAPI (`fastapi.sse`, con `yield` en la ruta). Sería un segundo mecanismo, con su propio `: ping`. Su generador corre después de enviar las cabeceras, así que el 404, el 403 y el 429 ya no podrían ser códigos. Y `response_class=EventSourceResponse` pasa la ruta a su propio motor, lo que rompe una ruta que devuelve su stream (comprobado el 2026-10-17).
- *Descartado*: seguir con JSON y mandar espacios antes del objeto, que un analizador de JSON acepta. No es el mecanismo de los mensajes, y depende de que ningún proxy acumule ni comprima un `application/json` en búfer. `text/event-stream` es el tipo que los proxies no acumulan, y el que ya atraviesa Cloudflare con los mensajes.
- *Descartado*: Modal encendido en el horario del estudio. El PO lo descartó (decisión 8).

### D2. Lo que se puede decidir antes del stream, antes del stream

`ChatService` separa el saludo en dos fases:
- **`preparar_saludo(session_id, user_id, voice_mode, antes_del_modelo) -> SaludoPreparado | None`**: todo lo de hoy hasta el modelo. Las lecturas, el `None` cuando no hay saludo que dar, el prompt y los mensajes, `antes_del_modelo()` (R-4) y el `commit()` que suelta la conexión. Lanza los `ValueError` de `get_session`.
- **`generar_saludo(preparado, cliente_se_fue) -> dict | None`**: el modelo y lo de después (los cortes, guardar con historial o anotar sin él), sin leer la base antes del modelo. `SaludoPreparado` es un dataclass inmutable con lo que necesita: la sesión, `save_history`, el prompt del sistema y los mensajes.
- **`generate_greeting`** sigue con su firma, como composición de los dos, para el banco de prompts y las pruebas del servicio.

La ruta llama a `preparar_saludo` antes de construir la respuesta, como `send_message` llama a `validate_send`. Así el 404, el 403 y el 429 salen como códigos con su `detail` en JSON. Sin saludo que dar, el stream emite enseguida `{"greeting": null}`.

- *Descartado*: lanzar `generate_greeting` como tarea y esperar a que llame a `antes_del_modelo` o termine antes de devolver la respuesta. Si el stream no llegara a leerse, la tarea quedaría huérfana, y el orden de las fases no se vería en el código.
- *Descartado*: emitir el 404, el 403 y el 429 como eventos dentro de un 200. El cliente y el interceptor los atienden por su código (401, 403 de consentimiento, 429 con su texto).

### D3. Si el cliente se va, no se genera nada más

- **Lo que ya hace Starlette**: con uvicorn (ASGI 2.3), `StreamingResponse` cancela el cuerpo al recibir `http.disconnect`, y `_con_latido` cancela la espera del modelo. El saludo, ahora en un stream, lo hereda.
- **Lo que se añade**: en cada latido, `_con_latido` pregunta `cliente_se_fue()` (el `request.is_disconnected` de la ruta). Si el cliente se fue, deja de esperar y cancela la tarea. Con un servidor ASGI 2.4 Starlette no escucha la desconexión, y con esto la generación se detiene en el latido siguiente: 15 s como mucho. Las dos rutas lo comparten. Preguntar a la vez que Starlette es seguro: con la conexión cerrada, el `receive` de uvicorn devuelve `http.disconnect` a todo el que pregunte, y con la conexión abierta la pregunta vuelve enseguida sin esperar, porque `is_disconnected` pregunta con un ámbito ya cancelado.
- **El saludo cancelado** no se guarda ni se anota: el siguiente intento lo genera, y sin historial sigue valiendo «un saludo que no llegó no cuenta». Con historial, un saludo abandonado se vuelve a generar si el estudiante vuelve: una llamada más, a cambio de no ocupar la GPU con alguien que se fue.
- **Si se cancela mientras se guarda**, el saludo puede quedar guardado o no. Los dos estados son válidos: guardado sale al volver; sin guardar se genera otra vez.
- **Los mensajes** ya se cancelaban con uvicorn. Lo nuevo para ellos es la pregunta en cada latido, para un servidor que no avise, y una prueba que lo fija con uvicorn de verdad.
- *Descartado*: dejar que el saludo con historial termine y se guarde, para enseñarlo al volver. En el arranque en frío de una clase, ese hueco en la GPU es el que esperan los demás.
- *Descartado*: preguntar también en cada trozo. El modelo escribe unos segundos, y Starlette ya cancela con uvicorn.

### D4. La marca del saludo existe; lo que faltaba era dejarlo fuera de la latencia

La latencia de Mabel es la de sus respuestas a un mensaje del estudiante. El saludo no responde a nada, y su espera es sobre todo la del arranque. Todo saludo guardado lleva `meta.greeting = true` desde la migración 009 (2026-05-22): la usa el índice único `uq_messages_session_greeting`, así que es la marca. No hace falta una columna nueva.

Todas las cifras de latencia la excluyen con un solo predicado, `(meta ->> 'greeting') IS DISTINCT FROM 'true'`, en `metrics_service.py` (`_sin_el_saludo()`):
- el Resumen: `latency_avg_ms` y `latency_per_day_30d`;
- la pestaña Técnica: los percentiles por día y los turnos bajo 20 s, en el numerador y en el denominador;
- el CSV técnico: sin las filas de los saludos, para que reproduzca las cifras de su pestaña.

`IS DISTINCT FROM` y no `<>` ni `NOT (… = 'true')`: ninguna respuesta lleva la clave `greeting`, así que en todas `meta ->> 'greeting'` es `NULL` (también con `meta` nula), y esas dos formas las dejan fuera. Con `!=`, la media del Resumen da 0: comprobado contra PostgreSQL con la mutación B2-M15. El consumo de fichas por día sigue contando los saludos, porque son uso del modelo: el chat ya suma al saludo ganador las fichas del que perdió la carrera, para no infravalorarlo.

En el guion de latencias, la consulta trae `saludo` (`coalesce((meta->>'greeting') = 'true', false)`):
- los saludos siguen en la línea de actividad, porque un saludo que despertó al modelo hace caliente al mensaje siguiente; sin ellos, ese mensaje se contaría como frío;
- no entran en ninguna cifra;
- el guion dice cuántos dejó fuera.

- *Descartado*: guardar el saludo con `latency_ms` nula, para que lo excluya cualquier consulta. Se perdería la medida de cuánto tarda un saludo en frío, y las filas ya guardadas seguirían contando.
- *Descartado*: una columna nueva (`messages.es_saludo`) o un tipo de mensaje. La marca ya existe y la sostiene un índice; duplicarla abre la puerta a que discrepen.
- *Descartado*: una columna `greeting` en el CSV. Una mediana hecha sobre la columna entera seguiría contándolos.
- *Descartado*: sacar los saludos también del consumo de fichas.

Una prueba compila las consultas del panel que leen `messages.latency_ms` y exige el predicado en cada una, con y sin grupo. Así, una consulta nueva que lo olvide falla aunque nadie le escriba una prueba propia. Su semántica, con filas de verdad y una fila sin `meta`, se prueba contra PostgreSQL.

### D5. El cliente lee el stream entero con axios

`pedirSaludo(sessionId, {voiceMode})` (`stores/chatStore.ts`) hace `apiClient.post` con `responseType: 'text'` y un `transformResponse` propio:
- el 200, que es `text/event-stream`, queda como texto;
- cualquier otra respuesta (404, 403, 429, el HTML de un 524) se descodifica como JSON si lo es.

Después, `leerSaludoDelFlujo(texto)` toma el evento `data:` y devuelve `greeting` (el saludo o `null`). Un stream sin ese evento, o con un evento `{"error": …}`, lanza `SaludoSinRespuesta`.

- Los latidos viajan por la red aunque XMLHttpRequest acumule el cuerpo, y es lo que el proxy necesita. El estudiante solo necesita el evento final.
- Los errores siguen siendo errores de axios con su `detail`: el interceptor atiende el 401 y el 403 de consentimiento, y `formatApiError` lee el texto del 429, como hoy.
- Chat y Voz cambian solo la línea de la petición. Un `SaludoSinRespuesta` cae en su `catch` de siempre: termina la espera y avisa como con un 524.
- *Descartado*: `fetch` con un lector, como `sendMessage`. No hace falta leer a trozos un solo evento, y habría que repetir el tratamiento de los errores de sesión que el interceptor ya hace (A-6 tuvo que escribirlo para el chat).
- *Descartado*: que el cliente acepte también el JSON de antes. Solo lo usarían las e2e que simulan `/greeting`, que pasan a responder con el contrato de verdad (`respuestaDelSaludo` en `e2e/apoyo.ts`).

### D6. El contrato se declara como stream de eventos

En OpenAPI, la ruta declara `text/event-stream` con un `itemSchema` cuyo `data` es JSON de `GreetingResponse`. Es la forma que FastAPI genera para su SSE nativo (OpenAPI 3.2).
- `response_model=GreetingResponse` sigue en la ruta para registrar el esquema. FastAPI no lo aplica en tiempo de ejecución, porque la ruta devuelve una respuesta ya construida.
- `response_class` es `_FlujoDeEventos`, la subclase local de `StreamingResponse` con `media_type = "text/event-stream"` con la que responden las dos rutas.
- *Descartado*: `fastapi.sse.EventSourceResponse` como `response_class` (D1).

### D7. No cambia nada visible

Los mismos textos, la misma espera y los mismos avisos. Cambian dos comentarios de `Voice.tsx` y de las e2e que decían que el saludo en frío no llega. No hace falta el skill `frontend-design` más allá de comprobar que no se toca la interfaz.

## Risks / Trade-offs

- **[Un proxy acumula el stream y el latido no llega]** → El mismo tipo y el mismo mecanismo que los mensajes, que ya atraviesan Cloudflare. Ninguna prueba local ve a Cloudflare. Comprobarlo pide una sesión y despertar Modal, así que lo hace el PO si quiere (decisión 47).
- **[Un cliente de antes del despliegue, servido desde la caché]** → Lee el cuerpo como texto y no encuentra `greeting`: no pinta el saludo ni avisa. Sin historial, el servidor lo da por dado y esa conversación se queda sin saludo. El service worker se actualiza solo (`registerType: 'autoUpdate'`) y todavía no hay estudiantes.
- **[`is_disconnected` a la vez que el oyente de Starlette]** → El `receive` de uvicorn responde igual a los dos. Lo prueban `test_saludo_con_la_pila_real.py` y las pruebas nuevas con uvicorn, con `httptools` y con `h11`.
- **[Un middleware nuevo vuelve a ocultar la desconexión]** → La regla de `CLAUDE.md` y `test_saludo_con_la_pila_real.py`. A4 añade uno de cabeceras que solo envuelve `send`.
- **[El servidor del modelo sigue generando tras cerrar la conexión]** → Fuera de este repositorio. El backend deja de esperar y cierra la conexión, y lo prueba contra un servidor falso.
- **[Una consulta de latencia nueva olvida el predicado]** → La prueba que compila todas las del panel, que falla nombrando la sentencia.
- **[Con historial, un saludo abandonado se genera dos veces]** → Aceptado (D3).
- **[Conflictos con B1, B4, A4 y el bloque D]** → Los archivos de la propuesta. Este cambio solo toca el saludo y el bucle del latido en `chat_service.py` y `session_router.py`.
- **[La tasa de respuestas con señal de riesgo cuenta los saludos en su denominador]** → En Seguridad (`metrics_service.py:852-878`) y en `cifras_de_seguridad_de_la_tesis.py`. Un saludo nunca pasa el filtro de salida, así que diluye la tasa. No es una cifra de latencia y no entra aquí. Se anota para que el PO decida si se corrige.

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite completa. Se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se compara con `cmp`.

| # | Mutación | Debe fallar |
|---|---|---|
| B2-M1 | La ruta del saludo vuelve a devolver el JSON | `backend/tests/test_saludo_con_latido.py::TestElFlujoDelSaludo::test_el_saludo_llega_como_flujo_de_eventos` y `test_contrato_del_saludo.py` |
| B2-M2 | `_con_latido` deja de emitir el latido | `test_saludo_con_latido.py::TestElLatido` (el saludo y el mensaje) |
| B2-M3 | La ruta espera a `generar_saludo` antes de abrir el stream | `::TestElLatido::test_mientras_el_modelo_no_responde_el_saludo_lleva_latido` y `::TestSiElClienteSeVa::test_el_saludo_deja_de_generarse` |
| B2-M4 | El latido deja de preguntar si el cliente sigue | `::TestSiElClienteSeVa`, casos `asgi-2.4` del saludo y del mensaje |
| B2-M5 | El `finally` de `_con_latido` deja de cancelar la espera | `::TestSiElClienteSeVa`, casos `asgi-2.3`, y `test_saludo_con_la_pila_real.py`, casos con uvicorn |
| B2-M6 | `preparar_saludo` se mete dentro del stream | `::TestLosErroresVanAntesDelFlujo::test_una_sesion_ajena_o_inexistente_responde_con_su_codigo` |
| B2-M7 | El límite de R-4 se comprueba dentro del stream | `::TestLosErroresVanAntesDelFlujo::test_el_limite_de_r4_responde_429_sin_abrir_el_flujo` |
| B2-M8 | `preparar_saludo` deja de hacer `commit()` | `test_conexion_libre_durante_el_modelo.py::test_el_saludo_suelta_la_conexion` |
| B2-M9 | El saludo sin historial se anota sin mirar si el cliente sigue | `test_saludo_con_la_pila_real.py::test_si_el_cliente_se_va_mientras_mabel_saluda_no_se_marca` y `test_saludo_sin_historial.py::test_si_quien_lo_pidio_ya_no_esta_no_se_marca` |
| B2-M10 | La media del Resumen sin el predicado | `backend/tests/test_latencia_sin_saludos.py::TestLasConsultasDeLatencia::test_toda_consulta_del_panel_que_lee_la_latencia_deja_fuera_el_saludo` y la prueba de PostgreSQL |
| B2-M11 | La serie por día sin el predicado | ídem |
| B2-M12 | Los percentiles sin el predicado | ídem |
| B2-M13 | Los turnos bajo 20 s sin el predicado (en el total) | ídem |
| B2-M14 | El CSV técnico sin el predicado | ídem |
| B2-M15 | El predicado escrito con `!=` | `::test_el_predicado_cuenta_las_respuestas_sin_la_marca` y `tests/postgres/test_latencia_sin_saludos_en_postgres.py::test_las_cifras_del_panel_no_cuentan_el_saludo` |
| B2-M16 | El guion cuenta el saludo en las cifras | `::TestElGuionDeLatencias::test_el_saludo_no_entra_en_ninguna_cifra` |
| B2-M17 | El guion saca el saludo de la línea de actividad | `::TestElGuionDeLatencias::test_el_saludo_cuenta_como_actividad_para_el_siguiente` |
| B2-M18 | El cliente da por bueno un stream sin el evento | vitest `stores/__pruebas__/saludo-con-latido.test.ts` › «un stream que termina sin el saludo es un error» |
| B2-M19 | El cliente lee la primera línea y no el evento | ídem › «lee el saludo del evento, con los latidos delante» |
| B2-M20 | El cliente deja de descodificar los errores JSON | ídem › «un 429 sigue diciendo cuánto esperar» |
| B2-M21 | Se quita la declaración del stream en OpenAPI | `test_contrato_del_saludo.py::test_el_contrato_esta_declarado` |
| B2-M22 | Chat deja de avisar cuando el stream se corta | vitest `pages/__pruebas__/saludo-sin-historial.test.tsx` › «si el stream del saludo se corta, la espera termina con el aviso» |

**Mediciones**: la de la tabla de Context (cierre del socket con uvicorn) se repite con el código nuevo: el saludo y el mensaje tienen que recibir `CancelledError`. Además, contra un servidor falso compatible con OpenAI, cancelar la generación cierra la conexión del adaptador con él (`::TestLaPeticionAlModelo`).

**En producción, tras el despliegue** (solo lo que no pide sesión, decisión 47):
- en solo lectura, que `messages` no ha cambiado de forma: ninguna migración;
- el PO, si quiere, abre una conversación con check-in tras más de cinco minutos sin tráfico, y ve llegar el saludo pasados los 125 s;
- el orquestador, en solo lectura, corre `medir_latencias_del_estudio.py` y comprueba que dice cuántos saludos dejó fuera.

## Efecto sobre los datos del estudio

- **No cambia lo que se guarda.** El saludo con historial se guarda como hasta ahora, con su latencia, sus fichas y su marca.
- **Cambian las cifras de latencia**: dejan de contar los saludos guardados. Con el estudio, el criterio de la mediana de 20 s mide solo respuestas a un mensaje. La medición base del 21 al 27 de septiembre se hizo con saludos dentro; si se repite con el guion nuevo, puede bajar el número de arranques en frío probables.
- **El CSV técnico pierde las filas de los saludos**. Sus fichas siguen en la gráfica de consumo de la pestaña.

## Migration Plan

- Sin migración ni escritura en la base. Un solo despliegue: la imagen lleva el backend y el cliente juntos, así que no hay una ventana con el servidor nuevo y el cliente viejo, salvo el cliente servido desde la caché (Risks).
- **Marcha atrás**: revertir el commit del código. Las cifras vuelven a contar los saludos; ningún dato cambió.

## Open Questions

Ninguna bloquea. Una para el PO, fuera de este cambio: si la tasa de respuestas con señal de riesgo tiene que dejar de contar los saludos en su denominador (Risks).

## Notas de la implementación (2026-10-17)

- **El predicado con `!=` era peor de lo que decía D4.** La mutación B2-M15, corrida a mano contra PostgreSQL, dejó la media del Resumen en 0, no solo sin la respuesta sin `meta`. Ninguna respuesta lleva la clave `greeting`, así que en todas `meta ->> 'greeting'` es `NULL`, y `!=` las deja fuera a todas. D4, el spec y los documentos ya lo dicen así. La prueba estructural se llama `test_el_predicado_cuenta_las_respuestas_sin_la_marca`.
- **Una validación de Pydantic es un `ValueError`.** Si `GreetingResponse` no pudiera construirse, `_con_latido` lo emitiría como el evento de error de los mensajes, y el cliente terminaría la espera con su aviso. Lo vio `test_conexion_libre_durante_el_modelo.py`, cuyo doble de la base no rellenaba `id` ni `created_at` al releer una fila: ahora lo hace, como la base. En producción no pasa: la base los pone al insertar.
- **`_con_latido` deja una línea en el registro** cuando cancela una generación porque el cliente se fue, sin identificadores. Sirve para contar cuántos saludos en frío se abandonan.
- **Las e2e, con la máquina saturada.** La primera corrida agotó tiempos en dos especificaciones: la API tardaba de 5 a 11 s por llamada. Repetidas con menos carga, pasan las 52 de las 8 tocadas.
