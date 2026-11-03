## ADDED Requirements

### Requirement: Solo el dueño de una conversación la lee o la cambia
Las operaciones sobre una conversación concreta SHALL responder 403 cuando la conversación es de otro estudiante y 404 cuando no existe. Son estas: leerla, finalizarla, renombrarla, ajustar su check-in, listar sus mensajes, pedir el saludo, enviar un mensaje, y leer o guardar su valoración.
- En los dos casos NO SHALL escribir nada, ni llamar al modelo, ni gastar cupo del límite de llamadas.
- La comprobación SHALL vivir en un solo sitio, `SessionService.get_session`, que también usan, a través de `ChatService`, el saludo y el envío.
- Las valoraciones comprueban en `SessionRatingService` desde A-3 (cambio `capas-y-transacciones`), que admite a propósito una conversación oculta; por eso no pasan por `SessionService.get_session`.

#### Scenario: Conversación de otro estudiante
- **GIVEN** una conversación de otro estudiante
- **WHEN** el estudiante la pide por cualquiera de esas operaciones
- **THEN** recibe 403, la conversación no cambia, no se escribe ninguna fila y el modelo no se llama
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_una_conversacion_ajena_responde_403` (parametrizada por operación)

#### Scenario: Conversación que no existe
- **GIVEN** un identificador que no corresponde a ninguna conversación
- **WHEN** el estudiante lo pide por cualquiera de esas operaciones
- **THEN** recibe 404 y el modelo no se llama
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_una_conversacion_inexistente_responde_404` (parametrizada por operación)

#### Scenario: Listar solo las propias
- **GIVEN** conversaciones de dos estudiantes
- **WHEN** uno de ellos lista las suyas
- **THEN** no aparece ninguna del otro
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_listar_devuelve_solo_las_propias`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación de propiedad de `SessionService.get_session`
- **THEN** fallan los casos 403 de todas las operaciones salvo las dos de la valoración, incluidos el saludo y el envío
- **Verificado por**: mutación M26 del diseño

### Requirement: Las rutas de la conversación que no llaman al modelo no construyen el proveedor
Crear una conversación, listarlas, leer una, cambiarla (finalizarla, renombrarla o ajustar su check-in) y listar sus mensajes SHALL resolverse sin construir el proveedor del modelo: sin leer `system_config` para elegir el motor y sin crear el cliente del adaptador. Solo el saludo y el envío de un mensaje SHALL construirlo.

#### Scenario: Rutas del ciclo de vida
- **GIVEN** la resolución del proveedor sustituida por una que anota cada llamada
- **WHEN** se crea una conversación, se listan, se lee una, se cambia y se listan sus mensajes
- **THEN** la resolución no se llama ni una vez
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_las_rutas_sin_modelo_no_construyen_el_proveedor` (parametrizada por ruta)

#### Scenario: Saludo y envío
- **GIVEN** la misma resolución anotada
- **WHEN** se pide el saludo o se envía un mensaje
- **THEN** la resolución se llama una vez por petición
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_el_saludo_y_el_envio_construyen_el_proveedor`

#### Scenario: Guarda invertida
- **WHEN** una de las cinco rutas del ciclo de vida vuelve a depender de `_get_chat_service`
- **THEN** falla su caso
- **Verificado por**: mutación M27 del diseño

### Requirement: El ciclo de vida de una conversación conserva su contrato
Las rutas del ciclo de vida SHALL conservar este contrato:
- crear una conversación con check-in la hace nacer con `checkin_completed_at`;
- crearla con otra conversación activa del mismo estudiante cierra la anterior y lo dice en `previous_session_closed`;
- finalizar una conversación ya terminada responde 409;
- ajustar el check-in de una conversación terminada responde 409;
- renombrarla con un nombre en blanco responde 422;
- ajustar un check-in ya respondido guarda el primero en `meta.checkin_original` y apunta cada edición en `meta.checkin_ediciones`, sin mover `checkin_completed_at`. Ese rastro es lo que permite a la tesis saber qué sesiones se editaron.

#### Scenario: Crear con check-in
- **WHEN** el estudiante crea una conversación con su check-in
- **THEN** recibe 201 y la conversación tiene `checkin_payload` y `checkin_completed_at`
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_crear_con_checkin_nace_completada`

#### Scenario: Crear con otra activa
- **GIVEN** una conversación activa del estudiante
- **WHEN** crea otra
- **THEN** la anterior queda con `ended_at` y la respuesta dice `previous_session_closed: true`
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_crear_cierra_la_conversacion_activa_anterior`

#### Scenario: Errores del ciclo de vida
- **WHEN** el estudiante finaliza dos veces la misma conversación, ajusta el check-in de una terminada o la renombra con espacios en blanco
- **THEN** recibe 409, 409 y 422, y la conversación no cambia
- **Verificado por**: `backend/tests/test_ciclo_de_vida_de_la_sesion.py::test_finalizar_dos_veces_responde_409`, `::test_ajustar_el_checkin_de_una_terminada_responde_409` y `::test_un_nombre_en_blanco_responde_422`

#### Scenario: El rastro de los ajustes del check-in
- **GIVEN** una conversación con el check-in respondido
- **WHEN** el estudiante lo ajusta dos veces
- **THEN** `meta.checkin_original` guarda el primero, `meta.checkin_ediciones` tiene dos entradas y `checkin_completed_at` no cambia
- **Verificado por**: `backend/tests/test_ajuste_del_checkin.py` (ya existente; sigue construyendo `ChatService`, que desde la separación hereda el método de `SessionService`, con las mismas aserciones)

#### Scenario: Guarda invertida
- **WHEN** `update_checkin` deja de guardar `checkin_original`, finalizar dos veces se acepta o crear deja de reintentar tras `IntegrityError`
- **THEN** falla la prueba del caso
- **Verificado por**: mutaciones M28, M29 y M30 del diseño
