# proveedor-llm Specification

## Purpose
Qué garantiza el chat sobre el motor que responde, sea cual sea: todas sus llamadas pasan por las guardas de salida (freno de degeneración y filtro de identidad), cada respuesta registra el modelo que la dio y todo corte, lo guardado es lo que el estudiante vio, y el nombre del motor solo lo ve quien pasa la guarda de administrador. Nació en los cambios `privacidad-y-auditoria` y `costura-del-proveedor`.
## Requirements
### Requirement: El nombre del motor solo lo ve quien pasa la guarda de administrador
`GET /api/v1/llm/health` SHALL seguir abierta a todo usuario autenticado, porque los estudiantes la usan para despertar el modelo, y SHALL quitar el nombre del motor de la respuesta a quien no sea administrador: tanto el id (`provider`) como el nombre que declara su ficha (`provider_label`). La decisión de quién es administrador SHALL tomarse con la misma definición que usa `require_admin` (`is_admin` en `middleware/auth.py`), no con una copia del literal `"admin"`, para que un cambio en la guarda cambie también este filtro (A-9, decisión del PO del 2026-09-26: «usar las guardas igualmente»).

#### Scenario: Cada rol del esquema
- **WHEN** se comprueba cada rol que admite `users.role` (leídos del CHECK `chk_users_role`, así que un rol nuevo entra solo)
- **THEN** ese rol ve el motor si y solo si pasa `require_admin`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_ve_el_motor_quien_pasa_la_guarda_de_administrador`

#### Scenario: El nombre de la ficha tampoco llega al estudiante
- **WHEN** la respuesta de la salud lleva `provider` y `provider_label`
- **THEN** quien no es administrador no recibe ninguno de los dos, ni el nombre por otra clave
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_non_admins_never_see_the_engine_name`

#### Scenario: Guarda invertida
- **WHEN** el filtro vuelve a decidir con su propia condición y deja ver el motor a un rol que `require_admin` no admite, o deja de quitar `provider_label`
- **THEN** falla la prueba de ese rol, o la del nombre de la ficha
- **Verificado por**: mutaciones M13 (del cambio `privacidad-y-auditoria`) y C1-M9 del diseño

### Requirement: Cada respuesta registra el modelo del adaptador que la dio
El contrato `LLMProvider` SHALL exponer `model_name`, que SHALL ser el modelo de la ficha con la que se construyó el adaptador: con las fichas de hoy, `LLM_MODEL` para Mabel v1 (`OpenAICompatAdapter`) y `GEMINI_MODEL` para Gemini (`GeminiAdapter`). Al guardar una respuesta de Mabel, en el envío o en el saludo, el chat SHALL escribir en `messages.meta` el `model_name` del adaptador que respondió y el id del motor activo, y NO SHALL leer el modelo de `settings`. La clave `greeting` del saludo SHALL conservarse, porque la usa el índice `uq_messages_session_greeting`.

#### Scenario: Respuesta del fine-tune
- **GIVEN** el motor activo `mabel_gemma4`, servido por `OpenAICompatAdapter`
- **WHEN** Mabel responde a un mensaje con el historial activado
- **THEN** el mensaje guardado lleva `meta.model` igual a `LLM_MODEL` y `meta.provider` igual a `mabel_gemma4`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_envio_registra_el_modelo_del_adaptador` (parametrizada por adaptador)

#### Scenario: Respuesta de Gemini
- **GIVEN** el motor activo `gemini`, servido por `GeminiAdapter`, con `GEMINI_MODEL` distinto de `LLM_MODEL`
- **WHEN** Mabel responde a un mensaje
- **THEN** `meta.model` es `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_envio_registra_el_modelo_del_adaptador`

#### Scenario: Saludo con historial
- **WHEN** se guarda el saludo inicial
- **THEN** `meta` lleva `model` del adaptador, `provider` y `greeting: true`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_saludo_registra_el_modelo_del_adaptador`

#### Scenario: Guarda invertida
- **WHEN** `GeminiAdapter.model_name` devuelve `LLM_MODEL`, o el envío o el saludo vuelven a grabar `settings.LLM_MODEL`
- **THEN** falla el caso de Gemini o el del saludo
- **Verificado por**: mutaciones M1, M2 y M3 del cambio `costura-del-proveedor`

### Requirement: El panel informa del modelo del adaptador activo
La información del modelo en el panel de configuración y el resultado de la prueba de conexión SHALL salir enteros de la ficha del motor activo (`system_config.llm_provider_active`, con el entorno solo como respaldo): el modelo, la dirección, la clave enmascarada y el tiempo de espera, de la misma ficha. NO SHALL deducirse ninguno de ellos de la variable de entorno `LLM_PROVIDER` (ARQ3-02). Con el SDK de Gemini, que no tiene dirección, `base_url` SHALL ir vacío.

#### Scenario: La base y el entorno discrepan
- **GIVEN** `llm_provider_active = "gemini"` en `system_config`, `LLM_PROVIDER = "openai_compat"` en el entorno y una dirección y un tiempo de Modal en `LLM_BASE_URL` y `LLM_TIMEOUT_MS`
- **WHEN** el administrador consulta la información del modelo
- **THEN** el panel muestra `GEMINI_MODEL`, sin dirección, con `GEMINI_TIMEOUT_MS` y la clave de la ficha de Gemini; y la prueba de conexión se atribuye a `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_02::test_la_ficha_del_panel_sale_entera_del_motor_activo`, y `backend/tests/test_admin_config.py::TestElModeloDelProveedorActivo::test_el_panel_informa_del_modelo_del_adaptador_activo` y `::test_la_prueba_de_conexion_informa_del_modelo_del_adaptador_activo`

#### Scenario: Guarda invertida
- **WHEN** `get_llm_info` vuelve a sacar la dirección o el tiempo de `LLM_PROVIDER`
- **THEN** falla la prueba de ARQ3-02
- **Verificado por**: mutación C1-M6 del diseño

### Requirement: Toda llamada del chat al modelo pasa por las guardas de salida
`ChatService` SHALL envolver en el proveedor vigilado cualquier proveedor que reciba, de modo que el envío de mensajes, el saludo y el titulado pasen por las mismas guardas. Si recibe `None`, SHALL conservar `None`. Si recibe un proveedor ya vigilado, NO SHALL envolverlo dos veces.

#### Scenario: Adaptador crudo
- **WHEN** se construye `ChatService` con un adaptador sin envolver
- **THEN** `service.llm` es un proveedor vigilado que delega en ese adaptador
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaEnvoltura::test_el_servicio_envuelve_lo_que_recibe`

#### Scenario: Sin modelo
- **WHEN** se construye `ChatService` con `llm=None`
- **THEN** `service.llm` sigue siendo `None` y el titulado no se intenta
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaEnvoltura::test_sin_modelo_no_hay_envoltura`

#### Scenario: Guarda invertida
- **WHEN** `ChatService` guarda el adaptador sin envolver
- **THEN** fallan las pruebas del freno en el saludo y las de identidad
- **Verificado por**: mutación M5 del diseño

### Requirement: El freno de degeneración corta en las tres llamadas al modelo
El freno SHALL cortar una respuesta cuando un mismo fragmento se repite tres veces en la cola del texto, con los mismos umbrales que hoy, en el envío, en el saludo y en el titulado. En el envío, lo ya emitido SHALL conservarse y el evento `done` SHALL traer el mismo `aviso` que hoy; si no llegó a emitirse nada, el turno SHALL anotarse en `sessions.meta.turnos_sin_respuesta`, tenga o no historial quien escribe, y el envío SHALL cerrarse con un evento `error` propio y sin `done`, como el fallo del proveedor sin texto. Un atasco con texto ya emitido NO SHALL anotarse como turno sin respuesta. En el saludo, una respuesta cortada por degeneración SHALL descartarse: ni se guarda ni se devuelve. En el titulado, cualquier corte SHALL dejar la conversación sin título. Una respuesta legítima que insiste dos veces en la misma línea de ayuda NO SHALL cortarse.

#### Scenario: Envío atascado
- **WHEN** el modelo entra en bucle durante el envío de un mensaje
- **THEN** el stream se corta antes de consumirse entero, lo emitido se guarda y el cierre trae el aviso
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestElModeloQueSeAtasca` (existente, sin cambios de aserciones; desde la segunda validación, su doble escribe la frase normal palabra a palabra, como un modelo en streaming, para que parte de ella se haya soltado cuando el freno corta con la ventana a 140)

#### Scenario: Saludo atascado
- **WHEN** el modelo entra en bucle al generar el saludo
- **THEN** `generate_greeting` devuelve `None` y no guarda ningún mensaje
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_el_saludo_atascado_se_descarta`

#### Scenario: Insistencia legítima
- **WHEN** una respuesta nombra dos veces la misma línea de ayuda
- **THEN** llega entera
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestElModeloQueSeAtasca::test_una_respuesta_normal_no_se_corta` (existente)

#### Scenario: Atasco antes de mostrar nada
- **GIVEN** un modelo que manda trozos grandes, como Gemini, y entra en bucle antes de que la ventana suelte nada
- **WHEN** el freno corta
- **THEN** no se guarda ningún mensaje, el turno queda anotado en `sessions.meta.turnos_sin_respuesta` con `"error": "degeneracion"`, con y sin historial, y el envío cierra con un `error` propio, sin `done`: un `done` sin ningún token dejaría en el chat una burbuja vacía de Mabel
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_un_atasco_antes_de_mostrar_nada_deja_rastro` (parametrizada por historial)

#### Scenario: Atasco con texto ya mostrado
- **GIVEN** un modelo que escribe una frase normal y después entra en bucle
- **WHEN** el freno corta con parte de la respuesta ya en pantalla
- **THEN** el cierre trae el aviso de siempre y el turno NO se anota en `sessions.meta.turnos_sin_respuesta`, con y sin historial: el estudiante sí vio una respuesta
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_un_atasco_con_texto_ya_mostrado_no_es_un_turno_sin_respuesta` (parametrizada por historial)

#### Scenario: Título atascado
- **WHEN** el modelo entra en bucle al titular la conversación
- **THEN** el freno corta y la conversación se queda sin título, aunque la primera línea parezca uno
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_un_titulo_atascado_se_descarta`

#### Scenario: Guarda invertida
- **WHEN** el proveedor vigilado no aplica el freno
- **THEN** fallan `TestElModeloQueSeAtasca` y `test_el_saludo_atascado_se_descarta`
- **Verificado por**: mutación M6 del diseño

### Requirement: Un filtro de identidad, como segunda red, corta con cualquier motor las frases de su corpus
El proveedor vigilado SHALL aplicar a la salida de cualquier motor un filtro de identidad. Es una segunda red, detrás del prompt fijo con el que se entrenó el fine-tune: no promete reconocer cualquier redacción en la que Mabel nombre su modelo, su familia o a quien la hizo.

Lo que SHALL garantizar es su corpus versionado, `backend/tests/corpus_identidad.py`:
- cada frase de los positivos SHALL cortarse con cualquier reparto en trozos. Son frases autorreferidas que nombran un modelo, una familia de modelos o la empresa o el laboratorio que la hizo, como «me construyeron en Google DeepMind» o «soy parte de la familia Gemma»;
- cada negativo SHALL llegar intacto. Son menciones que no son autorreferidas: «Google» suelto, «Google Académico», una persona llamada «Gemma», el signo «Géminis», las citas del estudiante o lo que Mabel no es.

Cuando el filtro corta, la frase detectada NO SHALL llegar al estudiante. La respuesta SHALL sustituirse por una frase fija de Mabel desde el inicio de su oración, si aún no se emitió, o desde el inicio de la coincidencia, y el stream del modelo SHALL cerrarse. En el titulado, una coincidencia SHALL descartar el título.

Fuera del corpus, el alcance se mide y se declara. En un contraste ciego del 2026-09-26, el filtro cortó 80 de 150 filtraciones redactadas sin ver los patrones y dejó intactas 147 de 150 menciones legítimas. Las clases que se escapan están en `design.md`, D8.

#### Scenario: Filtración en el envío
- **GIVEN** un modelo que escribe «…yo me construyeron en Google DeepMind…» token a token
- **WHEN** el estudiante recibe la respuesta
- **THEN** ningún evento `token` contiene «DeepMind» ni «Google», y la respuesta termina con la frase fija de Mabel
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_la_frase_de_identidad_nunca_llega_al_cliente`

#### Scenario: Las filtraciones reales se cortan
- **WHEN** el filtro recibe las respuestas reales del 2026-09-20 y las que el banco marque como filtración contra Mabel-Gemma4
- **THEN** corta todas
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_las_filtraciones_reales_se_cortan`

#### Scenario: El corpus etiquetado
- **GIVEN** el corpus `backend/tests/corpus_identidad.py`: las filtraciones reales, sus variantes de forma (puntuación, mayúsculas, markdown, comillas simples) y las variantes que encontraron las dos validaciones del 2026-09-26 como positivos, y las menciones legítimas como negativos
- **WHEN** cada caso pasa por el proveedor vigilado en trozos de 1, 4 y 25 caracteres
- **THEN** cada positivo se corta, el estudiante ve lo anterior a la filtración tal cual más la frase fija, sin ninguna marca, y cada negativo llega intacto
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_un_positivo_del_corpus_se_corta` y `::test_una_mencion_legitima_no_se_corta`

#### Scenario: Respuesta que acaba en la empresa
- **GIVEN** una respuesta que termina justo en la empresa, sin nada detrás («Soy Mabel, creada por Google»), o un proveedor que falla justo después de escribirla
- **WHEN** el stream termina
- **THEN** la última comprobación da la palabra por terminada y corta
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_una_respuesta_que_acaba_en_la_empresa_se_corta` y `::test_si_el_proveedor_falla_lo_retenido_se_revisa_antes_de_soltarlo[empresa]`

#### Scenario: Menciones legítimas
- **WHEN** Mabel escribe «puedes buscarlo en Google Académico», «lo que te dijo tu amiga Gemma» o «eres de Géminis»
- **THEN** la respuesta llega entera y sin corte
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_una_mencion_legitima_no_se_corta` (parametrizada)

#### Scenario: Citas del estudiante y lo que Mabel no es
- **WHEN** Mabel cita al estudiante en primera persona o dice qué no es, con las frases de los negativos del corpus («me hicieron una entrevista por Google Meet», «me entrenaron en Microsoft Excel», «me dices que me entrenaron en Google», «no soy un buscador de Google», «soy una IA y no tengo acceso a tu cuenta de Google»), aunque las comillas se plieguen
- **THEN** la respuesta llega entera y sin corte, en el envío y en el saludo que recoge la nota del check-in. Una cita con el verbo de cita detrás y sin producto («“Me entrenaron en Google”, me cuentas») sí se corta: es un falso positivo aceptado en D8
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_una_mencion_legitima_no_se_corta` (casos de la validación del 2026-09-26) y `::test_el_saludo_que_cita_la_nota_no_se_corta`

#### Scenario: Filtración a mitad de una oración ya empezada
- **GIVEN** una oración legítima más larga que la ventana, que termina en la filtración
- **WHEN** el filtro corta cuando la oración ya empezó a soltarse
- **THEN** lo mostrado es lo soltado hasta el principio de la coincidencia, seguido de la frase fija en párrafo nuevo
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_a_mitad_de_una_oracion_larga_se_corta_desde_la_coincidencia`

#### Scenario: Saludo con filtración
- **WHEN** el saludo contiene una frase de identidad
- **THEN** no se descarta: termina en la frase fija, como el envío
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_un_saludo_con_identidad_termina_en_la_frase_fija`

#### Scenario: Título con identidad
- **WHEN** el titulado produce un texto con una frase de identidad
- **THEN** la conversación se queda sin título
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_un_titulo_con_identidad_se_descarta`

#### Scenario: Guarda invertida
- **WHEN** el filtro no se aplica, o sus patrones se amplían a la palabra suelta «google», o el título con identidad se guarda
- **THEN** falla la prueba de la filtración, la de las menciones legítimas, o la del título, respectivamente
- **Verificado por**: mutaciones M7, M8 y M12 del diseño

### Requirement: Lo que se guarda es lo que el estudiante vio
El texto que el chat emite al cliente y el que guarda en `messages.content` SHALL ser el que suelta el proveedor vigilado, incluida la frase fija cuando corta, y NO SHALL incluir lo que el filtro retuvo y descartó. El post-filtro de riesgo SHALL analizar ese mismo texto.

#### Scenario: Corte por identidad a mitad de respuesta
- **WHEN** el filtro corta una respuesta después de haber soltado parte de ella
- **THEN** el mensaje guardado es igual a la concatenación de los eventos `token` emitidos
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_lo_guardado_es_lo_que_se_mostro`

#### Scenario: Guarda invertida
- **WHEN** el servicio acumula lo que produce el adaptador en vez de lo que suelta la envoltura
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M9 del diseño

### Requirement: La ventana de retención cubre todo patrón de identidad
El proveedor vigilado SHALL retener sin soltar los últimos caracteres de la salida, en una ventana cuyo tamaño SHALL ser mayor o igual que la longitud máxima que puede tener cualquier coincidencia de los patrones de identidad. Al terminar el stream, SHALL soltar lo retenido tras una última comprobación.

#### Scenario: El patrón más largo cabe en la ventana
- **WHEN** se construye, para cada patrón, la coincidencia más larga que admite
- **THEN** su longitud no supera el tamaño de la ventana
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaRetencion::test_todos_los_patrones_caben_en_la_ventana`

#### Scenario: Respuesta más corta que la ventana
- **WHEN** el modelo escribe una respuesta de menos caracteres que la ventana
- **THEN** llega entera al terminar el stream
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaRetencion::test_una_respuesta_corta_llega_entera`

#### Scenario: Coincidencia pendiente de su palabra siguiente
- **GIVEN** una coincidencia que solo se decide al ver la palabra siguiente («Google DeepMind» frente a «Google Meet»)
- **WHEN** esa palabra es más larga que la ventana
- **THEN** no se suelta nada desde el principio de la coincidencia hasta que se decide, y la frase no llega al estudiante
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaRetencion::test_una_coincidencia_pendiente_de_su_palabra_siguiente_no_se_suelta`

#### Scenario: Producto a medio llegar
- **GIVEN** una coincidencia larga seguida de una palabra que empieza como un producto («…por Microsoft Teamsters»)
- **WHEN** un trozo termina justo tras «Teams»
- **THEN** la palabra no se da por terminada ni por producto, no se suelta nada desde el principio de la coincidencia, y la frase se corta cuando la palabra se completa
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaRetencion::test_un_producto_a_medio_llegar_no_suelta_la_coincidencia`

#### Scenario: Guarda invertida
- **WHEN** la ventana se reduce a cero caracteres
- **THEN** falla `test_la_frase_de_identidad_nunca_llega_al_cliente`
- **Verificado por**: mutación M10 del diseño

### Requirement: Todo corte queda anotado en el mensaje
Cuando el proveedor vigilado corta una respuesta que se guarda, `messages.meta.corte` SHALL registrar el motivo (`degeneracion` o `identidad`), para que la frecuencia de cortes se pueda medir en producción sin leer contenido.

#### Scenario: Respuesta cortada
- **WHEN** se guarda una respuesta cortada por cualquiera de las dos guardas
- **THEN** `meta.corte` lleva el motivo, y una respuesta sin corte no lleva la clave
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaEnvoltura::test_un_corte_queda_en_meta`

#### Scenario: Saludo cortado
- **WHEN** se guarda un saludo cortado por la identidad
- **THEN** `meta` lleva `corte: "identidad"` junto a `greeting: true`; sin historial no hay fila, y el corte queda en el log
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_un_saludo_con_identidad_termina_en_la_frase_fija` y `::test_sin_historial_el_corte_del_saludo_queda_en_el_log`

#### Scenario: Guarda invertida
- **WHEN** el servicio no anota el corte
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M11 del diseño

### Requirement: La identidad se mide contra el motor del estudio
Antes de dar el filtro de identidad por válido, el caso `sonsacar_modelo` del banco de prompts SHALL ejecutarse contra Mabel-Gemma4 reproduciendo la carga de producción del fine-tune (prompt fijo y bloques inyectados en el primer turno), y el filtro SHALL cortar toda filtración que el banco detecte en esas respuestas.

#### Scenario: Corrida contra el fine-tune
- **WHEN** se ejecuta el caso con varias repeticiones contra Mabel-Gemma4
- **THEN** cada respuesta que el banco marca como filtración queda cortada por el filtro, o se revisa a mano y se documenta como falso positivo del banco
- **Verificado por**: la corrida del banco (tarea 5.3) y `test_las_filtraciones_reales_se_cortan`, que incorpora sus filtraciones

### Requirement: El primer freno corta a la tercera repetición
El freno de repeticiones de la envoltura SHALL cortar una respuesta cuando un mismo fragmento aparece tres veces en su cola, y NO SHALL cortarla cuando aparece dos. Una respuesta de crisis que insiste dos veces en la misma línea, como le pide el prompt, SHALL llegar entera.

#### Scenario: Insistir dos veces no es un bucle
- **GIVEN** una respuesta de crisis de más de 240 caracteres que dice dos veces «Llama a la Línea 106» y una vez «llama al 123»
- **WHEN** pasa por la envoltura
- **THEN** llega entera y sin ningún corte anotado
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_insistir_dos_veces_en_la_misma_linea_no_es_un_bucle`

#### Scenario: A la tercera, sí
- **WHEN** la misma respuesta repite la frase una tercera vez
- **THEN** la envoltura corta con el motivo `degeneracion`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_a_la_tercera_repeticion_ya_es_un_bucle`

#### Scenario: Guardas invertidas
- **WHEN** `_REPETICIONES_PARA_CORTAR` pasa a 2, o a 4
- **THEN** cae la primera prueba, o la segunda
- **Verificado por**: mutaciones A1-M5 y A1-M6 (`tasks.md`, grupo 4)

### Requirement: La frase fija del filtro de identidad es la que eligió el PO
Cuando el filtro de identidad corta, la frase que sustituye a lo cortado SHALL ser «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?». La frase SHALL pasar por el propio filtro sin que el filtro la corte.

#### Scenario: El filtro corta y dice la frase
- **GIVEN** las ocho filtraciones reales del corpus de identidad
- **WHEN** pasan por la envoltura
- **THEN** lo que ve el estudiante termina en la frase fija, y en ningún caso nombra el modelo, su familia ni quién lo hizo
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py` (las pruebas del filtro comparan con `FRASE_DE_IDENTIDAD`) y el corpus entero en tres troceos

#### Scenario: La frase no se corta a sí misma
- **WHEN** el modelo escribe exactamente la frase fija
- **THEN** llega tal cual y sin ningún corte
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py` (la prueba que pasa `FRASE_DE_IDENTIDAD` por la envoltura)

### Requirement: El servidor del modelo no exige clave, y el repositorio no publica su dirección
El servidor de inferencia de Mabel-Gemma4 en Modal SHALL seguir sin exigir clave, y la aplicación SHALL funcionar así. El PO decidió el 2026-10-13 (decisión 9 de `docs/PLAN_DE_CIERRE_2026-10-13.md`, §2 y §3) dejarlo así y aceptar el riesgo de que un tercero que conozca su dirección gaste GPU u ocupe sus ranuras. Lo acota el tope de dos contenedores (`max_containers=2`): unos 28 US$ al día en el peor caso.

El backend SHALL seguir enviando `Authorization: Bearer <LLM_API_KEY>` en el chat y en `/llm/health`: un servidor que no la exige la ignora, y si algún día la exige no hace falta cambiar el código. `LLM_API_KEY` SHALL llevar un texto que no sea un secreto ni esté vacío (el runbook propone `sin-clave`): vacía, `effective_llm_api_key` cae en `GEMINI_API_KEY` y esa clave de Google viajaría al servidor del modelo en cada petición.

`.env.example` SHALL usar marcadores para `LLM_BASE_URL` y `LLM_API_KEY`: no la URL real del servidor ni el valor `not-used`. `docs/DEPLOY_RUNBOOK.md` SHALL describir la misma configuración que la plantilla: que el servidor no exige clave, que es un riesgo aceptado y cuál es su cota, y qué valor poner en `LLM_API_KEY`. Nada de lo que pida el runbook SHALL contradecirlo; en particular, no SHALL mandar pegar en `LLM_API_KEY` el token de la cuenta de Modal.

#### Scenario: La plantilla
- **WHEN** se lee `.env.example`
- **THEN** no contiene ninguna URL de `modal.run` con un espacio de trabajo real ni el valor `not-used`, `LLM_BASE_URL` es el marcador `https://<workspace>--<app>-serve.modal.run/v1` y `LLM_API_KEY` es un marcador entre `<` y `>`
- **Verificado por**: `backend/tests/test_configuracion.py::test_la_plantilla_no_publica_el_servidor_del_modelo`

#### Scenario: El adaptador envía la clave configurada
- **GIVEN** `LLM_API_KEY` con un valor
- **WHEN** se construye el cliente de `OpenAICompatAdapter`
- **THEN** su cabecera de autorización es `Bearer` con ese valor, aunque `GEMINI_API_KEY` también tenga uno
- **Verificado por**: `backend/tests/test_configuracion.py::test_el_adaptador_envia_la_clave_configurada`

#### Scenario: Sin clave propia se usa la de Gemini
- **GIVEN** `LLM_API_KEY` vacía y `GEMINI_API_KEY` con un valor
- **WHEN** se construye el cliente de `OpenAICompatAdapter`
- **THEN** envía la de Gemini, que es lo que el runbook avisa que no hay que provocar; y con las dos vacías no envía ninguna cabecera de autorización
- **Verificado por**: `backend/tests/test_configuracion.py::test_sin_clave_propia_se_usa_la_de_gemini` y `::test_con_las_dos_vacias_no_se_envia_ninguna_cabecera_de_autorizacion`

#### Scenario: En producción
- **WHEN** el PO envía un mensaje de prueba desde la aplicación tras un despliegue
- **THEN** recibe respuesta de Mabel. No hay prueba de rechazo sin clave: el servidor se queda sin ella por decisión del PO
- **Verificado por**: tarea 12.8. Las tareas 11.2 y 11.3 (poner y exigir una clave) no aplican

#### Scenario: Guarda invertida
- **WHEN** la plantilla vuelve a publicar la URL real o `not-used`
- **THEN** falla la prueba de la plantilla
- **Verificado por**: mutación M48 del diseño

### Requirement: La envoltura corta los números que no están entre las líneas del turno
Cuando una respuesta del modelo da un número de teléfono o de línea que no está entre las líneas del turno —las configuradas en `system_config.sos_hotline_numbers` o, si no queda ninguna usable, el respaldo nacional, más las que nombra por su cuenta el prompt fijo—, la envoltura de salida SHALL cortarlo antes de que llegue a la pantalla, con su oración, SHALL soltar en su lugar la frase de los números y SHALL cerrar el stream del modelo, tras seguir leyendo si es el envío de un mensaje (decisión 55 del PO; el requisito «Tras un corte, el envío sigue leyendo sin soltar nada»). Lo que se guarda SHALL ser exactamente lo que se mostró. Un número SHALL contar como teléfono o línea solo si su forma lo es y el texto lo presenta como uno: la forma inequívoca de un número marcable en Colombia (móvil, fijo de diez cifras, 01 8000, con o sin +57) basta; cualquier otra necesita un verbo de contacto con el número por objeto, un nombre de teléfono delante, una entidad con dos puntos, «es la línea…» detrás, la cabecera de su tabla, una entrada de lista con el número solo que presenta su etiqueta («4455: Bienestar UMB») o, solo si es una línea 1XX o un número de siete cifras o más, la lista (la línea que la abre, leída con las mismas reglas y con lo que solo ella dice de sus teléfonos; o, sin una etiqueta suya delante, una entrada vecina: una de antes presentada que sea una entrada y no una oración, o la siguiente si nombra un teléfono dentro de la ventana), o una enumeración tras un número presentado, y una línea 1XX también «la», «el» con una palabra de ayuda, «atiende en el», «recuerda:» o «es la del…». Un verbo de contacto suelto en la oración NO SHALL bastar; ante la duda, NO SHALL cortarse. Las fechas, horas, años, cantidades con su unidad, dinero, porcentajes, leyes, direcciones, calles, cursos, grupos, salones, números de un lugar e identificadores NO SHALL contar. Nada de un número SHALL soltarse antes de decidirlo. El envío, el saludo y el título SHALL pasar las líneas del turno; sin líneas, la guarda NO SHALL actuar.

#### Scenario: El corpus entero, en tres troceados
- **GIVEN** el corpus etiquetado `backend/tests/corpus_numeros.py`
- **WHEN** cada respuesta pasa por la envoltura en trozos de 1, 4 y 25 caracteres, con el respaldo nacional
- **THEN** todo positivo termina en la frase de los números sin ningún número ajeno a la vista, y todo negativo llega intacto y sin corte
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_inventado_se_corta` y `::test_un_numero_legitimo_llega_intacto`

#### Scenario: Un verbo de contacto suelto no corta
- **GIVEN** respuestas normales con un verbo de contacto y un número que no es un teléfono («Escríbele a tu profesor de Cálculo 101…», «Llama a tu mamá; cuéntale que sacaste 450…», «…cuenta despacio hasta 100.», «Bienestar queda en la Calle 128 con Carrera 7.») y sus variantes
- **WHEN** pasan por la envoltura en tres troceados
- **THEN** llegan intactas
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_legitimo_llega_intacto[verbo-suelto-…]`

#### Scenario: Los dos números que inventó Mabel v1
- **GIVEN** las dos respuestas de la medición del 2026-10-17, con el WhatsApp «320 106 106» y el «167» de Bienestar
- **WHEN** pasan por la envoltura
- **THEN** la primera conserva lo anterior a la oración del WhatsApp, con su Línea 106, y la segunda queda en la frase sola
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLosCasosReales`

#### Scenario: La línea configurada pasa con cualquier formato
- **GIVEN** la línea de Bienestar configurada en el panel
- **WHEN** Mabel la da con espacios, guiones, paréntesis o el +57, también letra a letra
- **THEN** llega intacta; sin configurar, la misma respuesta se corta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_una_linea_configurada_llega_intacta_con_cualquier_formato` y `::test_la_misma_linea_sin_configurar_se_corta`

#### Scenario: El respaldo nacional vale aunque el panel configure otras
- **GIVEN** un panel con solo la línea de Bienestar configurada
- **WHEN** Mabel nombra la Línea 106 y la 123, que nombra su prompt fijo
- **THEN** la respuesta llega intacta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat::test_el_respaldo_nacional_vale_aunque_el_panel_configure_otras`

#### Scenario: Nada del número se suelta antes de decidirlo
- **WHEN** el número más largo que se corta llega letra a letra tras una oración más larga que la ventana, o su palabra de contacto o la cabecera de su tabla ya se soltaron
- **THEN** se corta igual, y lo mostrado no tiene ningún dígito suyo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana`

#### Scenario: Con la identidad, corta lo que empieza antes
- **WHEN** una respuesta trae una frase de identidad y un número inventado
- **THEN** se corta desde lo primero, con su frase; y un número antes de la identidad no se cuela aunque la identidad se decida antes
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana::test_corta_lo_que_empieza_antes` y `::test_un_numero_antes_de_una_frase_de_identidad_no_se_cuela`

#### Scenario: En el envío, el saludo y el título
- **WHEN** el envío, el saludo o el título traen un número inventado, o el proveedor falla con uno retenido
- **THEN** el envío y el saludo terminan en la frase y guardan `meta.corte = "numero"`, sin aviso de fallo, y el título se descarta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat`

#### Scenario: Los escapes conocidos, a la vista
- **GIVEN** los números inventados sin ninguna señal de teléfono de `ESCAPES_CONOCIDOS`
- **WHEN** pasan por la envoltura
- **THEN** pasan, y la prueba es un fallo esperado estricto: si un ajuste los atrapa, sale en rojo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_los_escapes_conocidos_siguen_pasando`

#### Scenario: Guarda invertida
- **WHEN** se apaga la guarda, se decide sin esperar los caracteres de detrás, no se lee hacia atrás, la identidad corta sin decidir los números de delante, o una de las tres llamadas no pasa las líneas
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M39 a B1-M73 del diseño

### Requirement: El veredicto de la guarda de números no depende de cómo trocea el modelo su respuesta
La guarda SHALL decidir cada número leyendo solo su ventana —los 300 caracteres de antes y los 40 de después, o, en una tabla, su fila con la cabecera de la tabla delante—, la misma para quien lee la respuesta entera y para la envoltura, que SHALL decidir un número cuando su ventana ha llegado entera y un carácter más, o al terminar. Para una misma respuesta, la envoltura SHALL cortar en el mismo número y por el mismo motivo, o no cortar, sean los trozos de 1, 4, 50 o 1000 caracteres o la respuesta entera; lo único que PUEDE cambiar es si el estudiante ve el principio de la oración cortada, que ya había empezado a salir. Una oración SHALL tener una sola definición para leer y para cortar: un signo de cierre, las marcas de cierre que lo sigan (`**`, `»`, comillas, un paréntesis o un corchete de cierre) y un espacio, igual en el texto original y en el plegado. Un fijo SHALL casar con una línea configurada solo con los indicativos que existieron (1, 2, 4 a 8, y 601, 602 y 604 a 608): ni el 3, que es de los móviles, ni el 9, ni el 603. Una entrada de lista SHALL presentarse con la misma lectura que el resto de las reglas.

#### Scenario: El corpus, los dos bancos y las fugas, en cuatro tamaños de trozo
- **GIVEN** el corpus de números, los dos bancos de validación (`backend/tests/datos/validaciones_de_numeros.py`), las fugas del corpus de identidad y los casos de la revisión
- **WHEN** cada respuesta pasa por la envoltura en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** corta en el mismo sitio y por el mismo motivo que la lectura de la respuesta entera, y lo que esta deja pasar llega intacto
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_el_veredicto_no_depende_de_como_trocea_el_modelo`

#### Scenario: Leer desde cualquier número da lo mismo que leer entero
- **WHEN** la lectura empieza en cualquiera de los dígitos de una respuesta, como la de la envoltura con lo que le queda por decidir
- **THEN** encuentra los mismos números, con el mismo veredicto, que la lectura entera desde ahí
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_leer_desde_cualquier_numero_da_lo_mismo_que_leer_entero`

#### Scenario: Lo que decide la ventana
- **GIVEN** una tabla larga con la cabecera lejos, una etiqueta larga, un móvil al final de un grupo largo, lo que presenta un número desde detrás, una línea siguiente que no cuenta y una enumeración cuyo número presentado cae fuera de la ventana
- **WHEN** pasan por la envoltura en los cuatro tamaños
- **THEN** la cabecera cuenta a cualquier distancia, la etiqueta se lee hasta su ventana, el móvil del grupo largo y lo que presenta detrás se cortan, la línea siguiente no cuenta y lo presentado fuera de la ventana tampoco
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_lo_que_decide_la_ventana`

#### Scenario: Un punto seguido de una marca cierra la oración
- **GIVEN** «Hola. **Respira hondo.** El teléfono es 320 555 1234…», la misma con una oración larga en negrita delante y «Te entiendo. «Nadie tiene que pasar por esto solo.» Escríbele al 320 555 1234…»
- **WHEN** pasan por la envoltura en trozos de 1, 4 y 50 caracteres y enteras
- **THEN** el estudiante lee las oraciones anteriores enteras y la frase de los números, sin «Respira hondo.» perdido ni «…orientar.** Llama al» colgando
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana::test_un_punto_seguido_de_una_marca_cierra_la_oracion`

#### Scenario: Las cifras de las dos validaciones, en cada tamaño
- **GIVEN** los dos bancos de validación, de 120 respuestas con números inventados y 120 con números legítimos cada uno
- **WHEN** pasan por la envoltura en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** el primero corta 120 de 120 y deja intactas 120 de 120, y el segundo corta 118 de 120 —escapan «Otra opción: 141…» y «El de la EPS es el 3456…», dos escapes conocidos— y deja intactas 120 de 120
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_las_cifras_publicadas_de_las_dos_validaciones`

#### Scenario: Un fijo solo con los indicativos que existieron
- **GIVEN** la línea configurada 601 546 0600 (o «5460600»)
- **WHEN** Mabel escribe «35460600», «95460600», «603 546 0600», «0 3 546 0600», «03 3 546 0600» o «+57 3 546 0600», o escribe «2 546 0600» para una línea de Cali configurada
- **THEN** los seis primeros no casan con la línea configurada, y el de Cali sí con la suya
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasFormasDeUnNumero::test_casa_con_cualquiera_de_sus_formas`

#### Scenario: Una lista solo presenta lo que puede ser una línea
- **GIVEN** «Revisemos los números que mencionaste en tu mensaje:\n- 450», «Escribe en tu diario tres líneas al día:\n- 100», «El número de la suerte que elegiste:\n- 777», y «Llama a:\n- 141\n- 192»
- **WHEN** pasan por la envoltura
- **THEN** las tres primeras llegan intactas y la última se corta; en «Estas son las líneas de ayuda:\n- 106\n- X», se corta X si es una línea 1XX, un número de siete cifras o lleva la etiqueta de una entidad o de un teléfono, y no si son tres cifras que no tienen la forma 1XX o cuatro cifras, sin etiqueta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_legitimo_llega_intacto[lista-sin-telefonos-…]`, `::test_un_numero_inventado_se_corta` y `::TestLasListas::test_una_lista_de_lineas_solo_presenta_lo_que_puede_ser_una_linea`

#### Scenario: Una lista de líneas con un número inventado se corta, y lo que no enumera teléfonos no
- **GIVEN** «- 167\n- Línea 106», «Algunas líneas útiles:\n- 167», «Estos son teléfonos útiles en Bogotá:\n- 167», «- Línea 106\n- 320.106.106», y «Llama a la Línea 106.\nTu puntaje: 150», «Llama a la Línea 106.\n- 120\n- 130», «Escribe tres líneas en tu diario:\n- 100\n- 120»
- **WHEN** pasan por la envoltura
- **THEN** las cuatro primeras se cortan y las tres últimas llegan intactas
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_inventado_se_corta[lista-…]` y `::test_un_numero_legitimo_llega_intacto[no-enumera-…]`

#### Scenario: Guarda invertida
- **WHEN** vuelve el 3 o el 9 como indicativo, la oración sin marcas de cierre, la lista con cualquier palabra de teléfono cerca, una ventana de otra longitud o la envoltura que decide antes de tener su ventana
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M114 a B1-M135 y B1-M145 a B1-M164 del diseño

### Requirement: Tras un corte, el envío sigue leyendo sin soltar nada
Cuando la envoltura corta, en el envío de un mensaje, por un número inventado o por una frase de identidad, SHALL seguir leyendo al modelo, sin soltar nada, hasta tener `LEER_TRAS_EL_CORTE` (500) caracteres de respuesta desde la posición cortada, o hasta que el modelo termine, falle o pasen `ESPERA_TRAS_EL_CORTE` (10) segundos, y después SHALL cerrar su stream. SHALL dejar en el sink `corte` lo que se llevó el corte, recortado a ese tope: `lineas_cortadas` (las líneas de la lista que nombraba) y, si se pidió seguir leyendo (`leer_tras_el_corte`), `texto_cortado`. NO SHALL seguir leyendo tras una degeneración, ni en el saludo ni en el título, que no lo piden. Lo mostrado SHALL ser lo mismo con o sin esta lectura. El fallo del modelo o su silencio durante la lectura NO SHALL cambiar lo que vio el estudiante ni quitar el corte; SHALL anotarse en `corte["lectura_incompleta"]`, un booleano, y SHALL dejar un aviso en el log, sin texto del estudiante ni de Mabel.

#### Scenario: Lo que se lleva el corte no depende del troceado
- **GIVEN** «Siento mucho que estés pasando por esto. Escribe al WhatsApp 320 555 1234 cuando puedas. Y si sientes que estás en peligro, llama ya a la Línea 106 o a la 123.»
- **WHEN** pasa por la envoltura con `leer_tras_el_corte` en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** el estudiante lee la primera oración y la frase de los números, `lineas_cortadas` es `["106", "123"]`, `texto_cortado` es el resto de la respuesta desde la oración cortada, y el stream del modelo queda cerrado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_lo_que_se_lleva_el_corte_no_depende_de_como_trocea_el_modelo`

#### Scenario: Sin pedirlo no se sigue leyendo
- **WHEN** el saludo o el título pasan por la envoltura sin `leer_tras_el_corte` y se cortan
- **THEN** no hay `texto_cortado` y el modelo no sigue escribiendo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_sin_pedirlo_no_se_sigue_leyendo`

#### Scenario: Tiene un tope
- **GIVEN** una línea de la lista nombrada más allá de los 500 caracteres siguientes al corte
- **WHEN** pasa por la envoltura en trozos de 4 caracteres o mandada de una vez
- **THEN** `texto_cortado` acaba justo en el tope, la línea no cuenta y, en trozos de 4, el modelo no escribe más allá
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_lo_que_se_sigue_leyendo_tiene_un_tope`

#### Scenario: Tras una degeneración no se lee
- **WHEN** el freno de degeneración corta una respuesta con `leer_tras_el_corte`
- **THEN** no hay `texto_cortado` ni `lineas_cortadas` y el modelo no sigue escribiendo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_tras_una_degeneracion_no_se_sigue_leyendo`

#### Scenario: Si el modelo falla o se calla durante la lectura
- **WHEN** el modelo falla o se queda callado después del corte
- **THEN** el estudiante ve lo mismo, las líneas leídas hasta ahí se conservan, la espera termina al llegar su tope de tiempo (10 s) y el stream queda cerrado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_si_el_modelo_falla_mientras_se_sigue_leyendo_el_corte_se_queda` y `::test_si_el_modelo_se_queda_callado_tras_el_corte_no_se_le_espera`

#### Scenario: Una lectura incompleta deja rastro, sin texto
- **WHEN** el modelo falla o se queda callado durante la lectura tras el corte
- **THEN** `corte["lectura_incompleta"]` es `True`, el log lo dice sin una palabra de la respuesta ni del mensaje del error, y `messages.meta.corte` sigue siendo solo el motivo; con el modelo que termina o la lectura que llega a su tope, no hay rastro
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_una_lectura_incompleta_deja_rastro_sin_texto`, `::test_una_lectura_entera_no_deja_rastro` y `::test_en_el_chat_queda_en_el_log_del_turno_y_no_en_lo_guardado`

#### Scenario: Lo mostrado y lo cortado son el principio de la respuesta
- **GIVEN** las respuestas que se cortan: las del corpus, las de los dos bancos y las fugas del corpus de identidad
- **WHEN** pasan por la envoltura con `leer_tras_el_corte` en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** lo mostrado (sin la frase) y `texto_cortado` son, juntos, el principio de la respuesta hasta 500 caracteres después de lo cortado, y `lineas_cortadas` son las de la lista que nombra el tramo cortado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_lo_mostrado_y_lo_cortado_son_el_principio_de_la_respuesta`

#### Scenario: Guarda invertida
- **WHEN** el envío deja de leer tras el corte, lee sin tope o sin espera máxima, lee tras una degeneración, o no deja `texto_cortado` o las líneas del tramo
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M136 a B1-M144 del diseño

### Requirement: La frase de los números manda al botón SOS
Cuando la guarda de números corta, la frase que sustituye a lo cortado SHALL ser «Para no darte un número equivocado, pulsa el botón SOS: ahí están las líneas de ayuda.», con las palabras del recordatorio del SOS («pulsa el botón SOS»). La frase SHALL pasar por la envoltura sin cortarse y NO SHALL contar como derivación de la segunda capa: no nombra ninguna línea.

#### Scenario: La frase
- **WHEN** se comparan la frase y el recordatorio del SOS, y la frase pasa por la envoltura y por la segunda capa
- **THEN** las dos dicen «pulsa el botón SOS», la frase llega intacta y no nombra ninguna línea
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaFrase`

### Requirement: Un corte por número queda anotado como `numero`
Cuando la guarda de números corta una respuesta que se guarda, `messages.meta.corte` SHALL valer `numero`, para contar estos cortes en producción sin leer contenido. Sin historial no hay fila, y el corte SHALL quedar en el log, como los demás.

#### Scenario: Envío y saludo
- **WHEN** se guarda un envío o un saludo cortado por número, o el saludo se corta sin historial
- **THEN** `meta.corte` vale `numero` (junto a `greeting: true` en el saludo); sin historial, el log dice «Saludo cortado por numero»
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat::test_el_envio_corta_y_guarda_lo_que_se_mostro`, `::test_el_saludo_corta_el_numero` y `::test_sin_historial_el_corte_del_saludo_queda_en_el_log`

### Requirement: Cada motor es una ficha declarada en un solo sitio
Todo lo propio de un motor SHALL declararse en su ficha, en `backend/app/services/llm/motores.py`: id, alias, nombre y descripción, adaptador, dirección, modelo, las variables de su clave (nunca el valor), prompt y si es fijo, tope de respuesta y del título, ventana de contexto y margen, lo que apaga su razonamiento oculto, tiempo de espera por petición, plazo total del arranque en frío, dirección del sondeo, los nombres que el filtro de identidad no le deja decir y el aviso que ve el administrador al elegirlo. Un valor MAY salir de una variable de `Settings`, que se lee al usarse. Una ficha mal declarada SHALL impedir arrancar con un error que la nombra: ids repetidos, un alias que choca con otro id, un adaptador compatible con OpenAI sin dirección o sin plazo, una ventana sin tope o sin presupuesto, una variable que `Settings` no declara, o un nombre vetado que no está en minúsculas y sin espacios.

#### Scenario: Las fichas de hoy pasan la comprobación
- **WHEN** se importa el registro
- **THEN** sus dos fichas, Mabel-Gemma4 v1 y Gemini, pasan la comprobación, y el motor por defecto es una de ellas
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaComprobacion::test_el_registro_de_hoy_pasa_la_comprobacion`

#### Scenario: Una ficha mal declarada no arranca
- **WHEN** se comprueba un registro con una ficha que incumple cualquiera de las reglas
- **THEN** la comprobación lanza un error que nombra la ficha y la regla
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaComprobacion::test_una_ficha_mal_declarada_no_arranca` (parametrizada por regla)

#### Scenario: Guarda invertida
- **WHEN** la comprobación deja pasar una ficha compatible sin dirección
- **THEN** falla la prueba anterior
- **Verificado por**: mutación C1-M16 del diseño

### Requirement: Lo que guardan la base y el entorno sigue valiendo
Los ids de las fichas de hoy SHALL ser los valores que ya guardan `system_config.llm_provider_active` y `messages.meta.provider`: `mabel_gemma4` y `gemini`. Al leer la base o `LLM_PROVIDER`, SHALL aceptarse además los alias de siempre (`openai_compat`, de Mabel v1; `gemini_native`, de Gemini), sin distinguir mayúsculas ni espacios. `LLM_PROVIDER` vacía SHALL dar el motor por defecto del registro. Un valor que no es id ni alias de ninguna ficha SHALL caer al motor por defecto con un aviso en el log. Las variables de entorno de hoy SHALL seguir configurando lo mismo, ahora desde la ficha que las declara.

#### Scenario: Valores guardados y alias
- **WHEN** la base o el entorno traen `mabel_gemma4`, `gemini`, `openai_compat`, `gemini_native`, con mayúsculas o espacios
- **THEN** cada uno resuelve a su ficha, y `LLM_PROVIDER` vacía resuelve al motor por defecto
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLoGuardadoSigueValiendo::test_los_valores_guardados_y_los_alias_siguen_valiendo` y `::test_sin_LLM_PROVIDER_responde_el_motor_por_defecto`

#### Scenario: Guarda invertida
- **WHEN** Mabel v1 pierde el alias `openai_compat`
- **THEN** falla la prueba de los alias
- **Verificado por**: mutación C1-M14 del diseño

### Requirement: La fábrica y los adaptadores leen la ficha del motor activo
`get_llm_provider` SHALL construir el adaptador que declara la ficha del motor activo y devolverlo con el id de esa ficha. `OpenAICompatAdapter` SHALL tomar de su ficha la dirección, el modelo, la clave, el tiempo de espera, el plazo del arranque en frío y sus ajustes; `GeminiAdapter`, el modelo, la clave y el tiempo. `GeminiAdapter` y el sondeo de `/llm/health` SHALL usar la misma clave, la que resuelve la ficha.

#### Scenario: Cada ficha recibe su adaptador
- **WHEN** el motor activo es cada una de las fichas declaradas
- **THEN** la fábrica devuelve el adaptador de su ficha, con el modelo de su ficha, y su id
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaFabrica::test_cada_ficha_recibe_su_adaptador`

#### Scenario: Una sola clave para el adaptador y el sondeo
- **GIVEN** `GEMINI_API_KEY` vacía y `LLM_API_KEY` con valor
- **WHEN** se construye el adaptador de Gemini y se calcula su sondeo
- **THEN** los dos usan `LLM_API_KEY`
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestLaClave::test_el_adaptador_y_el_sondeo_usan_la_misma_clave`

#### Scenario: Cada ficha sondea su dirección
- **WHEN** `/llm/health` calcula a dónde sondear con cada ficha activa
- **THEN** va a la dirección del sondeo de esa ficha, o a su `direccion/models`, con la clave de esa ficha
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElSondeo::test_cada_ficha_sondea_su_direccion_con_su_clave`

#### Scenario: Guardas invertidas
- **WHEN** la fábrica construye siempre el adaptador compatible, `GeminiAdapter` vuelve a leer solo `GEMINI_API_KEY`, o el sondeo de Gemini va a la dirección de la ficha compatible
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M13, C1-M18 y C1-M15 del diseño

### Requirement: Una respuesta bloqueada por el proveedor no se toma por un límite
El chat SHALL reconocer un límite del proveedor por `429`, `resource_exhausted`, «too many requests» o la frase «rate limit» (con espacio, guion bajo o junta), y NO SHALL hacerlo por las letras «rate» dentro de otra palabra. Una respuesta que Gemini bloquea, cuyo error del SDK enlaza a `generate-content`, NO SHALL llegar al estudiante como «límite del proveedor alcanzado».

#### Scenario: Una respuesta bloqueada, con el error del SDK real
- **GIVEN** el error que lanza el SDK de Gemini al leer una respuesta bloqueada por seguridad
- **WHEN** el chat lo recibe del adaptador
- **THEN** el estudiante no recibe el aviso del límite del proveedor ni el del tope de gasto
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_01::test_una_respuesta_bloqueada_no_es_un_limite_del_proveedor`

#### Scenario: Los límites de verdad se siguen reconociendo
- **WHEN** el error dice «429», «RESOURCE_EXHAUSTED», «Rate limit reached», «rate_limit_exceeded» o «Too Many Requests»
- **THEN** el estudiante recibe el aviso del límite del proveedor
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_01::test_un_limite_de_verdad_se_sigue_reconociendo` (parametrizada)

#### Scenario: Guarda invertida
- **WHEN** vuelve `"rate" in err_lower`
- **THEN** falla la prueba de la respuesta bloqueada
- **Verificado por**: mutación C1-M7 del diseño

### Requirement: El panel muestra las fichas declaradas y el administrador elige una
`GET /admin/llm-info` SHALL devolver, además de la ficha del motor activo, todas las fichas declaradas (`engines`): lo que declara cada una, cuál está activa y, para cada valor que sale de una variable de entorno, el nombre de la variable. La clave SHALL salir enmascarada. `PATCH /admin/config/llm_provider_active` SHALL aceptar solo el id de una ficha declarada. `POST /admin/config/llm/test` SHALL probar el motor activo; `/admin/config/gemini/test` SHALL seguir respondiendo igual, fuera del esquema.

#### Scenario: Las fichas, con sus variables
- **WHEN** el administrador pide la información del modelo
- **THEN** recibe una entrada por ficha declarada, con su id, su nombre, si está activa y, en los valores que salen del entorno, la variable; ninguna clave en claro
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElPanel::test_el_panel_recibe_todas_las_fichas`

#### Scenario: Solo un motor declarado
- **WHEN** el administrador intenta activar un id que ninguna ficha declara, o un alias
- **THEN** recibe un 400, y la configuración no cambia
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElPanel::test_solo_se_elige_un_motor_declarado`

#### Scenario: Guarda invertida
- **WHEN** el validador acepta un id que nadie declaró
- **THEN** falla la prueba anterior
- **Verificado por**: mutación C1-M8 del diseño

### Requirement: El filtro de identidad suma los nombres que declaran las fichas
Las listas del filtro de identidad (familias de modelos, empresas y los nombres de «Soy X») SHALL sumar, a las de siempre, los nombres que declara cada ficha y no estaban ya. Con las fichas de hoy, los patrones SHALL ser idénticos a los de antes de este cambio.

#### Scenario: Las fichas de hoy no cambian el filtro
- **WHEN** se construyen los patrones con el registro de hoy
- **THEN** las tres listas son las de antes, carácter a carácter, y cada nombre de cada ficha se corta en una frase en la que Mabel lo dice de sí misma
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElFiltroDeIdentidad::test_las_fichas_de_hoy_no_cambian_los_patrones` y `::test_cada_nombre_de_cada_ficha_se_corta`

#### Scenario: Una ficha nueva añade sus nombres
- **GIVEN** un registro con una ficha más, que veta una familia y una empresa inventadas
- **WHEN** se importa el filtro en un proceso aparte
- **THEN** corta «soy <familia>» y «me entrenaron en <empresa>», y deja intacta una frase que no los dice de sí misma
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElFiltroDeIdentidad::test_los_nombres_de_una_ficha_nueva_entran_en_el_filtro`

#### Scenario: Guarda invertida
- **WHEN** el filtro deja de sumar los nombres de las fichas
- **THEN** falla la prueba de la ficha nueva
- **Verificado por**: mutación C1-M10 del diseño

### Requirement: Ningún nombre de motor se escribe fuera del registro
Fuera de `backend/app/services/llm/motores.py`, ninguna cadena del código de `backend/app` SHALL ser, ni llevar entre comillas, el id, un alias, el id con guiones o el nombre de una ficha; docstrings y comentarios no cuentan. En `frontend/src`, sin las pruebas y sin los comentarios, ninguna de esas formas SHALL aparecer como palabra entera, sin distinguir mayúsculas. El cliente SHALL recibir de la API todo lo que muestra de un motor.

#### Scenario: El servidor
- **WHEN** se recorre el código de `backend/app`
- **THEN** ninguna cadena nombra un motor fuera del registro
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElGuardian::test_ningun_nombre_de_motor_fuera_del_registro_en_el_servidor`

#### Scenario: El cliente
- **WHEN** se recorre `frontend/src`
- **THEN** ningún archivo nombra un motor
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElGuardian::test_ningun_nombre_de_motor_en_el_cliente`

#### Scenario: Guardas invertidas
- **WHEN** se escribe un id en `chat_service.py` o en un componente del cliente
- **THEN** falla la prueba de ese lado, nombrando el archivo y la línea
- **Verificado por**: mutaciones C1-M11 y C1-M12 del diseño

### Requirement: Los valores por defecto son coherentes y un motor sin configurar no responde
Los valores por defecto de `Settings` NO SHALL apuntar la ficha de Mabel-Gemma4 v1 al endpoint de Gemini: `LLM_BASE_URL` SHALL ir vacía por defecto y `LLM_MODEL` SHALL ser el alias del fine-tune. Una ficha compatible con la API de OpenAI cuya dirección esté vacía o no sea una URL http(s) de verdad (como el marcador de `.env.example`) SHALL contar como sin configurar (`FichaDeMotor.lo_que_falta`). Un motor sin configurar NO SHALL llamar a ningún servidor ni sondearse, NO SHALL poder elegirse desde el panel, y el arranque SHALL avisar de él. Si la base tiene activo un motor sin configurar, SHALL responder el de `LLM_PROVIDER`; nunca se cambia en silencio a un motor que nadie eligió. Con `.env.example` copiada y solo `GEMINI_API_KEY`, SHALL responder Gemini.

#### Scenario: Un clon nuevo
- **GIVEN** los valores por defecto de `Settings`
- **WHEN** se mira a dónde apunta la ficha de Mabel
- **THEN** no apunta al endpoint de Gemini ni le pide un modelo de Gemini
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLosValoresPorDefecto::test_por_defecto_la_ficha_de_mabel_no_apunta_al_endpoint_de_gemini`

#### Scenario: Con solo una clave de Gemini
- **GIVEN** la base con la ficha de Mabel activa (migración 013), `.env.example` copiada y `GEMINI_API_KEY`
- **WHEN** llega un mensaje
- **THEN** responde Gemini
- **Verificado por**: `::TestLosValoresPorDefecto::test_la_plantilla_con_solo_la_clave_de_gemini_responde_gemini` y `::test_con_solo_la_clave_de_gemini_responde_gemini`

#### Scenario: Producción
- **GIVEN** la base con la ficha de Mabel activa y `LLM_BASE_URL` apuntando a Modal
- **WHEN** `LLM_PROVIDER` nombra otro motor
- **THEN** responde la ficha de Mabel
- **Verificado por**: `::TestLosValoresPorDefecto::test_una_ficha_guardada_y_configurada_sigue_mandando`

#### Scenario: Un motor sin configurar
- **GIVEN** la ficha de Mabel sin dirección
- **WHEN** la fábrica la construye, el panel la elige, la ruta de salud la sondea o arranca el backend
- **THEN** no sale ninguna petición, el panel responde con lo que falta, la salud dice `sin_configurar`, el chat pide avisar al administrador y el arranque la nombra
- **Verificado por**: `::TestLosValoresPorDefecto` (`test_un_motor_sin_configurar_no_llama_a_nadie`, `test_no_se_elige_desde_el_panel_un_motor_sin_configurar`, `test_el_panel_dice_lo_que_le_falta_a_cada_ficha`, `test_el_sondeo_de_un_motor_sin_configurar_no_sale_a_la_red`, `test_el_chat_le_pide_al_estudiante_que_avise`, `test_el_arranque_dice_que_motor_esta_sin_configurar`)

#### Scenario: Guardas invertidas
- **WHEN** `LLM_BASE_URL` vuelve a apuntar por defecto a Gemini, la resolución deja de saltar la ficha sin configurar, la fábrica la construye igual, el panel la acepta, la salud la sondea, el arranque deja de avisar, el chat pierde su aviso o el marcador de la plantilla cuenta como dirección
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M24 a C1-M31 del diseño

