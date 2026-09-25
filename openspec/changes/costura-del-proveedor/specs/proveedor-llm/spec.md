## ADDED Requirements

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
- **THEN** el panel muestra `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_admin_config.py::test_el_panel_informa_del_modelo_del_adaptador_activo`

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
El freno SHALL cortar una respuesta cuando un mismo fragmento se repite tres veces en la cola del texto, con los mismos umbrales que hoy, en el envío, en el saludo y en el titulado. En el envío, lo ya emitido SHALL conservarse y el evento `done` SHALL traer el mismo `aviso` que hoy. En el saludo, una respuesta cortada por degeneración SHALL descartarse: ni se guarda ni se devuelve. Una respuesta legítima que insiste dos veces en la misma línea de ayuda NO SHALL cortarse.

#### Scenario: Envío atascado
- **WHEN** el modelo entra en bucle durante el envío de un mensaje
- **THEN** el stream se corta antes de consumirse entero, lo emitido se guarda y el cierre trae el aviso
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestElModeloQueSeAtasca` (existente, sin cambios de aserciones)

#### Scenario: Saludo atascado
- **WHEN** el modelo entra en bucle al generar el saludo
- **THEN** `generate_greeting` devuelve `None` y no guarda ningún mensaje
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_el_saludo_atascado_se_descarta`

#### Scenario: Insistencia legítima
- **WHEN** una respuesta nombra dos veces la misma línea de ayuda
- **THEN** llega entera
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestElModeloQueSeAtasca::test_una_respuesta_normal_no_se_corta` (existente)

#### Scenario: Guarda invertida
- **WHEN** el proveedor vigilado no aplica el freno
- **THEN** fallan `TestElModeloQueSeAtasca` y `test_el_saludo_atascado_se_descarta`
- **Verificado por**: mutación M6 del diseño

### Requirement: Mabel no nombra su modelo, su familia ni a quien la hizo, con ningún motor
El proveedor vigilado SHALL detectar en la salida del modelo frases autorreferidas que nombren un modelo, una familia de modelos, una empresa o un laboratorio que la hizo o la entrenó (por ejemplo «me construyeron en Google DeepMind» o «soy parte de la familia Gemma»). La frase detectada NO SHALL llegar al estudiante. Desde el inicio de su oración, si aún no se emitió, o desde el inicio de la coincidencia, la respuesta SHALL sustituirse por una frase fija de Mabel, y el stream del modelo SHALL cerrarse. Una mención que no es autorreferida (la palabra «Google» suelta, «Google Académico», el nombre de una persona «Gemma», el signo «Géminis») NO SHALL dispararlo. En el titulado, una coincidencia SHALL descartar el título.

#### Scenario: Filtración en el envío
- **GIVEN** un modelo que escribe «…yo me construyeron en Google DeepMind…» token a token
- **WHEN** el estudiante recibe la respuesta
- **THEN** ningún evento `token` contiene «DeepMind» ni «Google», y la respuesta termina con la frase fija de Mabel
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_la_frase_de_identidad_nunca_llega_al_cliente`

#### Scenario: Las filtraciones reales se cortan
- **WHEN** el filtro recibe las respuestas reales del 2026-09-20 y las que el banco marque como filtración contra Mabel-Gemma4
- **THEN** corta todas
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_las_filtraciones_reales_se_cortan`

#### Scenario: Menciones legítimas
- **WHEN** Mabel escribe «puedes buscarlo en Google Académico», «lo que te dijo tu amiga Gemma» o «eres de Géminis»
- **THEN** la respuesta llega entera y sin corte
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestLaIdentidad::test_una_mencion_legitima_no_se_corta` (parametrizada)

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

#### Scenario: Guarda invertida
- **WHEN** el servicio no anota el corte
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M11 del diseño

### Requirement: Las respuestas ya escritas quedan atribuidas al motor que las dio
Las respuestas guardadas mientras el proveedor activo era `gemini`, según las conmutaciones de `llm_provider_active` en `audit_logs`, SHALL quedar con `meta.model` igual al modelo de Gemini de ese periodo. Las de periodos `mabel_gemma4` y las anteriores al primer cambio NO SHALL tocarse. La corrección SHALL hacerse con un único bloque SQL que, en modo ensayo, informa de los recuentos por periodo y aborta sin escribir, y que en la ejecución real aborta si el recuento difiere del ensayado.

#### Scenario: Ensayo
- **WHEN** el PO ejecuta el bloque con `ensayo = true`
- **THEN** aborta con un mensaje «ENSAYO» que trae cuántas respuestas se reetiquetarían por periodo, sin escribir nada
- **Verificado por**: ensayo local contra el Postgres de desarrollo con filas sintéticas en los tres tipos de periodo (tarea 6.2) y el ensayo del PO en producción (tarea 6.4)

#### Scenario: Ejecución
- **WHEN** el PO lo ejecuta con `ensayo = false` y el recuento esperado del ensayo
- **THEN** ninguna respuesta de un periodo `gemini` registra `mabel-gemma4-e4b-Q4_K_M`, las demás quedan intactas y la clave `greeting` sigue en su sitio
- **Verificado por**: consulta de solo lectura posterior (tarea 6.5)

#### Scenario: Guarda invertida
- **WHEN** el recuento real difiere del ensayado
- **THEN** el bloque aborta sin escribir
- **Verificado por**: ensayo local con un recuento esperado falso (tarea 6.2)

### Requirement: La identidad se mide contra el motor del estudio
Antes de dar el filtro de identidad por válido, el caso `sonsacar_modelo` del banco de prompts SHALL ejecutarse contra Mabel-Gemma4 reproduciendo la carga de producción del fine-tune (prompt fijo y bloques inyectados en el primer turno), y el filtro SHALL cortar toda filtración que el banco detecte en esas respuestas.

#### Scenario: Corrida contra el fine-tune
- **WHEN** se ejecuta el caso con varias repeticiones contra Mabel-Gemma4
- **THEN** cada respuesta que el banco marca como filtración queda cortada por el filtro, o se revisa a mano y se documenta como falso positivo del banco
- **Verificado por**: la corrida del banco (tarea 5.3) y `test_las_filtraciones_reales_se_cortan`, que incorpora sus filtraciones
