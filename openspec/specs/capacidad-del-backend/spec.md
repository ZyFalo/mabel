# capacidad-del-backend Specification

## Purpose
Que el backend aguante la carga del estudio sin agotar su pool de conexiones: ninguna petición retiene una conexión mientras espera al modelo o al proveedor, el pool verifica y recicla sus conexiones, y el trabajo de CPU no bloquea el servidor. Nació en el cambio `capacidad-bajo-carga` (R2-5, E-1, E-2).
## Requirements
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

### Requirement: El chequeo de salud del modelo no retiene una conexión durante el ping
`GET /api/v1/llm/health` SHALL cerrar la transacción inmediatamente después de resolver el proveedor activo y antes de consultar al proveedor externo, tanto si sirve la caché como si hace el ping.

#### Scenario: Caché vencida
- **GIVEN** la caché de salud vencida para el proveedor activo
- **WHEN** un usuario autenticado pide `/api/v1/llm/health` y empieza el ping al proveedor
- **THEN** en ese momento la sesión de base de datos no tiene ninguna transacción abierta
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_llm_health_suelta_la_conexion_antes_del_ping`

#### Scenario: Caché fresca
- **GIVEN** la caché de salud fresca para el proveedor activo
- **WHEN** un usuario autenticado pide `/api/v1/llm/health`
- **THEN** responde desde la caché sin llamar al proveedor, y al responder la sesión de base de datos no tiene ninguna transacción abierta
- **Verificado por**: `backend/tests/test_conexion_libre_durante_el_modelo.py::test_llm_health_suelta_la_conexion_con_la_cache_fresca`

#### Scenario: Guarda invertida
- **WHEN** se quita el `commit()` de `/llm/health`, o se baja hasta justo antes del ping
- **THEN** falla una de las dos pruebas anteriores
- **Verificado por**: mutaciones M4 y M4b del diseño

### Requirement: El pool verifica y recicla sus conexiones
El motor de base de datos SHALL crearse con `pool_pre_ping=True` y `pool_recycle=1800`, para descartar antes de usarla una conexión que el servidor haya cerrado y para renovar las que llevan media hora abiertas.

#### Scenario: Configuración del motor
- **WHEN** se importa `app.core.database`
- **THEN** el pool del motor tiene la verificación previa activada y un reciclado de 1800 s
- **Verificado por**: `backend/tests/test_pool_de_conexiones.py::test_el_pool_verifica_y_recicla_conexiones`

#### Scenario: Guarda invertida
- **WHEN** se quita `pool_pre_ping` o `pool_recycle`
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M5 del diseño

### Requirement: Con carga concurrente el pool no se agota mientras el modelo genera
Con 20 mensajes simultáneos y un modelo que tarda en responder, ninguna petición SHALL fallar por esperar una conexión del pool (`QueuePool limit`), y durante la generación no SHALL quedar ninguna transacción abierta del backend en la base (ninguna sesión `idle in transaction`). Al llegar las peticiones a la vez, mientras leen, el pool puede llenarse un instante y alguna esperar su turno, sin que falle ninguna.

#### Scenario: Veinte mensajes a la vez con un modelo lento
- **GIVEN** el backend contra Postgres local con el pool de producción (5 + 10) y un modelo falso que tarda 30 s
- **WHEN** 20 estudiantes envían un mensaje a la vez
- **THEN** las 20 respuestas terminan sin ningún `QueuePool limit`, y `pg_stat_activity` no muestra sesiones `idle in transaction` del backend durante la generación
- **AND** en la llegada simultánea el pool puede llenarse un instante sin que falle ninguna: en las mediciones del 2026-09-26 llegó a sus 15 conexiones en dos de las tres corridas, y donde consta la serie temporal, durante una sola muestra de 200 ms
- **Verificado por**: `backend/scripts/medir_pool_bajo_carga.py`, ejecutado antes y después del arreglo (tareas 1.3 y 6.2)

### Requirement: Comprobar o cifrar una contraseña no bloquea el servidor
Toda llamada a bcrypt (cifrar al registrarse, al restablecer y al cambiar la contraseña; comprobar al iniciar sesión y al cambiarla) SHALL ejecutarse fuera del event loop, con `asyncio.to_thread`, de modo que las demás peticiones sigan avanzando mientras se calcula.

#### Scenario: Otra petición avanza durante el cálculo
- **GIVEN** una corrutina que cuenta pasos del event loop cada pocos milisegundos
- **WHEN** en paralelo se ejecuta cualquiera de los cinco caminos que llaman a bcrypt
- **THEN** la corrutina sigue contando mientras se calcula el hash
- **Verificado por**: `backend/tests/test_bcrypt_fuera_del_bucle.py::test_otra_corrutina_avanza_mientras_se_calcula_el_hash` (parametrizada por camino)

#### Scenario: Guarda invertida
- **WHEN** cualquiera de las llamadas vuelve a ejecutarse en el event loop
- **THEN** falla el caso de su camino
- **Verificado por**: mutación M6 del diseño, una vez por camino

### Requirement: La lista de focos del check-in tiene tope
El campo `focus` del check-in SHALL admitir como máximo 8 valores cuando llega como lista, tanto al crear la sesión como al ajustar el check-in, y SHALL seguir admitiendo el formato antiguo de un solo valor. Una lista más larga SHALL rechazarse con 422 antes de llegar a la base o al prompt.

#### Scenario: Nueve valores
- **WHEN** un estudiante envía un check-in con 9 valores en `focus`
- **THEN** recibe 422 y no se guarda nada
- **Verificado por**: `backend/tests/test_topes_del_checkin.py::test_focus_con_nueve_valores_se_rechaza`

#### Scenario: Ocho valores y formato antiguo
- **WHEN** envía 8 valores, o un solo valor como texto
- **THEN** el check-in se acepta como hoy
- **Verificado por**: `backend/tests/test_topes_del_checkin.py::test_focus_con_ocho_valores_se_acepta` y `::test_focus_como_texto_sigue_valiendo`

#### Scenario: Ajuste del check-in
- **WHEN** el estudiante ajusta el check-in con 9 valores en `focus`
- **THEN** recibe 422 y el check-in guardado no cambia
- **Verificado por**: `backend/tests/test_topes_del_checkin.py::test_el_ajuste_tambien_tiene_tope`

#### Scenario: Guarda invertida
- **WHEN** se quita el tope de la lista
- **THEN** fallan las pruebas de 9 valores
- **Verificado por**: mutación M7 del diseño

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

