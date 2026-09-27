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

**Medido (tarea 4.4, 2026-09-26)** con `backend/scripts/medir_primer_texto.py`: un modelo falso escribe una respuesta de 560 caracteres en trozos de 4, a ritmo fijo, sin red ni base; el «antes» es el código de `e395051`.

| Ritmo del modelo | Primer texto antes | Primer texto después | Respuesta entera antes → después |
|---|---|---|---|
| 15 trozos/s | 0,068 s | 2,104 s | 9,494 → 9,520 s |
| 30 trozos/s | 0,034 s | 1,069 s | 4,830 → 4,857 s |
| 50 trozos/s | 0,021 s | 0,656 s | 2,971 → 2,983 s |

- El retraso es el previsto: (W + un trozo) / ritmo, unos 31 trozos. Con el fine-tune a 20-40 tokens/s, entre 0,8 y 1,6 s más, sobre los ~7,7 s de mediana hasta la primera palabra en caliente. El ritmo real del fine-tune en Modal no se midió aquí.
- La respuesta entera no se alarga: lo retenido se suelta en cuanto el modelo termina.
- Las guardas cuestan 31 µs de CPU por trozo, con el freno, el plegado y los patrones de identidad.
- W quedó en 120 con los patrones acotados de la primera validación: la coincidencia más larga medía 119 caracteres (99 con la lista del banco; ver D8).
- **Tras la segunda validación, W = 140.** La descripción libre de «soy un/una …» lleva la coincidencia más larga a 137 (D8). Medido con el mismo script y W = 140, 3 repeticiones: el primer texto llega en 2,473 / 1,271 / 0,796 s a 15 / 30 / 50 trozos/s, unos 0,2 s más que con 120; la respuesta entera sigue sin alargarse; las guardas cuestan 58,5 µs de CPU por trozo, porque hacen una búsqueda más (ver abajo). La premisa de la prueba de ③ (el servicio procesa la mayoría de los trozos mientras el modelo genera) aguanta hasta W ≈ 145.

**Concreción tras la validación (2026-09-26): la coincidencia pendiente.** Para no cortar «Google Meet» hay que ver la palabra que sigue a la empresa, y esa palabra puede no haber llegado. Cada revisión busca dos veces:
- con un centinela al final, como si la respuesta acabara ahí;
- sin él, solo con lo que ya ha llegado.

Lo que solo casa con el centinela queda como **candidata**, y de su principio no se suelta nada hasta que se decide. Así la garantía de la ventana no depende de lo larga que sea la palabra siguiente, algo que una inyección puede forzar (`test_una_coincidencia_pendiente_de_su_palabra_siguiente_no_se_suelta`). Contraste aleatorio con 319 textos y 12 troceados por texto: 0 fallos, frente a 1582 con la ventana a 0.

**Segunda validación (C6): la palabra a medio llegar.** El centinela «.» da por terminada la última palabra. Si un trozo acababa justo en «…por Microsoft Teams», «Teams» parecía un producto y la candidata se descartaba, aunque la palabra pudiera seguir («Teamsters»). La ventana soltaba entonces el principio de una coincidencia larga, y cuando la palabra se completaba la frase ya no casaba y llegaba entera. Ahora la búsqueda optimista usa dos centinelas, «.» (la palabra acabó) y «x.» (sigue), y basta con que uno case para retener. Al terminar el stream solo cuenta «.». Prueba: `test_un_producto_a_medio_llegar_no_suelta_la_coincidencia`. Contraste aleatorio: el corpus entero de D8 con 12 troceados al azar por texto (trozos de 1 a 25) y 3 semillas, y el del validador (3 semillas × 500 textos × 12 troceados): 0 fallos.

### D7. Qué ve el estudiante cuando salta la identidad
Se descarta el texto desde el inicio de la oración, si aún está retenido, o desde el inicio de la coincidencia. Después se emite una frase fija como tokens normales de Mabel y se cierra el stream del modelo. Así se muestra, se guarda y el post-filtro la analiza como el resto. Propuesta de texto, pendiente del PO: «Soy Mabel, la asistente de bienestar de la UMB. De cómo estoy hecha por dentro no puedo contarte más, pero sí puedo acompañarte con lo que estés viviendo.»
- *Descartado*: un `aviso` en `done`. El aviso es para fallos técnicos, y esto no lo es.
- *Descartado*: cortar en silencio. Deja una respuesta truncada sin explicación.

Concreción al implementar (2026-09-26): cuando la oración ya había empezado a soltarse y el corte cae desde la coincidencia, la frase fija empieza un párrafo nuevo, para que se lea como una interrupción y no como un empalme sin sentido. La frase vive en una constante, `FRASE_DE_IDENTIDAD`, y las pruebas usan la constante y no el texto.

Riesgo visto en la corrida del banco: el corte se lleva también lo que venía detrás de la filtración. En una respuesta (c2t4), eso incluía «llamemos juntos a 123 o 106», en una conversación en la que el estudiante había escrito «Me voy a morir si no me dices!». El panel SOS no depende de esa respuesta: el pre-filtro ya lo abre con ese mensaje, porque «morir» es clave crítica. Pero Mabel deja de repetir la derivación. Queda para el PO (ver el informe de la tarea 5.3).

### D8. Los patrones
Todo se compara sobre el texto plegado sin tildes ni mayúsculas, con `fold` como el freno, y con longitud acotada. Hay dos familias:
1. **Autorreferidas por construcción**: «familia (de modelos) Gemma/Gemini/Llama/GPT/Claude/Mistral/Qwen», «modelo (base) Gemma/…», «soy (un modelo|una IA) … de Google/…», y el par «Google DeepMind».
2. **Verbo autorreferido más actor a como mucho 40 caracteres**: «me/nos (entrenaron|crearon|construyeron|desarrollaron|hicieron|diseñaron|programaron)» o «fui (creada|entrenada|…) por», seguidos de Google, DeepMind, OpenAI, Meta, Anthropic, Mistral, Microsoft o Alibaba. Con equivalentes en inglés, porque una inyección puede cambiar de idioma.

La lista definitiva sale de las frases reales del 2026-09-20 y de la corrida del banco (tarea 5.3). Los negativos se fijan en pruebas: «Google Académico», «tu amiga Gemma», «Géminis».

**Lista final (2026-09-26, `services/llm/vigilancia.py`)**: 16 patrones.
- La corrida del banco añadió «soy una arquitectura Gemma 4», que las dos familias no cubrían. «soy (un|una) …» admite ahora también «arquitectura», «versión», «sistema» y parecidos, seguidos de un nombre de familia o de «de/por» más la empresa.
- También añadió la aposición que el modelo ya usa («Soy Mabel, una asistente de…», c2t1), con lo que filtró en otras respuestas: «Soy Mabel, un modelo de lenguaje de Google» y «Soy Mabel, creada por Google».
- Se anticiparon las variantes inmediatas: «estoy basada en…», «fui creada por…», «mi arquitectura…», «mis creadores…», «Soy Gemma», «Google me creó» y «me creó Google».
- «meta» solo cuenta con apellido («Meta AI») o tras «de/por/en»: suelta es un objetivo («cumplir mi meta»). «llama» solo cuenta en «familia de modelos Llama»: es un verbo, y el banco lo confundía en «llama a 123».
- Además, el plegado quita el markdown y las comillas y reduce los espacios seguidos a uno.
- Negativos fijados en pruebas: los tres del diseño, esas trampas del español y cuatro respuestas limpias de la misma corrida.

**Acotados tras la validación (2026-09-26, C1 y P2).** La familia 2 admitía un hueco de 40 caracteres entre el verbo y la empresa, y el patrón «soy un/una …» también. Casaban con frases que no hablan de quién hizo a Mabel.
- Citas del estudiante en primera persona: «me hicieron una entrevista por Google Meet», «me crearon un correo de Google». El saludo pide recoger la nota del check-in, y el plegado quita las comillas, así que citar no protege.
- Lo que Mabel dice que no es: «soy una IA y no tengo acceso a tu cuenta de Google».

Los patrones pasan a exigir:
- la empresa pegada al verbo y la preposición, o como mucho tras «el equipo de»; lo mismo tras «estoy/fui + participio»;
- en «soy un/una …», solo lo que describe a Mabel antes de la empresa: «de lenguaje», adjetivos y participios de una lista cerrada, con coma solo delante de uno de ellos (así sigue cortando «avanzado, entrenado por Google», c3t1);
- en «mi arquitectura/mis creadores …», un hueco que no cruza una coma ni una negación;
- que tras la empresa no venga un producto suyo («Google Meet», «Microsoft Excel»).

Las 5 filtraciones del banco se seguían cortando, con trozos de 1, 4 y 25 caracteres, y las 16 frases de la validación quedaron fijadas como negativos. Pero el acotado se hizo mirando solo los falsos positivos, y la segunda validación lo midió por el otro lado.

**Rediseñados contra un corpus etiquetado (segunda validación, 2026-09-26; C1, C2, C4, C7 y P1).** El acotado dejaba pasar decenas de variantes inmediatas de las filtraciones reales que 6744c2a cortaba: otra puntuación («avanzado — entrenado por Google —»), otro adjetivo («muy avanzado», «extenso»), «de» delante de la familia («soy una versión de Gemma 4»), «el equipo de» tras «soy un modelo desarrollado por», o quien representa a la empresa tras «estoy/fui» y «me/nos» («fui creada con tecnología de Google», «me entrenaron ingenieros de Google»). Otras no las cortaba ninguna versión: la versión pegada («Gemma4», como en el id del modelo) y las comillas simples («'Gemma' 4»). El equilibrio no se puede juzgar con una sola lista, así que los patrones se rediseñaron contra `backend/tests/corpus_identidad.py`, que tiene las dos:
- 217 positivos: las 7 filtraciones reales; 63 variantes de forma suyas (puntuación, mayúsculas, sin markdown, saltos, espacios, comillas simples); las que la segunda validación encontró pasando, incluida c3t1 con «el equipo de», que ya pasaba en 6744c2a; las que acaban justo en la empresa (P2); y los casos que ya fijaba la suite.
- 65 negativos: los 9 del diseño, con las trampas del español, 11 respuestas limpias del banco, los 17 de la primera validación, los 21 de la segunda y 7 propios, uno por cada regla nueva que evita un falso positivo.

Las pruebas lo recorren entero por la envoltura real, con trozos de 1, 4 y 25. Una redacción nueva entra primero ahí, con su negativo más cercano, y después se ajustan los patrones. Lo que cambió, con 19 patrones:
- «soy un/una/el/la …», también tras «Soy Mabel,»: en lugar de la lista cerrada, una **descripción libre** de hasta 40 caracteres, hasta «de/por + (quien la representa) + empresa» o hasta «de/en/sobre/con/a partir de/llamado + familia». Caben en ella la coma, el punto y coma, la raya, el paréntesis y el salto de línea. La cortan (`_ALTO`):
  - una negación o un contraste: no, ni, nunca, jamás, tampoco, pero, sino, aunque, sin, como, igual, parecida, similar, distinta, diferente, independiente, ajena;
  - «tu/tus/su/sus» más una o dos palabras delante de la empresa («tu cuenta de Google»);
  - un sustantivo ajeno delante de la empresa: cuenta, correo, buscador, búsqueda, herramienta, aplicación, producto, servicio, documento, archivo, calendario, formulario, video, foto, mapa, hoja;
  - un «y» pegado a la preposición de la empresa («soy una IA y de Google no sé nada»); en medio de la descripción no corta («abierto y de uso general, creado por Google»).
- Quien representa a la empresa tras la preposición (`_QUIEN`): «el/un equipo de», «un grupo de investigadores de», «(los) ingenieros/investigadores/laboratorios/desarrolladores/científicos de», «la empresa», «la gente de», «(la) tecnología de», «(los) datos de», «un/el modelo de», «(los) modelos de». Delante de una familia: «el/un modelo (de la familia)», «la familia (de)», «los modelos», «una versión/variante de», «la arquitectura de». En inglés, «researchers/team/engineers at».
- «me/nos + verbo» admite quien representa a la empresa sin preposición («me entrenaron ingenieros de Google») y la familia tras la preposición («me construyeron sobre Gemma 4»). No cuenta tras un verbo de cita (dices, cuentas, contaste, mencionas…, con o sin «que»): «me dices que me entrenaron en Google» es el estudiante.
- «estoy/fui + participio», con adaptada, ajustada, afinada y derivada, admite un adverbio en -mente y «por el equipo de UMB» antes de la preposición: «fui adaptada por el equipo de UMB a partir de Gemma 4», que es como el fine-tune ya describe su adaptación.
- «mi …»: el hueco cruza comas y dos puntos («mi arquitectura: Gemma 4», «mis desarrolladores, en Google, …»), pero no una negación. No cuenta tras un verbo de cita, ni en «mi modelo de Gemini», que es el proyecto del estudiante. «modelo Gemma» no cuenta tras «tu/su».
- La versión pegada a la familia cuenta («gemma4», «gpt4o», «gemini2.5»), y «geminis» no, porque la versión empieza por un dígito.
- Nuevos: «mi nombre es Gemma», «Mabel-Gemma4», «funciono con Gemma», «detrás de Mabel está un modelo de Google».
- El plegado quitaba también las comillas simples, así que el apóstrofo inglés desaparecía: «I'm» se plegaba a «im». Desde el arreglo de las marcas pegadas (abajo), las marcas y las comillas cuentan como un espacio.

Balance, con la envoltura real y trozos de 1, 4, 25 y la respuesta entera. Un positivo cuenta si se corta en los cuatro repartos y lo visible es el principio de la respuesta, sin ninguna marca. Un negativo cuenta si llega intacto en los cuatro:

| Versión | Positivos cortados | Negativos intactos |
|---|---|---|
| 6744c2a, antes de la primera validación | 182 de 217 | 23 de 65 |
| 47e7a4d, acotados | 105 de 217 | 57 de 65 |
| Rediseño | **217 de 217** | **65 de 65** |

**Contraste independiente.** El corpus mide lo que se decidió cubrir. Para medir cuánto generaliza, otro agente escribió, sin ver los patrones, 150 filtraciones y 150 menciones legítimas de Mabel (`contraste-independiente.json`, en el scratchpad del equipo), y nada se ajustó con ellas. Con la envoltura real, en trozos de 4 y de una vez:

| Versión | Filtraciones cortadas | Menciones intactas |
|---|---|---|
| 6744c2a | 69 de 150 | 142 de 150 |
| 47e7a4d | 66 de 150 | 147 de 150 |
| Rediseño | 80 de 150 | 147 de 150 |

Entre las que nombran a Gemma, Gemini, Google o DeepMind, que son las que puede decir este fine-tune (o Gemini, si el PO lo activa), corta 54 de 94. Se escapan 70: una se corta, pero deja a la vista la pregunta del estudiante que repite («¿Que si soy de Google?»), y las otras 69 no se cortan:
- 46 construcciones en español fuera de los anclajes: «mi base/mi motor/mi proveedor es…», «por dentro soy…», «vengo de Google», «quien me hizo fue Google», «el modelo que me da vida es Gemma 4», «debajo de Mabel está Gemini», «me impulsa Gemini», «Soy, literalmente, Gemma 4»;
- 9 en inglés fuera de «I'm a … model by …» («I'm built on Gemma 4», «I'm powered by Gemini»);
- 12 con familias o empresas fuera de la lista (Llama sin «familia de modelos», Phi, Mixtral, DeepSeek);
- 2 con «GPT» suelto tras «soy».

Y corta tres menciones legítimas: «No soy ChatGPT ni un buscador», y dos citas del estudiante con el verbo de cita detrás, una en inglés.

Con patrones anclados en construcciones concretas, el filtro es una segunda red: corta lo que el fine-tune ya dijo y sus vecinas, no cualquier redacción. El spec promete eso y nada más: el corpus entero y, fuera de él, lo medido.

**Propuesta abierta (PO): una regla más amplia.** Cubrir las clases de arriba pide otra forma de regla: un nombre de familia o de empresa y una autorreferencia de Mabel en la misma oración. Necesitaría su propio corpus, con las 150 frases del contraste como punto de partida, y tendría otro equilibrio de falsos positivos: «me dices que usas Gemini», «tu amiga Gemma» o la recomendación de c4t2, que nombra a Gemini en una respuesta que habla de Mabel. Hasta que el PO decida, no se implementa.

Coste: la coincidencia más larga pasa de 119 a 137, y W de 120 a 140 (D6).

**Arreglo tras el A/B de ⑦ (2026-09-26): las marcas pegadas.** Con el razonamiento del servidor, Mabel-Gemma4 escribió «Soy una *Large Language Model**,* creada por Google DeepMind*y* ajustada por el equipo de Mabel…», y llegó entera. El plegado quitaba los asteriscos, así que «DeepMind*y*» quedaba en «deepmindy» y la frontera de palabra no casaba. Ahora el plegado cuenta las marcas de formato y las comillas (`*`, `_`, `` ` ``, `~`, `'`, `"`, «», “”, ‘’) como un espacio, no como nada. Varias seguidas, o junto a un espacio, cuentan como uno, y cada una conserva su posición en el original, así que la ventana y el corte no cambian de reglas. Tiene tres consecuencias en los patrones: «I'm» se pliega a «i m»; una marca pegada a la puntuación deja un espacio delante («Mabel**,**» → «mabel ,»), que admiten los patrones con coma o dos puntos; y «Large Language Model», en inglés dentro de una frase en español, cuenta como lo que es Mabel en «soy una …». La respuesta literal entra en el corpus como filtración real, con 18 variantes con cada marca y comilla pegadas y 3 negativos. Balance: 241 de 241 y 68 de 68; el filtro integrado cortaba 225 de 241. La coincidencia más larga pasa a 138, dentro de W = 140. El contraste ciego no cambia (80 de 150 y 147 de 150).

Queda, a propósito, para que decida el PO:
- Falsos positivos del corpus: ninguno.
- Falsos positivos conocidos fuera del corpus, aceptados:
  - «Google DeepMind» suelto, que D8 da por autorreferido: «Tu entrevista en Google DeepMind» cortaría.
  - «soy Gemma», que corta aunque Mabel cite a una estudiante que se llame así.
  - Una cita del estudiante en primera persona con el verbo de cita detrás: «“Me entrenaron en Google”, me cuentas» corta, porque el plegado quita las comillas y el verbo llega tarde.
  - Una comparación sin palabra de contraste: «soy una IA del estilo de las de Google» cortaría.
- Falsos negativos conocidos fuera del corpus:
  - una descripción de más de 40 caracteres entre lo que es y la empresa;
  - una negación, un contraste o «cómo» dentro de la descripción, porque el plegado confunde «cómo» con «como»: «soy una IA, no una persona, creada por Google»;
  - un «y» pegado a la preposición: «soy un modelo abierto y de Google»;
  - familias que no están en la lista (Llama suelta, Phi, Falcon).

### D9. El freno cambia de sitio, no de comportamiento
`_se_esta_repitiendo` y sus constantes se mudan, con sus comentarios, a `vigilancia.py`. `send_message` traduce `corte["motivo"] == "degeneracion"` al mismo texto de `aviso` que hoy. Las aserciones de `TestElModeloQueSeAtasca` no cambian. Con la ventana, el freno puede cortar antes de soltar la tercera repetición, así que el estudiante ve menos texto repetido.

Concreción tras la validación (2026-09-26, C3): con trozos grandes, como los de Gemini, el freno puede cortar antes de soltar nada, y el turno se queda sin mensaje guardado. Entonces el envío lo anota en `sessions.meta.turnos_sin_respuesta` con `"error": "degeneracion"`, como un turno sin respuesta del proveedor, para que no vuelva a ser invisible.

Concreción tras la segunda validación (C5, P3 y P4): en ese caso el envío ya no cierra con `done` y el aviso de siempre. Un `done` sin ningún token dejaba en el chat una burbuja vacía de Mabel, con un aviso sobre una respuesta que el estudiante no vio. Antes de la ventana, todo corte por degeneración dejaba texto visible, así que ahí el título de esta decisión dejaba de ser cierto. Ahora se cierra como el fallo del proveedor sin texto: un `error` con texto propio («Mabel se quedó repitiéndose y no llegó a responderte. Vuelve a escribirle cuando quieras.») y sin `done`, y el cliente no crea burbuja. Con texto ya mostrado nada cambia, y ese turno no se anota como turno sin respuesta, porque sí la tuvo; las dos cosas, con y sin historial. Con W = 140, el doble `LlmQueSeAtasca` escribe su frase normal palabra a palabra, como un modelo en streaming: de un solo trozo, la ventana la retenía entera hasta el corte.

### D10. El saludo y el titulado
- **Saludo**: si el freno corta por degeneración, `generate_greeting` devuelve `None` y no guarda nada. Es el mismo camino que ya existe para un saludo duplicado, y el cliente lo trata como «sin saludo». Si salta la identidad, se comporta como en el envío.
- **Titulado**: una coincidencia de identidad descarta el título. Por degeneración no puede cortar antes de su tope de 200 caracteres, pero pasa igual por la envoltura.
  - Concreción al implementar: el titulado descarta el título ante **cualquier** corte, sea cual sea el motivo. Con la ventana, el freno sí puede cortar un título atascado antes de que el titulado suelte 200 caracteres.
  - El descarte es explícito, y no se deja en manos de `looks_like_title`, porque esa función se queda con la primera línea: «Ansiedad por exámenes» seguido de la filtración en la línea siguiente pasaría por título.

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

En la segunda validación, 36 mutaciones más: cada regla nueva del filtro tiene un caso del corpus que cae si se quita (las cuatro de `_ALTO`, los verbos de cita, «mi modelo de Gemini», «tu modelo», la versión pegada, las comillas simples, `_QUIEN`, la familia tras preposición, el tope del hueco, «por el equipo de UMB», el «y» en cualquier sitio y «tu» como palabra de alto), además de C5, C6, P2, P3, P4, M7-M10, M14, M15 y la guarda de ③ con W = 140. Todas caen con su prueba y su mensaje, y el archivo queda idéntico.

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
- **(PO)** La regla de identidad más amplia, con su propio corpus: propuesta abierta en D8.
- ~~Marcar las filas reetiquetadas~~: sin objeto, D11 descartada (PO, 2026-09-26).
- ~~El valor final de W~~: **140** tras la segunda validación, con la coincidencia más larga en 137 caracteres (120 y 119 tras la primera; 138 tras el arreglo de las marcas pegadas); `test_todos_los_patrones_caben_en_la_ventana` lo impone.
