## Context

- **De dónde salen hoy los cortes.** `frontend/src/constants/llmWait.ts:13-35` los calibra con 149 respuestas medidas el 2026-09-21 cuando producción servía Gemini (mediana 4,1 s, p90 7,4 s, p95 8,9 s, máximo 141,9 s), y afirma en `:28-29` que producción «no tiene arranque en frío». Cortes: `WAIT_STAGE_SECONDS` 5 / 10 / 20 / 45 (`:55-60`); objetivo de la cuenta atrás, 10 s (`:72`); cifra desde el segundo 5 (`:84`); «ya casi» (`:94`).
- **Qué ve el estudiante en una espera de 139 s con el modelo arrancando.**
  - En el hilo (`utils/streamingStatus.ts:58-71`): «Mabel está pensando…», a los 5 s «…una respuesta cuidadosa…», a los 10 s «…más tiempo del habitual…», a los 20 s «La respuesta está tardando…», y **de los 45 s en adelante «Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento.»**, durante 94 s de arranque normal.
  - La cuenta atrás (`waitCountdownLabel`, `:83-102`) enseña cifras de los 5 a los 9 s, «ya casi» de los 10 a los 19 s, y desaparece a los 20 s (`:96`).
  - La píldora bajo el avatar (`utils/mabelStatus.ts:84-94`) pasa a «La respuesta está tardando demasiado» a los 45 s, y esa regla manda sobre «Mabel está despertando…».
- **Las dos ramas del saludo no escalan.**
  - En Chat, el contador es `useElapsedSeconds(isStreaming)` (`pages/Chat.tsx:227`). El saludo es un `POST /sessions/{id}/greeting` con respuesta JSON (`:435-437`) que nunca pone `isStreaming`, así que la rama `!hasMessages && awaitingFirstResponse` (`:804-825`) pinta `StreamingIndicator` con 0 s todo el rato: «Mabel está pensando…» fijo, sin cuenta atrás, con el avatar en la etapa 0 (`:658`) y la píldora con `waitSeconds: 0` (`:701-706`).
  - En Voz, el saludo (`pages/Voice.tsx:215-240`) se pide sin ningún estado de espera. Salvo que el modelo ya esté `cold`, la píldora dice «Toca el micrófono para hablar».
  - El saludo es la primera llamada al modelo de la sesión: la espera con más probabilidad de caer en frío.
- **La señal disponible.** `GET /api/v1/llm/health` responde `cold` cuando Modal devuelve 503 mientras carga (`backend/app/routers/llm_health_router.py:120`). A quien no es administrador le quita el proveedor (`:148`). El servidor cachea 15 s (`:64`). Chat y Voz sondean cada 30 s (`pages/Chat.tsx:224`, `pages/Voice.tsx:98`), solo con la pestaña visible, y `useLlmPrewarm` expone `recheck()` (`hooks/useLlmPrewarm.ts:174`).
- **El tope.** El adaptador reintenta el 503 de carga hasta 8 veces (`backend/app/services/llm/openai_adapter.py:35`), y `LLM_TIMEOUT_MS` es 180 000 en producción según `CLAUDE.md` (el valor por defecto de `core/config.py:42` es 30 000).
- **Lo medido con el fine-tune**: 8 respuestas desde el 2026-09-21 20:37 UTC, con dos arranques en frío de 88 y 139 s. Es muy poca muestra para calibrar.

## Goals / Non-Goals

**Goals:**
- Que ningún aviso invite a abandonar durante un arranque en frío normal.
- Que la espera del saludo se vea y escale, en Chat y en Voz.
- Que los cortes salgan de una medición del motor activo y digan de dónde salen.
- Dar al PO una cifra con la que decidir si mantener el modelo encendido.

**Non-Goals:**
- Servir el progreso desde el backend o cambiar el sobre SSE (A-1).
- Cambiar `LLM_TIMEOUT_MS`, el reintento del adaptador o los intervalos de `useLlmPrewarm`.
- Implementar el mantenerlo encendido en el repositorio de Modal.
- La capacidad concurrente de Modal (`seguridad-del-estudiante`) y el pool (`capacidad-bajo-carga`).

## Decisions

1. **Dos perfiles, elegidos por el estado vivo del modelo.** El perfil caliente conserva la forma de hoy, recalibrada con el caliente del fine-tune. El perfil frío tiene sus propios cortes y textos y un tope alineado con `LLM_TIMEOUT_MS`. El perfil se decide con `llm.status` y se reevalúa en cada sondeo.
   - *Descartado: un solo perfil calibrado al peor caso.* Anunciaría minutos a quien espera segundos, el error que el propio `llmWait.ts:26-32` explica: enseña a no creerse los avisos.
   - *Descartado: un evento SSE «modelo despertando» emitido por el adaptador al reintentar el 503.* Sería la señal exacta, pero cambia el sobre SSE (A-1) y no cubre el saludo, que no es SSE.
   - *Descartado: una heurística solo por tiempo.* Pasados 20 s no distingue un arranque en frío de un atasco.
2. **Un `recheck()` al cruzar el corte anómalo del perfil caliente sin primera palabra.** El estado puede ir hasta unos 45 s por detrás (sondeo de 30 s más caché de 15 s). Pedir una comprobación puntual lo refresca justo cuando importa, sin tocar los intervalos. Mientras tanto, los textos del perfil caliente de los primeros 20 s son ciertos también en frío.
3. **La etapa no retrocede dentro de una espera.** Los dos perfiles comparten una escala de etapas (pensando, respuesta cuidadosa, despertando o tardando, a punto de fallar). Al cambiar de perfil a mitad, se muestra el máximo alcanzado.
   - **Excepción** (decisión del orquestador tras la validación del 2026-09-26, hallazgo C2): «no retroceder» vale dentro de un mismo perfil. Si el estado pasa a `cold` después de que el perfil caliente diera la espera por fallida, ese fallo cede ante la etapa del frío que toca por el tiempo transcurrido, y el texto, la píldora y la cara la siguen.
   - Por qué: `/llm/health` puede decir `cold` tarde. Con el modelo cargando, el sondeo puede expirar y dar `down`, o no llegar y dar `unknown`. Si se sostuviera el máximo, el perfil frío mostraría «vuelve a intentarlo» antes del tope, contra el requisito 2, y es ese requisito el que manda: el fallo era un diagnóstico equivocado.
   - *Descartado: sostener el fallo porque «no retroceder» manda.* Deja a quien espera un arranque normal ante un «vuelve a intentarlo» durante minutos.
4. **Sin cuenta atrás por segundos en frío.** Como mucho, una indicación gruesa de **cuánto suele durar** un arranque, rotulada como tal («suele tardar…»), fuera de la región viva y con `aria-hidden`, como la cifra de `StreamingIndicator`. No es el tiempo restante. Solo se ve mientras es cierta: no pasado el arranque más lento medido, ni con el modelo ya listo. Su forma exacta se decide con la skill `frontend-design`, que el proyecto exige antes de tocar interfaz. La misma duración se anuncia una vez, en palabras, en el texto de «despertando». (Corregida tras la validación del 2026-09-26: esta decisión decía «indicación gruesa del tiempo restante», que un «2–3 min» fijo no es.)
5. **El saludo cuenta.** En Chat, el contador pasa a `useElapsedSeconds(isStreaming || awaitingFirstResponse)`, y de él beben el indicador, la etapa del avatar y la píldora. En Voz, la petición del saludo marca un estado de espera que ven el avatar y la píldora. El comportamiento del micrófono no cambia (pregunta abierta).
6. **La calibración sale de medir.**
   - Primero, un agregado de solo lectura de producción: latencias del fine-tune por condición (primera de la sesión, tras más de 5 min sin tráfico, dentro de una conversación).
   - Como la muestra es mínima, una medición controlada contra Modal fuera del horario del estudio, con el visto bueno del PO: al menos 5 arranques en frío y 20 respuestas en caliente.
   - Las cifras quedan en la cabecera de `llmWait.ts` con fecha y N, como la medición del 2026-09-21. La de Gemini queda como historia.
7. **La estimación de coste es una cuenta explícita y verificable**, no una opinión: horas encendido × tarifa de la GPU, con la configuración y la tarifa confirmadas por el PO (sección siguiente).

## Coste de mantener el modelo encendido

Configuración en la copia local del repositorio externo (`~/Desktop/Gemma4-Mabel`, commit `f9d924e` del 2026-05-23, `modal/mabel_app.py:74-82`):
- `gpu="T4"`, con el comentario «$0.000164/s (~$0.59/h activo)»;
- `scaledown_window=300`, es decir, se apaga tras 5 min sin tráfico;
- `min_containers=0`, `max_containers=2`, `@modal.concurrent(max_inputs=10)`, `startup_timeout=300`.

**Hay que confirmar que es lo desplegado.** Además, `docs/29-hosting-modal.md:267` del mismo repositorio dice que `min_containers=1` cuesta «$0.50/mes extra». Con la tarifa del propio código eso no cuadra: 720 h × $0,59 ≈ **$425 al mes**. La estimación no puede apoyarse en esa línea.

| Opción | Coste aproximado | Qué se gana |
|---|---|---|
| (a) `min_containers=1` siempre | ~720 h × tarifa (≈ $425/mes con $0,59/h) | Ningún arranque en frío, nunca |
| (b) Encendido solo en el horario del estudio, con una función programada de Modal que ajuste `min_containers`, o un ping cada menos de 5 min en ese horario | horas del horario × tarifa (p. ej. 2 h/día × 20 días = 40 h ≈ $24) | Ningún arranque en frío en las sesiones |
| (c) Pre-calentado manual: abrir el chat unos minutos antes de cada sesión | ≈ el del uso normal | Lo mismo que (b) si alguien no se olvida |
| (d) No hacer nada | $0 extra | El primer estudiante tras 5 min sin tráfico espera 1-2+ min, ahora con la espera recalibrada |

La tabla definitiva lleva la tarifa vigente, el horario real del estudio y los créditos gratuitos de la cuenta, y la decide el PO.

## Risks / Trade-offs

- **[El estado del modelo llega tarde]** → el `recheck()` de la decisión 2. En el peor caso, los primeros 20 s muestran los textos del perfil caliente, que también son ciertos en frío.
- **[Un `cold` que en realidad es una caída]** → el perfil frío no esconde errores: un error del servidor o el tope terminan la espera con el aviso de siempre, y `down` conserva «Mabel no está disponible ahora».
- **[Muestra pequeña para calibrar]** → la medición controlada; y una tarea de seguimiento para re-medir tras la primera semana del estudio.
- **[Cambia a propósito una prueba existente]** → «una tardanza anómala manda sobre el arranque en frío» (`utils/__pruebas__/avisos-de-espera.test.tsx`) pasa a valer solo en el perfil caliente. Se reescribe en el mismo commit que el comportamiento, con el motivo.
- **[e2e con reloj falso]** → se usa `page.clock` de Playwright sobre el saludo (JSON retrasado), que es lo más simple, y se reutiliza el patrón de mocks de `e2e/voz-y-silencio.spec.ts` para los mensajes.
- **[La configuración del repositorio externo no es la desplegada]** → la confirma el PO en el panel de Modal antes de dar la cifra por buena.

## Plan de validación

Cada mutación se aplica, se corren vitest y el e2e afectado, se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp`.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | La elección de perfil ignora `llm.status` y usa siempre el caliente | «con el modelo frío, la espera usa el perfil de arranque en frío» |
| M2 | El perfil frío usa los cortes del caliente | «en frío, ningún texto da la espera por fallida antes del tope» |
| M3 | El perfil frío devuelve la cuenta atrás por segundos | «en frío no hay cuenta atrás por segundos ni un «ya casi» fijo» |
| M4 | El contador de Chat vuelve a `useElapsedSeconds(isStreaming)` | e2e «el saludo en Chat escala mientras el modelo despierta» |
| M5 | Voz deja de marcar la espera del saludo | e2e «el saludo en Voz se muestra como espera» |
| M6 | La indicación de tiempo se pinta dentro de la región viva | «en toda la espera, la región viva cambia pocas veces» y el bloque «La cifra no se anuncia; el cambio de etapa sí» |
| M7 | Al pasar de frío a caliente se recalcula la etapa desde cero | «si el modelo pasa de frío a caliente a mitad de la espera, la etapa no retrocede» |

Además:
- los recorridos simulados de 0 a 180 s en los dos perfiles, con la lista de textos por segundo adjunta a la revisión;
- los 121 e2e existentes;
- tras el despliegue, un arranque en frío real en producción: abrir el chat tras más de 5 min sin tráfico y anotar textos y latencia.

## Migration Plan

- Solo frontend y comentarios. Sin datos ni backend.
- Se integra en `master` cuando lo pida el PO. Marcha atrás: revertir el commit.

## Open Questions

- El horario del estudio (días y horas), para la estimación de coste.
- La tarifa vigente de la T4, los créditos de la cuenta y la configuración desplegada en Modal.
- El valor real de `LLM_TIMEOUT_MS` en Railway (180 s según `CLAUDE.md`).
- Si el PO autoriza la medición controlada contra Modal. Tiene un coste pequeño y va fuera del horario del estudio.
- Si en Voz conviene impedir que el estudiante hable mientras llega el saludo. Aquí solo se muestra la espera.

## Decisiones del PO del 2026-09-26

- Horario del estudio **aún sin definir**: la estimación se da por hora encendida, para aplicarla cuando se sepa.
- `LLM_TIMEOUT_MS` en producción: **180000** (3 minutos).
- **Autorizada una medición corta contra Modal** (arranques en frío y en caliente), fuera de las horas de uso. La corre la sesión de desarrollo con el `.env` local, tras comprobar sin mostrar valores que apunta a Modal.
- En el modo voz, **el micrófono espera al saludo**, con el aviso de espera visible.

## La medición y lo que cambió al implementar (2026-09-26)

**Medición** (la hizo el orquestador; tareas 1.4 y 2.2):
- Contra Modal, a través de un backend local con `LLM_TIMEOUT_MS=180000`, entre las 11:00 y las 11:46 hora de Bogotá, con mensajes de chat por SSE:
  - caliente, N = 19: primera palabra con mínimo 0,47 s, mediana 7,71 s, p90 13,02 s y máximo 15,12 s. La distribución es bimodal: 9 de 19 por debajo de 1 s y 10 entre 7,7 y 15,1 s. Respuesta completa: mediana 9,11 s, p90 17,24 s y máximo 37,35 s;
  - frío, N = 5, cada uno tras más de 7 min sin tráfico: 139,4 · 141,1 · 146,0 · 155,6 · 201,2 s hasta la primera palabra desde el primer envío. En uno, el backend cortó a los 86 s con el error del adaptador y hubo que reenviar.
- En producción, 8 respuestas del fine-tune (respuesta completa): la primera de la sesión, n = 1, 138,9 s; tras más de 5 min sin tráfico, n = 2, 33,6 y 66,4 s; dentro de la conversación, n = 5, mediana 0,8 s.

**Dos correcciones al diseño que trae la medición:**
- **El tope del perfil frío no es `LLM_TIMEOUT_MS`.** Ese plazo es por intento, no total, y un arranque medido llegó a los 201 s. El tope pasa a ser el arranque más lento medido con margen, 210 s (`COLD_WAIT_SECONDS.cap`), por indicación del orquestador. Lo que corta antes la espera es un error del servidor, que ya viaja con su aviso.
- **El saludo en frío no llega en producción.** Viaja como JSON, sin latido, y Cloudflare corta a los 125 s una respuesta que no ha empezado (error 524), por debajo de todos los arranques medidos. El orquestador pidió que la espera del saludo termine entonces limpia y con aviso. En Chat ya era así. En Voz el fallo era silencioso, y ahora avisa como en el chat. Lo que haga el backend al respecto lo decide el PO.

**Cifras fijadas** en `frontend/src/constants/llmWait.ts`, con la medición en su cabecera:

| Perfil | Constante | Valor | Por qué |
|---|---|---|---|
| Caliente | `careful` | 5 s | Entre los dos modos: el rápido acaba antes de 1 s y el lento empieza a los 7,7 s |
| Caliente | `slow` = objetivo de la cuenta atrás | 14 s | El p90 (13,0 s) redondeado hacia arriba |
| Caliente | `unusual` (y `recheck()`) | 20 s | Por encima de todo lo medido (15,1 s) |
| Caliente | `stalled` | 45 s | Por encima incluso de la respuesta completa más lenta (37,4 s), que es la que cuenta en el saludo |
| Frío | `stillWaking` | 60 s | Menos de la mitad del arranque más rápido: ahí empieza a dudar quien mira una pantalla quieta |
| Frío | `usualMin` / `usualMax` → «suele tardar 2–3 min» y «entre dos y tres minutos» | 139 / 201 s | El tramo de los arranques medidos; la indicación se calla pasado `usualMax` |
| Frío | `cap` | 210 s | El arranque más lento medido con margen |

**Decisiones de implementación**, con lo que se descartó:
1. **El reloj del perfil caliente empieza cuando el modelo está listo** (`warmSince` en `advanceWait`).
   - *Descartado: leer los cortes del caliente contra toda la espera.* Un arranque que termina a los 150 s diría «vuelve a intentarlo» justo cuando la respuesta está a punto de llegar.
   - *Descartado: un perfil frío «pegajoso» durante toda la espera.* Contradice el spec: el perfil cambia con el estado.
2. **Las etapas del frío van detrás de las del caliente en el orden, salvo el fallo** (`WAIT_STAGE_ORDER`).
   - *Descartado: ponerlas delante de «está tardando».* Si el `recheck()` descubre el arranque a los 22 s, el texto seguiría en «La respuesta está tardando» hasta el minuto, sin explicar por qué.
3. **La cara lleva su propio máximo**, salvo en la excepción de la decisión 3 de arriba, donde sigue a la etapa corregida.
   - *Descartado: derivarla de la etapa que se muestra.* Bajaría de 3 a 2 al descubrir el arranque tras el `recheck()`, y la cara no debe relajarse mientras la espera crece.
4. **La indicación dice cuánto suele durar un arranque, y solo mientras es cierto** (`COLD_WAIT_HINT`, «suele tardar 2–3 min»). Va en el mismo hueco que la cuenta atrás del caliente, con `aria-hidden` y fuera de la región viva. La forma se decidió con la skill `frontend-design` (3.1) y se corrigió tras la validación (decisión 1 del orquestador, hallazgos C1, P3 e I1). Queda así:
   - Lleva delante «suele tardar»: una cifra sin rótulo, en el hueco donde el caliente cuenta los segundos que faltan, se leería como lo que falta.
   - Se calla pasado `COLD_WAIT_SECONDS.usualMax` (el arranque más lento medido) y con el modelo ya listo, aunque la etapa, que no retrocede, siga diciendo que despertaba.
   - La misma duración se dice una vez en palabras, sin cifras, en el texto de «despertando» (`COLD_WAIT_IN_WORDS`, «entre dos y tres minutos»), para que llegue también a quien usa lector de pantalla (hallazgo I2). Mientras ese texto está en pantalla la indicación no se muestra: repetir lo mismo al lado, con cifras, sobra. Aparece con «sigue despertando», donde el texto ya no lo dice.
   - *Descartado: una cuenta atrás en minutos.* Con N = 5 no se sostiene, y acabaría en «ya casi».
   - *Descartado: tramos que bajan* («2–3 min» → «1–2 min» → nada). Con cinco arranques medidos seguiría siendo una promesa inventada.
   - *Descartado: una barra de progreso asintótica.* Es la mentira del 99 %.
   - *Descartado: nada.* El spec lo permitía, pero entonces «más de lo habitual» no dice cuánto.
5. **En frío, los tres puntos respiran a la mitad de ritmo.** Es la única señal visual nueva y no lleva números. La indicación de tiempo pasa a `--ink-500` en los dos perfiles (`--ink-400` es solo para marcadores de posición).
6. **La etapa se ajusta durante el render**, con el patrón de React para recordar renders anteriores, y no en un efecto.
   - *Descartado: un efecto.* Habría un render con la etapa vieja y la región viva lo anunciaría.
   - El `recheck()` sí va en un efecto, una vez por tramo caliente.
7. **Voz marca la espera del saludo con el estado `thinking` del avatar.** Así el micrófono espera, por decisión del PO, porque «Hablar» ya se deshabilita pensando.
   - Tras la validación (hallazgo I3), el micrófono espera **desde que se abre la pantalla**: mientras se carga la conversación para saber si habrá saludo (`comprobandoSaludo`), «Hablar» está deshabilitado y la píldora muestra una espera. Antes, en ese hueco se podía empezar a hablar y el saludo llegaba encima.
   - El `finally` del saludo solo devuelve a reposo la espera que él mismo marcó (ref `saludoEnCurso`), no la de un mensaje.
   - *Descartado: un estado aparte para toda la espera del saludo.* Obligaba a tocar más líneas de `Voice.tsx`, que el cambio ⑥ también toca.
8. **Las pruebas se escriben contra las constantes.** `cuenta-atras-de-espera.test.tsx` pasó sus segundos literales a constantes, con las mismas afirmaciones a los valores de entonces, para que recalibrar no obligue a tocar pruebas.

9. **Cuántas veces se anuncia la espera se cuenta antes del tope.** Con la excepción de la decisión 3, una espera que empieza caliente y descubre el frío pasado el fallo muestra seis textos antes del tope, y el aviso de fallo del tope sería el séptimo. Ese aviso termina la espera, así que no cuenta para el máximo de seis del requisito 5.

**Riesgos que quedan** (fuera de este cambio):
- El saludo en frío fallará siempre en producción mientras siga siendo JSON sin latido detrás de Cloudflare (125 s < 139 s).
- El error del servidor en un arranque fallido todavía dice «puede tardar 60-90s» (`chat_service.py`). Llega en el aviso, que es una región viva, y con cifras.
- La espera del saludo es a la respuesta completa, no a la primera palabra. Sus cortes del caliente son los de la primera palabra, aunque `stalled` queda por encima de la respuesta completa más lenta.
