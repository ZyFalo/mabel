## 1. Verificar el hallazgo contra el código actual

- [ ] 1.1 Confirmar en `frontend/src/constants/llmWait.ts:13-35` y `:55-94` las cifras de Gemini, la afirmación de que producción no tiene arranque en frío y los cortes; en `utils/streamingStatus.ts:58-102` los textos y la cuenta atrás; en `utils/mabelStatus.ts:84-94` las reglas de la píldora
- [ ] 1.2 Confirmar las dos ramas del saludo: `pages/Chat.tsx:227` (contador con `isStreaming`), `:435-437` (saludo por JSON) y `:804-825` (indicador con 0 s); `pages/Voice.tsx:215-240` (saludo sin estado de espera)
- [ ] 1.3 Recorrer en una prueba desechable los segundos 0 a 180 con los helpers actuales y adjuntar la lista de textos por segundo (hilo, cuenta atrás y píldora): es la foto del defecto antes del arreglo
- [ ] 1.4 Medir en producción, con el usuario de solo lectura y solo agregados, las latencias del fine-tune desde el 2026-09-21 20:37 UTC por condición (primera de la sesión, tras más de 5 min sin tráfico, dentro de una conversación): N, mediana, p90 y máximo

## 2. Calibración con el motor activo

- [x] 2.1 **(PO)** Autorizar la medición controlada contra Modal fuera del horario del estudio: al menos 5 arranques en frío (cada uno tras más de 5 min sin tráfico) y 20 respuestas en caliente, a través del backend local. **Autorizada por el PO el 2026-09-26**: medición corta, fuera de las horas de uso; la corre la sesión de desarrollo con el acceso de `~/.mabel/modal.env`
- [ ] 2.2 Ejecutar la medición autorizada y registrar la distribución caliente y fría
- [ ] 2.3 Fijar en `llmWait.ts` los dos perfiles (cortes, objetivo de la cuenta atrás del caliente, tope del frío alineado con `LLM_TIMEOUT_MS`), con la medición, su fecha y su N en la cabecera; las cifras de Gemini quedan como historia

## 3. Los dos perfiles (prueba primero)

- [ ] 3.1 Usar la skill `frontend-design` para decidir la forma de la indicación gruesa del tiempo en frío y los textos del perfil frío
- [ ] 3.2 Escribir `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx` con los seis casos del spec `espera-del-modelo` y comprobar que hoy fallan
- [ ] 3.3 Implementar la elección de perfil por `llm.status`, la etapa que no retrocede, el perfil frío sin cuenta atrás por segundos y el `recheck()` al cruzar el corte anómalo del caliente, en `llmWait.ts`, `streamingStatus.ts`, `mabelStatus.ts` y `StreamingIndicator.tsx`
- [ ] 3.4 Reescribir en `utils/__pruebas__/avisos-de-espera.test.tsx` el caso «una tardanza anómala manda sobre el arranque en frío» para que valga solo en el perfil caliente, con el motivo en la prueba (cambio intencionado de comportamiento)
- [ ] 3.5 Ajustar el texto del estado caliente de `LlmStatusChip.tsx:57` a la medición nueva, si cambia el objetivo
- [ ] 3.6 vitest, tsc y ESLint con techo en verde
- [ ] 3.7 Mutaciones M1, M2, M3, M6 y M7; restaurar y `cmp`

## 4. La espera del saludo

- [ ] 4.1 Chat: contador con `isStreaming || awaitingFirstResponse`; el indicador, la etapa del avatar y la píldora leen ese contador
- [ ] 4.2 Voz: un estado de espera mientras se pide el saludo, que vean el avatar y la píldora, sin cambiar el micrófono
- [ ] 4.3 Escribir `frontend/e2e/espera-en-frio.spec.ts` con `page.clock`, `/llm/health` en `cold` y el saludo retrasado: los casos «el saludo en Chat escala mientras el modelo despierta», «el saludo en Voz se muestra como espera» y «un error del servidor corta la espera en frío con el aviso de siempre»; comprobar que ninguna cifra queda dentro de una región viva
- [ ] 4.4 vitest, tsc, ESLint, build y los e2e completos en verde
- [ ] 4.5 Mutaciones M4 y M5; restaurar y `cmp`

## 5. Comentarios y documentación

- [ ] 5.1 Corregir en el código las afirmaciones de que producción no tiene arranque en frío: `llmWait.ts:26-35`, `hooks/useLlmPrewarm.ts:4-12`, `utils/mabelStatus.ts:21-27` y `:90-93`, `components/chat/LlmStatusChip.tsx:23-27`, `components/chat/StreamingIndicator.tsx:14-16` y `utils/streamingStatus.ts:5-10`
- [ ] 5.2 Actualizar `docs/FRONTEND_COMPONENTS.md` (capas de espera) y, si cambia, la línea «UX wait layers» de `CLAUDE.md`, en el mismo commit
- [ ] 5.3 Marcar R2-4b en `docs/PLAN_DE_MITIGACION_2026-09-24.md` con el estado y el nombre de este cambio

## 6. Coste de mantener el modelo encendido

- [ ] 6.1 **(PO)** Confirmar en el panel de Modal que la configuración desplegada es la de `~/Desktop/Gemma4-Mabel/modal/mabel_app.py:74-82` (T4, `scaledown_window=300`, `min_containers=0`, `max_containers=2`, `max_inputs=10`), la tarifa vigente de la T4 y los créditos de la cuenta
- [x] 6.2 **(PO)** Dar el horario del estudio: días y horas de las sesiones. **Respondido el 2026-09-26**: aún sin definir; la estimación se da por hora encendida, para aplicarla cuando se sepa
- [ ] 6.3 Calcular el coste de las cuatro opciones del diseño con esas cifras, señalar la línea errónea de `docs/29-hosting-modal.md:267` del repositorio externo («$0.50/mes»), y entregar la tabla al PO
- [ ] 6.4 **(PO)** Decidir la opción. Si es (a) o (b), el mecanismo se implementa en el repositorio de Modal fuera de este cambio y aquí solo se registra el resultado

## 7. Cierre

- [ ] 7.1 Suites completas: vitest, tsc, ESLint con techo, build y los e2e (el cambio toca interfaz)
- [ ] 7.2 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 7.3 Commit en `release/testing` y push
- [ ] 7.4 **(PO)** Pedir el merge a `master` cuando quiera
- [ ] 7.5 **(PO)** Tras el despliegue, un arranque en frío real en producción: abrir el chat con una cuenta de estudiante tras más de 5 min sin tráfico, y anotar los textos vistos y la latencia
- [ ] 7.6 Seguimiento: re-medir las latencias del fine-tune tras la primera semana del estudio y ajustar los cortes si la muestra lo pide
