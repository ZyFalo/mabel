# eventos-de-seguridad Specification

## Purpose
Que la bandeja de eventos de seguridad hable un solo idioma y guarde solo lo necesario: un vocabulario único para los estados de un evento y un tope de longitud para las notas de revisión. Nació en el cambio `privacidad-y-auditoria`.
## Requirements
### Requirement: Un solo vocabulario para los estados de un evento de seguridad
Los estados `active`, `reviewed` y `resolved` de un evento de seguridad SHALL mostrarse como «Sin revisar», «Revisado» y «Resuelto» en toda pantalla del panel que muestre eventos: la cola de crisis y el Resumen. El mapa SHALL declararse en un único módulo del frontend. NO SHALL incluir estados de otros dominios, como los de Reportes (`open`, `triaged`, `dismissed`), que conservan su propio vocabulario.

#### Scenario: El mismo evento en las dos pantallas
- **GIVEN** un evento en estado `reviewed` y otro en estado `active`
- **WHEN** se muestran en la cola de crisis y en el widget de últimas conversaciones con eventos del Resumen
- **THEN** las dos pantallas dicen «Revisado» y «Sin revisar»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: El mapa no mezcla dominios
- **WHEN** se lee el módulo del vocabulario de estados de eventos
- **THEN** solo contiene `active`, `reviewed` y `resolved`
- **Verificado por**: `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts`

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a usar un mapa propio que dice «En revisión» para `reviewed`
- **THEN** falla la prueba de las dos pantallas
- **Verificado por**: mutación M9 del diseño

### Requirement: Las notas de revisión tienen un tope de longitud
`SafetyEventStatusUpdate.notes` y `ReportStatusUpdate.notes` SHALL aceptar como máximo 2 000 caracteres y responder 422 por encima, sin llegar al servicio (decisión del PO del 2026-09-26: el mismo tope para eventos y reportes). Los campos de notas de la cola de crisis y de Reportes SHALL impedir escribir más allá de ese tope. Las notas se acumulan en la fila del evento (`payload.admin_notes`) o del reporte y no tenían límite alguno.

#### Scenario: Nota en el límite
- **WHEN** el revisor o el administrador cambian el estado de un evento con una nota de 2 000 caracteres
- **THEN** el cambio se acepta
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_2000_caracteres_se_acepta`

#### Scenario: Nota por encima del límite
- **WHEN** la nota de un evento o de un reporte tiene 2 001 caracteres
- **THEN** la petición recibe 422 y el servicio no llega a ejecutarse, así que el evento o el reporte no cambian
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_mas_de_2000_caracteres_se_rechaza` y `::test_la_ruta_rechaza_la_nota_de_mas_sin_tocar_el_evento`, parametrizadas por evento y reporte

#### Scenario: El formulario respeta el tope
- **WHEN** se escribe en el campo de notas de la cola o de Reportes
- **THEN** el campo no admite más de 2 000 caracteres
- **Verificado por**: los casos «el campo de notas de la cola no admite más de 2 000 caracteres» y «el de Reportes, tampoco» en `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se quita `max_length` de uno de los dos schemas, o `maxLength` de uno de los dos campos
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M10 y M12 del diseño

### Requirement: Un evento sin conversación es su propio grupo en la cola
En la vista por conversaciones de la cola, que solo tiene revisión clínica, un evento que llega sin conversación SHALL pintarse como un grupo propio. NO SHALL agruparse con los demás eventos sin conversación.

#### Scenario: Dos eventos sin conversación no caen en la misma tarjeta
- **GIVEN** dos eventos sin conversación, vistos por el revisor clínico
- **WHEN** se pinta la cola por conversaciones
- **THEN** hay dos grupos, no uno, y ninguno se llama «(sin sesión)»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («dos eventos sin conversación son dos tarjetas, no una»)

### Requirement: La cola pinta la fecha cuando no hay hora, y las notas sin texto como tales
Cuando un evento llega sin hora, la cola y el Resumen SHALL pintar su día tal como lo mandó el servidor, sin pasarlo por una conversión de zona horaria, y la columna SHALL llamarse «Fecha» y no «Fecha / hora». Cuando una nota llega marcada como oculta, la ficha del evento SHALL decir que hay una nota de revisión clínica, y NO SHALL decir que no se dejó nota.

#### Scenario: Lo que ve el administrador
- **GIVEN** la cola con eventos sin hora y con una nota oculta
- **WHEN** el administrador abre la lista y despliega un evento
- **THEN** la columna se llama «Fecha», la ficha dice el día («13/10/2026») sin ninguna hora, y la nota dice «Hay una nota de revisión clínica»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` y dos casos de `frontend/e2e/panel-estados.spec.ts` («sin llaves: …», con axe)

#### Scenario: El día no se mueve en la hora de Bogotá
- **GIVEN** la zona horaria de Bogotá, donde `new Date('2026-10-13')` es todavía el día 12
- **WHEN** se pinta el día «2026-10-13»
- **THEN** sale «13/10/2026»
- **Verificado por**: `frontend/src/utils/__pruebas__/formato-de-fechas.test.ts` («no se mueve al día anterior en la hora de Bogotá»)

#### Scenario: Lo que ve el revisor clínico no cambia
- **WHEN** el revisor clínico abre el mismo evento
- **THEN** la columna se llama «Fecha / hora» y ve el texto de sus notas
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («a revisión clínica le siguen llegando la hora y el texto de la nota»)

#### Scenario: Guardas invertidas
- **WHEN** el día vuelve a pasar por `Date`, los eventos sin conversación vuelven a un solo grupo, una nota oculta se pinta como «sin nota», la columna promete una hora o el Resumen pinta el día en crudo
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M21 a A2-M27 (`tasks.md`, grupo 7)

### Requirement: La gravedad de un evento se lee igual en la consulta y en todas las salidas
La gravedad que ordena y filtra la cola y la que muestran la cola, su CSV, el Resumen y el CSV de Métricas → Seguridad SHALL ser la misma: un entero, o una cadena de una a nueve cifras, del `payload`. Un decimal, un negativo, un booleano, un número que no quepa o cualquier otra cosa NO SHALL contar como gravedad en ninguna de ellas, ni hacer fallar la consulta. El `payload` que recibe el administrador SHALL llevar esa misma gravedad, o ninguna. Un `payload` que no sea un objeto NO SHALL hacer fallar ninguna salida ni la anotación de un evento: el evento SHALL salir sin gravedad, sin payload y sin notas.

#### Scenario: La consulta y el servicio leen lo mismo
- **GIVEN** veinte eventos con `payload` de formas distintas: gravedad entera, en cadena, decimal, negativa, booleana, nula, en lista, con una cifra que no es ASCII, con once cifras, o sin ella
- **WHEN** se compara la gravedad que calcula la consulta con la que calcula el servicio, contra PostgreSQL
- **THEN** coinciden en los veinte, y la consulta no falla con ninguno
- **Verificado por**: `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_la_gravedad_que_ordena_es_la_que_se_ve` y, sin base, `backend/tests/test_eventos_sin_llaves.py::TestUnPayloadConOtraForma::test_la_gravedad_se_lee_como_la_lee_la_consulta_que_ordena`

#### Scenario: Las cuatro salidas dan la misma gravedad
- **GIVEN** un evento con la gravedad en una cadena de cifras y otro con un booleano
- **WHEN** el administrador los lee en la cola, en su CSV, en el Resumen y en el CSV de Seguridad
- **THEN** el primero tiene la misma gravedad en las cuatro y en el payload que recibe el administrador, y el segundo, ninguna
- **Verificado por**: `TestUnPayloadConOtraForma::test_las_cuatro_salidas_dan_la_misma_gravedad`

#### Scenario: Un payload que no es un objeto
- **WHEN** un evento tiene por `payload` una lista, una cadena, un número o un booleano
- **THEN** la cola de los dos roles, el Resumen y el CSV de Seguridad responden, con ese evento sin gravedad
- **Verificado por**: `TestUnPayloadConOtraForma::test_un_payload_que_no_es_un_objeto_no_tumba_ninguna_salida`

#### Scenario: Anotar un evento cuyo payload no es un objeto
- **WHEN** se marca como revisado, con una nota, un evento cuyo `payload` es un número, un booleano, una lista o una cadena
- **THEN** la nota se guarda en un objeto nuevo, sin fallar y sin guardar nada más
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestAnotarUnEventoConOtraForma`

#### Scenario: Guarda invertida
- **WHEN** el Resumen o el CSV de Seguridad vuelven a leer la gravedad por su cuenta, unas notas en un payload con otra forma vuelven a tumbar la vista, anotar un evento así vuelve a fallar, la gravedad vuelve a aceptar las cifras que no caben, o el payload del administrador vuelve a llevar el valor guardado
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M40, A2-M41, A2-M43, A2-M45, A2-M46 y A2-M47 (`tasks.md`, grupo 2)

### Requirement: La cola del administrador es una lista, y el Resumen muestra eventos sueltos
Para el administrador, la cola de eventos SHALL pintarse como una lista de eventos, sin la vista por conversaciones ni su conmutador. El conmutador SHALL pintarse para revisión clínica, y decidirse por el rol de quien mira, no por los datos recibidos. El Resumen SHALL pintar «Últimos eventos de seguridad» como una lista con un elemento por evento, con su día, su tipo, su gravedad y su estado, sin conversación.

#### Scenario: El administrador ve la lista
- **WHEN** el administrador abre la cola de eventos
- **THEN** ve la lista de eventos y no hay conmutador «Por sesión / Lista de eventos»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx` y el caso «sueltos: el administrador ve la lista, sin conmutador» de `frontend/e2e/panel-estados.spec.ts`, con axe

#### Scenario: Revisión clínica conserva la vista por conversaciones
- **WHEN** el revisor clínico abre la cola
- **THEN** ve el conmutador, y por defecto la vista por conversaciones
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: El Resumen
- **GIVEN** cinco eventos recientes
- **WHEN** el administrador abre el Resumen
- **THEN** «Últimos eventos de seguridad» tiene un elemento por evento y ninguno lleva conversación
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el conmutador vuelve a pintarse para el administrador, o el Resumen vuelve a agrupar por conversación
- **THEN** cae la prueba correspondiente
- **Verificado por**: las mutaciones de `eventos-sueltos`, grupo 4

### Requirement: La cola dice cuánto queda sin revisar antes del primer evento
La cola de eventos SHALL decir, antes de los filtros y de la lista, cuántos eventos quedan sin revisar y en qué orden salen («lo pendiente y lo más grave primero»). La cifra SHALL ser la misma que el contador del menú lateral (`useAdminStore.activeSafetyEvents`), sin pedir nada nuevo al servidor. Con cero SHALL decir que no hay nada sin revisar; sin dato todavía, NO SHALL pintar un cero; y si el último sondeo falló, SHALL decir que no se pudo comprobar, nunca que no hay nada. Lo medido para una cuenta NO SHALL valer para la siguiente que entre en la misma pestaña. Al marcar un evento, el contador SHALL volver a pedirse en el momento, sin esperar al sondeo del menú. Bajo 768 px, los filtros y la escala de severidad SHALL empezar plegados, de modo que el contador y el primer evento queden en la primera pantalla.

#### Scenario: El contador
- **GIVEN** el menú lateral con 247 eventos sin revisar
- **WHEN** el revisor clínico, o el administrador, abre la cola
- **THEN** la página dice «247 sin revisar» antes de los filtros
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: En el móvil
- **GIVEN** una pantalla de 390×844
- **WHEN** el revisor clínico abre la cola
- **THEN** los filtros están plegados con la escala dentro (que, al abrirlos, dice «Escala de severidad · Qué significa cada nivel» sin la fila de cinco distintivos), y la primera conversación empieza dentro de la primera pantalla
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx` y `frontend/e2e/panel-estados.spec.ts` («la cola en un móvil: el contador y el primer evento a la vista»)

#### Scenario: Al marcar un evento
- **GIVEN** un evento sin revisar en la cola
- **WHEN** el revisor clínico lo marca como revisado
- **THEN** el contador se vuelve a pedir en ese momento
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: Un sondeo que falla después de un cero
- **GIVEN** un cero medido y, después, un sondeo que falla
- **WHEN** se pinta la cola
- **THEN** dice «No se pudo comprobar cuántos quedan sin revisar» y no «Nada sin revisar», y el contador del menú enseña un «?» con esa frase
- **Verificado por**: `frontend/src/stores/__pruebas__/contadores-del-panel.test.ts`, `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx` y `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`

#### Scenario: Otra cuenta en la misma pestaña
- **GIVEN** contadores medidos para una cuenta
- **WHEN** se cierra la sesión o entra otra cuenta, o llega tarde una respuesta pedida por la anterior
- **THEN** los contadores vuelven a «sin medir» y la respuesta tardía se descarta
- **Verificado por**: `frontend/src/stores/__pruebas__/contadores-del-panel.test.ts`

#### Scenario: Guarda invertida
- **WHEN** la cola deja de pintar el contador, o deja de pedirlo al marcar un evento; o un sondeo fallido deja el cero en pie, o los contadores no se reinician al cambiar de cuenta
- **THEN** cae la prueba
- **Verificado por**: mutaciones D1P-M26, M26b y M48 a M48e del diseño

### Requirement: La vista por conversaciones llega a todos los eventos
La vista por conversaciones de revisión clínica SHALL paginar de 100 en 100 eventos, con el mismo componente de paginación que la lista, y SHALL decir que una conversación con eventos en dos páginas aparece en las dos.

#### Scenario: Más de cien eventos
- **GIVEN** 249 eventos
- **WHEN** el revisor clínico pasa a la página 2 de la vista por conversaciones
- **THEN** se piden los eventos 101 a 200 y se agrupan
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** la vista por conversaciones pierde la paginación
- **THEN** cae la prueba
- **Verificado por**: mutación D1P-M27 del diseño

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

### Requirement: El evento de la segunda capa no lleva texto y se lee en palabras
El evento que deja la segunda capa SHALL ser un `risk_detected` con `payload = {"filter": "derivacion", "severity": 5, "lineas_nombradas": [...], "message_id": null}`: los números de las líneas que nombró Mabel, tal como están en la lista. NO SHALL llevar ninguna palabra del mensaje del estudiante ni de la respuesta de Mabel. Su gravedad SHALL ser 5 (decisión 54 del PO). El administrador SHALL recibir `filter`, `severity` y `lineas_nombradas`, y nada más del `payload`. La cola SHALL nombrar en palabras el valor `derivacion` y las líneas, sin enseñar los identificadores en crudo.

#### Scenario: Lo que guarda
- **WHEN** la segunda capa registra un turno
- **THEN** el `payload` tiene exactamente esas cuatro claves, y ni el mensaje ni la respuesta aparecen en él
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_una_derivacion_sin_claves_deja_un_evento_y_abre_el_panel`, `::test_el_evento_no_lleva_texto_del_estudiante_ni_de_mabel` y `::TestSoloCuentaLaLinea::test_lo_que_guarda_la_derivacion`

#### Scenario: Lo que ve el administrador
- **WHEN** el administrador recibe un evento de la segunda capa
- **THEN** su `payload` trae `severity`, `filter` y `lineas_nombradas`, sin `message_id`, sin estudiante y sin conversación
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::test_el_administrador_ve_la_derivacion_sin_llaves`

#### Scenario: Lo que lee revisión clínica
- **WHEN** revisión clínica abre la conversación de un evento de la segunda capa
- **THEN** lee «en la respuesta de Mabel, que derivó a una línea de crisis» y las líneas que nombró
- **Verificado por**: vitest `frontend/src/pages/admin/__pruebas__/derivacion-en-la-cola.test.tsx`

#### Scenario: Gravedad
- **WHEN** el umbral del panel SOS está en 5
- **THEN** la segunda capa abre el panel igual: su gravedad es 5, la de una clave crítica
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_con_el_umbral_mas_alto_el_panel_se_abre_igual`

#### Scenario: Guarda invertida
- **WHEN** el evento guarda la respuesta, baja de gravedad, el administrador deja de recibir `lineas_nombradas` o la cola pierde el nombre de la derivación
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M14, B1-M15, B1-M29 y B1-M36 del diseño

