## 1. Verificar el hallazgo contra el código actual

- [x] 1.1 Confirmar en `frontend/src/constants/llmWait.ts:13-35` y `:55-94` las cifras de Gemini, la afirmación de que producción no tiene arranque en frío y los cortes; en `utils/streamingStatus.ts:58-102` los textos y la cuenta atrás; en `utils/mabelStatus.ts:84-94` las reglas de la píldora. **2026-09-26**, sobre `ca68279`: `llmWait.ts:13-35` calibra con 149 respuestas de Gemini (mediana 4,1 s, p90 7,4 s) y `:28-29` dice «Producción corre Gemini… y no tiene arranque en frío»; cortes 5/10/20/45 (`:55-60`), objetivo = `slow` = 10 s (`:72`), cifra desde `careful` = 5 s (`:84`), «ya casi» (`:94`). `streamingStatus.ts:70`: desde los 45 s, «…Si no llega, vuelve a intentarlo en un momento.»; cuenta atrás nula antes de 5 s, cifras de 5 a 9 s, «ya casi» de 10 a 19 s y nula desde 20 s (`:96`). `mabelStatus.ts:84-86`: desde 45 s «La respuesta está tardando demasiado», que manda sobre «Mabel está despertando…» (`:94`)
- [x] 1.2 Confirmar las dos ramas del saludo: `pages/Chat.tsx:227` (contador con `isStreaming`), `:435-437` (saludo por JSON) y `:804-825` (indicador con 0 s); `pages/Voice.tsx:215-240` (saludo sin estado de espera). **2026-09-26**: confirmadas; además la cara (`Chat.tsx:658`) y la píldora (`:701-706`) leían el mismo contador parado en 0 s. En Voz el estado se queda en `idle` y la píldora dice «Toca el micrófono para hablar» (o «Mabel está despertando…» si ya se sabía `cold`)
- [x] 1.3 Recorrer en una prueba desechable los segundos 0 a 180 con los helpers actuales y adjuntar la lista de textos por segundo (hilo, cuenta atrás y píldora): es la foto del defecto antes del arreglo. **2026-09-26**: en el anexo, «Antes del arreglo». Prueba desechable no versionada (copia en el directorio del equipo, `foto-antes.test.ts.txt`, y un `.tsv` por recorrido). Defecto confirmado: en frío, «vuelve a intentarlo» desde el segundo 45; el saludo en Chat, fijo en «Mabel está pensando…» con cara 0 durante los 180 s; en Voz, «Toca el micrófono para hablar» durante todo el saludo
- [x] 1.4 Medir en producción, con el usuario de solo lectura y solo agregados, las latencias del fine-tune desde el 2026-09-21 20:37 UTC por condición (primera de la sesión, tras más de 5 min sin tráfico, dentro de una conversación): N, mediana, p90 y máximo. **Hecha por el orquestador el 2026-09-26**: 8 respuestas del fine-tune entre el 2026-09-21 20:37 UTC y el 2026-09-23 21:10 UTC (`latency_ms`, respuesta completa). Primera de la sesión: n = 1, 138,9 s. Tras más de 5 min sin tráfico: n = 2, 33,6 y 66,4 s. Dentro de la conversación: n = 5, mediana 0,8 s y máximo 1,3 s. Ningún mensaje del estudiante quedó sin respuesta

## 2. Calibración con el motor activo

- [x] 2.1 **(PO)** Autorizar la medición controlada contra Modal fuera del horario del estudio: al menos 5 arranques en frío (cada uno tras más de 5 min sin tráfico) y 20 respuestas en caliente, a través del backend local. **Autorizada por el PO el 2026-09-26**: medición corta, fuera de las horas de uso; la corre la sesión de desarrollo con el acceso de `~/.mabel/modal.env`
- [x] 2.2 Ejecutar la medición autorizada y registrar la distribución caliente y fría. **Hecha por el orquestador el 2026-09-26**, entre las 11:00 y las 11:46 hora de Bogotá: Mabel-Gemma4-E4B Q4_K_M sobre T4, backend local con `LLM_TIMEOUT_MS=180000`, mensajes de chat por SSE sin vocabulario de riesgo.
  - Caliente, N = 19, dentro de una conversación. Primera palabra: mínimo 0,47, mediana 7,71, p90 13,02 y máximo 15,12 s. Es bimodal: 9 de 19 por debajo de 1 s y 10 entre 7,7 y 15,1 s. Respuesta completa: mediana 9,11, p90 17,24 y máximo 37,35 s.
  - Frío, N = 5, cada uno tras más de 7 min sin tráfico. Primera palabra desde el primer envío: 155,6 · 141,1 · 201,2 · 139,4 · 146,0 s (mediana 146,0, máximo 201,2). En el primero, el backend cortó a los 86 s con el error del adaptador y hubo que reenviar; los otros cuatro llegaron sin error. 201 s supera los 180 s de `LLM_TIMEOUT_MS` porque ese plazo es por intento.
- [x] 2.3 Fijar en `llmWait.ts` los dos perfiles (cortes, objetivo de la cuenta atrás del caliente, tope del frío alineado con `LLM_TIMEOUT_MS`), con la medición, su fecha y su N en la cabecera; las cifras de Gemini quedan como historia. **2026-09-26**:
  - Caliente: `careful` 5 s, entre los dos modos. `slow` 14 s, que es también el objetivo de la cuenta atrás: el p90 redondeado hacia arriba. `unusual` 20 s, por encima de todo lo medido y punto del `recheck()`. `stalled` 45 s, por encima incluso de la respuesta completa más lenta.
  - Frío: `stillWaking` 60 s; tramo 139-201 s, de donde sale la indicación «2–3 min»; tope 210 s.
  - **Desviación, por indicación del orquestador:** el tope NO sigue a `LLM_TIMEOUT_MS`, que es por intento; es el arranque más lento medido con margen. Queda explicado en `COLD_WAIT_SECONDS.cap`, en el diseño («La medición y lo que cambió al implementar») y en el spec.
  - Gemini queda en la cabecera como HISTORIA.

## 3. Los dos perfiles (prueba primero)

- [x] 3.1 Usar la skill `frontend-design` para decidir la forma de la indicación gruesa del tiempo en frío y los textos del perfil frío. **2026-09-26**, sin salir del sistema D-25 («cuaderno de bienestar»): contención, sin colores nuevos y un único gesto nuevo.
  - Textos del hilo: «Mabel está despertando. Esta primera respuesta puede tardar más de lo habitual.» y, pasado el minuto, «Mabel sigue despertando. La primera vez es la más lenta; después responde rápido.». En la píldora, «Mabel está despertando…» y «Mabel sigue despertando…».
  - Indicación gruesa fija (`COLD_WAIT_HINT`, «2–3 min») en el hueco de la cuenta atrás, con `aria-hidden` y fuera de la región viva. Descartadas la cuenta atrás en minutos y la barra asintótica (diseño, decisión 4). **Corregida tras la validación (8.1):** rotulada «suele tardar 2–3 min», callada cuando deja de ser cierta, y con la duración dicha una vez en palabras.
  - En frío los tres puntos respiran a la mitad de ritmo.
  - La indicación de tiempo pasa a `--ink-500` para que se lea.
- [x] 3.2 Escribir `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx` con los seis casos del spec `espera-del-modelo` y comprobar que hoy fallan. **2026-09-26**:
  - Los seis casos del spec, con «la región viva cambia pocas veces» sobre cinco recorridos y las dos variantes, más cuatro propios: una espera nueva empieza de cero, dos del `recheck()` y ningún texto del frío con cifras. En total, 19 pruebas. (Corregido tras la validación: la primera versión decía «cinco propios».)
  - Recorren segundo a segundo, con reloj falso, el mismo gancho que usan Chat y Voz.
  - Contra un gancho provisional que reproducía el comportamiento de hoy (solo segundos y perfil caliente), cayeron 7 de 19, entre ellas las cinco primeras del spec.
  - La de accesibilidad pasaba ya: es una guarda, y M6 demuestra que muerde.
- [x] 3.3 Implementar la elección de perfil por `llm.status`, la etapa que no retrocede, el perfil frío sin cuenta atrás por segundos y el `recheck()` al cruzar el corte anómalo del caliente, en `llmWait.ts`, `streamingStatus.ts`, `mabelStatus.ts` y `StreamingIndicator.tsx`. **2026-09-26**:
  - En `llmWait.ts`: el bloque de cifras más `WaitStage`, `WAIT_STAGE_ORDER`, `waitProfileFor`, `waitStageFor`, `laterStage`, `thinkingStageFor` y `advanceWait`, pura.
  - Textos por etapa en `streamingStatus.ts` y `mabelStatus.ts` (`waitStage`). `stage` y la respiración lenta en `StreamingIndicator.tsx`.
  - Gancho nuevo, `hooks/useEsperaDelModelo.ts`: la etapa y la cara se ajustan durante el render; el `recheck()` va en un efecto, una vez por tramo caliente.
  - Decisión propia: el reloj del caliente empieza cuando el modelo está listo (`warmSince`). Diseño, decisión 1.
- [x] 3.4 Reescribir en `utils/__pruebas__/avisos-de-espera.test.tsx` el caso «una tardanza anómala manda sobre el arranque en frío» para que valga solo en el perfil caliente, con el motivo en la prueba (cambio intencionado de comportamiento). **2026-09-26**: ahora se llama «una tardanza anómala se dice como tal, pero solo con el modelo caliente». Comprueba que con el modelo `cold` a los 45 s la píldora dice «despertando» y no «demasiado», y lleva el motivo escrito
- [x] 3.5 Ajustar el texto del estado caliente de `LlmStatusChip.tsx:57` a la medición nueva, si cambia el objetivo. **2026-09-26**: el objetivo cambió (10 → 14 s) y el texto ya lo interpola desde `TYPICAL_WAIT_SECONDS`: «…casi todas las respuestas llegan en menos de 14 segundos», cierto con p90 = 13,0 s. No hizo falta tocar la línea. Sí se corrigió el comentario de `:23-27` (5.1)
- [x] 3.6 vitest, tsc y ESLint con techo en verde. **2026-09-26**: vitest pasa de 383 a 402 (40 archivos), tsc sin errores y ESLint con 20 avisos, los mismos 20 de la línea base (techo 20). Además, `cuenta-atras-de-espera.test.tsx` cambió sus segundos literales por constantes, con las mismas afirmaciones a los valores de entonces, para que recalibrar no obligue a tocar pruebas
- [x] 3.7 Mutaciones M1, M2, M3, M6 y M7; restaurar y `cmp`. **2026-09-26**: diez casos en `mutar.py`, corridos dos veces (con las cifras provisionales y con las medidas); todos caen con su mensaje y quedan restaurados idénticos. Casos en `equipo/espera-en-frio/casos-grupo3.json`.
  - M1 (perfil siempre caliente): cae «con el modelo frío…», con «…el hilo no dice que Mabel despierta», y seis más.
  - M2 (el frío con los cortes del caliente): cae «en frío, ningún texto da la espera por fallida…», con «el hilo da la espera por fallida en el segundo 45».
  - M3 (cuenta atrás por segundos en frío): cae «en frío no hay cuenta atrás por segundos…».
  - M6, la cifra dentro de la región viva, en tres variantes: la tarjeta cae en las 5 «región viva cambia pocas veces (card)» y en «la cifra queda fuera de la región viva (card)»; `inline` cae en las 5 (inline) y en su caso del bloque.
  - M7 (recalcular la etapa al cambiar de perfil): cae «…la etapa no retrocede», con «el hilo volvió a una etapa anterior».
  - Tres propias: M8 (sin `recheck()`), M9 (el reloj del caliente contra toda la espera: «la espera se dio por fallida 0 s después de que el modelo estuviera listo») y M10 (la cara sin máximo: «la cara se relajó»).

## 4. La espera del saludo

- [x] 4.1 Chat: contador con `isStreaming || awaitingFirstResponse`; el indicador, la etapa del avatar y la píldora leen ese contador. **2026-09-26**: `useEsperaDelModelo({ activa: isStreaming || awaitingFirstResponse, … })`; el indicador lee `espera.segundos` y `espera.etapa`, la cara `espera.cara` y la píldora `waitStage: espera.etapa`
- [x] 4.2 Voz: un estado de espera mientras se pide el saludo, que vean el avatar y la píldora, sin cambiar el micrófono. **2026-09-26**:
  - `setState('thinking')` mientras se pide el saludo, y un `finally` que vuelve a reposo si seguía en la espera.
  - **Corregida por la decisión del PO del 2026-09-26**, que manda sobre «sin cambiar el micrófono»: el micrófono espera al saludo, porque «Hablar» se deshabilita con Mabel pensando, y la píldora dice por qué.
  - Además, por indicación del orquestador (Cloudflare corta el saludo JSON a los 125 s): si el saludo falla, Voz avisa como el chat. Antes ese fallo era silencioso.
- [x] 4.3 Escribir `frontend/e2e/espera-en-frio.spec.ts` con `page.clock`, `/llm/health` en `cold` y el saludo retrasado: los casos «el saludo en Chat escala mientras el modelo despierta», «el saludo en Voz se muestra como espera» y «un error del servidor corta la espera en frío con el aviso de siempre»; comprobar que ninguna cifra queda dentro de una región viva. **2026-09-26**:
  - Los tres casos, y dos más que pidió el orquestador: «un saludo que el proxy corta termina la espera en Chat con el aviso de siempre» y «…en Voz con aviso», con el 524 a los 125 s.
  - `page.clock.install()` antes de navegar y `fastForward`. Las respuestas se retienen en Node hasta que la prueba las suelta.
  - Las cifras se importan de `src/constants/llmWait.ts`. En la primera versión, tres de los cinco casos comprobaban que ninguna región viva lleva cifras mientras se espera, no «cada caso» como decía esta evidencia; tras la validación lo comprueban los seis casos que hay ahora (tarea 8.3).
  - Contra el código de hoy, la de Voz cortada por el proxy cayó («el saludo cortado no avisó en Voz») y la de Chat pasó, porque Chat ya avisaba.
- [x] 4.4 vitest, tsc, ESLint, build y los e2e completos en verde. **2026-09-26**: vitest 402, tsc sin errores, ESLint 20 (techo 20) y build correcto. E2e completas: 127 de 127 (las 122 de antes y las 5 nuevas) en 4,2 min, con el código final, entre las 11:56 y las 12:00. Tuve el cerrojo de 11:40 a 12:00
- [x] 4.5 Mutaciones M4 y M5; restaurar y `cmp`. **2026-09-26**, a mano, con copia de respaldo, la e2e afectada, restauración y `cmp`; todas quedan restauradas idénticas. Logs en `equipo/espera-en-frio/e2e-M*.log`.
  - M4 (`activa: isStreaming`): cae «el saludo en Chat escala…» con «el saludo no escala: el contador no cuenta».
  - M5 (Voz sin `setState('thinking')`): cae «el saludo en Voz se muestra como espera» con «se puede hablar encima de un saludo que no llegó».
  - Las dos se repitieron con el código final.
  - M5b (Voz sin el aviso): cae «…proxy corta… en Voz con aviso» con «el saludo cortado no avisó en Voz».
  - M5c (sin la vuelta a reposo): cae «el saludo en Voz se muestra como espera», porque «Hablar» no vuelve.
  - Tope a 45 s, que es el corte de Gemini: cae «un error del servidor corta la espera en frío…», porque a los 85 s el hilo decía «vuelve a intentarlo».

## 5. Comentarios y documentación

- [x] 5.1 Corregir en el código las afirmaciones de que producción no tiene arranque en frío: `llmWait.ts:26-35`, `hooks/useLlmPrewarm.ts:4-12`, `utils/mabelStatus.ts:21-27` y `:90-93`, `components/chat/LlmStatusChip.tsx:23-27`, `components/chat/StreamingIndicator.tsx:14-16` y `utils/streamingStatus.ts:5-10`. **2026-09-26**: corregidas las seis. Fuera de la lista, pero con la misma afirmación falsa o con los cortes que cambian, también los comentarios de `components/voice/LayeredMabelAvatar.css` y `LayeredMabelAvatar.tsx`; solo comentarios
- [x] 5.2 Actualizar `docs/FRONTEND_COMPONENTS.md` (capas de espera) y, si cambia, la línea «UX wait layers» de `CLAUDE.md`, en el mismo commit. **2026-09-26**:
  - `FRONTEND_COMPONENTS.md`: `LlmStatusChip`, `StreamingIndicator`, el avatar, `useElapsedSeconds`, la sección nueva `useEsperaDelModelo`, `useLlmPrewarm`, `streamingStatus.ts`, el árbol y los cambios recientes.
  - `CLAUDE.md`: hooks, utils, `constants/llmWait.ts`, «UX wait layers», `LLM_TIMEOUT_MS` (es por intento) y la duración del arranque en frío en los criterios de éxito.
  - `DEPLOY_RUNBOOK.md`: lo que se ve con el modelo en frío.
  - `TESTING_STRATEGY.md`: la fila de la e2e nueva.
  - Los recuentos de pruebas de `CLAUDE.md` y `TESTING_STRATEGY.md` quedan para el orquestador al integrar: ③ cambia la misma línea.
- [x] 5.3 Marcar R2-4b en `docs/PLAN_DE_MITIGACION_2026-09-24.md` con el estado y el nombre de este cambio. **2026-09-26**: marcados R2-4b (última columna) y la fila ⑤, como implementados en su rama; quedan pendientes la revisión, el commit en `release/testing`, el merge, el coste de Modal y la comprobación en producción

## 6. Coste de mantener el modelo encendido

- [x] 6.1 **(PO)** Confirmar en el panel de Modal que la configuración desplegada es la de `~/Desktop/Gemma4-Mabel/modal/mabel_app.py:74-82` (T4, `scaledown_window=300`, `min_containers=0`, `max_containers=2`, `max_inputs=10`), la tarifa vigente de la T4 y los créditos de la cuenta. **Sin objeto tras la 6.4** (el PO eligió (d) el 2026-09-26): la tarifa de la T4 se confirmó en la página pública de Modal (0,000164 $/s); la configuración desplegada se leyó de `/props` (4 ranuras de 8192 fichas, llama.cpp b9294), ver `docs/CAPACIDAD_MODAL_2026-09-26.md` de ⑦
- [x] 6.2 **(PO)** Dar el horario del estudio: días y horas de las sesiones. **Respondido el 2026-09-26**: aún sin definir; la estimación se da por hora encendida, para aplicarla cuando se sepa
- [x] 6.3 Calcular el coste de las cuatro opciones del diseño con esas cifras, señalar la línea errónea de `docs/29-hosting-modal.md:267` del repositorio externo («$0.50/mes»), y entregar la tabla al PO. **Hecho el 2026-09-26** por el orquestador: T4 0,000164 $/s (0,59 $/h) más CPU (0,0000131 $/núcleo·s) y memoria (0,00000222 $/GiB·s) ≈ 0,63 $ por hora encendida; (a) siempre ≈ 455 $/mes; (b) horario del estudio 0,63 $/h (40 h ≈ 25 $); (c) precalentado ≈ 0,05 $ por vez; (d) 0 $. Créditos: Starter 30 $/mes, Team 100 $/mes. La línea «$0.50/mes» del repositorio externo no cuadra con su propia tarifa (720 h × 0,59 ≈ 425 $)
- [x] 6.4 **(PO)** Decidir la opción. Si es (a) o (b), el mecanismo se implementa en el repositorio de Modal fuera de este cambio y aquí solo se registra el resultado. **Decidido por el PO el 2026-09-26: (d) no hacer nada.** Sin mantener el modelo encendido: el primer mensaje tras más de 5 min sin tráfico espera el arranque en frío (139-201 s medidos) con el perfil frío de este cambio, y el reintento con plazo total que entra en ⑦ evita que falle a los 86 s

## 7. Cierre

- [x] 7.1 Suites completas: vitest, tsc, ESLint con techo, build y los e2e (el cambio toca interfaz). **2026-09-26**, con el código final: vitest 402 de 402 (40 archivos), tsc sin errores, ESLint 20 (techo 20), build correcto y e2e 127 de 127
- [x] 7.2 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos. **Hecho el 2026-09-26** por un equipo aparte (workflow `validar-cambio`, run `wf_6a06d247-1d1`: corrección y alcance, pruebas y mutaciones, convenciones y OpenSpec, interfaz y accesibilidad, con un verificador escéptico por dimensión): 14 hallazgos confirmados, resueltos en `24c58f6` con dos decisiones del orquestador (la indicación del frío es la duración típica y se calla pasado `usualMax`; un fallo del caliente cede ante el frío descubierto tarde); 5 refutados
- [x] 7.3 Commit en `release/testing` y push. **Hecho el 2026-09-26**: los dos commits de la rama del implementador (`485e7e4`, `24c58f6`), en uno solo sobre ③, con los recuentos combinados en `CLAUDE.md` y `TESTING_STRATEGY.md`. En el checkout principal, con ③ y ⑤ juntos: 705 pytest (Python 3.11), 415 vitest, tsc, ESLint (20 avisos, el techo), build y las 128 e2e en verde, sin ningún 5xx en el backend
- [x] 7.4 **(PO)** Pedir el merge a `master` cuando quiera. **Pedido la noche del 2026-09-26**: merge `2a0ef0f`, junto con ③. Activo en Railway, `/health` en 200 y el JS servido trae los textos del perfil frío («sigue despertando»)
- [ ] 7.5 **(PO)** Tras el despliegue, un arranque en frío real en producción: abrir el chat con una cuenta de estudiante tras más de 5 min sin tráfico, y anotar los textos vistos y la latencia
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
- [ ] 7.6 Seguimiento: re-medir las latencias del fine-tune tras la primera semana del estudio y ajustar los cortes si la muestra lo pide
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.

## 8. Correcciones de la validación (2026-09-26)

El equipo validador confirmó 14 hallazgos (`equipo/espera-en-frio/validacion-resultado.json`), y el orquestador tomó dos decisiones. Todo va en un commit nuevo sobre `485e7e4`.

- [x] 8.1 **Decisión 1: la indicación del frío dice cuánto suele durar** (C1, P3, I1; y la mejora recomendada, I2).
  - `COLD_WAIT_HINT` pasa a ser «suele tardar 2–3 min». `waitCountdownLabel` recibe el perfil y la calla en tres casos: pasado `COLD_WAIT_SECONDS.usualMax`, con el modelo ya listo y mientras está en pantalla el texto de «despertando».
  - Ese texto dice ahora la duración una sola vez, en palabras y sin cifras: «Esta primera respuesta suele tardar entre dos y tres minutos» (`COLD_WAIT_IN_WORDS`, sacado de las mismas constantes). Por eso la indicación no se repite a su lado, con cifras, y aparece con «sigue despertando». Decisión propia, tomada con `frontend-design`.
  - Reescritos el requisito 3 del spec (con escenarios a los 150 s, a los 180 s, pasado `usualMax` y con el modelo listo), el 5 (la duración en palabras), la proposal y la decisión 4 del design.
  - Pruebas: cinco nuevas en `espera-en-frio.test.tsx`.
- [x] 8.2 **Decisión 2: el fallo del caliente cede ante el frío** (C2).
  - En `advanceWait`, si el perfil pasa de caliente a frío con la etapa en `stalled`, la espera pasa a la etapa del frío que toca por el tiempo transcurrido, y la cara con ella.
  - La excepción queda escrita en los requisitos 1 y 2 del spec y en la decisión 3 del design.
  - Pruebas: los recorridos `{0: 'warm'|'down'|'unknown', 50: 'cold'}`, más dos recorridos nuevos en «la región viva cambia pocas veces». El recuento cuenta ahora antes del tope, porque este camino tiene seis textos antes del tope y el aviso del tope, que termina la espera, sería el séptimo (decisión 9 de implementación del design).
  - Mutaciones, las de vitest con `mutar.py` (`casos-validacion.json`, log `mutaciones-validacion-implementador.log`); todas caen con su mensaje y quedan restauradas idénticas:
    - M14 (sin la excepción) cae en los tres casos del frío descubierto tarde.
    - Repetidas con el código nuevo: M1, M2, M3, M6 (tarjeta e `inline`), M7, M8, M9 y M10.
    - Nuevas: M11 (P-M11: el recorrido sin perfil ni `warmSince`), M12 (frío pegajoso), M13 y M13b (`down` o `unknown` como frío), M15 (indicación pasado lo medido), M16 (indicación con el modelo listo), M17 (indicación repetida al despertar), M19 (sin rótulo) y M20 (sin la duración en palabras).
    - En e2e, a mano con respaldo y `cmp`: M18 (micrófono habilitado durante la comprobación) cae en «en Voz, el micrófono espera desde que se abre…»; M4 y M5 repetidas caen en sus casos.
- [x] 8.3 **Pruebas que faltaban.**
  - P1: el caso «si el modelo pasa de frío a caliente…» comprueba ahora, con un espía en `recheck` y sin primera palabra, tres cosas: que el reloj del caliente cuenta desde `warmSince`, que hay una sola comprobación en `despierta + unusual` y que en `despierta + stalled` se ve «vuelve a intentarlo». P-M11 y el frío pegajoso, que sobrevivían, ahora caen.
  - P2: dos casos, con `down` y con `unknown`, que usan el perfil caliente. P-M14 caía sin que nada lo notara; ahora lo detecta M13.
  - e2e:
    - El saludo en Chat comprueba la duración en palabras y la indicación a partir del minuto.
    - Los casos del proxy comprueban también que ninguna región viva lleva cifras (D7): ahora los seis casos de la e2e lo comprueban.
    - Caso nuevo de I3.
- [x] 8.4 **Voz (I3).**
  - `comprobandoSaludo`: «Hablar» deshabilitado desde el montaje hasta saber si habrá saludo, con la guarda también en `handleMicToggle`. Mientras tanto, la píldora muestra una espera en lugar de «Toca el micrófono para hablar».
  - El `finally` solo devuelve a reposo la espera que marcó el saludo (ref `saludoEnCurso`, que un mensaje desactiva).
  - La e2e nueva cayó con el código anterior («se puede hablar antes de saber si habrá saludo») y pasa ahora.
- [x] 8.5 **Idioma** (P4, D5): `from`/`to` en `coldWaitHint`; `shownStage` en `waitCountdownLabel`, porque `stage` ya es el parámetro; `stage` en `getMabelState`; y `fallback` en el saludo de Voz, como en Chat.
- [x] 8.6 **Documentación y comentarios** (C3, D1, P5, D3, I4, D4 y D7):
  - `docs/TESTING_STRATEGY.md` §7: puntos 6 y 10.
  - `docs/TECH_STACK.md`: la línea 15, §5.2, §8.4 y §9.1, con la firma con `stage` y `profile`, los dos perfiles y la remisión a `constants/llmWait.ts` en lugar de la tabla.
  - `docs/LOCAL_DEV_SETUP.md`: la duración del arranque en frío.
  - `docs/DEPLOY_RUNBOOK.md`: §6.1 y las dos filas de §6.2 con «90 s».
  - `docs/BACKEND_SERVICES.md`: las constantes del adaptador.
  - `docs/FRONTEND_COMPONENTS.md` y `CLAUDE.md`: la indicación, la excepción y el micrófono de Voz.
  - Comentarios: `LayeredMabelAvatar.css` y `.tsx` remiten a `llmWait.ts` sin repetir cifras de Gemini; `Chat.tsx` (el «hasta 90 s»); `streamingStatus.ts`; y los comentarios de prueba que nacían falsos en `cuenta-atras-de-espera.test.tsx`, `avisos-de-espera.test.tsx` y la cabecera de la e2e.
  - Erratas de la evidencia en la 3.2 y la 4.3.
  - Los recuentos de pruebas de `CLAUDE.md` y `TESTING_STRATEGY.md` quedan como estaban: los ajusta el orquestador al integrar ③ y ⑤.
- [x] 8.7 Suites. vitest 415 de 415 (40 archivos; eran 402), tsc sin errores, ESLint con los mismos 20 avisos (techo 20), build correcto y prettier limpio en mis archivos. E2e con el cerrojo (de 12:59 a 13:08): las de la espera y de Voz, 15 de 15, y la serie completa, 128 de 128 (eran 127).

## Anexo: recorridos por segundo (plan de validación)

Cada fila es un tramo de segundos en que no cambia nada. Juntos, los tramos dan el texto de cada segundo. El hilo y la píldora son regiones vivas; la indicación de tiempo va fuera, con `aria-hidden`. Hay copia en `.tsv`, segundo a segundo, en el directorio del equipo (`equipo/espera-en-frio/antes-*.tsv` y `despues-*.tsv`).

### Antes del arreglo (`ca68279`, segundos 0 a 180)

**Mensaje, modelo caliente**

| Segundos | Hilo | Cuenta atrás | Píldora | Cara |
|---|---|---|---|---|
| 0-4 | Mabel está pensando… | — | Mabel está pensando… | 0 |
| 5 · 6 · 7 · 8 · 9 | Mabel está pensando una respuesta cuidadosa… | 5 s · 4 s · 3 s · 2 s · 1 s | Mabel está pensando una respuesta cuidadosa… | 1 |
| 10-19 | Mabel se está tomando más tiempo del habitual… | ya casi | Mabel está pensando una respuesta cuidadosa… | 2 |
| 20-44 | La respuesta está tardando. Mabel sigue trabajando en ella. | — | Mabel se está tomando más tiempo del habitual… | 3 |
| 45-180 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Mensaje, modelo en frío**

| Segundos | Hilo | Cuenta atrás | Píldora | Cara |
|---|---|---|---|---|
| 0-4 | Mabel está pensando… | — | Mabel está despertando… | 0 |
| 5 · 6 · 7 · 8 · 9 | Mabel está pensando una respuesta cuidadosa… | 5 s · 4 s · 3 s · 2 s · 1 s | Mabel está despertando… | 1 |
| 10-19 | Mabel se está tomando más tiempo del habitual… | ya casi | Mabel está despertando… | 2 |
| 20-44 | La respuesta está tardando. Mabel sigue trabajando en ella. | — | Mabel se está tomando más tiempo del habitual… | 3 |
| 45-180 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Saludo en Chat, modelo en frío** (el contador no corre)

| Segundos | Hilo | Cuenta atrás | Píldora | Cara |
|---|---|---|---|---|
| 0-180 | Mabel está pensando… | — | Mabel está despertando… | 0 |

**Saludo en Voz** (sin estado de espera; micrófono habilitado)

| Segundos | Píldora con el modelo caliente | Píldora con el modelo en frío |
|---|---|---|
| 0-180 | Toca el micrófono para hablar | Mabel está despertando… |

### Después del arreglo y de las correcciones de la validación (cifras medidas, segundos 0 al tope de 210)

**Mensaje, modelo caliente**

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-4 | Mabel está pensando… | — | Mabel está pensando… | 0 |
| 5 · 6 · … · 13 | Mabel está pensando una respuesta cuidadosa… | 9 s · 8 s · … · 1 s (uno por segundo) | Mabel está pensando una respuesta cuidadosa… | 1 |
| 14-19 | Mabel se está tomando más tiempo del habitual… | ya casi | Mabel está pensando una respuesta cuidadosa… | 2 |
| 20-44 | La respuesta está tardando. Mabel sigue trabajando en ella. | — | Mabel se está tomando más tiempo del habitual… | 3 |
| 45-210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Mensaje, modelo en frío**

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-59 | Mabel está despertando. Esta primera respuesta suele tardar entre dos y tres minutos. | — | Mabel está despertando… | 2 |
| 60-201 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | suele tardar 2–3 min | Mabel sigue despertando… | 3 |
| 202-209 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | — | Mabel sigue despertando… | 3 |
| 210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Saludo en Chat, modelo en frío** (el primer sondeo llega a los 2 s)

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-1 | Mabel está pensando… | — | Mabel está pensando… | 0 |
| 2-59 | Mabel está despertando. Esta primera respuesta suele tardar entre dos y tres minutos. | — | Mabel está despertando… | 2 |
| 60-201 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | suele tardar 2–3 min | Mabel sigue despertando… | 3 |
| 202-209 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | — | Mabel sigue despertando… | 3 |
| 210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Saludo en Voz, modelo en frío** («Hablar» deshabilitado desde que se abre la pantalla hasta que llega el saludo)

| Segundos | Píldora | Cara |
|---|---|---|
| 0-59 | Mabel está despertando… | 2 |
| 60-209 | Mabel sigue despertando… | 3 |
| 210 | La respuesta está tardando demasiado | 3 |

**Frío descubierto por el `recheck()`** (caliente hasta el segundo 22)

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-19 | como en «Mensaje, modelo caliente» | como allí | como allí | 0 → 2 |
| 20-21 | La respuesta está tardando. Mabel sigue trabajando en ella. | — | Mabel se está tomando más tiempo del habitual… | 3 |
| 22-59 | Mabel está despertando. Esta primera respuesta suele tardar entre dos y tres minutos. | — | Mabel está despertando… | 3 |
| 60-201 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | suele tardar 2–3 min | Mabel sigue despertando… | 3 |
| 202-209 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | — | Mabel sigue despertando… | 3 |
| 210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Frío descubierto tarde** (caliente hasta el segundo 50; con `down` en vez de `warm` el hilo es el mismo y la píldora dice «Mabel no está disponible ahora» hasta el 49)

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-44 | como en «Mensaje, modelo caliente» | como allí | como allí | 0 → 3 |
| 45-49 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |
| 50-59 | Mabel está despertando. Esta primera respuesta suele tardar entre dos y tres minutos. | — | Mabel está despertando… | 2 |
| 60-201 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | suele tardar 2–3 min | Mabel sigue despertando… | 3 |
| 202-209 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | — | Mabel sigue despertando… | 3 |
| 210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

**Frío que despierta a los 150 s** (el reloj del caliente empieza ahí)

| Segundos | Hilo | Indicación de tiempo | Píldora | Cara |
|---|---|---|---|---|
| 0-59 | Mabel está despertando. Esta primera respuesta suele tardar entre dos y tres minutos. | — | Mabel está despertando… | 2 |
| 60-149 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | suele tardar 2–3 min | Mabel sigue despertando… | 3 |
| 150-194 | Mabel sigue despertando. La primera vez es la más lenta; después responde rápido. | — | Mabel sigue despertando… | 3 |
| 195-210 | Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento. | — | La respuesta está tardando demasiado | 3 |

Cambios de la región viva antes del tope: caliente, 4; en frío, 1; saludo en frío, 2; frío descubierto por el `recheck()`, 5; frío descubierto tarde, 6 (el máximo que admite el spec); frío que despierta, 2. La copia segundo a segundo de estos recorridos está en `equipo/espera-en-frio/validacion-despues-*.tsv`.
