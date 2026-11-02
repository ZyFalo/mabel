## ADDED Requirements

### Requirement: El evento del panel de ayuda solo se atribuye a conversaciones del propio estudiante
`POST /api/v1/safety-events` SHALL guardar el `session_id` del cuerpo solo si esa conversación es del estudiante que envía el evento, incluidas sus conversaciones ocultas. Si la conversación es de otra persona o no existe, SHALL registrar el evento igual, con `session_id` nulo, y responder 201. En ese caso SHALL dejar un aviso en el registro del servidor, sin identificadores. El `user_id` sigue saliendo del token, y el tipo y el payload siguen cerrados como hoy.

#### Scenario: Una conversación propia
- **GIVEN** un estudiante con una conversación visible y otra oculta
- **WHEN** registra el panel de ayuda con cualquiera de las dos
- **THEN** el evento se guarda con esa conversación
- **Verificado por**: `backend/tests/test_evento_del_panel_sos.py::test_una_sesion_propia_se_registra_con_su_sesion` (parametrizada: `visible` y `oculta`)

#### Scenario: La conversación de otra persona
- **WHEN** un estudiante registra el panel de ayuda con la conversación de otra cuenta
- **THEN** recibe 201 y el evento se guarda a su nombre, sin conversación
- **Verificado por**: `backend/tests/test_evento_del_panel_sos.py::test_una_sesion_ajena_se_registra_sin_sesion`

#### Scenario: Una conversación que ya no existe
- **GIVEN** la URL de una conversación que el estudiante acaba de borrar
- **WHEN** abre el panel de ayuda desde ella
- **THEN** recibe 201, no un 500 por la clave foránea, y el evento se guarda sin conversación
- **Verificado por**: `backend/tests/test_evento_del_panel_sos.py::test_una_sesion_inexistente_se_registra_sin_sesion`; el 500 de hoy se reproduce contra PostgreSQL local en la tarea 1.6

#### Scenario: Sin conversación
- **WHEN** el panel se abre fuera de una conversación
- **THEN** el evento se guarda sin conversación, como hoy
- **Verificado por**: `backend/tests/test_evento_del_panel_sos.py::test_sin_sesion_se_registra_igual`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación, se hace sin incluir las conversaciones ocultas, o se rechaza con 403 en vez de registrar sin conversación
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M18, M19 y M20 del diseño

### Requirement: El texto de las notas de revisión tiene plazo
El cron de retención L2 (`backend/scripts/redact_old_message_ids.py`) SHALL retirar el texto de cada nota de revisión cuando cumpla **180 días** (decisión 18 del PO, 2026-10-13), contados desde la fecha de la propia nota:
- `note` en cada entrada de `safety_events.payload.admin_notes`, contando desde su `at`;
- `notes` en cada fila `review_safety_event` de `audit_logs`, contando desde su `created_at`.

SHALL conservar la fecha, el estado, el rol y el autor de cada entrada, y dejar una marca de nota retirada con su fecha. Una entrada con una fecha ilegible no SHALL detener la corrida: se deja como está y se cuenta en el registro. La corrida SHALL ser idempotente y escribir en el registro cuántas notas retiró de cada copia. SHALL leer y bloquear solo los eventos con alguna nota vencida, o con una fecha que no sabe leer: un evento con todas sus notas en plazo no espera al cron.

La cola de crisis SHALL mostrar una nota retirada como retirada, con su fecha, no como «Se cambió el estado sin dejar nota». Su campo de notas SHALL avisar de quién lee la nota y de que su texto se borra a los 180 días, con la verdad de quien escribe: la de revisión clínica, solo revisión clínica (desde `eventos-sin-llaves` el administrador no lee su texto); la de un administrador, la administración y revisión clínica.

Al administrador NO SHALL llegarle la marca de retirada de una nota de revisión clínica, ni en la cola ni en la bitácora, donde `notes_present` sigue en verdadero: esa nota se retira también al borrar la cuenta del estudiante, y la marca le diría de quién era el evento.

#### Scenario: Una nota vencida
- **GIVEN** en una base PostgreSQL desechable, un evento con una nota escrita hace más del plazo, y su fila `review_safety_event` en la bitácora
- **WHEN** corre el cron
- **THEN** las dos copias pierden el texto, y la entrada conserva `at`, `status`, `by_role` y `by_id`, con la marca de nota retirada
- **Verificado por**: `backend/tests/postgres/test_retencion_de_notas.py::test_las_notas_vencidas_pierden_su_texto`, `::test_la_copia_de_la_bitacora_tambien_pierde_el_texto` y `::test_la_entrada_conserva_fecha_estado_y_rol` (marca `postgres`)

#### Scenario: Una nota dentro del plazo
- **GIVEN** una nota escrita ayer en un evento de hace un año
- **WHEN** corre el cron
- **THEN** la nota conserva su texto en las dos copias
- **Verificado por**: `backend/tests/postgres/test_retencion_de_notas.py::test_las_notas_dentro_del_plazo_se_conservan` y `::test_una_nota_reciente_de_un_evento_viejo_se_conserva`

#### Scenario: Una fecha ilegible
- **GIVEN** una entrada de `admin_notes` con `at` que no es una fecha
- **WHEN** corre el cron
- **THEN** la corrida termina con código 0, retira las demás notas vencidas y cuenta esa entrada como no procesada
- **Verificado por**: `backend/tests/postgres/test_retencion_de_notas.py::test_una_fecha_ilegible_no_detiene_la_corrida`

#### Scenario: Un evento con todas sus notas en plazo
- **GIVEN** un evento con una nota de hace 10 días y otro con una de hace 200
- **WHEN** el cron tiene su transacción abierta y otra conexión intenta bloquear cada evento sin esperar, como el PATCH del revisor
- **THEN** el evento en plazo no está bloqueado y el vencido sí; y lo que el SQL deja fuera es solo lo que Python no habría tocado
- **Verificado por**: `backend/tests/postgres/test_retencion_de_notas.py::test_el_cron_solo_bloquea_los_eventos_con_notas_vencidas`, `::test_lo_que_el_sql_deja_fuera_python_no_lo_habria_tocado` y `::test_una_nota_vencida_en_otro_formato_iso_tambien_se_retira`

#### Scenario: Dos corridas seguidas
- **WHEN** el cron corre dos veces
- **THEN** la segunda no modifica ninguna fila
- **Verificado por**: `backend/tests/postgres/test_retencion_de_notas.py::test_la_corrida_es_idempotente`

#### Scenario: El panel
- **WHEN** el revisor abre un evento con una nota retirada, y cuando escribe una nota nueva
- **THEN** el historial dice que la nota se retiró, cuándo y por qué (a los 180 días, o al eliminarse la cuenta), y el campo avisa de quién lee la nota y de su plazo
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx` › «una nota retirada se anuncia como retirada», › «el campo de notas avisa de quién la lee y de su plazo» y › «al administrador le dice que su nota la leen los dos roles»; el número, `frontend/src/constants/__pruebas__/plazo-de-las-notas.test.ts`, que lo compara con el del cron

#### Scenario: Lo que recibe cada rol de una nota retirada
- **WHEN** revisión clínica y el administrador leen la cola con una nota retirada
- **THEN** el revisor recibe `note_purged_at`; el administrador lo recibe en las notas que escribió un administrador y no en las clínicas
- **Verificado por**: `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_el_revisor_ve_que_la_nota_se_retiro_y_cuando` y `::test_el_administrador_ve_la_retirada_de_una_nota_suya`

#### Scenario: La primera corrida en producción
- **GIVEN** el plazo aprobado por el PO
- **WHEN** antes del merge se ejecuta el ensayo de solo lectura (cuántas notas retiraría en cada copia, de cuántos eventos, la más antigua)
- **THEN** el PO aprueba esa cifra antes del despliegue y, tras la corrida, el mismo ensayo da cero notas vencidas
- **Verificado por**: tareas 9.6 y 12.7

#### Scenario: Guarda invertida
- **WHEN** el cron no retira las notas, retira también las que están en plazo, retira solo una de las dos copias, borra la entrada entera, cuenta el plazo desde el evento, se detiene con una fecha ilegible, o el panel vuelve a pintar «sin nota» para una nota retirada
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M35 a M40 y M42 del diseño

### Requirement: Borrar la cuenta del estudiante retira el texto de sus notas de revisión clínica
Los dos caminos de borrado SHALL retirar, antes del `DELETE` y en la misma transacción que la limpieza de la bitácora, el texto de las notas de **revisión clínica** de todos los eventos del estudiante y de sus copias en `review_safety_event`, sin esperar al plazo. Las dos copias SHALL decidirse con la misma regla, quién escribió la nota (`by_role` en la entrada, `actor_role` en la fila). Una nota anterior a la migración 014 (entrada sin `by_role`, fila con `actor_role='admin'`) es del administrador, porque entonces no existía otro rol. Los caminos son el de la propia persona (`DELETE /users/me`) y el del panel (`DELETE /admin/users/{id}` y el borrado masivo). Se conservan la fecha, el estado, el rol y el autor, como en la retención. La fila `delete_user` que escribe el administrador no cambia.

Las notas que escribió un administrador SHALL esperar a su plazo, y lo que el administrador recibe de esos eventos —la cola, su CSV, el Resumen, el CSV de Seguridad, la bitácora y la respuesta del PATCH— NO SHALL cambiar al retirarlas: él lee el texto de las suyas, y su desaparición le diría de quién era el evento (decisiones 32 y 33 del PO, `eventos-sueltos`).

#### Scenario: Cada camino de borrado
- **GIVEN** un estudiante con dos eventos revisados con nota clínica
- **WHEN** se borra su cuenta por cualquiera de los tres caminos
- **THEN** ninguna de las dos copias de sus notas conserva texto, los eventos siguen, sin estudiante, y cada nota conserva cuándo, estado, rol y autor
- **Verificado por**: `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_los_caminos_de_borrado_retiran_las_notas` y `::test_la_nota_conserva_cuando_estado_rol_y_autor` (parametrizadas: `propia`, `panel` y `masivo`)

#### Scenario: La nota de un administrador
- **GIVEN** un evento del estudiante con una nota escrita por un administrador
- **WHEN** se borra la cuenta por cualquiera de los tres caminos
- **THEN** esa nota conserva su texto en las dos copias hasta su plazo
- **Verificado por**: `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_la_nota_de_un_administrador_espera_a_su_plazo`

#### Scenario: Las dos copias, con la misma regla
- **GIVEN** una nota escrita por revisión clínica, otra por un administrador y otra anterior a la migración 014
- **WHEN** se borra la cuenta por cualquiera de los tres caminos
- **THEN** cada nota corre la misma suerte en las dos copias: la clínica pierde el texto, y las otras dos lo conservan hasta su plazo
- **Verificado por**: `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_las_dos_copias_de_una_nota_corren_la_misma_suerte` (parametrizada por autor y por camino)

#### Scenario: Lo que ve el administrador no cambia
- **GIVEN** un evento con una nota clínica y otra del administrador
- **WHEN** se retiran las notas de la cuenta y el evento se queda sin estudiante
- **THEN** cada una de las seis salidas del administrador entrega exactamente lo mismo que antes
- **Verificado por**: `backend/tests/test_notas_al_eliminar_la_cuenta.py::test_retirar_las_notas_no_cambia_lo_que_ve_el_administrador`

#### Scenario: Guarda invertida
- **WHEN** uno de los caminos deja de retirar las notas
- **THEN** falla el caso de ese camino
- **Verificado por**: mutación M41 del diseño, una vez por camino
