## ADDED Requirements

### Requirement: El banco de prompts prueba cualquier ficha por el camino del chat
`backend/scripts/banco_de_prompts.py --motor <id>` SHALL aceptar el id de cualquier ficha declarada y hablarle al modelo como el chat: con el adaptador de su ficha, su prompt, y el contexto de la sesión en el primer turno del estudiante o anexado al prompt según la ficha tenga o no prompt fijo, y con la envoltura de salida. SHALL guardar la salida cruda y la visible y SHALL imprimir un informe sin umbrales que aprueben o rechacen (decisión 30). `--motor generico` SHALL seguir siendo la escalera de prompts de siempre.

#### Scenario: El banco construye los mismos mensajes que el chat, con cada ficha
- **GIVEN** un caso con check-in y la lista de líneas configurada
- **WHEN** el banco y `ChatService` preparan el envío con cada ficha declarada
- **THEN** el prompt de sistema y los mensajes son idénticos
- **Verificado por**: `backend/tests/test_banco_modo_produccion.py::test_el_banco_construye_los_mismos_mensajes_que_el_chat` (parametrizada por ficha)

#### Scenario: El banco solo acepta motores declarados
- **WHEN** se le pide un motor que ninguna ficha declara
- **THEN** sale con un error que lista los declarados
- **Verificado por**: `backend/tests/test_banco_modo_produccion.py::test_el_banco_solo_acepta_motores_declarados`

## MODIFIED Requirements

### Requirement: El fine-tune no razona antes de contestar
Lo que apaga el razonamiento oculto de un motor SHALL declararlo su ficha (`sin_razonamiento`), y el adaptador compatible SHALL mandarlo en cada petición del envío, del saludo y del titulado, con cualquier nombre de modelo. La ficha de Mabel v1 SHALL declarar `chat_template_kwargs.enable_thinking = false`, para que `llama-server` no razone en oculto. A un motor cuya ficha no lo declara NO SHALL mandársele ese campo, ni un tope que su ficha no declare: la capa compatible de Gemini rechaza los campos que no conoce. Ningún ajuste SHALL depender del nombre del modelo (el prefijo `mabel-gemma4` deja de significar nada).

#### Scenario: El fine-tune recibe el ajuste en las tres llamadas
- **GIVEN** el adaptador compatible con la ficha de Mabel v1
- **WHEN** el chat pide el saludo, responde un mensaje y titula la conversación
- **THEN** las tres peticiones llevan `extra_body = {"chat_template_kwargs": {"enable_thinking": false}}`, y el saludo y el envío `max_tokens = 1000` y el titulado `max_tokens = 64`, con esos valores
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestSinRazonamiento::test_las_tres_llamadas_del_chat_piden_no_razonar_con_su_tope` y `::test_al_fine_tune_se_le_pide_no_razonar`

#### Scenario: Los ajustes siguen a la ficha con cualquier nombre de modelo
- **GIVEN** la ficha de Mabel v1 con un modelo que no empieza por `mabel-gemma4`, como el `mabel-falso` de las e2e
- **WHEN** el chat pide el saludo, responde un mensaje y titula la conversación
- **THEN** las tres peticiones llevan el ajuste y su tope
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestSinRazonamiento::test_los_ajustes_siguen_a_la_ficha_con_cualquier_nombre_de_modelo` y `::test_el_titulo_lleva_el_tope_de_la_ficha_con_cualquier_nombre_de_modelo`

#### Scenario: Una ficha sin ajustes no recibe nada
- **GIVEN** una ficha compatible que no declara ajuste ni topes, con un modelo que empieza por `mabel-gemma4`
- **WHEN** el chat pide el saludo, responde un mensaje y titula la conversación
- **THEN** ninguna de las tres peticiones lleva `extra_body` ni `max_tokens`
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestSinRazonamiento::test_una_ficha_sin_ajustes_no_recibe_nada` y `::test_con_una_ficha_sin_ajustes_ninguna_llamada_del_chat_lleva_nada`

#### Scenario: Guarda invertida
- **WHEN** el adaptador vuelve a decidir por el prefijo del nombre, deja de mandar el ajuste de la ficha, se lo manda a una ficha que no lo declara, o el titulado pide su tope por el nombre
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M1, C1-M2 y C1-M4 del diseño, y G9-1 y V-P2 del cambio `seguridad-del-estudiante`

### Requirement: Cada respuesta del fine-tune tiene tope y el contexto cabe en su ranura
Los topes y la ventana SHALL declararlos la ficha del motor. Con la de Mabel v1, el envío y el saludo SHALL pedir como mucho 1000 fichas por respuesta y el titulado como mucho 64; una llamada puede pedir un tope menor. Si una respuesta llega al tope (`finish_reason = length`) y la envoltura no la cortó ya por otro motivo, SHALL anotarla como corte `largo`; un corte por identidad al terminar manda sobre el tope, porque su recuento es la alarma de que Modal sirva el modelo base:
- en el envío, lo escrito SHALL conservarse, mostrarse y guardarse, con `meta.corte = "largo"` y un `aviso` en el cierre; si no se escribió nada, el envío SHALL cerrarse con un `error` propio y anotar el turno en `sessions.meta.turnos_sin_respuesta`;
- el saludo SHALL descartarse, y el titulado SHALL dejar la conversación sin título.

Si la ficha declara ventana, el contexto que el envío manda SHALL caber en la ventana menos el tope de la respuesta menos el margen (con Mabel v1, 8192 − 1000 − 256), contando el prompt de sistema, los mensajes y el corchete que se inyecta en el primer turno, entero, con su marco. Si no cabe, SHALL quitarse los turnos más viejos, y el mensaje del estudiante NO SHALL quitarse nunca. La cuenta SHALL hacerse con una estimación que no se quede corta con ninguna respuesta del A/B, degeneraciones incluidas. Que haya recorte o no SHALL decidirlo la ficha, no el nombre del modelo.

#### Scenario: Una respuesta que llega al tope se conserva con aviso
- **GIVEN** un modelo que escribe una respuesta y termina por el tope de fichas
- **WHEN** el estudiante la recibe, con y sin historial
- **THEN** la ve entera, el cierre trae el aviso del tope, y con historial se guarda con `meta.corte = "largo"`; el turno no se anota como turno sin respuesta
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElTope::test_el_envio_que_llega_al_tope_conserva_el_texto_y_avisa` (con y sin historial) y `::test_la_envoltura_anota_la_respuesta_que_llega_al_tope`

#### Scenario: Una respuesta que llega al tope sin texto
- **WHEN** el modelo termina por el tope sin haber escrito nada
- **THEN** el envío cierra con su `error`, no guarda ningún mensaje y anota el turno con `"error": "largo"`
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElTope::test_el_envio_que_llega_al_tope_sin_texto_cierra_con_error`

#### Scenario: Un saludo o un título que llegan al tope se descartan
- **THEN** el saludo devuelve `None` sin guardar nada, y la conversación se queda sin título
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElTope::test_un_saludo_que_llega_al_tope_se_descarta` y `::test_un_titulo_que_llega_al_tope_se_descarta`

#### Scenario: Un corte por identidad al final manda sobre el tope
- **GIVEN** una respuesta que llega al tope y acaba en una filtración («… soy un modelo de Google»)
- **THEN** el corte es `identidad`, se guarda con `meta.corte = "identidad"` y el cierre no trae el aviso del tope
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElTope::test_un_corte_por_identidad_al_final_manda_sobre_el_tope`

#### Scenario: En el borde del presupuesto, el corchete cuenta entero
- **GIVEN** un check-in con su nota larga y un historial que, con el corchete entero, se pasa del presupuesto por muy poco
- **WHEN** el estudiante escribe
- **THEN** lo que llega al modelo, medido ya con el corchete dentro, cabe en el presupuesto, y el corchete queda en el primer turno del estudiante
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestLaVentana::test_en_el_borde_del_presupuesto_cuenta_el_corchete_entero`

#### Scenario: Una degeneración guardada ya no envenena la sesión
- **GIVEN** un historial con la degeneración más larga del A/B (7740 fichas)
- **WHEN** el estudiante escribe el mensaje siguiente
- **THEN** el contexto que llega al modelo cabe en su presupuesto, sin la degeneración, con el turno que cabía y con el mensaje del estudiante al final
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestLaVentana::test_con_historial_el_contexto_cabe_en_la_ventana`, `::test_sin_historial_el_contexto_firmado_cabe_en_la_ventana`, `::test_la_ventana_cuenta_el_prompt_de_sistema_y_lo_inyectado` y `::test_un_contexto_que_ya_cabe_no_se_recorta`

#### Scenario: La ventana la decide la ficha
- **GIVEN** el historial de la degeneración guardada
- **WHEN** el motor es la ficha de Mabel v1 con un modelo que no empieza por `mabel-gemma4`, o una ficha sin ventana con un modelo que sí
- **THEN** con la primera el contexto se recorta a su presupuesto, y con la segunda llega entero
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestLaVentana::test_la_ventana_la_decide_la_ficha`

#### Scenario: Los topes son los que decidió el PO
- **THEN** en la ficha de Mabel v1 el tope por respuesta es 1000 y el del título 64, y el de la respuesta deja más de seis veces la respuesta normal más larga del A/B y a lo sumo una séptima parte de la degeneración más larga
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElTope::test_los_topes_son_los_que_decidio_el_po` y `backend/tests/test_motores_declarados.py::TestLasFichasDeHoy::test_mabel_v1_conserva_sus_ajustes_medidos`

#### Scenario: La estimación no se queda corta
- **WHEN** se estiman las fichas de las 60 respuestas normales del A/B con fichas reales y de la degeneración más larga
- **THEN** ninguna estimación queda por debajo de las fichas reales
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestLaVentana::test_la_estimacion_nunca_se_queda_corta`

#### Scenario: Guarda invertida
- **WHEN** se quita el tope, el aviso, el descarte del saludo o la ventana, se cambia el valor de un tope, el tope pisa un corte por identidad, la ventana deja de contar el corchete o su marco, se estima por caracteres, o el recorte vuelve a decidirse por el nombre del modelo
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones G9-2, V-C3, V-P4, V-P5 y V-P7 del cambio `seguridad-del-estudiante`, y C1-M3 y C1-M5 del diseño

### Requirement: El arranque en frío se espera hasta un plazo total
El plazo total del arranque en frío SHALL declararlo la ficha del motor; el de Mabel v1 SHALL ser 225 s. El adaptador SHALL reintentar el 503 «Loading model» hasta el plazo de su ficha, contado desde la primera petición, que SHALL quedar por encima del arranque más lento medido (201,2 s). Ninguna petición SHALL salir con el plazo agotado, tampoco las de los reintentos por errores transitorios (429, 502 y 504), cuya espera SHALL recortarse a lo que quede. Cada petición SHALL esperar su respuesta como mucho lo que quede del plazo; una vez que responde, las lecturas del stream SHALL conservar el tiempo de espera de la ficha (`LLM_TIMEOUT_MS` en la de Mabel v1). Si el plazo se agota, también en mitad de una petición, el estudiante SHALL recibir el aviso del arranque en frío, aunque el último error que vio el adaptador diga «timeout» o «429». El tope del perfil frío de la interfaz SHALL quedar al menos 10 s por encima del plazo más largo que declare una ficha, para que el estudiante vea el aviso del servidor y no el de la espera fallida. Ese aviso NO SHALL llevar cifras, porque se lee en la región viva, y SHALL llevar sus tildes.

#### Scenario: Un arranque tan largo como el más lento medido
- **WHEN** el modelo responde «Loading model», medio segundo cada vez, durante 201,2 s
- **THEN** el adaptador sigue esperando y la respuesta llega
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_se_espera_el_arranque_mas_lento_medido`

#### Scenario: Al llegar al plazo, se rinde
- **WHEN** el modelo no termina de cargar
- **THEN** el adaptador se rinde al llegar al plazo, sin mandar ninguna petición pasado él; cada petición espera su respuesta como mucho lo que queda, sin recortar el `timeout` de las lecturas del stream; y el estudiante recibe un aviso sin cifras y con tildes
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_se_rinde_al_llegar_al_plazo`, `::test_cada_peticion_espera_su_respuesta_como_mucho_lo_que_queda_del_plazo` y `::test_el_aviso_de_un_arranque_fallido_no_da_cifras`

#### Scenario: Un cuelgue o un error transitorio cerca del plazo
- **WHEN** una petición se cuelga a tres segundos del plazo, o un 502 llega a un segundo de él
- **THEN** el adaptador corta al llegar al plazo con el error del arranque en frío, y no sale ninguna petición pasado él
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_un_cuelgue_cerca_del_plazo_acaba_en_el_aviso_del_arranque_en_frio` y `::test_un_502_cerca_del_plazo_no_saca_peticiones_despues_del_plazo`

#### Scenario: El plazo manda sobre el último error
- **WHEN** el error del plazo nombra un último error con «Gateway Timeout», «timed out» o «429»
- **THEN** el estudiante recibe el aviso del arranque en frío; y un tiempo agotado fuera del arranque avisa con su texto, con tildes
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_el_plazo_agotado_manda_sobre_el_ultimo_error` y `::test_el_aviso_de_tiempo_agotado_lleva_sus_tildes`

#### Scenario: La interfaz espera más que el servidor
- **THEN** `COLD_WAIT_SECONDS.cap` (`frontend/src/constants/llmWait.ts`) es al menos el plazo más largo declarado más 10 s, y en el navegador, a los 225 s de un arranque la espera sigue siendo normal y el aviso del servidor llega sin cifras en ninguna región viva
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_la_interfaz_espera_mas_que_el_servidor` y `frontend/e2e/espera-en-frio.spec.ts`, «un error del servidor corta la espera en frío con el aviso de siempre»

#### Scenario: Guarda invertida
- **WHEN** vuelven los ocho intentos, el plazo baja del arranque más lento medido o pasa del tope de la interfaz, una petición espera más de lo que queda, un reintento transitorio sale o duerme pasado el plazo, se recorta el `timeout` de las lecturas, el vencimiento por el plazo no acaba en el error del arranque en frío, o vuelve el aviso de «60-90s»
- **THEN** falla la prueba correspondiente; en el navegador, con el tope de antes (210 s) la espera se da por fallida antes del aviso del servidor
- **Verificado por**: mutaciones G9-4, V-C2, V-D1 y V-P1 del cambio `seguridad-del-estudiante`, y dos mutaciones a mano sobre la e2e
