> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff; vitest, tsc, ESLint con techo y build si se toca el cliente; las e2e afectadas, con el cerrojo.
4. La mutación del arreglo: revertirlo, ver caer la prueba nombrada, restaurarlo y comprobar con `cmp` que el archivo es idéntico.
5. La documentación en el mismo commit que el código.

Context7 no está disponible en esta sesión (pide autenticación): las bibliotecas se consultan en el código instalado de las versiones fijadas, que es lo que corre.

## 1. Verificar el hallazgo contra el código actual

- [x] 1.1 El saludo sin latido (ARQ3-04): `session_router.py:180-210` devuelve JSON con `response_model=GreetingResponse`; el latido de los mensajes, en `sse_generator` (`:260-318`) con `SSE_KEEPALIVE_SECONDS` (`:37-41`). Ninguna prueba fijaba el latido (2026-10-17)
- [x] 1.2 Generar tras el corte (PER3-02), medido con uvicorn de verdad (`httptools` y `h11`) y un modelo falso lento: al cerrar el socket, el mensaje recibe `CancelledError` y el saludo termina entero. El porqué, en `StreamingResponse.__call__` (Starlette 1.7.0: escucha la desconexión solo con ASGI < 2.4, y uvicorn anuncia 2.3) (2026-10-17)
- [x] 1.3 La latencia con saludos: `metrics_service.py:351-365`, `:704-735`, `:1052-1086` y `:1200-1223`, y `medir_latencias_del_estudio.py:50-59`. La marca `meta.greeting = true` ya existe y la sostiene `uq_messages_session_greeting` (2026-10-17)
- [x] 1.4 Los consumidores del saludo: `Chat.tsx:440-470`, `Voice.tsx:240-282`, `banco_de_prompts.py:992`, cuarenta pruebas del servicio y ocho e2e que simulan `/greeting` con JSON. OpenAPI: `fastapi.sse.EventSourceResponse` como `response_class` rompe una ruta que devuelve su propio stream; una subclase local de `StreamingResponse` con `response_model` documenta el `itemSchema` (2026-10-17)

## 2. El saludo, en un stream con latido (D1, D2 y D6)

- [x] 2.1 (2026-10-17) Pruebas: `backend/tests/test_saludo_con_latido.py`: `TestElFlujoDelSaludo`, `TestElLatido` (el saludo y el mensaje) y `TestLosErroresVanAntesDelFlujo`; y adaptar a leer el stream `test_contrato_del_saludo.py` (con la declaración nueva en OpenAPI), `test_saludo_sin_historial.py` (la prueba por HTTP), `test_saludo_con_la_pila_real.py`, `test_conexion_libre_durante_el_modelo.py` y `test_limites_de_intentos.py` (su doble del servicio). Antes del arreglo caían las 2 del grupo (el saludo como stream y su latido); pasaban, fijando lo que ya funcionaba, el latido de los mensajes, el margen del latido y los tres códigos de error. `test_conexion_libre_durante_el_modelo.py` necesitó además que su doble de la base rellene `id` y `created_at` al releer (`refresh`), como haría la base: la ruta serializa ahora el saludo guardado
- [x] 2.2 (2026-10-17) El arreglo: `ChatService.preparar_saludo`, `generar_saludo` y `SaludoPreparado`, con `generate_greeting` como su composición; en `session_router.py`, `_con_latido` (el bucle de `sse_generator`), la ruta del saludo con su declaración y la de mensajes sobre la misma función
- [x] 2.3 (2026-10-17) Mutaciones B2-M1, B2-M2, B2-M3, B2-M6, B2-M7, B2-M8 y B2-M21: caen las siete, con su prueba y su mensaje, y los archivos vuelven idénticos

## 3. Si el cliente se va, no se genera nada más (D3)

- [x] 3.1 (2026-10-17) Pruebas: `TestSiElClienteSeVa` (el saludo y el mensaje, con ASGI 2.3 y 2.4, y el saludo con historial que no se guarda) y `TestLaPeticionAlModelo` en `test_saludo_con_latido.py`; en `test_saludo_con_la_pila_real.py`, que con uvicorn el saludo abandonado se cancela y `test_con_uvicorn_un_mensaje_abandonado_deja_de_generarse`. Antes del arreglo caían el saludo con ASGI 2.3 y 2.4, el mensaje con ASGI 2.4 y el saludo con historial; el mensaje con ASGI 2.3 y con uvicorn ya se cancelaba (Starlette), y la conexión con el servidor del modelo ya se cerraba (httpcore): las dos quedan fijadas
- [x] 3.2 (2026-10-17) El arreglo: `_con_latido` pregunta `cliente_se_fue()` en cada latido, y las dos rutas le pasan `request.is_disconnected`
- [x] 3.3 (2026-10-17) Mutaciones B2-M4, B2-M5 y B2-M9: caen las tres y los archivos vuelven idénticos

## 4. Ninguna cifra de latencia cuenta el saludo (D4)

- [x] 4.1 (2026-10-17) Pruebas: `backend/tests/test_latencia_sin_saludos.py` (`TestLaMarca`, `TestLasConsultasDeLatencia` y `TestElGuionDeLatencias`) y `backend/tests/postgres/test_latencia_sin_saludos_en_postgres.py` (2). Antes del arreglo caían 5 de 7 (pasaban la marca, que ya existía, y el consumo de fichas) y las 2 de PostgreSQL (la media del Resumen daba 69 666 ms en vez de 14 500)
- [x] 4.2 (2026-10-17) El arreglo: `_sin_el_saludo()` en `metrics_service.py`, en la media y la serie del Resumen, en los percentiles y los turnos bajo 20 s, y en el CSV técnico; la columna `saludo` y la clasificación en `medir_latencias_del_estudio.py`
- [x] 4.3 (2026-10-17) Las pruebas de PostgreSQL, con el cerrojo: 13 de 13 (11 de antes y 2 nuevas)
- [x] 4.4 (2026-10-17) Mutaciones B2-M10 a B2-M17: caen las ocho y los archivos vuelven idénticos. B2-M15 también contra PostgreSQL, a mano: con `!=` la media del Resumen da 0, porque ninguna respuesta lleva la clave `greeting` y en todas `meta ->> 'greeting'` es NULL (no solo en las filas sin `meta`, como decía el diseño; corregido en `design.md`, el spec y los documentos)

## 5. El cliente lee el stream (D5 y D7)

- [x] 5.1 (2026-10-17) Cargar el skill `frontend-design` antes de tocar `Chat.tsx` y `Voice.tsx`, aunque no cambie nada visible
- [x] 5.2 (2026-10-17) Pruebas: `frontend/src/stores/__pruebas__/saludo-con-latido.test.ts`, por axios de verdad con un adaptador sin red; en `saludo-sin-historial.test.tsx`, los simulacros como stream y los casos del stream cortado en Chat y en Voz. Antes de cambiar Chat y Voz caían los 8 casos de `saludo-sin-historial.test.tsx`; las 8 del almacén nacieron con su código
- [x] 5.3 (2026-10-17) El arreglo: `pedirSaludo`, `leerSaludoDelFlujo` y `SaludoSinRespuesta` en `stores/chatStore.ts`; `Chat.tsx` y `Voice.tsx` piden el saludo con `pedirSaludo`
- [x] 5.4 (2026-10-17) Las e2e: `respuestaDelSaludo` en `e2e/apoyo.ts`, y los simulacros de `/greeting` como stream en `cabecera-comun`, `renombrar-y-checkin-tardio`, `responsive`, `apilamiento`, `voz-y-silencio`, `contraste-del-estudiante` y `espera-en-frio`; en esta, el caso nuevo del stream cortado tras los latidos y los comentarios; en `saludo-sin-historial.spec.ts`, la respuesta leída como stream
- [x] 5.5 (2026-10-17) Mutaciones B2-M18, B2-M19, B2-M20 y B2-M22 (y B2-M22b, la misma en Voz): caen las cinco y los archivos vuelven idénticos

## 6. Documentación

- [x] 6.1 (2026-10-17) `docs/API_REFERENCE.md` (el contrato del saludo, el CSV técnico y `/admin/metrics/technical`), `BACKEND_SERVICES.md` (el saludo en dos fases, el latido compartido y el cliente que se va), `FRONTEND_COMPONENTS.md` (`pedirSaludo`, Chat y Voz), `DEPLOY_RUNBOOK.md` (la línea del saludo en frío y la del 524), `ADMIN_PANEL.md` (la latencia del Resumen y de Técnicas), `DB_SCHEMA.md` (la marca `greeting`), `TESTING_STRATEGY.md` (la fila de `espera-en-frio.spec.ts`) y los Key Patterns de `CLAUDE.md`, sin tocar los recuentos de pruebas. Además, `TECH_STACK.md` (el ADR del SSE) y una nota de `API_REFERENCE.md` que decía que un mensaje abandonado se guardaba

## 7. Validación

- [x] 7.1 (2026-10-17) Suites completas: pytest 2574 pasan, 13 saltadas (las 11 de PostgreSQL de antes y las 2 nuevas) y 15 fallos esperados (de partida, 2552, 11 y 15: la cifra de 2563 contaba las 11 saltadas); con `PRUEBAS_POSTGRES_URL`, las 13 de PostgreSQL pasan; ruff limpio. vitest 685 en 62 archivos (de partida, 675 en esta rama: los demás archivos de prueba no cambiaron; 10 nuevas), tsc limpio, ESLint con 18 avisos (los de partida) y build correcto. Una primera corrida de vitest con la máquina a carga 35 agotó tiempos en 15 archivos ajenos al cambio; aislados y en la repetición, pasan
- [x] 7.2 (2026-10-17) Las e2e tocadas, con el cerrojo y el backend contra el modelo falso: las 8 en verde, 52 pruebas (`espera-en-frio` 7, con el caso nuevo; `saludo-sin-historial` 6; `apilamiento`, `voz-y-silencio`, `cabecera-comun`, `renombrar-y-checkin-tardio` y `contraste-del-estudiante` 21; `responsive` 18). Una primera corrida con la máquina a carga 35-50 (un juego, un emulador y las suites de otros agentes) agotó tiempos en `espera-en-frio` y `apilamiento`: la traza mostraba la API tardando de 5 a 11 s por llamada; repetidas con menos carga, pasan
- [x] 7.3 (2026-10-17) Repetir la medición de 1.2 con el código nuevo: el saludo y el mensaje reciben `CancelledError`, con `httptools` y con `h11`
- [x] 7.4 (2026-10-17) `openspec validate saludo-con-latido --strict`: válido

## 8. Integración (orquestador)

- [x] 8.1 (2026-11-02) **(orquestador)** Revisión de código de alto esfuerzo sobre lo preparado; commit en `release/testing`; paso a `master` con el CI en verde
- [ ] 8.2 **(orquestador)** En producción, solo lectura: `medir_latencias_del_estudio.py` dice cuántos saludos dejó fuera
- [ ] 8.3 **(PO, opcional)** Un saludo en frío en producción, tras más de cinco minutos sin tráfico: llega pasados los 125 s (decisión 47: pide sesión y despierta Modal)
