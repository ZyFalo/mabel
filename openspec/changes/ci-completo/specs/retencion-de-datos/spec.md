## ADDED Requirements

### Requirement: El cron L2 quita el identificador del mensaje de los eventos de más de 30 días, y nada más
`python -m scripts.redact_old_message_ids` SHALL quitar la clave `message_id` del `payload` de cada evento de seguridad de más de 30 días, tenga valor o sea nula. NO SHALL tocar los eventos más recientes, los que no tienen la clave ni los de `payload` nulo, y en los que redacta SHALL conservar el resto de claves. Una segunda pasada NO SHALL cambiar nada. Después de la pasada, el identificador del mensaje que escribió la detección de riesgo NO SHALL aparecer en ninguna parte del `payload`, con ningún nombre de clave. Es la minimización del art. 4 de la Ley 1581 que describe `docs/DATA_RETENTION_POLICY.md` §10.

#### Scenario: Eventos viejos y recientes
- **GIVEN** estos eventos, marcados por la prueba: de 31 días con la clave; de 30 días y una hora con la clave; de 29 días y 23 horas con la clave; de 40 días sin la clave; de 31 días con la clave nula; y de 45 días con `payload` nulo
- **WHEN** el cron corre contra PostgreSQL
- **THEN** pierden la clave el de 31 días, el de 30 días y una hora y el de la clave nula, y conservan el resto de su `payload`
- **AND** los demás quedan idénticos, la salida dice cuántos eventos redactó y el código de salida es 0
- **Verificado por**: `backend/tests/postgres/test_cron_l2_en_postgres.py::test_redacta_solo_los_eventos_viejos_con_message_id`

#### Scenario: Segunda pasada
- **GIVEN** la base después de una pasada
- **WHEN** el cron corre otra vez
- **THEN** no cambia ninguna fila y la salida dice 0
- **Verificado por**: `backend/tests/postgres/test_cron_l2_en_postgres.py::test_una_segunda_pasada_no_toca_nada`

#### Scenario: Lo que escribe la detección real
- **GIVEN** un evento que escribe `GuardrailsService.post_filter`, con el repositorio real, para un mensaje con id, y que luego se envejece 31 días
- **WHEN** corre el cron
- **THEN** el id de ese mensaje no aparece en ninguna parte del `payload`
- **Verificado por**: `backend/tests/postgres/test_cron_l2_en_postgres.py::test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje`

#### Scenario: Guarda invertida
- **WHEN** se invierte la comparación de fechas o se acorta la ventana, se quita la condición `payload ? 'message_id'`, el cron quita otra clave, o el escritor pasa a guardar el id con otro nombre
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones MC2 a MC5 del diseño

### Requirement: Un fallo del cron L2 no pasa en silencio
Si el cron no puede conectarse, o si su sentencia falla, SHALL escribir el error en la salida de errores y SHALL salir con código 1, que Railway registra como una corrida fallida.

#### Scenario: Base inalcanzable
- **GIVEN** `DATABASE_URL` apuntando a un puerto donde no escucha nadie
- **WHEN** corre el cron
- **THEN** sale con 1, y la salida de errores contiene «ERROR»
- **Verificado por**: `backend/tests/test_cron_l2.py::test_un_fallo_de_conexion_sale_con_1_y_lo_dice`

#### Scenario: Guarda invertida
- **WHEN** el `except` del cron devuelve 0
- **THEN** falla la prueba anterior
- **Verificado por**: mutación MC1 del diseño

### Requirement: Borrar una cuenta en PostgreSQL hace lo que emulan los dobles
Al borrar un estudiante en PostgreSQL, SHALL desaparecer en cascada todo esto: sus sesiones, sus mensajes, sus consentimientos y sus preferencias. Sus eventos de seguridad y las filas de la bitácora que escribió SHALL conservarse, con el usuario a `NULL`. Es lo que emulan los dobles de `backend/tests/support.py`, y de ello dependen D-14 y el orden de la limpieza de la bitácora de R-1.

#### Scenario: Borrar un estudiante
- **GIVEN** un estudiante con una sesión con mensajes, un consentimiento, sus preferencias, un evento de seguridad de esa sesión y una fila de bitácora propia
- **WHEN** se borra su fila de `users`
- **THEN** no queda ninguna de sus sesiones, mensajes, consentimientos ni preferencias
- **AND** el evento sigue, con `user_id` y `session_id` a `NULL`, y la fila de bitácora sigue, con `actor_id` a `NULL`
- **Verificado por**: `backend/tests/postgres/test_restricciones_en_postgres.py::test_borrar_un_estudiante_hace_lo_que_emulan_los_dobles`

#### Scenario: Guarda invertida
- **WHEN** en la base desechable la clave ajena de `safety_events.user_id` pasa a `CASCADE`, o la de `audit_logs.actor_id` pierde su `SET NULL`
- **THEN** la prueba anterior falla, con «el evento de seguridad desapareció con la cuenta» o porque el borrado no llega a completarse
- **Verificado por**: mutaciones MB1 y MB2 del diseño
