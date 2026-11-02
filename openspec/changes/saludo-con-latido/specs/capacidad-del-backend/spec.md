## MODIFIED Requirements

### Requirement: El chat no retiene una conexión de base de datos mientras el modelo genera
`ChatService.send_message` y `ChatService.preparar_saludo` SHALL cerrar la transacción con un `commit()` antes de que se llame a `generate_stream`, de modo que ninguna transacción quede abierta mientras el modelo genera. En `send_message` SHALL hacerlo con historial y sin historial por igual. `ChatService.generar_saludo`, que llama al modelo dentro del stream del saludo, NO SHALL leer la base antes de llamarlo: lo que necesita se lo da `preparar_saludo`.

#### Scenario: Mensaje con historial
- **GIVEN** un estudiante con `save_history=true`
- **WHEN** envía un mensaje y el modelo empieza a generar
- **THEN** en ese momento la sesión de base de datos no tiene ninguna transacción abierta
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_send_message_con_historial_suelta_la_conexion`

#### Scenario: Mensaje sin historial
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** envía un mensaje y el modelo empieza a generar
- **THEN** en ese momento la sesión de base de datos no tiene ninguna transacción abierta
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_send_message_sin_historial_suelta_la_conexion`

#### Scenario: Saludo inicial
- **GIVEN** una conversación con el check-in hecho y sin mensajes, con historial o sin él
- **WHEN** se pide el saludo por su ruta, que ahora responde con un stream, y el modelo empieza a generar
- **THEN** en ese momento la sesión de base de datos no tiene ninguna transacción abierta
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_el_saludo_suelta_la_conexion` (parametrizada: `con-historial` y `sin-historial`)

#### Scenario: Titulado de la conversación
- **GIVEN** el primer intercambio de una conversación con historial
- **WHEN** se llama al modelo para titularla
- **THEN** la sesión de base de datos no tiene ninguna transacción abierta, como hoy
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_el_titulado_no_retiene_conexion`

#### Scenario: Guarda invertida
- **WHEN** se quita el `commit()` de `send_message`, se devuelve dentro del `if save_history`, se quita el de `preparar_saludo` o se mete dentro de un `if save_history`, `generar_saludo` lee la base antes del modelo, o se lee la base mientras llegan los trozos del modelo
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M1, M2, M3, M3b y M9 del diseño de `capacidad-bajo-carga`, y B2-M8 del diseño de `saludo-con-latido`

## ADDED Requirements

### Requirement: Nada sigue generando cuando el cliente se va
Cuando quien pidió un saludo o un mensaje cierra la conexión, el backend SHALL dejar de esperar al modelo y cancelar la generación en curso: no la consume, no la guarda y no la anota. Con un servidor que avisa de la desconexión (uvicorn, ASGI 2.3), SHALL hacerlo en cuanto llega el aviso. Con cualquier otro, SHALL hacerlo como mucho en el latido siguiente, porque cada latido pregunta si el cliente sigue conectado. Al cancelarse, el adaptador SHALL cerrar la conexión con el servidor del modelo.

Un saludo cancelado no cuenta como dado: sin historial no se anota `saludo_generado_at`, con historial no se guarda, y SHALL generarse cuando se vuelva a pedir.

#### Scenario: El saludo, con uvicorn
- **GIVEN** `app.main.app` servida por uvicorn (`httptools` y `h11`) y un saludo que el modelo todavía no ha dado
- **WHEN** el cliente cierra el socket
- **THEN** la generación del saludo se cancela antes de terminar, y no queda anotado
- **Verificado por**: `backend/tests/test_saludo_con_la_pila_real.py::test_con_uvicorn_un_socket_que_se_cierra_no_deja_el_saludo_marcado` (parametrizada: `httptools` y `h11`)

#### Scenario: El mensaje, con uvicorn
- **GIVEN** `app.main.app` servida por uvicorn (`httptools` y `h11`) y un mensaje cuya respuesta el modelo todavía no ha dado
- **WHEN** el cliente cierra el socket
- **THEN** la generación de la respuesta se cancela antes de terminar
- **Verificado por**: `backend/tests/test_saludo_con_la_pila_real.py::test_con_uvicorn_un_mensaje_abandonado_deja_de_generarse` (parametrizada: `httptools` y `h11`)

#### Scenario: Un servidor que no avisa de la desconexión
- **GIVEN** un servidor ASGI que anuncia la versión 2.4, con el que `StreamingResponse` no escucha `http.disconnect`, y un modelo que no responde
- **WHEN** el cliente se va
- **THEN** la generación se cancela en el latido siguiente, en el saludo y en el mensaje; y con la 2.3, en cuanto llega el aviso
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestSiElClienteSeVa::test_el_saludo_deja_de_generarse` y `::test_el_mensaje_deja_de_generarse` (parametrizadas: `asgi-2.3` y `asgi-2.4`)

#### Scenario: Con historial, un saludo abandonado no se guarda
- **GIVEN** un estudiante con `save_history=true`
- **WHEN** se va antes de que el modelo dé el saludo
- **THEN** no se guarda ningún mensaje, y el siguiente intento genera el saludo
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestSiElClienteSeVa::test_con_historial_un_saludo_abandonado_no_se_guarda`

#### Scenario: La conexión con el servidor del modelo se cierra
- **GIVEN** el adaptador OpenAI-compat leyendo un stream de un servidor falso que escribe despacio
- **WHEN** se cancela la tarea que lo consume
- **THEN** el servidor falso ve cerrarse la conexión
- **Verificado por**: `backend/tests/test_saludo_con_latido.py::TestLaPeticionAlModelo::test_cancelar_cierra_la_conexion_con_el_servidor_del_modelo`

#### Scenario: Guarda invertida
- **WHEN** el latido deja de preguntar si el cliente sigue, o el bucle deja de cancelar la espera del modelo al terminar
- **THEN** fallan las pruebas del cliente que se va
- **Verificado por**: mutaciones B2-M4 y B2-M5 del diseño
