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
4. **Sin cuenta atrás por segundos en frío.** Si la hay, es una indicación gruesa del tiempo restante, fuera de la región viva y con `aria-hidden`, como hoy la cifra de `StreamingIndicator.tsx:50-63`. Su forma exacta se decide con la skill `frontend-design`, que el proyecto exige antes de tocar interfaz.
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
