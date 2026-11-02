## Context

Medido el 2026-10-17 sobre `release/testing` (`d7f35b4`):

- **Dónde se nombran los motores.** En el servidor, `mabel_gemma4` y `gemini` están escritos en la fábrica (`services/llm/__init__.py`, con los alias `openai_compat` y `gemini_native`), el chat (`gemma4 = self.provider_name == "mabel_gemma4"`, dos veces), los prompts (`build_system_prompt`), el validador de `llm_provider_active`, la ruta de salud (`_health_target_for`) y el valor por defecto de `LLM_PROVIDER`. En el cliente, en el chip de estado (`PROVIDER_LABEL`), el sondeo (`LlmProvider`) y Configuración (`asLlmProvider` y los dos botones).
- **Cómo se encienden los ajustes del fine-tune.** `fine_tune.es_el_fine_tune(model_name)` mira si el modelo empieza por `mabel-gemma4`. De ello dependen tres cosas: el `extra_body` que apaga el razonamiento y el tope de 1000 fichas (`openai_adapter.py`); el recorte a 8192 − 1000 − 256 y el tope de 64 del título (`chat_service.py`). La señal es el nombre del modelo y no el proveedor porque el `.env` local apunta el proveedor `mabel_gemma4` al endpoint de Gemini compatible con OpenAI.
- **Dónde vive lo propio de cada motor.** El adaptador compatible lee `LLM_BASE_URL`, `LLM_MODEL`, `LLM_TIMEOUT_MS` y la clave (`effective_llm_api_key`); el de Gemini, `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS` y `GEMINI_API_KEY`; la ruta de salud sondea `LLM_BASE_URL/models` o una URL de Gemini escrita en el router, con `GEMINI_API_KEY` y, si va vacía, la clave compatible. El panel (`get_llm_info`) saca el modelo del adaptador activo, pero la dirección, el tiempo y la clave de `LLM_PROVIDER`: con la base en `gemini` y el entorno en `openai_compat`, enseña la URL y el tiempo de Modal con el modelo de Gemini (ARQ3-02).
- **El error de Gemini.** Cuando Gemini bloquea una respuesta, el SDK (`google/generativeai/types/generation_types.py`, `text`) lanza `ValueError("Invalid operation: … [finish_reason](https://ai.google.dev/api/generate-content#finishreason) is 3 …")`. El adaptador lo envuelve en `LLM_ERROR: …`, y el chat lo toma por un límite del proveedor porque `"rate" in err_lower` casa con «gene**rate**-content» (ARQ3-01).
- **El filtro de identidad** tiene sus listas en `vigilancia.py`: familias (`gemma|gemini|gpt|chatgpt|claude|mistral|qwen`), empresas (`google|deepmind|openai|anthropic|mistral|microsoft|alibaba`) y los nombres de «Soy X» (`gemma|gemini|chatgpt|claude|bard`).

## Goals / Non-Goals

**Goals:**
- Que todo lo propio de un motor se declare en un solo sitio por lado: una ficha en el servidor, y el cliente lo recibe de la API.
- Que añadir un modelo sea añadir una ficha y seguir una guía, para cualquier servidor compatible con la API de OpenAI.
- Que los ajustes del fine-tune los lleve su ficha, no su nombre.
- Que la ficha del panel salga entera del motor activo (ARQ3-02) y que una respuesta bloqueada no se tome por un límite (ARQ3-01).
- Que nada de lo que hoy funciona deje de hacerlo: valores guardados, variables de entorno, prompt fijo y ajustes medidos de Mabel v1.

**Non-Goals:**
- Editar fichas desde el panel, o declarar motores desde la base.
- Un motor nuevo, o reentrenar.
- Los perfiles de espera de la interfaz por motor (ver Risks).

## Decisions

### D1 · Una ficha por motor, en `services/llm/motores.py`

`FichaDeMotor` es un `dataclass` inmutable. Lo que declara, y quién lo lee:

| Campo | Qué es | Quién lo lee |
|---|---|---|
| `id` | Lo que guardan `system_config.llm_provider_active` y `messages.meta.provider` | todos |
| `alias` | Otros valores que se aceptan al leer la base o `LLM_PROVIDER` | la fábrica |
| `nombre`, `descripcion` | Lo que ve el administrador | el panel, el chip |
| `adaptador` | `COMPATIBLE_CON_OPENAI` o `SDK_DE_GEMINI` | la fábrica |
| `direccion` | URL base `/v1` del servidor; sin ella, solo el SDK | adaptador compatible |
| `modelo` | El id que se pide | adaptadores |
| `clave` | Las variables de la clave, en orden: vale la primera con valor | adaptadores, sondeo |
| `prompt`, `prompt_fijo` | El prompt de sistema, y si se le puede anexar algo | el chat |
| `tope_de_respuesta`, `tope_del_titulo` | `max_tokens` del envío y el saludo, y del titulado | adaptador, chat |
| `ventana_de_contexto`, `margen_de_la_ventana` | Para recortar el contexto: entra lo que cabe en ventana − tope − margen | el chat |
| `sin_razonamiento` | Lo que se añade a cada petición para que no razone en oculto | adaptador compatible |
| `tiempo_de_espera_ms` | Por petición, y lectura del stream | adaptadores |
| `plazo_del_arranque_en_frio_s` | Plazo total de los reintentos del 503 «Loading model» | adaptador compatible |
| `sondeo` | Lo que sondea `/llm/health`; sin él, `direccion/models` | ruta de salud |
| `familias_vetadas`, `empresas_vetadas` | Lo que el filtro de identidad no le deja decir | `vigilancia.py` |
| `aviso_al_elegirlo` | Lo que el panel pregunta antes de activarlo | el panel |

- **Un valor puede salir de una variable de entorno**: `DelEntorno("LLM_BASE_URL")` lee el campo de `Settings` al usarse, no al importar, así que las pruebas que cambian `settings` siguen valiendo. Las dos fichas de hoy lo usan para dirección, modelo, clave y tiempo, porque son las variables que ya existen. Una ficha nueva puede escribir los valores tal cual.
- **La clave se declara por el nombre de la variable, nunca por su valor.**
- **Una ficha mal declarada impide arrancar**: `comprobar_el_registro()` corre al importar y lanza `ValueError` nombrando la ficha. Comprueba: ids únicos, alias que no chocan con otro id, adaptador compatible con dirección y plazo, ventana con tope y un presupuesto positivo, variables que `Settings` declara y nombres vetados en minúsculas, sin tildes ni espacios (el filtro trabaja sobre el texto plegado).

### D2 · Lo guardado sigue valiendo

- Los ids son los de hoy: `mabel_gemma4` y `gemini`. `messages.meta.provider` y `system_config.llm_provider_active` no cambian.
- Los alias de la fábrica pasan a sus fichas: `openai_compat` es de Mabel v1 y `gemini_native` de Gemini. Se aceptan al leer, sin distinguir mayúsculas ni espacios, como hoy. Al escribir desde el panel solo se acepta un id.
- **`LLM_PROVIDER` pasa a vacío por defecto**, que es el motor por defecto del registro (Mabel v1). Es lo mismo que daba `openai_compat`, que sigue valiendo. Un valor que no es id ni alias de nadie cae al motor por defecto con un aviso en el log: hoy caía en silencio.
- Ninguna variable nueva: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_TIMEOUT_MS`, `GEMINI_MODEL`, `GEMINI_API_KEY` y `GEMINI_TIMEOUT_MS` siguen siendo las mismas, ahora declaradas en su ficha. `effective_llm_api_key` se queda: la usa el modo genérico del banco.

### D3 · La fábrica y los adaptadores leen la ficha

- `resolve_active_provider(db)` devuelve el id de una ficha declarada (base, después `LLM_PROVIDER`, después el motor por defecto).
- `get_llm_provider(db)` sigue devolviendo `(adaptador, id)`, con el adaptador construido desde la ficha por `construir_adaptador(ficha)`.
- `OpenAICompatAdapter(ficha)` y `GeminiAdapter(ficha)` toman la ficha; sin ella, la primera declarada con su adaptador. Así las pruebas y los guiones que los construyen sin argumentos siguen funcionando.
- `GeminiAdapter` usa la misma clave que el sondeo: `GEMINI_API_KEY` y, si va vacía, `LLM_API_KEY`. Hoy el sondeo ya probaba esa cadena y el adaptador solo la primera, así que el chip decía «listo» con un adaptador sin clave.
- El adaptador compatible reintenta el arranque en frío hasta el plazo de su ficha. `COLD_START_RETRY_INTERVAL_SECONDS` (5 s) se queda en el adaptador: es cómo se reintenta, no cuánto.

### D4 · Los ajustes del fine-tune los lleva su ficha

Desaparecen `es_el_fine_tune` y `PREFIJO_DEL_MODELO`. `fine_tune.py` pasa a `ventana.py`, con lo que no es de ningún motor: la estimación de fichas y `recortar_a_la_ventana(sistema, mensajes, extra, presupuesto)`. Los valores medidos, con su porqué, pasan a la ficha de Mabel v1.

- El adaptador compatible manda `extra_body = ficha.sin_razonamiento` y `max_tokens = ficha.tope_de_respuesta` cuando la ficha los declara, con cualquier nombre de modelo. Una llamada que pide su propio tope (el título, la prueba de conexión) lo sigue pidiendo.
- **Lo que cuesta en local.** El `.env` que apunta la ficha de Mabel al endpoint de Gemini compatible con OpenAI le manda ahora `chat_template_kwargs`, y Gemini rechaza los campos que no conoce con un 400 «Invalid JSON payload… Cannot find field» (casos documentados con `store` y `parallel_tool_calls`). Es la consecuencia de la decisión: la ficha dice a qué servidor habla, y ese no es Gemini. Para desarrollar contra Gemini se elige Gemini en el panel, que ahora acepta la clave de `LLM_API_KEY` si `GEMINI_API_KEY` va vacía (D3). Las e2e no cambian: el modelo falso ignora los campos que no usa.

### D5 · El chat lee de la ficha

`ChatService` resuelve su ficha con `ficha_de(provider_name)`:

- **El prompt** es `ficha.prompt`. Sale `build_system_prompt`, que solo decidía cuál por el nombre.
- **`prompt_fijo`** decide lo que hoy decidía `gemma4`: con prompt fijo, las líneas de crisis van en el primer turno del estudiante y no se anexa el sufijo de modo voz; sin él, se anexan al prompt.
- **El recorte** se hace si la ficha declara ventana, con su presupuesto.
- **El tope del título** es el de la ficha, si lo declara.
- **Un nombre que nadie declaró** (las pruebas construyen el chat con `"generic"`) recibe la ficha de un motor sin declarar: prompt genérico que admite anexos y ningún ajuste. Es lo que hoy hacía con cualquier nombre que no fuera `mabel_gemma4`, y `meta.provider` sigue siendo el nombre recibido. La fábrica solo devuelve motores declarados.

Toca de `chat_service.py` solo lo imprescindible: el constructor, las dos preparaciones (mensaje y saludo), el titulado, ARQ3-01 y dos comentarios que dejaban de ser ciertos. B1 cambia el mismo archivo en paralelo.

### D6 · Gemini de respaldo: ARQ3-01 y ARQ3-02

- **ARQ3-01.** Un límite del proveedor se reconoce por `429`, `resource_exhausted`, «too many requests» o la frase «rate limit» (también `rate_limit` y `ratelimit`). Una respuesta bloqueada cae en el aviso genérico de error, como cualquier otro fallo sin clasificar. La prueba lanza el error con el SDK real.
- **ARQ3-02.** `get_llm_info` saca dirección, modelo, clave y tiempo de la misma ficha, la del motor activo. Con el SDK de Gemini no hay dirección: `base_url` va `null`.

### D7 · El panel muestra las fichas y el administrador elige

- `GET /admin/llm-info` conserva sus campos (los del activo, ahora de una sola ficha) y gana `engines`: cada ficha con lo que declara y, para cada valor que sale del entorno, el nombre de la variable. La clave sale enmascarada, nunca en claro.
- `PATCH /admin/config/llm_provider_active` valida contra los ids declarados.
- `POST /admin/config/llm/test` prueba el motor activo. `/admin/config/gemini/test` sigue respondiendo, fuera del esquema, para que una versión vieja del panel no se rompa a mitad de despliegue. La fila de la bitácora conserva `target_type = "gemini_test"`: las filas que ya existen lo llevan.
- `GET /llm/health` añade `provider_label`, el `nombre` de la ficha, y `_visible_para` lo quita a quien no es administrador, como `provider`.
- **La sección del panel** vive en `components/admin/SeccionDelModelo.tsx`, y `Config.tsx` solo la monta dentro de su tarjeta: el rediseño del panel (D1-panel) cambia esa página en paralelo. Pinta lo que recibe: la lista de fichas, cuál responde, la ficha entera del activo (con la variable de la que sale cada valor), el prompt plegado, los nombres vetados y la prueba de conexión. Para cambiar de motor, un botón por ficha; si la ficha declara aviso, se pregunta antes.
- **El cliente no conoce ningún motor.** El chip de estado pinta `provider_label`.

### D8 · El filtro de identidad suma los nombres de las fichas

Las tres listas de `vigilancia.py` (familias, empresas y «Soy X») suman los nombres que declaran las fichas y no están ya. Las fichas de hoy declaran nombres que ya estaban (Mabel v1: `gemma`; Gemini: `gemini`; las dos, `google` y `deepmind`), así que los patrones compilados son los mismos de antes, carácter a carácter, y el corpus no cambia.

La mecánica se prueba en un proceso aparte, con una ficha de prueba con nombres inventados: recargar `vigilancia` en el proceso de las pruebas dejaría clases duplicadas para las demás. Un nombre largo que haga crecer un patrón más que la ventana de retención lo para `test_todos_los_patrones_caben_en_la_ventana`, como hoy.

Lo único que cambia en `vigilancia.py`: la importación, un ayudante de dos líneas, esas tres listas y un comentario. B1 lo cambia en paralelo.

### D9 · Una prueba guarda el registro

`tests/test_motores_declarados.py` falla si un nombre de motor aparece fuera de `motores.py`:

- **En `backend/app`**: recorre el AST, sin docstrings ni comentarios, y busca cadenas cuyo valor sea un id, un alias, el id con guiones (`mabel-gemma4`) o el nombre de una ficha, o que los lleven entre comillas dentro (un mensaje como «debe ser 'mabel_gemma4' o 'gemini'»). Una cadena que solo los contiene sin comillas no cuenta: las alternativas de un patrón del filtro (`gemma|gemini|gpt`) son vocabulario del filtro, no un motor.
- **En `frontend/src`**, sin las pruebas: quita los comentarios y busca esas formas como palabra entera, sin distinguir mayúsculas. Un modelo con su versión (`gemini-2.5-flash`) también cuenta.

### D10 · El banco prueba cualquier ficha

`--motor` acepta `generico` (la escalera de prompts, como hoy) o el id de una ficha. Con una ficha, el banco habla al modelo como el chat: su adaptador, su prompt, y el contexto de la sesión en el primer turno o anexado al prompt según `prompt_fijo`. Sigue siendo un informe, sin umbrales (decisión 30).

## Mutaciones

| # | Mutación | Debe fallar |
|---|---|---|
| C1-M1 | El adaptador vuelve a encender los ajustes por el prefijo del nombre | `test_comportamiento_del_modelo.py::TestSinRazonamiento::test_los_ajustes_siguen_a_la_ficha_con_cualquier_nombre_de_modelo` |
| C1-M2 | El adaptador manda los ajustes a una ficha que no los declara | `::TestSinRazonamiento::test_una_ficha_sin_ajustes_no_recibe_nada` |
| C1-M3 | El chat recorta solo si el modelo empieza por el prefijo | `::TestLaVentana::test_la_ventana_la_decide_la_ficha` |
| C1-M4 | El titulado pide su tope por el prefijo y no por la ficha | `::TestSinRazonamiento::test_el_titulo_lleva_el_tope_de_la_ficha_con_cualquier_nombre_de_modelo` |
| C1-M5 | La ficha de Mabel v1 cambia un valor medido (tope 1000 → 1024) | `test_motores_declarados.py::TestLasFichasDeHoy::test_mabel_v1_conserva_sus_ajustes_medidos` y `test_los_topes_son_los_que_decidio_el_po` |
| C1-M6 | `get_llm_info` vuelve a sacar dirección y tiempo de `LLM_PROVIDER` | `test_gemini_de_respaldo.py::TestARQ3_02::test_la_ficha_del_panel_sale_entera_del_motor_activo` |
| C1-M7 | Vuelve `"rate" in err_lower` | `test_gemini_de_respaldo.py::TestARQ3_01::test_una_respuesta_bloqueada_no_es_un_limite_del_proveedor` |
| C1-M8 | El validador acepta un id que nadie declaró | `test_motores_declarados.py::TestElPanel::test_solo_se_elige_un_motor_declarado` |
| C1-M9 | `_visible_para` deja de quitar `provider_label` | `test_llm_provider_hidden.py::test_non_admins_never_see_the_engine_name` |
| C1-M10 | `vigilancia.py` deja de sumar los nombres de las fichas | `test_motores_declarados.py::TestElFiltroDeIdentidad::test_los_nombres_de_una_ficha_nueva_entran_en_el_filtro` |
| C1-M11 | Un id escrito en `chat_service.py` | `test_motores_declarados.py::TestElGuardian::test_ningun_nombre_de_motor_fuera_del_registro_en_el_servidor` |
| C1-M12 | Un id escrito en un componente del cliente | `::TestElGuardian::test_ningun_nombre_de_motor_en_el_cliente` |
| C1-M13 | La fábrica construye siempre el adaptador compatible | `::TestLaFabrica::test_cada_ficha_recibe_su_adaptador` |
| C1-M14 | Mabel v1 pierde el alias `openai_compat` | `::TestLoGuardadoSigueValiendo::test_los_valores_guardados_y_los_alias_siguen_valiendo` |
| C1-M15 | El sondeo de Gemini va a la dirección de la ficha compatible | `::TestElSondeo::test_cada_ficha_sondea_su_direccion_con_su_clave` |
| C1-M16 | La comprobación deja pasar una ficha compatible sin dirección | `::TestLaComprobacion::test_una_ficha_mal_declarada_no_arranca` |
| C1-M17 | La ficha de Gemini escribe su tiempo en vez de leer `GEMINI_TIMEOUT_MS` | `test_configuracion.py::test_cada_variable_declarada_se_lee` |
| C1-M18 | `GeminiAdapter` vuelve a leer solo `GEMINI_API_KEY` | `test_gemini_de_respaldo.py::TestLaClave::test_el_adaptador_y_el_sondeo_usan_la_misma_clave` |
| C1-M19 | La sección del panel pinta una lista de motores escrita en el cliente | vitest `components/admin/__pruebas__/seccion-del-modelo.test.tsx` › «pinta los motores que declara el servidor» |
| C1-M20 | Elegir un motor con aviso no pregunta | ídem › «un motor con aviso pregunta antes de activarse» |
| C1-M21 | El cambio de motor manda el nombre y no el id | ídem › «al elegir un motor manda su id» |
| C1-M22 | El chip pinta el id y no el nombre de la ficha | vitest `components/chat/__pruebas__/chip-con-el-nombre-de-la-ficha.test.tsx` |
| C1-M23 | La ficha de Mabel v1 alarga su plazo del arranque en frío (225 → 235 s) sin subir el tope de la interfaz | `test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_la_interfaz_espera_mas_que_el_servidor` (añadida al implementar, para el delta de `espera-del-modelo`) |
| C1-M24 | `LLM_BASE_URL` vuelve a apuntar por defecto al endpoint de Gemini | `test_motores_declarados.py::TestLosValoresPorDefecto::test_por_defecto_la_ficha_de_mabel_no_apunta_al_endpoint_de_gemini` (revisión del 2026-10-18) |
| C1-M25 | La resolución deja de saltar una ficha guardada sin configurar | `::TestLosValoresPorDefecto::test_con_solo_la_clave_de_gemini_responde_gemini` |
| C1-M26 | La fábrica construye el adaptador de verdad para una ficha sin configurar | `::TestLosValoresPorDefecto::test_un_motor_sin_configurar_no_llama_a_nadie` |
| C1-M27 | El validador acepta una ficha sin configurar | `::TestLosValoresPorDefecto::test_no_se_elige_desde_el_panel_un_motor_sin_configurar` |
| C1-M28 | La ruta de salud sondea una ficha sin configurar | `::TestLosValoresPorDefecto::test_el_sondeo_de_un_motor_sin_configurar_no_sale_a_la_red` |
| C1-M29 | El arranque deja de avisar de los motores sin configurar | `::TestLosValoresPorDefecto::test_el_arranque_dice_que_motor_esta_sin_configurar` |
| C1-M30 | El chat pierde el aviso de un motor sin configurar | `::TestLosValoresPorDefecto::test_el_chat_le_pide_al_estudiante_que_avise` |
| C1-M31 | El marcador de `.env.example` cuenta como dirección | `::TestLosValoresPorDefecto::test_la_plantilla_con_solo_la_clave_de_gemini_responde_gemini` |

## Risks / Trade-offs

- **[El `.env` local que apunta la ficha de Mabel a Gemini deja de funcionar]** → Es la consecuencia directa de quitar el prefijo (D4). `docs/LOCAL_DEV_SETUP.md` dice qué hacer: elegir Gemini en el panel. Se le dice al PO al entregar, porque su QA en local (47) puede usar esa configuración.
- **[Los perfiles de espera de la interfaz son de Mabel v1]** → `llmWait.ts` está medido contra Modal. Un motor con un arranque más largo que 230 s haría fallar `test_la_interfaz_espera_mas_que_el_servidor`, que ahora compara con el plazo más largo declarado: la guía dice que se mide y se ajusta.
- **[Un nombre vetado que es palabra corriente]** («llama», «meta»): metido en la lista de familias, cortaría frases legítimas («tu familia llama a la Línea 106»). La guía lo dice, y el corpus de identidad lo detectaría si se le añaden sus negativos. La comprobación del registro no puede saberlo.
- **[El nombre de la bitácora `gemini_test`]** → Se queda: renombrarlo partiría la bitácora en dos valores para lo mismo.
- **[La ruta vieja de la prueba de conexión]** → Sigue respondiendo, fuera del esquema, hasta que se retire en un cambio posterior.

## Implementación (2026-10-17): lo que cambió respecto al diseño

- **El prompt viaja como `system_prompt`** en `LLMEngineInfo`. El guardián D-03 (`tests/test_admin_no_message_content.py`) prohíbe un campo `prompt` en cualquier respuesta de `/admin/*`, porque podría cargar el texto de un mensaje. Es el prompt de sistema de la ficha, no un mensaje, pero renombrarlo era mejor que abrir una excepción en una guarda de privacidad.
- **La comprobación del registro revisa también los alias**: tienen que escribirse como un id, porque `ficha()` compara en minúsculas y un alias con mayúsculas no casaría nunca.
- **El aviso al activar un motor es un `ConfirmModal`**, el diálogo accesible del proyecto, y no un `window.confirm`.
- **`haceCuanto`** (`utils/formatoDeFechas.ts`) es el `formatRelativeTime` que vivía en `Config.tsx`, mudado para que lo compartan la sección del modelo y la de «Estado del sistema». Fuera de la sección del modelo, `Config.tsx` solo cambia esa llamada y dos importaciones.
- **El guardián del cliente quita los comentarios con un lexer pequeño** que respeta cadenas y expresiones regulares: `pages/Voice.tsx` tiene una con acentos graves (`` /`([^`]+)`/g ``) que, tomada por una cadena, dejaba sin quitar el comentario siguiente.
- **El rojo, medido.** Con el código de `d7f35b4`, el guardián encuentra 30 cadenas en 7 archivos del servidor (`core/config.py`, `routers/llm_health_router.py`, `services/admin/config_service.py`, `services/chat_service.py`, `services/llm/__init__.py`, `services/llm/fine_tune.py` y `services/llm/prompts.py`) y 22 líneas en 3 del cliente (`LlmStatusChip.tsx`, `useLlmPrewarm.ts` y `Config.tsx`). El plan contaba 6 + 3: el valor por defecto de `LLM_PROVIDER` y el prefijo de `fine_tune.py` también nombraban un motor.
- **Lo que se tocó de `chat_service.py` y `vigilancia.py`**, que B1 cambia en paralelo. En `chat_service.py`: la importación; el constructor (`provider_name` sin valor por defecto y `self.motor`); en la preparación del mensaje y del saludo, `system_prompt = self.motor.prompt` y `prompt_fijo` donde estaba `gemma4`; la condición del recorte; el tope del título; ARQ3-01 (la regla `_LIMITE_DEL_PROVEEDOR` y la línea del `elif`); y tres comentarios que nombraban `fine_tune` o `build_system_prompt`. En `vigilancia.py`: la importación, `_con_los_de_las_fichas`, las tres listas y el comentario de `MOTIVO_LARGO`. La línea del `elif` de ARQ3-01 queda pegada a los mensajes de error del chat: si B1 los cambia (B4), la fusión choca ahí, y se resuelve tomando su texto y esta condición.
- **Las pruebas que construyen el chat con `"generic"`** (siete archivos, y quizá las de B1) siguen valiendo sin tocarlas: reciben `MOTOR_SIN_DECLARAR`, lo mismo que antes recibía cualquier nombre distinto del fine-tune.
- **Un delta más, `espera-del-modelo`.** Su requisito del arranque en frío nombraba `COLD_START_DEADLINE_SECONDS`, que se va: el delta dice que el tope de la interfaz se compara con el plazo más largo declarado, y la mutación C1-M23 lo vigila. Con él se corrigieron las otras menciones de lo retirado: los comentarios de `constants/llmWait.ts` y `e2e/espera-en-frio.spec.ts`, `docs/AGENTES.md` (dónde vive la regla de identidad) y `docs/DB_SCHEMA.md` y `docs/BACKEND_SERVICES.md` (por dónde viaja el check-in, que nombraban `build_system_prompt`).
- **La e2e de la sección tiene 120 s.** Dos pasadas de axe y dos cambios de motor, cada uno con su recarga: con los 30 s de siempre y la máquina cargada, una corrida se cortó entre los dos cambios y su `finally` no llegó a devolver el motor activo de la base local, que quedó en Gemini hasta que se devolvió a mano.

## Revisión de la integración (2026-10-18): los valores por defecto

La segunda revisión de código encontró que la ficha de Mabel v1, que manda siempre `chat_template_kwargs` y `max_tokens`, leía unos valores por defecto de `Settings` que la apuntaban al endpoint compatible de Gemini, que rechaza esos campos con un 400. Un clon nuevo, con la ficha de Mabel activa (la siembra la migración 013), fallaba en cada mensaje, saludo y título; el PO quiere que cualquiera lo clone y lo levante con la documentación (adicional 3). Lo elegido, por simple y seguro:

- **Los valores por defecto, los de Mabel**: `LLM_BASE_URL` vacía y `LLM_MODEL` el alias del fine-tune.
- **Una ficha sin configurar no se usa** (`lo_que_falta`): sin una URL http(s) de verdad, que incluye el marcador que la prueba SEG-13 exige en `.env.example`. La fábrica le da un adaptador que no llama a nadie (el cliente de OpenAI sin dirección iría a la API de OpenAI), la salud no la sondea, el panel no la deja elegir y el arranque la nombra.
- **Si la base la tiene activa, responde el motor de `LLM_PROVIDER`**, con un aviso. No se eligió el primer motor configurado: eso cambiaría de motor, y de destino de los datos, sin que nadie lo pidiera. En producción la ficha guardada está configurada y el entorno no pinta nada; el runbook pide no poner `LLM_PROVIDER` en Gemini allí.
- **Con solo una clave de Gemini**: la plantilla trae `LLM_PROVIDER=gemini`, así que basta copiarla y poner `GEMINI_API_KEY`.
- El modo genérico del banco y su juez, que medían contra Gemini por `LLM_BASE_URL`, usan ese endpoint si la variable va vacía.
- Queda para después, si se quiere: que la tarjeta del panel diga «sin configurar» antes de pulsar. Hoy lo dice el error del cambio, en el aviso.

## Migration Plan

Sin migraciones ni variables nuevas. Cambian los contratos de `GET /admin/llm-info` (gana `engines`; `base_url` puede ser `null`), `GET /llm/health` (gana `provider_label` para el administrador) y la prueba de conexión (ruta nueva, la vieja sigue). El panel y el servidor van en el mismo despliegue. Para volver atrás, se revierte el commit: no hay datos que deshacer.

**En Modal**: desde este cambio, el alias del modelo puede llamarse como sea; los ajustes van con la ficha. Nada obliga a cambiarlo.
