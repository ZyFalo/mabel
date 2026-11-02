## Why

El saludo es la primera llamada al modelo de cada conversación con check-in, y por eso la que más a menudo cae en un arranque en frío de Modal: cinco medidos el 2026-09-26, de 139 a 201 s. La auditoría del 2026-09-27 (`docs/AUDITORIA_CODIGO_2026-09-27.md`, §3, «Decisiones del PO antes de la congelación», punto 1) le encontró tres defectos (ARQ3-04 y PER3-02):

- **No lleva latido.** Los mensajes emiten un comentario SSE cada 15 s mientras el modelo no responde, para que Cloudflare no corte la conexión a los 125 s. El saludo viaja como un JSON que no envía nada hasta tenerlo entero, así que en producción todo saludo que coincide con un arranque en frío acaba en un 524. La interfaz termina la espera con un aviso de error (`espera-en-frio`), pero el estudiante se queda sin saludo.
- **Se sigue generando después del corte.** Una ruta que devuelve JSON no se entera de que el cliente se fue, y el modelo termina el saludo para nadie. En un inicio de clase en frío, la auditoría estimó 60 generaciones para 30 estudiantes: el saludo cortado y el que pide el cliente al volver a entrar.
- **Entra en las cifras de latencia de la tesis.** Con historial, el saludo se guarda con su `latency_ms`, que incluye el arranque en frío, y ninguna cifra lo separa de las respuestas al estudiante: ni el Resumen, ni la pestaña Técnica de Métricas, ni su CSV, ni `backend/scripts/medir_latencias_del_estudio.py`, que comprueba el criterio de la mediana de 20 s.

### Hallazgos y su estado el 2026-10-17

Verificado sobre `c8f7f43` (`master`), con las versiones fijadas: FastAPI 0.141.1, Starlette 1.7.0, uvicorn 0.54.0, openai 1.109.1 y axios 1.13.6.

| Hallazgo | Estado | Dónde está hoy | Nota |
|---|---|---|---|
| **ARQ3-04**: el saludo sin latido | vigente | `session_router.py:180-210` devuelve `{"greeting": …}` como JSON. El latido de los mensajes está en `sse_generator` (`:260-318`), con `SSE_KEEPALIVE_SECONDS = 15` (`:37-41`) | `DEPLOY_RUNBOOK.md:421` lo dejaba en manos del PO |
| **PER3-02**: generar tras el corte | vigente en el saludo; **no en los mensajes** | Medido el 2026-10-17 con uvicorn de verdad (`httptools` y `h11`) y un modelo falso lento: al cerrar el socket, el mensaje se cancela y el saludo se genera entero | Los mensajes se cancelan porque `StreamingResponse` escucha `http.disconnect` cuando el servidor anuncia ASGI < 2.4 (uvicorn anuncia 2.3) y el `finally` de `sse_generator` cancela la espera del modelo. Con un servidor ASGI 2.4 no escucharía nadie |
| **Latencia con saludos** | vigente | `metrics_service.py:351-365` (media del Resumen), `:704-735` (percentiles y turnos bajo 20 s), `:1052-1086` (CSV técnico) y `:1200-1223` (serie por día); `medir_latencias_del_estudio.py:50-59` | La marca ya existe: todo saludo guardado lleva `meta.greeting = true` desde 2026-05-22, porque el índice único `uq_messages_session_greeting` la usa. Lo que falta es excluirla |

Esfuerzo: **8-12 h**, con las pruebas, las e2e y la documentación.

## What Changes

- **El saludo lleva latido, como los mensajes (decisión 8).** `POST /sessions/{id}/greeting` responde `text/event-stream` con el mismo mecanismo que los mensajes: un comentario `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s) mientras el modelo no responde, y al final un solo evento `data:` con el `GreetingResponse` de siempre (`{"greeting": null}` o el saludo, con los mismos campos y el mismo formato de fecha). El bucle del latido sale de `send_message` a una función que comparten las dos rutas.
- **Los errores siguen siendo códigos HTTP.** El 404, el 403 y el 429 de R-4 se deciden antes de abrir el stream, como `validate_send` en los mensajes. Para eso el servicio separa `preparar_saludo` (lecturas, límite y `commit()`) de `generar_saludo` (el modelo, y guardar o anotar). `generate_greeting` sigue existiendo como la composición de los dos, para el banco de prompts y las pruebas.
- **Si el cliente se va, no se genera nada más.** El saludo hereda la cancelación de los mensajes. Además, cada latido pregunta si el cliente sigue conectado, así que la generación se detiene, como mucho, en el latido siguiente, también con un servidor ASGI que no avise de la desconexión. Lo comparten las dos rutas. Un saludo cancelado no se guarda ni se anota, y se vuelve a generar cuando se pida otra vez.
- **Ninguna cifra de latencia cuenta un saludo.** El Resumen (la media y la serie por día), la pestaña Técnica (percentiles y turnos bajo 20 s) y su CSV excluyen las filas con `meta.greeting = true`, con un predicado que también cuenta las filas sin `meta`. El guion de latencias las deja en la línea de actividad, porque un saludo despierta el modelo y hace caliente al mensaje siguiente, pero fuera de las cifras. El consumo de fichas sigue contándolas: es uso del modelo.
- **El cliente lee el saludo como un stream.** `pedirSaludo` (`stores/chatStore.ts`) lo pide con axios, como hasta ahora, y lee el evento del cuerpo entero. Los errores siguen llegando como JSON a `formatApiError` y al interceptor. Un stream que se corta sin el evento del saludo termina la espera con el aviso de siempre. No cambia nada visible.

## Capabilities

### New Capabilities
- `latencia-de-las-respuestas`: qué se mide como latencia de Mabel (las respuestas a un mensaje del estudiante) y cómo se marca el saludo para dejarlo fuera.

### Modified Capabilities
- `sesiones-de-chat`: se modifica «El saludo tiene un contrato de respuesta declarado», porque pasa a ser un stream de eventos. Se añade que el saludo y los mensajes llevan latido.
- `capacidad-del-backend`: se modifica «El chat no retiene una conexión de base de datos mientras el modelo genera», porque el `commit()` del saludo pasa a `preparar_saludo`. Se añade que nada sigue generando cuando el cliente se va.
- `historial-opcional`: se modifica «Sin historial, Mabel saluda una sola vez por conversación», que daba por hecho que el proxy corta el saludo en frío.
- `espera-del-modelo`: se modifica «La espera del saludo cuenta y escala igual que la de un mensaje», por el mismo motivo, y se añade el caso de un stream que se corta sin el saludo.

## Impact

- **Backend**: `app/routers/session_router.py` (el latido compartido, la ruta del saludo y su declaración en OpenAPI), `app/services/chat_service.py` (`preparar_saludo`, `generar_saludo` y `SaludoPreparado`), `app/services/admin/metrics_service.py` (el predicado del saludo) y `scripts/medir_latencias_del_estudio.py`.
- **Frontend**: `stores/chatStore.ts` (`pedirSaludo` y `leerSaludoDelFlujo`), `pages/Chat.tsx` y `pages/Voice.tsx` (la petición y dos comentarios). Ningún componente visible.
- **Pruebas**: nuevas en el backend (el saludo con latido, el corte del cliente con uvicorn y por ASGI, la latencia sin saludos, con una contra PostgreSQL) y en vitest. Se adaptan las que leían el saludo como JSON (`test_contrato_del_saludo.py`, `test_saludo_sin_historial.py`, `test_saludo_con_la_pila_real.py`, `test_conexion_libre_durante_el_modelo.py` y `test_limites_de_intentos.py`), `saludo-sin-historial.test.tsx` y las ocho e2e que simulan `/greeting`.
- **API**: `POST /sessions/{id}/greeting` cambia de `application/json` a `text/event-stream`. Los errores no cambian. `GET /admin/dashboard`, `GET /admin/metrics/technical` y `export.csv?tab=technical` dejan de contar los saludos en la latencia, y el CSV técnico pierde sus filas.
- **Documentación**: `docs/API_REFERENCE.md`, `BACKEND_SERVICES.md`, `FRONTEND_COMPONENTS.md`, `DEPLOY_RUNBOOK.md` (la línea que dejaba el saludo en frío al PO y la del 524), `ADMIN_PANEL.md` (la latencia del Resumen y de Técnicas), `DB_SCHEMA.md` (la marca `greeting`), `TESTING_STRATEGY.md` (la fila de `espera-en-frio.spec.ts`) y los Key Patterns de `CLAUDE.md`.
- **Datos**: ninguna migración ni escritura. Cambian las cifras de latencia del panel, que dejan de contar los saludos guardados.

## Orden

**Bloque B** del plan de cierre (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §4), fila B2. No depende de B1, B3 ni B4, y se hace en paralelo con ellos. Toca archivos que también tocan:
- B1 `deteccion-en-dos-capas` y B4 (avisos de turno sin respuesta): `chat_service.py`, el primero en el envío y el segundo en sus textos de error. Este cambio solo toca el saludo y el bucle del latido.
- A4 ⑭ `sesion-y-cabeceras`: su middleware de cabeceras tiene que seguir siendo ASGI puro y envolver solo `send`; si no, el latido dejaría de ver la desconexión. `test_saludo_con_la_pila_real.py` lo vigila.
- Los cambios de interfaz del bloque D: `Chat.tsx` y `Voice.tsx`, aquí solo en la petición del saludo. Y las e2e nuevas que simulen `/greeting` tienen que responder con un stream (`respuestaDelSaludo` de `e2e/apoyo.ts`).

## Decisiones del PO que aplica

- **Decisión 8 (2026-10-13)**: el saludo lleva latido, como los mensajes. Sin Modal encendido por horario.
- **Fila B2 del plan (2026-10-13)**: marcar los saludos para que no entren en la latencia de la tesis, y dejar de generar cuando el cliente se fue.
- **Decisión 38 (2026-10-17)**: todo sobre Mabel v1, sin modelo ni prompt nuevo.
- **Decisión 47 (2026-10-17)**: la QA con sesión solo en local. Un saludo en frío en producción pide sesión y despierta Modal: lo comprueba el PO si quiere.
- **Decisión 27 (2026-10-13)**: cada bloque validado se despliega y se avisa después.
- **2026-09-26 (`flujo-del-estudiante`)**: sin historial, un saludo por conversación, y un saludo que no llegó a quien lo pidió no cuenta. Este cambio lo conserva.

## Qué NO se hace

- **No se enciende Modal por horario** ni se toca `max_inputs` (decisión 46, en el repositorio `Gemma4-Mabel`).
- **El saludo no se manda palabra a palabra.** Se descarta entero si degenera o llega al tope (ARQ2-03a), y lo que ya se vio no se puede retirar.
- **No se cambia la espera que ve el estudiante**: ni los perfiles, ni los cortes de `llmWait.ts`, ni los textos. La espera del saludo ya contaba y escalaba (`espera-en-frio`).
- **No se cambia cómo se mide la latencia** (el turno entero, de la llamada al modelo al último trozo), ni se guarda la de la primera palabra.
- **No se borra la latencia de los saludos guardados.** Se excluye en las cifras: sigue siendo la medida de cuánto tarda un saludo en frío.
- **No se toca la tasa de respuestas con señal de riesgo**, ni en Seguridad ni en `cifras_de_seguridad_de_la_tesis.py`, aunque su denominador cuente los saludos guardados: no es una cifra de latencia. Queda anotado para el PO en `design.md`.
- **No se migra el chat al SSE nativo de FastAPI** (`fastapi.sse`), ni se toca el formato de los eventos de los mensajes.
- **No se toca el repositorio `Gemma4-Mabel`**: si el servidor del modelo deja de generar al perder la conexión es cosa suya.
