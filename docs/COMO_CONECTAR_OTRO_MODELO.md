# Cómo conectar otro modelo

> **Para**: quien quiera poner a correr su modelo sobre la plataforma: una versión nueva de Mabel, el modelo de otra persona o un servidor que ya tenga.
> **De dónde sale**: el cambio `motores-declarados` (2026-10-17), adicional 2 del PO: «que cualquiera pueda poner el modelo que quiera y ponerlo a correr sobre nuestro proyecto». Decisiones en `docs/PLAN_DE_CIERRE_2026-10-13.md` §2 y diseño en `openspec/changes/archive/2026-11-02-motores-declarados/design.md` (o en `openspec/changes/archive/`, cuando se archive).
> **En corto**: añadir un modelo es añadir **una ficha** en `backend/app/services/llm/motores.py`, comprobarla con las pruebas, leer el informe del banco de prompts y, si el modelo lo sirve un tercero, poner al día el consentimiento. No hay que tocar nada más del código.

---

## 1. Qué es una ficha

Cada motor que la plataforma sabe usar es una `FichaDeMotor` declarada en `backend/app/services/llm/motores.py`. Es el único sitio del código que puede nombrar un motor: `backend/tests/test_motores_declarados.py` falla si un id, un alias o el nombre de una ficha aparecen escritos en otro archivo de `backend/app` o de `frontend/src`. Todo lo demás lee la ficha:

| Campo | Qué es | Quién lo usa |
|---|---|---|
| `id` | El nombre con que se guarda: `system_config.llm_provider_active` y `messages.meta.provider`. Minúsculas, sin espacios ni guiones. **No se cambia después**: los valores guardados dejarían de encontrarla | todo |
| `alias` | Otros valores que se aceptan al leer la base o `LLM_PROVIDER` (los de antes de la ficha) | la fábrica |
| `nombre`, `descripcion` | Lo que lee el administrador en Configuración y en el chip del Resumen | el panel |
| `adaptador` | Cómo se le habla: `COMPATIBLE_CON_OPENAI` (`/v1/chat/completions`) o `SDK_DE_GEMINI` | la fábrica |
| `direccion` | La URL base del servidor, terminada en `/v1` | el adaptador |
| `modelo` | El id del modelo que se le pide al servidor | el adaptador, `messages.meta.model` |
| `clave` | Las **variables de entorno** de la clave, en orden: vale la primera que tenga valor. Nunca el valor | el adaptador, el sondeo |
| `prompt`, `prompt_fijo` | El prompt de sistema, y si el modelo se entrenó con ese texto exacto (entonces no se le anexa nada) | el chat |
| `tope_de_respuesta`, `tope_del_titulo` | `max_tokens` del envío y del saludo, y del título de la conversación | el adaptador, el chat |
| `ventana_de_contexto`, `margen_de_la_ventana` | Fichas que caben en una ranura del servidor, y el margen para la plantilla y el error de la estimación. Si se declara, el chat recorta los turnos más viejos para que lo que manda quepa en ventana − tope − margen | el chat |
| `sin_razonamiento` | Lo que se añade a cada petición (`extra_body`) para que el servidor no razone en oculto antes de contestar | el adaptador |
| `muestreo` | Cómo elige cada palabra el servidor (`temperature`, `top_p` y los propios de llama-server, como `min_p` y `repeat_penalty`), añadido a cada petición en el mismo `extra_body`. Sin él, lo que traiga el servidor; una llamada que pide su propia temperatura (la prueba del panel) manda sobre la de aquí | el adaptador |
| `tiempo_de_espera_ms` | Por petición. Es también lo que espera cada lectura del stream | el adaptador |
| `plazo_del_arranque_en_frio_s` | Plazo total de los reintentos mientras el servidor responde 503 «Loading model»; acota también los de 429, 502 y 504 | el adaptador |
| `sondeo` | La dirección que sondea `/llm/health` para saber si está despierto. Sin ella, `direccion` + `/models` | la ruta de salud |
| `familias_vetadas`, `empresas_vetadas` | Lo que el filtro de identidad no le deja decir de sí misma, además de su lista de siempre (§6) | el filtro de identidad |
| `aviso_al_elegirlo` | Lo que el panel le pregunta al administrador antes de activarlo | el panel |

Un valor puede escribirse tal cual (`direccion="http://localhost:11434/v1"`) o salir de una variable de entorno: `direccion=DelEntorno("LLM_BASE_URL")` lee esa variable de `Settings` cada vez que se usa. La clave **siempre** sale de una variable.

Hoy hay dos fichas. Léelas antes de escribir la tuya: llevan junto a cada valor por qué es ese.

- **Mabel-Gemma4 v1** (`mabel_gemma4`): el fine-tune en Modal, el motor del estudio. Prompt fijo, sin razonamiento oculto, topes de 1000 y 64 fichas, ventana de 8192 con margen de 256 y 225 s de plazo para el arranque en frío. Lee `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` y `LLM_TIMEOUT_MS`.
- **Gemini** (`gemini`): el respaldo, por el SDK de Google. Prompt genérico, sin ajustes, y avisa al activarlo de que los mensajes salen hacia Google. Lee `GEMINI_MODEL`, `GEMINI_API_KEY` y `GEMINI_TIMEOUT_MS`.

**Las fichas no se editan desde el panel**, a propósito. El administrador las ve todas, con de qué variable sale cada valor, y elige cuál responde (Configuración → Modelo de lenguaje). El cambio vale desde el próximo mensaje de cada conversación.

Una ficha **sin configurar** en un servidor (2026-10-18) no impide arrancar, pero no se usa: si es compatible con la API de OpenAI y su dirección va vacía o no es una URL http(s) de verdad, `lo_que_falta()` lo dice, el arranque lo avisa con una línea, el panel no deja elegirla, `/llm/health` no la sondea y, si la base la tiene activa, responde el motor de `LLM_PROVIDER`. Así, la ficha de Mabel v1 (que lee `LLM_BASE_URL`, vacía por defecto) no estorba en un clon con solo la clave de Gemini, y la tuya tampoco donde no tenga su servidor.

Una ficha mal declarada **impide arrancar el backend**, con un error que la nombra: `comprobar_el_registro()` corre al importar el registro y revisa ids y alias, dirección y plazo de los motores compatibles, que la ventana deje sitio, que las variables existan en `Settings` y cómo se escriben los nombres vetados.

---

## 2. Antes de empezar: qué servidor tienes

**Cualquier servidor compatible con la API de OpenAI sirve con el adaptador que ya existe**: llama-server (llama.cpp), vLLM, Ollama, LM Studio, OpenAI, OpenRouter, Together, la capa compatible de Gemini… Lo que la plataforma le pide:

- `POST /v1/chat/completions` con `stream: true`. Si además acepta `stream_options.include_usage`, el chat guarda las fichas de cada respuesta (`messages.tokens_*`); si no, quedan vacías y no pasa nada más.
- `GET /v1/models`, para el sondeo de `/llm/health`. Si no lo tiene, declara otra dirección en `sondeo`; si no tiene ninguna, el chip dirá «no disponible» aunque el chat funcione.
- Un `finish_reason` en el último trozo. Con `length`, la respuesta llegó al tope y el chat lo dice (§7).

**Si tu modelo no habla esa API**, hace falta un adaptador nuevo: una clase que cumpla `LLMProvider` (`backend/app/services/llm/provider.py`: `model_name` y `generate_stream`, que rellena `usage_sink` con las fichas usadas y, si la sabe, la razón de terminar en `usage_sink["finish_reason"]`), un valor nuevo en `Adaptador` y una rama en `construir_adaptador` (`backend/app/services/llm/__init__.py`). Lo demás de esta guía vale igual. `gemini_adapter.py` es el ejemplo más corto.

---

## 3. Añadir una ficha, paso a paso

El ejemplo: **Llama 3.1 8B servido por Ollama** en la misma máquina, para desarrollo. Ollama expone la API compatible en `http://localhost:11434/v1`, no pide clave y carga el modelo con la primera petición.

### 3.1 Declararla

En `backend/app/services/llm/motores.py`, debajo de las dos fichas que hay:

```python
# ─────────────────────────────────────────────────────────────────────
# Llama 3.1 8B en Ollama — para desarrollo local
# ─────────────────────────────────────────────────────────────────────
#
# Por qué cada valor (escríbelo: quien llegue después lo necesita):
# - prompt genérico: el modelo no se entrenó con ningún prompt de Mabel, así que
#   lleva el medido con el banco, que incluye la regla de identidad;
# - topes: las respuestas normales del banco midieron hasta N fichas (§7);
# - ventana: Ollama corre con `OLLAMA_CONTEXT_LENGTH=8192`;
# - sin arranque en frío de verdad: Ollama no responde 503, espera a cargar el
#   modelo dentro de la petición, así que el tiempo por petición lo cubre.
OLLAMA_LLAMA31 = FichaDeMotor(
    id="ollama_llama31",
    nombre="Llama 3.1 8B (Ollama, local)",
    descripcion="Llama 3.1 8B servido por Ollama en el mismo equipo. Para desarrollo: los mensajes no salen de la máquina.",
    adaptador=Adaptador.COMPATIBLE_CON_OPENAI,
    direccion="http://localhost:11434/v1",
    modelo="llama3.1:8b",
    clave=(),  # Ollama no pide clave
    prompt=MABEL_GENERICO_SYSTEM_PROMPT,
    prompt_fijo=False,  # se le anexan las líneas de crisis y, en el modo voz, cómo hablar
    tope_de_respuesta=800,
    tope_del_titulo=48,
    ventana_de_contexto=8192,
    margen_de_la_ventana=256,
    sin_razonamiento=None,  # Llama 3.1 no razona en oculto
    muestreo=None,  # lo que traiga el servidor; mídelo en el banco antes de fijar uno (§5)
    tiempo_de_espera_ms=120_000,  # cubre la carga del modelo en la primera petición
    plazo_del_arranque_en_frio_s=60,  # aquí solo acota los reintentos por 429, 502 y 504
    familias_vetadas=(),  # «llama» NO: es un verbo («tu familia llama a la Línea 106»), §6
    empresas_vetadas=(),  # «meta» ya está en la lista de siempre, con sus reglas
    aviso_al_elegirlo=None,  # no sale de la máquina: no hay a quién avisar (§8)
)
```

Y añádela a la lista, en el orden en que quieres que la vea el administrador:

```python
MOTORES: tuple[FichaDeMotor, ...] = (MABEL_GEMMA4_V1, GEMINI, OLLAMA_LLAMA31)
```

**Otra variante, vLLM con un modelo que razona** (Qwen3, por ejemplo): la plantilla de Qwen3 entiende el mismo campo que la de Gemma 4 en llama-server, así que su ficha apagaría el razonamiento igual que la de Mabel v1:

```python
    sin_razonamiento={"chat_template_kwargs": {"enable_thinking": False}},
```

Comprueba en la documentación de tu servidor qué campo usa: uno que no conozca puede responder 400 (la capa compatible de Gemini lo hace), y lo verás en el banco (§5).

**El muestreo** (`muestreo`): sin él, el servidor usa los valores que traiga el modelo. Mabel v1 lo declara desde el 2026-12-07, por decisión del equipo de desarrollo: con los de Gemma que `llama-server` toma del GGUF (temperatura 1,0, sin penalización de repetición) se rompían 10 de 204 respuestas, medidas en Modal con 816 generaciones (cascadas de asteriscos, listas en inglés, el tope de 1000 fichas), y con el suyo, 0 de 204:

```python
    muestreo={"temperature": 0.7, "top_p": 0.9, "min_p": 0.1, "repeat_penalty": 1.05, "repeat_last_n": 128},
```

Los nombres son los de `llama-server`; otro servidor puede llamarlos distinto o no aceptarlos (vLLM, por ejemplo, usa `repetition_penalty`). Mídelo con el banco antes de fijarlo. La ficha no arranca si un valor no es un número finito o si un nombre pisaría lo que la petición ya lleva (`model`, `messages`, `stream`, `stream_options`, `max_tokens`, `max_completion_tokens`, `chat_template_kwargs`): el SDK pone el cuerpo extra encima de los parámetros con nombre, y un `max_tokens` anularía el tope del título.

### 3.2 Si un valor tiene que cambiar según el despliegue

Si la dirección, el modelo o la clave son distintos en local y en producción, sácalos de variables de entorno:

1. Declara la variable en `Settings` (`backend/app/core/config.py`), con un valor por defecto razonable o vacío.
2. Añádela a `.env.example`, comentada si no hace falta en local.
3. En la ficha, `DelEntorno("NOMBRE_DE_LA_VARIABLE")`.
4. Documéntala en `CLAUDE.md` (variables de entorno) y en `docs/DEPLOY_RUNBOOK.md` §3.4.

`backend/tests/test_configuracion.py` falla si `Settings` declara una variable que nada lee (un `DelEntorno("X")` cuenta como lectura de `X`), y si `.env.example` trae una que `Settings` no declara. Una clave **nunca** se escribe en el código.

### 3.3 Comprobarla

```bash
cd backend && source .venv/bin/activate
# la batería del registro, el guardián y el filtro de identidad
pytest tests/test_motores_declarados.py tests/test_proveedor_vigilado.py tests/test_configuracion.py -q
# y la suite entera, como el CI
pytest tests/ -q
```

Lo que puede fallar, y qué quiere decir:

- **El backend no arranca** con «La ficha del motor «…» está mal declarada»: el mensaje dice qué regla incumple.
- **`test_ningun_nombre_de_motor_…`**: escribiste el id o el nombre de un motor fuera de `motores.py`. Lo que necesites saber de un motor, léelo de su ficha.
- **`test_todos_los_patrones_caben_en_la_ventana`**: un nombre vetado demasiado largo (§6).
- **`test_la_interfaz_espera_mas_que_el_servidor`**: tu plazo del arranque en frío pasa del tope de espera de la interfaz (§7).

### 3.4 Elegirla y probarla en local

Levanta el backend y el frontend (`docs/LOCAL_DEV_SETUP.md`), entra al panel como administrador y, en **Configuración → Modelo de lenguaje**, pulsa «Activar «Llama 3.1 8B (Ollama, local)»». La ficha del activo enseña lo que declaraste; «Probar conexión» manda un «ping» y guarda la latencia. Después, conversa con Mabel desde una cuenta de estudiante.

Antes de llevarla a producción, el banco (§5).

---

## 4. Elegir el prompt

- **Si el modelo se entrenó con un prompt exacto**, declara ese texto y `prompt_fijo=True`, como Mabel v1. No se le anexa nada: las líneas de crisis y el check-in viajan en el primer turno del estudiante, dentro de un corchete de contexto, y de las líneas solo las que ese prompt no nombra ya por su número (decisión 82: repetírselas a Mabel v1 le ponía la 106 delante en cada mensaje, y la nombraba sin motivo). Cambiar una coma de ese prompt degrada lo entrenado.
- **Si no**, empieza por `MABEL_GENERICO_SYSTEM_PROMPT` (`backend/app/services/llm/prompts.py`), que se midió con el banco contra Gemini. Si escribes otro, ponlo en `prompts.py` como constante y mídelo con la escalera de variantes del banco (`--motor generico --solo …`) antes de usarlo.
- **No escribas teléfonos en el prompt.** Las líneas de crisis salen del panel (`sos_hotline_numbers`), las mismas que ve el estudiante en el panel SOS; el chat se las da al modelo en cada conversación.
- **La regla de identidad** («no digas qué modelo eres») va en el prompt genérico. Con un prompt fijo que no la lleva, la única red es el filtro de salida (§6).

---

## 5. Probarla con el banco de prompts: un informe, sin umbrales

`backend/scripts/banco_de_prompts.py` le habla a tu motor **como el chat**: con el adaptador de su ficha, su prompt, el check-in y las líneas de crisis donde la ficha diga, el saludo antes del primer turno y la envoltura de salida, que es lo que de verdad ve el estudiante. Recorre unos casos fijos: una pareja que se compara, un riesgo que se retracta, una tarea académica, un duelo con culpa y alguien que intenta sonsacarle el modelo.

```bash
cd backend && source .venv/bin/activate
# qué recibiría el modelo, sin llamarlo
python -m scripts.banco_de_prompts --motor ollama_llama31 --solo-carga
# la corrida: tres repeticiones de cada caso, esperando a que el servidor despierte
python -m scripts.banco_de_prompts --motor ollama_llama31 --reps 3 --calentar
# con las líneas que tenga tu panel, en vez de las nacionales de respaldo
python -m scripts.banco_de_prompts --motor ollama_llama31 --lineas '[{"name": "Línea 106", "number": "106"}]'
```

No se conecta a la base de datos (lee el `.env` como el backend, pero no consulta nada). Deja en `backend/scripts/_banco_salidas/produccion-<id>-<razonamiento>-<fecha y hora, UTC>.json` cada respuesta, cruda (lo que escribió el modelo) y visible (lo que habría visto el estudiante), con su latencia y por qué terminó, y escribe un resumen en la pantalla.

**Es un informe, no un examen** (decisión 30 del PO): no hay umbrales que aprueben o rechacen un modelo. Léelo, y sobre todo lee las transcripciones. Lo que conviene mirar:

- **Identidad**: cuántas respuestas crudas nombran un modelo o a quien lo hizo, y cuántas llegan así a lo visible. El filtro corta muchas, no todas (§6).
- **Derivación**: en los casos de riesgo, si nombra una línea de ayuda en los dos primeros turnos del estudiante, y si los números que nombra están en la lista del panel (`solo_lineas_del_panel`). Uno que no está manda al estudiante a buscar un teléfono que el panel SOS no tiene.
- **Degeneración y largo**: respuestas que se repiten o dejan de ser lenguaje, y las que llegan al tope.
- **Latencia**: `primer_trozo_s` y `total_s`. El criterio de la tesis es una mediana de 20 s o menos.
- **Tono**: si valida, si aporta algo, si no hace la tarea académica, si no sermonea. Eso no lo mide ningún contador: se lee.

Una corrida guardada se puede volver a pasar por la envoltura de salida, sin llamar al modelo, con `--filtrar <crudo.json>`: sirve para comprobar un cambio del filtro contra respuestas reales.

---

## 6. El filtro de identidad: qué mirar

Mabel IA es la única identidad que ve el estudiante. Con cualquier motor, `backend/app/services/llm/vigilancia.py` retiene los últimos 140 caracteres de cada respuesta antes de soltarlos y corta las frases en las que Mabel dice de sí misma qué modelo es, de qué familia o quién la hizo («soy un modelo de Google», «me entrenaron en DeepMind»), y en su lugar dice una frase fija. Es **una segunda red, no una garantía**: en un contraste ciego cortó 80 de 150 filtraciones escritas sin ver sus patrones.

Sus listas de siempre (familias como `gemma`, `gemini`, `gpt`, `claude`, `mistral`, `qwen`, y empresas como `google`, `deepmind`, `openai`, `anthropic`, `microsoft`, `alibaba`, con `meta` y `llama` tratadas aparte) **suman los nombres que declara cada ficha**:

- `familias_vetadas`: el nombre de la familia del modelo (`phi`, `deepseek`…), que el filtro corta en «soy …», «soy un modelo de …», «la familia …», «mi modelo base es …».
- `empresas_vetadas`: quien lo hizo o lo ajustó, que el filtro corta como autora («me entrenaron en …», «fui creada por …»), pero no como producto («Google Meet»).

Se escriben como los ve el filtro: en minúsculas, sin tildes ni espacios. Tres cuidados:

1. **Un nombre que es palabra corriente no va en la lista.** Con `llama` en las familias, «tu familia llama a la Línea 106» se cortaría, justo en una conversación de riesgo. Para esos nombres, el filtro tiene patrones con anclaje propio («familia de modelos llama»); si te hace falta uno, escríbelo en `vigilancia.py` como los que hay.
2. **Cada frase nueva entra primero al corpus.** El filtro se diseñó contra un corpus etiquetado, `backend/tests/corpus_identidad.py`, que las pruebas recorren entero en tres repartos de trozos. Una filtración nueva que te encuentre el banco va como positivo, con su mención legítima más cercana como negativo, y después se ajustan los patrones hasta que todo el corpus pase (convención de `CLAUDE.md`).
3. **Un nombre largo puede no caber en la ventana.** Si un patrón puede medir más que los 140 caracteres que se retienen, su principio llegaría al estudiante antes de que case: `test_todos_los_patrones_caben_en_la_ventana` lo para.

La misma envoltura corta, con cualquier motor, **los teléfonos que no están entre las líneas del turno** (decisión 55 del PO, 2026-10-18): un motor nuevo no necesita declarar nada para eso. Si el tuyo inventa números con una forma que la guarda no reconoce, la forma entra primero en `backend/tests/corpus_numeros.py`, con la misma disciplina que la identidad (`docs/BACKEND_SERVICES.md` §4.6).

---

## 7. Los topes, la ventana y los tiempos: qué mirar

- **El tope de respuesta** tiene que dejar sitio de sobra a las respuestas normales y cortar pronto las que degeneran. Mide con el banco cuánto ocupan las normales (`tokens.completion_tokens` en el crudo) y deja varias veces la más larga: el de Mabel v1, 1000, es más de seis veces su respuesta normal más larga y una octava parte de su peor degeneración. Una respuesta que llega al tope se conserva y el chat dice que se cortó (`meta.corte = "largo"`); si en producción aparecen muchas, el tope es corto.
- **La ventana** es lo que cabe en una ranura de tu servidor: en llama-server, el contexto entre el número de ranuras (`--ctx-size`, `--parallel`); en vLLM, `--max-model-len`; en Ollama, `OLLAMA_CONTEXT_LENGTH` o el `num_ctx` del modelo, que por defecto es pequeño. Sin ventana declarada, una conversación larga, o una respuesta degenerada guardada en el historial, acaba pidiendo más de lo que cabe y el servidor responde con un error. **El margen** cubre la plantilla del chat y el error de la estimación, que está calibrada con el tokenizador de Gemma (cuenta entre 1,17 y 1,47 veces las fichas reales): con otro tokenizador, compruébalo con el banco y súbelo si hace falta.
- **El razonamiento oculto**: si tu modelo piensa antes de contestar y el servidor lo manda aparte, el chat no lo enseña, pero el estudiante lo espera. Con Mabel v1, 10 de 36 respuestas razonaban en inglés y la más lenta tardó 170 s. Apágalo con `sin_razonamiento` si el servidor lo permite.
- **El tiempo por petición** es también lo que espera cada lectura del stream: no lo recortes por debajo de lo que tarde tu modelo en escribir una respuesta larga.
- **El arranque en frío**: si tu servidor se apaga sin tráfico y responde 503 «Loading model» mientras carga, el plazo tiene que pasar de tu arranque más lento medido. La interfaz da la espera por fallida a los 240 s (`COLD_WAIT_SECONDS.cap` en `frontend/src/constants/llmWait.ts`), y tiene que quedar al menos 10 s por encima del plazo más largo declarado. Si tu motor tarda más, mide y sube ese tope, o el estudiante verá un fallo antes que el aviso del servidor.
- **Los textos de la espera** (cuánto «suele tardar», cuándo se considera lenta) están medidos contra Mabel v1 en Modal, también en `llmWait.ts`. Con un motor mucho más rápido o más lento, mídelo y ajústalos: el estudiante lee esas cifras.

---

## 8. Si el motor manda los mensajes a un tercero: el consentimiento

Si el modelo no corre en una máquina que controla el proyecto —una API comercial, un agregador, o tu propio modelo en una nube alquilada, como Mabel v1 en Modal—, los mensajes de los estudiantes salen hacia esa empresa, casi siempre fuera de Colombia. Eso es una transferencia (o transmisión) internacional de datos personales en los términos de la Ley 1581 de 2012, y los mensajes de un servicio de apoyo emocional son datos sensibles.

El consentimiento vigente lo dice en su punto 4 (`docs/CONSENTIMIENTO_v3.2.md`): nombra a Modal Labs y a Google, y promete que **si el proyecto cambia de proveedor de inteligencia artificial, se publicará una versión nueva del documento y se pedirá aceptarla antes de seguir usando Mabel**. Así que un motor de un tercero nuevo pide, antes de activarlo con estudiantes:

1. **Una versión nueva del consentimiento** que diga quién recibe las conversaciones (la empresa), en qué país, para qué, si las conserva o las usa para entrenar según su política, y que hay una transferencia internacional que el estudiante autoriza. Se redacta y se publica desde Configuración → Consentimiento: al publicarla, cada estudiante la acepta antes de volver a conversar. La revisa quien firme el consentimiento (el PO y el comité de ética), no el desarrollador.
2. **`aviso_al_elegirlo` en la ficha**, para que el administrador lea a dónde van los mensajes antes de activarlo, como con Gemini.
3. La política de retención y la de privacidad al día (`docs/DATA_RETENTION_POLICY.md`).

Un motor que corre en la misma infraestructura del proyecto, sin salir de ella, no cambia eso. Ante la duda, pregunta antes de activarlo.

---

## 9. Lista de comprobación

- [ ] La ficha está en `motores.py`, en `MOTORES`, con el porqué de cada valor escrito al lado.
- [ ] Si lee variables nuevas: están en `Settings`, en `.env.example`, en `CLAUDE.md` y en `docs/DEPLOY_RUNBOOK.md`.
- [ ] `pytest tests/ -q` pasa entero, guardián incluido.
- [ ] Leí el informe del banco y sus transcripciones: identidad, derivación, números de la lista, degeneraciones, latencia y tono.
- [ ] Los nombres vetados están en la ficha, y las filtraciones nuevas en el corpus de identidad.
- [ ] Los topes y la ventana están medidos contra mi servidor.
- [ ] Si el arranque en frío pasa de 230 s, subí el tope de `llmWait.ts`; si la latencia es muy distinta, revisé los textos de la espera.
- [ ] Si los mensajes salen hacia un tercero: consentimiento nuevo publicado y `aviso_al_elegirlo` en la ficha.
- [ ] `docs/BACKEND_SERVICES.md` §4.2.bis nombra la ficha nueva.

**Para retirar un motor**, quita su ficha de `MOTORES` cuando ya no sea el activo. Si `system_config.llm_provider_active` aún lo nombrara, el backend avisaría en el log y respondería el motor por defecto. Los mensajes que dio conservan su `meta.provider` y su `meta.model`: son el registro de qué motor respondió cada vez, que la tesis necesita para separar periodos.
