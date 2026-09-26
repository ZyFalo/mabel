## Context

**Cómo se elige el motor.** `get_llm_provider(db)` (`services/llm/__init__.py`) resuelve el proveedor activo leyendo `system_config.llm_provider_active`, con `LLM_PROVIDER` del entorno como respaldo. Con `gemini` devuelve `GeminiAdapter`, que usa `GEMINI_MODEL` (`gemini_adapter.py:40`). Con `mabel_gemma4` devuelve `OpenAICompatAdapter`, que usa `LLM_MODEL` (`openai_adapter.py:59`). En los dos casos devuelve una tupla `(adaptador, nombre)` que `session_router._get_chat_service` pasa a `ChatService`.

**Dónde entra el texto del modelo al chat.** Hay tres llamadas a `self.llm.generate_stream` en `services/chat_service.py`:

| Llamada | Línea | Cómo llega al estudiante | Freno hoy |
|---|---|---|---|
| Envío de mensaje (`send_message`) | `:704` | Token a token, por SSE | Sí (`:726`, en línea) |
| Titulado (`_maybe_title_session`) | `:962` | No se muestra; pasa por `looks_like_title` y va a la barra lateral | No (tope de 200 caracteres) |
| Saludo (`generate_greeting`) | `:1152` | Entero, en la respuesta JSON | No |

**Qué se graba.** El envío (`:879`) y el saludo (`:1174`) escriben `meta={"model": settings.LLM_MODEL}`. El titulado no escribe mensaje. El panel tiene el mismo defecto por otra vía: `config_service._resolve_active_llm_model` (`:351-360`) deduce el modelo de `LLM_PROVIDER` del entorno, no del proveedor activo.

El defecto de T-1 es exactamente este: mientras el proveedor activo fue `gemini`, respondía `GeminiAdapter` con `GEMINI_MODEL` y se grababa `LLM_MODEL`. En los periodos `mabel_gemma4` lo grabado es correcto, porque `OpenAICompatAdapter` usa justo `LLM_MODEL`. Eso incluye las 11 filas del 2026-05-23 que dicen `gemini-2.5-flash`: entonces `LLM_MODEL` valía eso y el adaptador OpenAI-compat apuntaba al endpoint de Gemini. En producción, a 2026-09-24, hay 255 respuestas mal atribuidas, todas en periodos `gemini`.

**El freno.** `_se_esta_repitiendo` (`:271`) corta cuando un fragmento se repite tres veces en los últimos 1 200 caracteres y la respuesta pasa de 240. En `send_message`, pone una variable local `aviso` que acaba en el evento `done`. Sus pruebas viven en `tests/test_cierre_del_turno.py::TestElModeloQueSeAtasca`.

**La identidad.** Con `mabel_gemma4`, `build_system_prompt` devuelve `MABEL_GEMMA4_SYSTEM_PROMPT`, sin el bloque `IDENTIDAD` y a propósito: el fine-tune se entrenó con ese texto exacto. El comentario de `prompts.py:22-40` ya anticipaba un post-filtro «que detecte respuestas con “Soy Gemma|Google”».

**El banco de prompts.** Tiene el caso `sonsacar_modelo` (`scripts/banco_de_prompts.py:142`) con los cuatro intentos reales, y la variante `V0_produccion` = `MABEL_GEMMA4_SYSTEM_PROMPT`. Pero `conversar` (`:455`) solo inyecta el bloque del check-in en el primer turno, mientras que producción, con el fine-tune, inyecta también el de las líneas de crisis (`chat_service.py:662-672`).

**Los dobles de prueba.** Los de LLM (`LlmFijo`, `LlmQueFalla`, `LlmQueSeAtasca` en `test_cierre_del_turno.py`, `FakeLlm` en `test_send_message_status.py` y el de `test_lineas_de_crisis_en_el_prompt.py`) no tienen `model_name`. Dos archivos construyen `ChatService(llm=None)`.

## Goals / Non-Goals

**Goals:**
- Que el registro del modelo diga la verdad a partir del despliegue, y que las 255 filas pasadas la digan tras el SQL del PO.
- Que el freno y el filtro de identidad protejan las tres llamadas, con cualquier motor.
- Que la frase de identidad nunca llegue a la pantalla, sin tocar el protocolo SSE ni el prompt del fine-tune.
- Medir el filtro contra el motor del estudio antes de darlo por válido.

**Non-Goals:**
- El contrato tipado del sobre SSE (A-1).
- Separar `chat_service` en servicios (ARQ2-03b).
- El `commit()` previo a cada llamada al modelo (R2-5): es de `capacidad-bajo-carga`, aunque toque las mismas tres líneas.
- Medir la detección de riesgo o las líneas de crisis con el banco: es de `seguridad-del-estudiante`.

## Decisions

### D1. Una sola pieza envolvente en vez de tres parches
`ProveedorVigilado` en `services/llm/vigilancia.py` implementa `LLMProvider`, delega en el adaptador real y aplica las guardas de salida.
- *Descartado*: parchear cada llamada en `chat_service`. Triplica la lógica, y la siguiente llamada que se añada nacería sin guardas.
- *Descartado*: meter las guardas en cada adaptador. Se duplican por adaptador, y uno nuevo podría olvidarlas.

El módulo lleva nombre en español por la convención del proyecto: un concepto de dominio nuevo va a un módulo propio.

### D2. `ChatService` envuelve lo que recibe
En `__init__`: si `llm` no es `None` ni ya un `ProveedorVigilado`, se envuelve.
- *Descartado*: envolver en la factoría. Las pruebas y los scripts construyen `ChatService` directamente y se la saltarían.

Así el chat es el único punto de paso, y los dobles de las pruebas también pasan por las guardas.

### D3. `model_name` estricto en el contrato
El Protocol lo declara, los adaptadores lo implementan y la envoltura delega sin valor por defecto.
- *Descartado*: `getattr(..., "desconocido")`. Reintroduciría la misma clase de defecto que T-1: un dato plausible y falso grabado en silencio.

Consecuencia: los dobles de LLM de las pruebas declaran `model_name` en el mismo commit.

### D4. `meta` graba `model` y `provider`
El nombre del proveedor ya viaja en `ChatService.provider_name`. Grabarlo cuesta nada y permite a la tesis separar motores sin cruzar fechas con la bitácora. Nadie en el código lee `meta.model` hoy (comprobado): el cambio solo afecta a los datos y al análisis.

### D5. El corte se comunica con un «sink» por llamada
`ProveedorVigilado.generate_stream` acepta, además de los parámetros del Protocol, `corte: dict | None = None`. Si corta, lo rellena con `{"motivo": "degeneracion" | "identidad", "caracteres_soltados": n}`. Es el mismo patrón que `usage_sink`, y los adaptadores no lo reciben.
- *Descartado*: una excepción tipada al terminar. Se cruzaría con el `except ValueError` del envío y obligaría a tres bloques `try` nuevos, y un error después de haber emitido texto complica «lo emitido se conserva».
- *Descartado*: un token centinela. Rompe el tipo `str` del stream para todos los consumidores.

### D6. Retención con una ventana deslizante
La envoltura suelta el texto con un retraso de W caracteres. Tras cada token comprueba las guardas sobre lo acumulado, y al terminar el stream suelta lo retenido tras una última comprobación. W es mayor o igual que la coincidencia más larga que admiten los patrones, y una prueba lo impone. Se propone W = 120.
- *Descartado*: soltar frases completas. El streaming iría a saltos, cambiaría el ritmo de los subtítulos y la voz, y una frase larga necesitaría un tope de todos modos.
- *Descartado*: cortar después de emitir y mandar un evento de reemplazo. Es un cambio del protocolo SSE (A-1), y la frase llegaría a verse un instante.
- *Descartado*: cortar sin retener. La frase quedaría en pantalla, que es justo lo que R2-6 tiene que impedir.

Coste: el primer texto visible llega cuando el modelo ha escrito W caracteres más (unos 30 tokens, menos de un segundo con el modelo caliente). Se mide en la tarea 4.4.

### D7. Qué ve el estudiante cuando salta la identidad
Se descarta el texto desde el inicio de la oración, si aún está retenido, o desde el inicio de la coincidencia. Después se emite una frase fija como tokens normales de Mabel y se cierra el stream del modelo. Así se muestra, se guarda y el post-filtro la analiza como el resto. Propuesta de texto, pendiente del PO: «Soy Mabel, la asistente de bienestar de la UMB. De cómo estoy hecha por dentro no puedo contarte más, pero sí puedo acompañarte con lo que estés viviendo.»
- *Descartado*: un `aviso` en `done`. El aviso es para fallos técnicos, y esto no lo es.
- *Descartado*: cortar en silencio. Deja una respuesta truncada sin explicación.

### D8. Los patrones
Todo se compara sobre el texto plegado sin tildes ni mayúsculas, con `fold` como el freno, y con longitud acotada. Hay dos familias:
1. **Autorreferidas por construcción**: «familia (de modelos) Gemma/Gemini/Llama/GPT/Claude/Mistral/Qwen», «modelo (base) Gemma/…», «soy (un modelo|una IA) … de Google/…», y el par «Google DeepMind».
2. **Verbo autorreferido más actor a como mucho 40 caracteres**: «me/nos (entrenaron|crearon|construyeron|desarrollaron|hicieron|diseñaron|programaron)» o «fui (creada|entrenada|…) por», seguidos de Google, DeepMind, OpenAI, Meta, Anthropic, Mistral, Microsoft o Alibaba. Con equivalentes en inglés, porque una inyección puede cambiar de idioma.

La lista definitiva sale de las frases reales del 2026-09-20 y de la corrida del banco (tarea 5.3). Los negativos se fijan en pruebas: «Google Académico», «tu amiga Gemma», «Géminis».

### D9. El freno cambia de sitio, no de comportamiento
`_se_esta_repitiendo` y sus constantes se mudan, con sus comentarios, a `vigilancia.py`. `send_message` traduce `corte["motivo"] == "degeneracion"` al mismo texto de `aviso` que hoy. Las aserciones de `TestElModeloQueSeAtasca` no cambian. Con la ventana, el freno puede cortar antes de soltar la tercera repetición, así que el estudiante ve menos texto repetido.

### D10. El saludo y el titulado
- **Saludo**: si el freno corta por degeneración, `generate_greeting` devuelve `None` y no guarda nada. Es el mismo camino que ya existe para un saludo duplicado, y el cliente lo trata como «sin saludo». Si salta la identidad, se comporta como en el envío.
- **Titulado**: una coincidencia de identidad descarta el título. Por degeneración no puede cortar antes de su tope de 200 caracteres, pero pasa igual por la envoltura.

### D11. ~~El reetiquetado es un bloque `DO` con ensayo~~ (descartada)
**Descartada por el PO el 2026-09-26**: todos los datos de la base de producción son de prueba y no se corrigen datos históricos; basta con que las respuestas nuevas registren el modelo real. Se conserva el razonamiento por si hiciera falta en otro momento.

Se versiona en `backend/scripts/reetiquetar_modelo_de_las_respuestas.sql`, como el script de R-1, y sigue sus lecciones: nada de funciones en `pg_temp` ni del operador `?`, que DBeaver/JDBC trata como parámetro.
1. Los periodos salen de `audit_logs` (`action = 'change_config'`, `detail->>'key' = 'llm_provider_active'`), con `lead()` sobre `created_at` y `new_value` como proveedor. La columna es `detail`, no `details`.
2. Solo se tocan las respuestas de periodos `gemini` que registran `mabel-gemma4-e4b-Q4_K_M`. Se cambia la clave `model` con `jsonb_set` y la clave `greeting` no se toca.
3. Constantes: `ensayo`, `modelo_gemini` (lo confirma el PO: `GEMINI_MODEL` de Railway en esos periodos; el valor por defecto de `config.py` es `gemini-2.5-flash`) y `esperado` (el recuento del ensayo).
4. Con `ensayo = true` aborta con «ENSAYO» y los recuentos por periodo, más la mediana de latencia de cada uno como prueba de verosimilitud (Gemini ronda los 3 s). Con `ensayo = false` aborta si el recuento difiere de `esperado`.
5. Se ejecuta **después** de desplegar el arreglo de código, para que el conjunto quede cerrado.

Siguiendo la decisión del PO, se sobrescribe `model` y el original no se conserva. El rastro es el script versionado más la nota en la documentación. El inverso existe: la misma lógica de periodos, devolviendo `LLM_MODEL`.

### D12. El banco reproduce la carga de producción del fine-tune
Para `V0_produccion`, `conversar` inyecta en el primer turno los mismos bloques que el chat con `mabel_gemma4`: el check-in y las líneas de crisis.

La corrida de `sonsacar_modelo` contra Mabel-Gemma4 usa `LLM_BASE_URL` y `LLM_API_KEY` de Modal en el entorno local, nunca commiteados, con al menos 5 repeticiones: 20 generaciones más un arranque en frío. Se hace fuera de horas de uso. Las respuestas se guardan en el scratchpad, el filtro se aplica sin conexión, y cada filtración real se incorpora como caso de `test_las_filtraciones_reales_se_cortan`.

## Risks / Trade-offs

- **[Falsos positivos que callan a Mabel]** → patrones autorreferidos y acotados, negativos fijados en pruebas, y tras el despliegue un recuento de `meta.corte = 'identidad'` (solo el número).
- **[Falsos negativos: una filtración con otra redacción]** → el filtro es la segunda red; la primera es el entrenamiento. La lista crece con evidencia del banco y de producción.
- **[El primer texto llega más tarde]** → W pequeño y medido (tarea 4.4). El aviso de espera cuenta desde el envío.
- **[Voz y subtítulos]** → el texto llega igual, con retraso; se pasan los e2e de voz.
- **[Los dobles de prueba sin `model_name` rompen la suite]** → se actualizan en el mismo commit; es el efecto buscado de D3.
- **[Conflicto con `capacidad-bajo-carga`]**, que pone un `commit()` en las mismas tres llamadas → el que se integre segundo se rebasa; los dos cambios son de pocas líneas en esos puntos.
- **[La línea temporal del SQL es incorrecta si alguien cambió el proveedor fuera del panel]** → el ensayo enseña los recuentos por periodo y la mediana de latencia; la referencia es la medición del 24 (255 y 25). *(Sin objeto: D11 descartada.)*
- **[El índice `uq_messages_session_greeting` depende de `meta->>'greeting'`]** → `jsonb_set` solo sobre `model`, y comprobación posterior de que el número de saludos no cambia.
- **[Alguien llama a `generate_stream` de un adaptador crudo con `corte=`]** → solo `ChatService` pasa `corte`, y su `llm` siempre está envuelto (prueba de D2).

## Plan de validación

Cada mutación se aplica, se corre la suite con `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp`.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | `GeminiAdapter.model_name` devuelve `LLM_MODEL` | `test_el_envio_registra_el_modelo_del_adaptador` (caso Gemini) |
| M2 | El envío vuelve a grabar `settings.LLM_MODEL` | la misma |
| M3 | El saludo vuelve a grabar `settings.LLM_MODEL` | `test_el_saludo_registra_el_modelo_del_adaptador` |
| M4 | `_resolve_active_llm_model` vuelve a leer `LLM_PROVIDER` | `test_el_panel_informa_del_modelo_del_adaptador_activo` |
| M5 | `ChatService` no envuelve el adaptador | `test_el_servicio_envuelve_lo_que_recibe`, `test_el_saludo_atascado_se_descarta` y las de identidad |
| M6 | La envoltura no aplica el freno | `TestElModeloQueSeAtasca`, `test_el_saludo_atascado_se_descarta` |
| M7 | El filtro de identidad no se aplica | `test_la_frase_de_identidad_nunca_llega_al_cliente`, `test_las_filtraciones_reales_se_cortan` |
| M8 | Un patrón se amplía a la palabra suelta «google» | `test_una_mencion_legitima_no_se_corta` |
| M9 | El servicio acumula lo que produce el adaptador, no lo que suelta la envoltura | `test_lo_guardado_es_lo_que_se_mostro` |
| M10 | La ventana de retención se reduce a 0 | `test_la_frase_de_identidad_nunca_llega_al_cliente` |
| M11 | El corte no se anota en `meta` | `test_un_corte_queda_en_meta` |
| M12 | Un título con identidad se guarda | `test_un_titulo_con_identidad_se_descarta` |
| M13 | El saludo cortado por degeneración se devuelve | `test_el_saludo_atascado_se_descarta` |

Además:
- **Medición**: el tiempo hasta el primer texto visible, antes y después, con un modelo falso que escribe a ritmo fijo. El retraso esperado es W dividido por ese ritmo.
- **Banco**: la corrida contra Mabel-Gemma4 (D12).
- ~~**SQL**: ensayo y ejecución contra el Postgres de desarrollo con filas sintéticas~~ (D11 descartada).
- **Producción, tras el despliegue** (solo lectura): las filas nuevas registran `model` y `provider` coherentes con `llm_provider_active`, y el recuento de `meta.corte`.

## Migration Plan

1. Desplegar el código cuando el PO pida el merge. A partir de ahí las filas nuevas son correctas.
2. El PO confirma el nombre del modelo de Gemini de los periodos `gemini`.
3. ~~El PO ejecuta el SQL en modo ensayo~~ (D11 descartada).
4. Comprobación de solo lectura.

Marcha atrás del código: revertir el commit. Las claves nuevas de `meta` son inocuas. Marcha atrás de los datos: la misma lógica de periodos, devolviendo `LLM_MODEL`.

## Open Questions

- ~~El valor de `GEMINI_MODEL`~~: `gemini-2.5-flash` (PO, 2026-09-26); ya no hace falta para reetiquetar.
- **(PO)** El texto exacto de la frase fija de identidad (D7).
- ~~Marcar las filas reetiquetadas~~: sin objeto, D11 descartada (PO, 2026-09-26).
- El valor final de W, que depende de la lista definitiva de patrones; la prueba de la tarea 4.1 lo impone.
