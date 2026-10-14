# proveedor-llm Specification

## Purpose
Qué garantiza el chat sobre el motor que responde, sea cual sea: todas sus llamadas pasan por las guardas de salida (freno de degeneración y filtro de identidad), cada respuesta registra el modelo que la dio y todo corte, lo guardado es lo que el estudiante vio, y el nombre del motor solo lo ve quien pasa la guarda de administrador. Nació en los cambios `privacidad-y-auditoria` y `costura-del-proveedor`.
## Requirements
### Requirement: El nombre del motor solo lo ve quien pasa la guarda de administrador
`GET /api/v1/llm/health` SHALL seguir abierta a todo usuario autenticado, porque los estudiantes la usan para despertar el modelo, y SHALL quitar el nombre del motor (`provider`) de la respuesta a quien no sea administrador. La decisión de quién es administrador SHALL tomarse con la misma definición que usa `require_admin` (`is_admin` en `middleware/auth.py`), no con una copia del literal `"admin"`, para que un cambio en la guarda cambie también este filtro (A-9, decisión del PO del 2026-09-26: «usar las guardas igualmente»).

#### Scenario: Cada rol del esquema
- **WHEN** se comprueba cada rol que admite `users.role` (leídos del CHECK `chk_users_role`, así que un rol nuevo entra solo)
- **THEN** ese rol ve el motor si y solo si pasa `require_admin`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_ve_el_motor_quien_pasa_la_guarda_de_administrador`

#### Scenario: Guarda invertida
- **WHEN** el filtro vuelve a decidir con su propia condición y deja ver el motor a un rol que `require_admin` no admite
- **THEN** falla la prueba de ese rol
- **Verificado por**: mutación M13 del diseño

### Requirement: Cada respuesta registra el modelo del adaptador que la dio
El contrato `LLMProvider` SHALL exponer `model_name`. `OpenAICompatAdapter` SHALL devolver `LLM_MODEL` y `GeminiAdapter` SHALL devolver `GEMINI_MODEL`. Al guardar una respuesta de Mabel, en el envío o en el saludo, el chat SHALL escribir en `messages.meta` el `model_name` del adaptador que respondió y el proveedor activo, y NO SHALL leer el modelo de `settings`. La clave `greeting` del saludo SHALL conservarse, porque la usa el índice `uq_messages_session_greeting`.

#### Scenario: Respuesta del fine-tune
- **GIVEN** el proveedor activo `mabel_gemma4`, servido por `OpenAICompatAdapter`
- **WHEN** Mabel responde a un mensaje con el historial activado
- **THEN** el mensaje guardado lleva `meta.model` igual a `LLM_MODEL` y `meta.provider` igual a `mabel_gemma4`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_envio_registra_el_modelo_del_adaptador` (parametrizada por adaptador)

#### Scenario: Respuesta de Gemini
- **GIVEN** el proveedor activo `gemini`, servido por `GeminiAdapter`, con `GEMINI_MODEL` distinto de `LLM_MODEL`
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
- **Verificado por**: mutaciones M1, M2 y M3 del diseño

### Requirement: El panel informa del modelo del adaptador activo
La información del modelo en el panel de configuración y el resultado de la prueba de conexión SHALL usar el `model_name` del adaptador que resuelve el proveedor activo (`system_config.llm_provider_active`, con el entorno solo como respaldo), y NO SHALL deducirlo de la variable de entorno `LLM_PROVIDER`.

#### Scenario: La base y el entorno discrepan
- **GIVEN** `llm_provider_active = "gemini"` en `system_config` y `LLM_PROVIDER = "openai_compat"` en el entorno
- **WHEN** el administrador consulta la información del modelo
- **THEN** el panel muestra `GEMINI_MODEL`, y la prueba de conexión se atribuye a `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_admin_config.py::TestElModeloDelProveedorActivo::test_el_panel_informa_del_modelo_del_adaptador_activo` y `::test_la_prueba_de_conexion_informa_del_modelo_del_adaptador_activo`

#### Scenario: Guarda invertida
- **WHEN** `_resolve_active_llm_model` vuelve a leer `LLM_PROVIDER`
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M4 del diseño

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

