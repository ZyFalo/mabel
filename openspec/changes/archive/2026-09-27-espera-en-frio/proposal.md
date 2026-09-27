## Why

Los avisos que acompañan la espera de una respuesta están calibrados para un motor sin arranque en frío. `frontend/src/constants/llmWait.ts:13-35` toma sus cortes de 149 respuestas de Gemini medidas el 2026-09-21 (mediana 4,1 s, p90 7,4 s) y afirma que «producción corre Gemini… y no tiene arranque en frío». Desde el 2026-09-21 a las 20:37 UTC el proveedor activo es `mabel_gemma4` en Modal, y el PO confirmó el 2026-09-24 que el estudio corre con él. Con el fine-tune, en producción medimos arranques en frío de 88 y 139 s (2 de 8 respuestas) contra un tope de 180 s.

Durante esas esperas la interfaz le dice al estudiante, a partir del segundo 45, que algo va mal y que lo vuelva a intentar (`utils/streamingStatus.ts:70`, `utils/mabelStatus.ts:84-86`), cuando el modelo simplemente está arrancando. Y en el saludo inicial, la espera más probable en frío porque es la primera llamada de la sesión, el aviso ni siquiera escala: el contador de Chat solo cuenta durante `isStreaming` (`pages/Chat.tsx:227`), que el saludo nunca activa, y Voz no muestra ningún estado de espera mientras lo genera. Hay que arreglarlo antes de que entren los 30 estudiantes.

La segunda parte responde a una decisión del PO del 2026-09-25: medir cuánto cuesta mantener Mabel-Gemma4 encendido en Modal durante las sesiones del estudio, para decidir con la cifra.

Hallazgo: R2-4b, la «consecuencia en la interfaz» de R2-4 en `docs/AUDITORIA_CODIGO_2026-09-24.md` §3. Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md`, fila R2-4b.

## What Changes

- **Dos perfiles de espera**, el del modelo caliente y el del arranque en frío, elegidos por el estado vivo del modelo que ya llega de `/api/v1/llm/health` (`warm`/`cold`) y calibrados con una medición del motor activo, no con la de Gemini.
- **En el arranque en frío, ningún aviso da la espera por fallida antes del tope**: el texto explica que Mabel está despertando y que esta primera respuesta puede tardar, sin «vuelve a intentarlo» antes de que el servidor responda con error o se alcance el tope.
- **Sin cuenta atrás por segundos en frío**: como mucho, una indicación gruesa de cuánto suele durar un arranque, rotulada como tal («suele tardar…»), que nunca queda fija en «ya casi» ni en un cero y que se calla cuando deja de ser cierta. La misma duración se dice una vez, en palabras, en el texto que se anuncia. (Corregido tras la validación del 2026-09-26: la primera versión decía «del tiempo restante», que un «2–3 min» fijo no es.)
- **La espera del saludo cuenta y escala** igual que la de un mensaje, en Chat y en Voz.
- **El lector de pantalla recibe solo los cambios de etapa**, pocos en toda la espera; ninguna cifra dentro de una región viva.
- **Una estimación del coste** de mantener el modelo encendido en el horario del estudio, con sus alternativas, para que el PO decida.
- **Los comentarios de código** que afirman que producción no tiene arranque en frío se corrigen donde están.

## Capabilities

### New Capabilities
- `espera-del-modelo`: lo que la interfaz le cuenta al estudiante mientras espera una respuesta de Mabel (textos por etapa, cuenta atrás, estado del avatar y accesibilidad), y de qué medición salen sus cortes.

### Modified Capabilities
<!-- Ninguna: no existe spec de la espera. -->

## Impact

- `frontend/src/constants/llmWait.ts`, `frontend/src/utils/streamingStatus.ts`, `frontend/src/utils/mabelStatus.ts`, `frontend/src/components/chat/StreamingIndicator.tsx`, `frontend/src/components/chat/LlmStatusChip.tsx` (texto del estado caliente), `frontend/src/pages/Chat.tsx` y `frontend/src/pages/Voice.tsx`; comentarios de `frontend/src/hooks/useLlmPrewarm.ts`.
- Pruebas nuevas en `frontend/src/utils/__pruebas__/` y un e2e nuevo; `utils/__pruebas__/avisos-de-espera.test.tsx` cambia a propósito en el caso que hoy fija que «una tardanza anómala manda sobre el arranque en frío».
- Sin cambios en el backend, la base de datos ni el contrato de `/llm/health`.
- La estimación de coste se apoya en la configuración de Modal (`~/Desktop/Gemma4-Mabel/modal/mabel_app.py:74-82`, repositorio externo) y la confirma el PO.

## Ventana y orden

Ventana A. No depende de otros cambios salvo de `red-de-pruebas-y-ci`, que va primero. La cifra de coste también le sirve a `seguridad-del-estudiante`, que mide la capacidad de Modal.

## Decisiones del PO que aplica

- 2026-09-24: el estudio corre con Mabel-Gemma4 (fine-tune en Modal).
- 2026-09-25: recalibrar la espera y medir el coste de mantener el modelo encendido en el horario del estudio; decide el PO con la cifra.
- 2026-09-25: formalizar en OpenSpec y desplegar cada cambio por separado.

## Qué NO se hace

- **No se tocan los intervalos de `useLlmPrewarm`**: la auditoría lo desaconseja (ronda 1 §9, ronda 2 §6). Pedir un `recheck()` puntual no cambia los intervalos.
- **No se sirve la cuenta atrás desde el backend**, ni se añade al SSE un evento de «modelo despertando». Tocaría el sobre SSE, que es A-1, en el cambio `contratos-en-las-fronteras`.
- **No se cambian `LLM_TIMEOUT_MS` ni el reintento de arranque en frío del adaptador** (`services/llm/openai_adapter.py:35`).
- **No se implementa aquí el mantenerlo encendido**: si el PO lo elige, el mecanismo vive en el repositorio de Modal y se registra aparte.
- **No se mide aquí la capacidad concurrente de Modal**: es de `seguridad-del-estudiante`. El pool de conexiones es de `capacidad-bajo-carga`.
