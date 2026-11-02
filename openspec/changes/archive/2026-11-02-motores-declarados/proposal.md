## Why

El PO quiere que la plataforma sobreviva al modelo: «que cualquiera pueda poner el modelo que quiera y ponerlo a correr sobre nuestro proyecto» (propósito del 2026-10-13). Hoy no se puede sin buscar por el código:

- **Los dos motores están escritos a mano en nueve sitios.** `mabel_gemma4 | gemini` aparece en la fábrica, el chat, los prompts, la ruta de salud, el validador y la ficha del panel, y en tres archivos del cliente (el chip de estado, el sondeo y Configuración). Añadir un tercero obliga a encontrarlos todos.
- **Los ajustes del fine-tune se encienden por el nombre del modelo.** Si `LLM_MODEL` empieza por `mabel-gemma4`, el adaptador apaga el razonamiento oculto y pone el tope de 1000 fichas, y el chat recorta el contexto a la ranura de 8192 (`fine_tune.py`). Un despliegue con otro alias los pierde todos, y nada avisa.
- **Lo propio de cada motor vive fuera de los adaptadores (ARQ3-02).** La dirección, el modelo, la clave y los tiempos están repartidos entre el adaptador, la ruta de salud y el panel. El panel ya contradice a la fábrica: si se cambia de motor, la ficha del modelo mezcla la URL y el tiempo de espera de Modal con el modelo de Gemini (reproducido).
- **Una respuesta que Gemini bloquea llega como «límite del proveedor alcanzado» (ARQ3-01).** El chat busca `"rate"` en el texto del error, y el SDK de Gemini lo escribe con un enlace a `generate-content`.

Decisiones del PO (`docs/PLAN_DE_CIERRE_2026-10-13.md` §2): adicional 2 (cada motor es una ficha declarada en el código; el panel muestra las declaradas y el administrador elige; no se editan desde el panel), 31 (Gemini se queda de respaldo, con sus dos defectos arreglados), 38 (sin modelo nuevo: la ficha de Mabel v1 conserva su prompt fijo y sus ajustes medidos) y 9 (el servidor de Modal sigue sin clave).

## What Changes

- **Un registro de fichas, `backend/app/services/llm/motores.py`.** Cada motor declara: adaptador, dirección, modelo, las variables de su clave (nunca el valor), prompt y si es fijo, tope de respuesta y del título, ventana de contexto y margen, cómo se le apaga el razonamiento oculto, tiempo de espera por petición, plazo total del arranque en frío, dirección del sondeo, los nombres que el filtro de identidad no le deja decir y el aviso que ve el administrador al elegirlo. Vale para cualquier servidor compatible con la API de OpenAI. Una ficha mal declarada impide arrancar, nombrándose.
- **Dos fichas, las de hoy.** Mabel-Gemma4 v1 (el fine-tune en Modal), con su prompt fijo y sus ajustes medidos (1000/64 fichas, `enable_thinking=false`, 8192 − 1000 − 256, 225 s de plazo), y Gemini de respaldo. Sus ids son los que ya guardan `system_config.llm_provider_active` y `messages.meta.provider`, y las variables de entorno de hoy siguen funcionando.
- **Todo lo demás lee la ficha.** La fábrica construye el adaptador desde la ficha del motor activo; los adaptadores toman de ella dirección, modelo, clave, tiempos y ajustes; el chat, el prompt, si se le puede anexar algo, el tope del título y la ventana; la ruta de salud, a dónde sondear y con qué clave; el filtro de identidad suma los nombres de todas las fichas a su lista de siempre.
- **Los ajustes dejan de depender del nombre del modelo.** Desaparecen `es_el_fine_tune` y `PREFIJO_DEL_MODELO`: el alias del modelo en Modal queda libre.
- **El panel muestra las fichas y el administrador elige.** `GET /admin/llm-info` devuelve todas las fichas declaradas, con lo que dice cada una y de qué variable sale cada valor, y la del activo, toda de la misma ficha (ARQ3-02). La sección «Modelo de lenguaje» de Configuración pinta lo que recibe: el cliente no conoce ningún motor. La ruta de salud añade, solo para el administrador, el nombre del motor como lo declara su ficha.
- **ARQ3-01.** El chat reconoce un límite del proveedor por la frase («rate limit», «too many requests»), no por cuatro letras sueltas.
- **Una prueba impide que un nombre de motor se vuelva a escribir fuera del registro**, en `backend/app` y en `frontend/src`.
- **El banco de prompts prueba cualquier ficha** por el camino del chat (`--motor <id>`), como informe y sin umbrales (decisión 30).
- **Una guía, `docs/COMO_CONECTAR_OTRO_MODELO.md`**: qué es una ficha, cómo añadir una con un ejemplo completo (Ollama), cómo probarla con el banco, qué mirar del filtro de identidad y de los topes, y qué tiene que decir el consentimiento si el motor envía datos a un tercero.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `proveedor-llm`: el registro de fichas, la fábrica y los adaptadores que la leen, el panel con las fichas (ARQ3-02), el error de Gemini (ARQ3-01), el nombre del motor en la ruta de salud, el filtro de identidad con los nombres de las fichas y la prueba que guarda el registro.
- `comportamiento-del-modelo`: los ajustes del fine-tune los lleva su ficha y no el prefijo del nombre; el plazo del arranque en frío, también; el banco prueba cualquier ficha.
- `admin-ui`: la sección «Modelo de lenguaje» de Configuración muestra las fichas declaradas.
- `configuracion`: una variable que una ficha declara cuenta como leída.
- `espera-del-modelo`: el tope de la espera en frío se compara con el plazo más largo que declaran las fichas, no con la constante del adaptador que se va (añadido al implementar).

## Impact

- **Backend**:
  - `services/llm/`: `motores.py` (nuevo), `ventana.py` (lo que queda de `fine_tune.py`: la estimación de fichas y el recorte), `__init__.py` (fábrica), `openai_adapter.py`, `gemini_adapter.py`, `prompts.py` (sale `build_system_prompt`) y `vigilancia.py` (tres listas del filtro de identidad suman los nombres de las fichas; nada más);
  - `services/chat_service.py`: la ficha en lugar del nombre, y ARQ3-01; nada más;
  - `services/admin/config_service.py`, `routers/admin/config_router.py`, `schemas/admin.py`, `routers/llm_health_router.py` y `core/config.py` (`LLM_PROVIDER` pasa a vacío por defecto: el motor por defecto del registro);
  - `scripts/banco_de_prompts.py` (`--motor <id>`), `scripts/medir_primer_texto.py`.
- **Frontend**: la sección «Modelo de lenguaje», en un componente propio (`components/admin/SeccionDelModelo.tsx`), con el mínimo cambio en `pages/admin/Config.tsx`; `components/chat/LlmStatusChip.tsx` y `hooks/useLlmPrewarm.ts`; `utils/formatoDeFechas.ts` gana `haceCuanto`.
- **API**: `GET /admin/llm-info` gana `engines` y su ficha del activo sale toda de la misma ficha; `POST /admin/config/llm/test` sustituye a `/admin/config/gemini/test`, que sigue respondiendo; `GET /llm/health` gana `provider_label` para el administrador; `PATCH /admin/config/llm_provider_active` valida contra las fichas declaradas.
- **Base de datos**: nada. Los valores guardados (`mabel_gemma4`, `gemini` y los alias de siempre) siguen valiendo.
- **Variables de entorno**: ninguna nueva. `LLM_PROVIDER` vacía por defecto equivale a la de antes (`openai_compat`).
- **Entorno local**: apuntar la ficha de Mabel al endpoint de Gemini compatible con OpenAI deja de funcionar, porque ahora le llegan los ajustes del fine-tune y Gemini rechaza los campos que no conoce. Para desarrollar contra Gemini se elige Gemini en el panel (`docs/LOCAL_DEV_SETUP.md`).
- **Documentación**: `docs/COMO_CONECTAR_OTRO_MODELO.md` (nueva), `docs/TECH_STACK.md`, `docs/BACKEND_SERVICES.md`, `docs/API_REFERENCE.md`, `docs/ADMIN_PANEL.md`, `docs/MODEL_TRAINING.md`, `docs/LOCAL_DEV_SETUP.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/README.md`, `.env.example` y `CLAUDE.md`.

## Qué NO se hace

- **No se editan fichas desde el panel** (adicional 2): se leen y se elige una.
- **No se cambia el prompt fijo de Mabel v1 ni ninguno de sus ajustes medidos** (38).
- **No se le pone clave al servidor de Modal** (9).
- **No se añade un motor nuevo.** La guía enseña a hacerlo con un ejemplo; el registro se queda con los dos de hoy.
- **No se rehacen los perfiles de espera de la interfaz** (`frontend/src/constants/llmWait.ts`): están medidos contra Mabel v1 en Modal. Un motor con otra latencia tendría que medirlos de nuevo; lo dice la guía.
- **No se cambia el nombre `gemini_test` de la bitácora**: las filas que ya existen lo llevan.
