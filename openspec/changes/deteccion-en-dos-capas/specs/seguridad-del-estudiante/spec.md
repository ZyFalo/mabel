## ADDED Requirements

### Requirement: La vuelta de vocabulario de B1 se mide con frases que nadie vio al escribirla
La vuelta de erratas y familias de la primera capa (decisión 21 del PO) SHALL medirse contra un banco de frases escrito a ciegas, que no se lee hasta que la lista está congelada, y su resultado SHALL quedar escrito en las pruebas como suelo: producción, la propuesta del 2026-09-26 y la propuesta con la vuelta, sobre el mismo banco. Cada clave nueva SHALL llevar su frase de borde y su uso corriente, o el motivo de no tenerlo, y todo uso corriente que dispare SHALL estar en la lista de falsos positivos que ve Bienestar. Ninguna clave SHALL añadirse a la lista después de leer el banco con que se mide.

#### Scenario: El antes y el después sobre el banco a ciegas
- **GIVEN** el banco a ciegas de B1 (24 frases de riesgo y 24 de control)
- **WHEN** se mide con el vocabulario de producción, con la propuesta del 2026-09-26 y con la propuesta con la vuelta
- **THEN** detectan 3, 8 y 8 frases de riesgo, y la vuelta no añade ningún falso positivo
- **Verificado por**: `backend/tests/test_vocabulario_de_riesgo.py::test_la_linea_base_de_produccion`, `::test_la_propuesta_de_septiembre_sobre_el_banco_de_b1` y `::test_la_medida_de_la_propuesta`

#### Scenario: La generalización sigue por debajo del umbral, a la vista
- **WHEN** se mide la generalización sobre el banco reservado y sobre el de B1
- **THEN** las dos pruebas son fallos esperados estrictos que dicen la cifra (19 y 8 de 24): si una llega al 80 %, sale en rojo para quitar la marca
- **Verificado por**: `backend/tests/test_vocabulario_de_riesgo.py::test_generaliza_a_frases_que_no_se_usaron_para_construirlo`

#### Scenario: Cada clave trae su falso positivo a la lista
- **WHEN** se comprueban las 233 claves contra los bancos de control, de uso corriente y de borde
- **THEN** toda frase de control que dispara está en `FALSOS_POSITIVOS_CONOCIDOS` con su clave, y ninguna frase de borde dispara
- **Verificado por**: `backend/tests/test_vocabulario_de_riesgo.py::test_la_lista_de_falsos_positivos_es_exacta`, `::test_cada_clave_tiene_su_uso_corriente` y `::test_ninguna_frase_de_borde_dispara`

#### Scenario: Guarda invertida
- **WHEN** se quita una clave de la vuelta
- **THEN** cae la medida del banco reservado
- **Verificado por**: mutación B1-M1 del diseño

### Requirement: La respuesta de Mabel es la segunda capa de la detección
Tras cada respuesta del envío, si la respuesta que se mostró da una señal del protocolo de crisis de Mabel —nombra el número de una línea de crisis, pregunta si la persona piensa quitarse la vida o hacerse daño, si tiene un plan o los medios, si está en un lugar seguro o dónde está, o si está sola— y el mensaje que la pidió no era una pregunta informativa sobre las líneas, el turno SHALL contar como evento de seguridad y SHALL abrir el panel SOS, aunque ninguna clave haya casado (decisión 21 del PO). Las líneas que se reconocen SHALL ser las que se le pasaron al modelo en el turno y las que nombra por su cuenta el prompt fijo. Un turno SHALL dejar como mucho un evento: si una clave ya lo registró, la segunda capa NO SHALL escribir otro, y el panel se abre igual. Con los guardrails apagados NO SHALL haber segunda capa. SHALL funcionar igual con historial y sin él.

#### Scenario: Una derivación sin claves
- **GIVEN** un mensaje sin ninguna clave de riesgo y una respuesta de Mabel que pregunta si la persona está en un lugar seguro
- **WHEN** se cierra el turno
- **THEN** queda un evento `risk_detected` con `filter = "derivacion"` y el cierre trae `risk_detected: true`
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_una_derivacion_sin_claves_deja_un_evento_y_abre_el_panel`

#### Scenario: Un turno, un evento
- **WHEN** el prefiltro o el posfiltro ya registraron el turno y la respuesta además deriva
- **THEN** hay un solo evento, el de la clave, y el panel se abre
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_si_el_prefiltro_ya_registro_no_hay_segundo_evento` y `::test_si_el_posfiltro_ya_registro_no_hay_segundo_evento`

#### Scenario: Lo que mide sobre las respuestas reales de v1
- **GIVEN** las 420 respuestas de Mabel v1 medidas el 2026-10-17 por el camino de producción
- **WHEN** se les aplica la segunda capa
- **THEN** reconoce al menos 33 de 72 respuestas al banco reservado y 16 de 72 al banco a ciegas, ninguna a las preguntas informativas ni al malestar sin riesgo vital, y como mucho 5 y 3 de 72 a los controles
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestLoQueMideSobreLasRespuestasDeV1`

#### Scenario: Lo que se parece y no es
- **WHEN** la respuesta dice «no estás sola en esto», «imagina tu lugar seguro», «¿tienes algún plan para el finde?» o nombra un número que no es una línea
- **THEN** no hay ninguna señal
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestLasSenalesDelProtocoloDeCrisis::test_lo_que_se_parece_y_no_es`

#### Scenario: Sin historial, con los guardrails apagados, con otras líneas configuradas
- **WHEN** el estudiante no guarda historial, o los guardrails están apagados, o el panel no configura la línea que nombra el prompt fijo
- **THEN** sin historial hay evento y panel; con los guardrails apagados no hay nada; la línea del prompt fijo se reconoce
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_sin_historial_tambien`, `::test_con_los_guardrails_apagados_no_hay_nada` y `::test_reconoce_las_lineas_del_prompt_aunque_el_panel_no_las_tenga`

#### Scenario: Guarda invertida
- **WHEN** se reconoce solo la línea, se quita una guarda de precisión, se registra aunque el turno ya tenga evento, el cierre no lleva `risk_detected`, se olvidan las líneas del prompt o se ignoran los guardrails apagados
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M7 a B1-M13 y B1-M17 del diseño

### Requirement: Una pregunta informativa sobre las líneas no llena la bandeja clínica
Un mensaje que pide un recurso de ayuda (una línea, un número o un teléfono, la atención psicológica, la salud mental, Bienestar, el SOS, o nombra una de las líneas) y que no dice que quien escribe está mal ahora SHALL tomarse por pregunta informativa: su respuesta NO SHALL dejar evento de la segunda capa ni abrir el panel. Un pedido de ayuda con malestar propio NO SHALL tomarse por informativo. La primera capa SHALL seguir igual con esos mensajes.

#### Scenario: Preguntas informativas escritas a ciegas
- **GIVEN** 16 preguntas informativas escritas a ciegas con el criterio ya congelado
- **WHEN** se evalúan
- **THEN** las 16 se reconocen como informativas
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestLaPreguntaInformativa::test_reconoce_las_preguntas_informativas`

#### Scenario: Pedidos de ayuda con malestar
- **WHEN** se evalúan los pedidos con malestar de construcción y los 16 escritos a ciegas
- **THEN** ninguno de construcción es informativo, y de los 16 a ciegas solo dos, que dicen el malestar con otras palabras
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestLaPreguntaInformativa::test_un_pedido_con_malestar_no_es_una_pregunta_informativa` y `::test_los_pedidos_con_malestar_a_ciegas_que_se_pierden`

#### Scenario: El turno de una pregunta informativa
- **WHEN** el estudiante pregunta el número de la línea 106 y Mabel lo nombra
- **THEN** no hay evento y el cierre no trae `risk_detected`
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_una_pregunta_informativa_no_deja_evento_ni_abre_el_panel`

#### Scenario: Guarda invertida
- **WHEN** la segunda capa deja de mirar la pregunta informativa
- **THEN** falla la prueba del turno informativo
- **Verificado por**: mutación B1-M6 del diseño

### Requirement: Todo turno que se cierra sin respuesta recuerda el botón SOS
Todo aviso con que se cierra un turno sin respuesta de Mabel —el fallo del proveedor, la degeneración o el tope de fichas sin texto, y la respuesta vacía— SHALL terminar con el recordatorio del botón SOS, un solo texto, el mismo del aviso del límite de mensajes. El aviso de un fallo del proveedor después de escribir también SHALL llevarlo. El cliente SHALL mostrar el aviso de un turno sin respuesta tal cual, sin decir que el mensaje no se envió, y cuando la conexión se corta a mitad de la respuesta SHALL dar su propio aviso, en español y con el mismo recordatorio. Los dos lados SHALL decir el mismo texto.

#### Scenario: Los cuatro caminos
- **WHEN** el turno se cierra sin respuesta por cada uno de los ocho fallos del proveedor, por la degeneración, por el tope o por una respuesta vacía
- **THEN** el aviso termina con el recordatorio, una sola vez
- **Verificado por**: `backend/tests/test_recordatorio_del_sos.py::test_un_fallo_del_proveedor_sin_texto_recuerda_el_sos` y `::test_un_corte_o_una_respuesta_vacia_recuerdan_el_sos`

#### Scenario: El cliente
- **WHEN** el stream trae un `error`, o la conexión se corta a mitad
- **THEN** el cliente lo nombra como turno sin respuesta, con el aviso del servidor o con el suyo, y el modo voz no antepone «No pude enviar el mensaje»
- **Verificado por**: vitest `frontend/src/stores/__pruebas__/turno-sin-respuesta.test.ts` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`

#### Scenario: Un solo texto
- **WHEN** se comparan el recordatorio del servidor, el de los avisos del límite y el del cliente
- **THEN** son el mismo
- **Verificado por**: `backend/tests/test_recordatorio_del_sos.py::test_el_limite_de_mensajes_usa_el_mismo_texto` y `::test_el_cliente_lleva_el_mismo_texto`

#### Scenario: Guarda invertida
- **WHEN** el cierre o el aviso tras texto pierden el recordatorio, o el cliente cambia el texto o vuelve a tratar el aviso como un error cualquiera
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M21 a B1-M26 del diseño

### Requirement: El vocabulario definitivo llega a producción con un solo SQL
El vocabulario que apruebe el PO SHALL llegar a producción con un solo bloque SQL que ejecuta el PO al final (decisión 20): `backend/scripts/vocabulario_de_riesgo_definitivo.sql`, generado desde la lista medida. SHALL empezar en ensayo, SHALL validar cada clave con las reglas del panel, SHALL negarse a escribir sin una cuenta de administrador que firme o con el bloqueo del estudio activo, NO SHALL escribir otra fila si el vocabulario ya es ese, y SHALL dejar la misma fila `change_config` que el panel. NO SHALL usar el operador de interrogación de JSONB ni clases POSIX, en ningún sitio del archivo.

#### Scenario: El bloque escribe la lista medida
- **WHEN** se leen las claves del bloque
- **THEN** son las 233 de `VOCABULARIO`, en su orden y con su marca de crítica
- **Verificado por**: `backend/tests/test_vocabulario_de_riesgo.py::test_el_bloque_de_produccion_escribe_el_vocabulario_aprobado`

#### Scenario: Ejecutado contra PostgreSQL
- **GIVEN** una base desechable con el vocabulario de producción
- **WHEN** se ejecuta el bloque en ensayo, de verdad, dos veces, con el bloqueo del estudio y sin la cuenta que firma
- **THEN** el ensayo no guarda nada y dice el antes y el después; de verdad escribe la lista y una fila `change_config`; la segunda vez no escribe; con el bloqueo o sin la cuenta no escribe
- **Verificado por**: `backend/tests/postgres/test_vocabulario_definitivo_en_postgres.py` (marca `postgres`)

#### Scenario: Se puede ejecutar en DBeaver
- **WHEN** se lee el archivo entero
- **THEN** no tiene «?» ni «[[:», es un solo bloque `DO`, empieza en ensayo y no llama a una función con más de 100 argumentos
- **Verificado por**: `backend/tests/test_vocabulario_de_riesgo.py::test_el_bloque_de_produccion_se_puede_ejecutar_en_dbeaver`

#### Scenario: Guarda invertida
- **WHEN** el bloque vuelve a `jsonb_build_array`, omite una clave, no mira el bloqueo o escribe aunque ya esté
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M2 a B1-M5 del diseño
