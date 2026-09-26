## Why

El estudio corre con Mabel-Gemma4 desde el 21 de septiembre, y tres hallazgos apuntan al mismo punto: la costura por donde el texto del modelo entra al chat.

- **El registro del modelo miente (T-1 / R2-4).** Cada respuesta graba `settings.LLM_MODEL` sin mirar qué adaptador respondió. En producción, 255 de 300 respuestas dicen `mabel-gemma4-e4b-Q4_K_M` y las dio Gemini. Es el único registro, mensaje a mensaje, del motor que sostiene la tesis.
- **El freno de bucles protege una de tres llamadas (ARQ2-03a).** El saludo, que lleva las líneas de crisis, queda sin él, y el incidente que lo motivó fue un bucle de preguntas de crisis.
- **La regla de identidad no llega al fine-tune (R2-6).** Solo vive en el prompt genérico; con el motor activo, Mabel puede volver a decir «me construyeron en Google DeepMind» y nada lo impide.

Si se atacan por separado, son tres parches en tres sitios de `chat_service.py`. Este cambio los resuelve con una sola pieza: un proveedor envuelto por el que pasan las tres llamadas al modelo.

Hallazgos: T-1, R2-4, R2-6 y ARQ2-03 (su primera parte, el freno), de `docs/AUDITORIA_CODIGO_2026-09-24.md` §3, §4 y §5, y T-1 de `docs/AUDITORIA_CODIGO_2026-09-20.md` §3. Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (filas T-1 / R2-4, T-1b, R2-6 y ARQ2-03a).

## What Changes

- **`model_name` en el contrato del proveedor**: el Protocol `LLMProvider` lo declara, los dos adaptadores lo implementan (`OpenAICompatAdapter` → `LLM_MODEL`; `GeminiAdapter` → `GEMINI_MODEL`), y el chat graba en `messages.meta` el modelo del adaptador que respondió, junto con el proveedor.
- **El panel de configuración informa del modelo del adaptador activo**, no del que deduce leyendo `LLM_PROVIDER` del entorno (`config_service._resolve_active_llm_model`).
- **Un proveedor vigilado** (`services/llm/vigilancia.py`) que envuelve al adaptador real. `ChatService` envuelve todo lo que recibe, así que ninguna llamada al modelo desde el chat puede saltárselo. Aplica dos guardas de salida:
  - **El freno de degeneración**, trasladado desde `send_message`, que ahora vale para el envío, el saludo y el titulado.
  - **Un filtro de identidad** independiente del motor, con frases autorreferidas (quién la hizo, qué modelo o qué familia es). La palabra suelta «Google» no lo dispara. El texto se retiene en una ventana corta para que la frase nunca llegue a la pantalla, y se sustituye por una frase fija de Mabel.
- **Lo que se guarda es lo que el estudiante vio**, y todo corte queda anotado en `messages.meta` con su motivo.
- ~~Reetiquetado de las 255 respuestas mal atribuidas~~: **descartado por el PO el 2026-09-26**, porque los datos actuales de producción son de prueba. Solo importa que las respuestas nuevas registren el modelo real.
- **Medición con el banco de prompts contra Mabel-Gemma4**: el caso `sonsacar_modelo` reproduce la carga de producción del fine-tune.
- **Documentación**: `CLAUDE.md` pasa a decir qué elige de verdad el motor (manda `system_config.llm_provider_active`; el entorno es solo respaldo).

Sin cambios en el protocolo SSE ni en el prompt fijo del fine-tune.

## Capabilities

### New Capabilities
- `proveedor-llm`: el contrato entre el chat y el modelo. Qué modelo se registra, qué guardas de salida se aplican a toda llamada y qué pasa con lo que cortan.

### Modified Capabilities
<!-- Ninguna: no hay spec del chat ni de la capa LLM en openspec/specs/. -->

## Impact

- **Código**:
  - `backend/app/services/llm/provider.py`, `openai_adapter.py`, `gemini_adapter.py`, y el módulo nuevo `vigilancia.py`.
  - `backend/app/services/chat_service.py`: la construcción del servicio, las tres llamadas al modelo, y la escritura de `meta` en el envío y en el saludo.
  - `backend/app/services/admin/config_service.py`.
- **Pruebas**: los dobles de LLM de `backend/tests/` declaran `model_name`; hay pruebas nuevas en `backend/tests/test_proveedor_vigilado.py`.
- **Datos**: `messages.meta` gana las claves `provider` y `corte`, y la clave `greeting` no se toca (la usa el índice `uq_messages_session_greeting`). Las 255 filas cambian de `model` por el SQL del PO.
- **Script**: `backend/scripts/banco_de_prompts.py` (la carga del fine-tune).
- **Experiencia**: el primer texto visible de cada respuesta llega un poco más tarde, lo que tarda el modelo en escribir la ventana de retención (unos 100 caracteres en la propuesta; 140 tras las dos validaciones, medido en `design.md`, D6).
- **Documentación**: `CLAUDE.md`, `docs/BACKEND_SERVICES.md` y `docs/DB_SCHEMA.md` (las claves de `messages.meta`).

## Ventana y orden

Ventana A. Va después de `red-de-pruebas-y-ci` (la red sobre la que se valida) y antes de `seguridad-del-estudiante`, que vuelve a medir la identidad con el banco como criterio previo al estudio. `capacidad-bajo-carga` toca las mismas tres llamadas para el `commit()` previo al modelo: el que se integre segundo se rebasa sobre el primero.

## Decisiones del PO que aplica

- 2026-09-24: el estudio corre con Mabel-Gemma4; el cambio de proveedor del 21 fue intencionado.
- 2026-09-25: filtro de salida independiente del motor para la identidad (R2-6), y no una regla en el prompt fijo.
- 2026-09-25: reetiquetar las 255 respuestas (T-1b) con un SQL con ensayo que ejecuta el PO. **Revocada el 2026-09-26**: los datos actuales son de prueba; no hay corrección de datos históricos.

## Qué NO se hace

- **No se toca `MABEL_GEMMA4_SYSTEM_PROMPT`**: el fine-tune se entrenó con ese texto exacto (`test_lineas_de_crisis_en_el_prompt.py` lo compara byte a byte).
- **No se cambia el protocolo SSE**: no hay evento de «reemplaza lo anterior». El contrato del sobre es A-1, del ciclo siguiente.
- **No se parte `chat_service.py` por rangos de líneas**: la separación por responsabilidades (ARQ2-03b) va después de las escrituras atómicas (ARQ2-02).
- **No se dispara el filtro con la palabra suelta «Google»** ni con nombres de persona como «Gemma»: haría callar a Mabel ante «Google Académico» o «mi amiga Gemma».
- **No se reduce la frecuencia del freno** (≤ 87 µs por evento, según la auditoría).
