# privacidad-d29 Specification

## Purpose
Quién puede ver la identidad del estudiante detrás de un evento de seguridad (D-29) y cómo queda registrada cada consulta. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: Solo el revisor clínico ve la identidad del estudiante en la cola de crisis
La cola de eventos de seguridad SHALL entregar la identidad del estudiante (nombre visible y correo) únicamente al rol `clinical_reviewer`. Para el rol `admin`, `student` y `email` SHALL llegar nulos, tanto en el listado como en la respuesta del PATCH que cambia el estado de un evento.

#### Scenario: El revisor clínico lista la cola
- **WHEN** un usuario con rol `clinical_reviewer` pide `GET /api/v1/admin/safety-events`
- **THEN** cada evento con estudiante trae su identidad
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_el_revisor_clinico_ve_la_identidad`

#### Scenario: El administrador lista la cola
- **WHEN** un usuario con rol `admin` pide el mismo listado
- **THEN** ningún evento trae `student` ni `email`
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_el_administrador_recibe_la_cola_sin_identidad`

#### Scenario: El administrador cambia el estado de un evento
- **WHEN** un `admin` hace PATCH sobre un evento
- **THEN** la respuesta no trae la identidad del estudiante
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_el_patch_del_administrador_no_revela`

#### Scenario: El revisor clínico cambia el estado de un evento
- **WHEN** un `clinical_reviewer` hace PATCH sobre un evento
- **THEN** la respuesta trae la identidad del estudiante, porque el panel fusiona la respuesta sobre la fila que ya tenía
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_el_patch_del_revisor_trae_la_identidad`

#### Scenario: Guarda invertida
- **WHEN** `_reveals_identity` devuelve `True` para `admin`, o `list_events` revela sin la bandera
- **THEN** fallan las pruebas del administrador de este requisito
- **Verificado por**: mutaciones M1 y M2 del diseño

### Requirement: Cada revelación de identidad queda registrada una sola vez
Cada vez que la cola entrega la identidad de uno o más estudiantes al revisor clínico, el sistema SHALL escribir exactamente una fila `view_student_identity` en la bitácora, y ninguna cuando no revela.

#### Scenario: Revelación con registro
- **WHEN** el revisor clínico lista una página con eventos de estudiantes
- **THEN** se escribe una sola fila `view_student_identity`
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_cada_revelacion_escribe_una_fila`

#### Scenario: Nada que revelar
- **GIVEN** una página cuyos eventos son todos de cuentas eliminadas
- **WHEN** el revisor clínico la lista
- **THEN** no se escribe ninguna fila `view_student_identity`
- **Verificado por**: `backend/tests/test_identidad_en_la_cola_de_crisis.py::test_sin_nadie_que_revelar_no_se_escribe_nada`

#### Scenario: Guarda invertida
- **WHEN** el servicio revela sin escribir la fila
- **THEN** la prueba de registro falla
- **Verificado por**: mutación M3 del diseño

### Requirement: Las salidas que tocan eventos de seguridad no se filtran por grupo
`GET /api/v1/admin/metrics/safety` y `GET /api/v1/admin/metrics/export.csv?tab=safety` SHALL rechazar el parámetro `cohort` con un 400 y un mensaje en español, sin ejecutar ninguna consulta sobre `safety_events`. La exportación SHALL rechazar antes de escribir su fila `export_data` en la bitácora.

`GET /api/v1/admin/dashboard` con `cohort` SHALL seguir filtrando por grupo las cifras que no son de seguridad. NO SHALL calcular las cinco de seguridad (`safety_events_today`, `safety_events_active`, `safety_events_by_type_30d`, `guardrails_activations_14d` y `last_5_safety_events`): esas SHALL llegar nulas, con `safety_hidden_for_cohort: true` en la respuesta. Sin `cohort`, la respuesta SHALL ser la de hoy.

El panel NO SHALL enviar el grupo a la pestaña Seguridad ni a su exportación CSV. Cuando hay un grupo elegido, SHALL avisar en esa pestaña de que no se filtra por grupo y por qué.

#### Scenario: La pestaña Seguridad con un grupo
- **GIVEN** un administrador autenticado
- **WHEN** pide `GET /admin/metrics/safety?cohort=grupo-a`
- **THEN** recibe 400 con un mensaje que explica que Seguridad no se filtra por grupo, y no se ejecuta ninguna consulta sobre `safety_events`
- **Verificado por**: `backend/tests/test_seguridad_sin_filtro_de_grupo.py::test_la_pestana_seguridad_rechaza_el_grupo`

#### Scenario: El CSV de Seguridad con un grupo
- **GIVEN** un administrador autenticado
- **WHEN** pide `GET /admin/metrics/export.csv?tab=safety&cohort=grupo-a`
- **THEN** recibe 400, no se envía ninguna fila y la bitácora no gana ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_seguridad_sin_filtro_de_grupo.py::test_el_csv_de_seguridad_rechaza_el_grupo_sin_dejar_rastro`

#### Scenario: El Resumen con un grupo
- **WHEN** se llama a `dashboard_kpis(cohort="grupo-a")`
- **THEN** las cifras de usuarios, sesiones y bienestar se filtran por el grupo, las cinco de seguridad llegan nulas, `safety_hidden_for_cohort` es `true`, y ninguna sentencia ejecutada toca `safety_events`
- **Verificado por**: `backend/tests/test_seguridad_sin_filtro_de_grupo.py::test_el_resumen_con_grupo_no_calcula_cifras_de_seguridad`

#### Scenario: El Resumen sin grupo
- **WHEN** se llama a `dashboard_kpis()` sin grupo
- **THEN** la respuesta trae las cinco cifras de seguridad y no trae `safety_hidden_for_cohort`
- **Verificado por**: `backend/tests/test_seguridad_sin_filtro_de_grupo.py::test_sin_grupo_el_resumen_trae_sus_cifras_de_seguridad`

#### Scenario: El panel con un grupo elegido
- **GIVEN** la página Métricas con el grupo «grupo-a» elegido
- **WHEN** el administrador abre la pestaña Seguridad y pulsa «Exportar CSV»
- **THEN** ni la petición de la pestaña ni la de la exportación llevan `cohort`, y la pestaña muestra el aviso de que no se filtra por grupo
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/metricas-seguridad-sin-grupo.test.tsx` y el caso «Métricas · Seguridad con un grupo elegido muestra el aviso» en `frontend/e2e/panel-estados.spec.ts`, que además pasa axe sobre ese estado

#### Scenario: Guarda invertida
- **WHEN** la ruta de Seguridad o la exportación vuelven a aceptar `cohort`, el Resumen vuelve a filtrar por grupo una cifra de seguridad, o el panel vuelve a enviar el grupo a Seguridad
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M1 a M5 del diseño

### Requirement: La ficha del estudiante que abre el revisor clínico se registra como consulta de identidad
`get_user_detail` SHALL entregar la identidad (el correo sin enmascarar y el recuento de eventos) solo cuando quien la pide es `clinical_reviewer` **y la cuenta es de un estudiante**: la identidad que D-29 reserva al revisor es la del estudiante detrás de un evento, no la del personal. Cuando la entrega, SHALL escribir una fila `view_student_identity` con el estudiante como destino y `{"source": "user_detail"}`, y NO SHALL escribir `view_user`. En cualquier otro caso —`admin`, o el revisor sobre una cuenta de personal— SHALL seguir escribiendo `view_user`. La bitácora que lee el administrador SHALL seguir ocultando el destino de esa fila, como hace con toda consulta del revisor sobre otra persona (R-1).

#### Scenario: El revisor abre la ficha
- **WHEN** un `clinical_reviewer` pide `GET /admin/users/{id}` de un estudiante
- **THEN** se escribe una sola fila, con acción `view_student_identity` y destino ese estudiante
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::test_la_ficha_que_abre_el_revisor_se_registra_como_consulta_de_identidad`

#### Scenario: El administrador abre la ficha
- **WHEN** un `admin` pide la misma ficha
- **THEN** se escribe una sola fila `view_user`, como hoy
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::test_la_ficha_que_abre_el_administrador_sigue_siendo_view_user`

#### Scenario: El revisor abre la ficha de una cuenta de personal
- **WHEN** un `clinical_reviewer` pide `GET /admin/users/{id}` de una cuenta `admin` o `clinical_reviewer`
- **THEN** el correo llega en `null`, no se consulta `safety_events` y se escribe una sola fila `view_user`
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::TestLasCuentasDelPersonal::test_el_revisor_no_recibe_el_correo_del_personal`

#### Scenario: El administrador lee esa fila en la bitácora
- **WHEN** el administrador lista la bitácora y aparece la fila `view_student_identity` que escribió el revisor al abrir la ficha
- **THEN** la fila llega sin destino, con `target_hidden`
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py::test_la_ficha_que_abre_el_revisor_no_revela_su_destino`

#### Scenario: Guarda invertida
- **WHEN** la ficha vuelve a registrar `view_user` para el revisor, registra `view_student_identity` para el administrador, o vuelve a revelar la identidad sin mirar el rol de la cuenta
- **THEN** falla la prueba del rol correspondiente
- **Verificado por**: mutaciones M6, M7 y M11 del diseño

### Requirement: Lo que el administrador recibe de un evento es una lista de permitidos
En toda salida del panel que entregue un evento de seguridad al administrador (la cola, la respuesta de su PATCH y el widget del Resumen), el `payload` SHALL contener únicamente las claves `severity`, `keywords`, `filter`, `trigger` y `lines_shown`. Cualquier otra clave que el evento tenga guardada, presente o futura, NO SHALL salir. El revisor clínico SHALL seguir recibiendo el `payload` como hasta ahora.

#### Scenario: El código del reporte no sale
- **GIVEN** un evento `user_report` con `payload = {"report_id": "<uuid>"}`
- **WHEN** el administrador lista la cola
- **THEN** el evento llega sin `report_id`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaDelAdministrador::test_el_codigo_del_reporte_no_sale`

#### Scenario: Una clave nueva no sale hasta que alguien la permita
- **GIVEN** un evento cuyo `payload` lleva una clave que nadie declaró, y `message_id`
- **WHEN** el administrador lista la cola
- **THEN** ninguna de las dos llega; `severity`, `keywords` y `filter` sí
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaDelAdministrador::test_solo_salen_las_claves_permitidas`

#### Scenario: El revisor clínico recibe lo de siempre
- **WHEN** el revisor clínico lista la misma cola
- **THEN** recibe el `payload` de hoy, la conversación, la hora y sus notas
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaClinica`

#### Scenario: Guarda invertida
- **WHEN** la vista del administrador vuelve a construirse quitando claves de la vista clínica
- **THEN** cae `test_solo_salen_las_claves_permitidas`
- **Verificado por**: mutación A2-M1 (`tasks.md`, grupo 2)

### Requirement: El administrador recibe la fecha de un evento, no su hora
En la cola, en la respuesta del PATCH y en el Resumen, el administrador SHALL recibir `created_on`, la fecha del evento en la hora de Bogotá, y `created_at` en `null`. El revisor clínico SHALL recibir las dos. Dentro de un mismo día, el orden en que el administrador recibe los eventos NO SHALL depender de su hora.

La hora tampoco SHALL poder deducirse de cómo responde el panel. El filtro por fechas de la cola SHALL cortar el día en la hora de Bogotá, la misma de `created_on`. Y ninguna cifra del Resumen sobre eventos SHALL calcularse con una ventana que se mueva con el reloj: el Resumen SHALL contar los eventos de hoy (`safety_events_today`), por día de Bogotá, y no los de las últimas 24 horas.

#### Scenario: La hora no sale por ningún campo
- **GIVEN** un evento de las 23:59:58 de un día, hora de Bogotá
- **WHEN** el administrador lo recibe
- **THEN** `created_at` es `null`, `created_on` es ese día, y ningún otro campo de la respuesta contiene la hora del evento. La hora de una nota es la de quien revisó, y sí viaja
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaHora::test_el_administrador_recibe_la_fecha`

#### Scenario: El orden dentro del día no sigue la hora
- **GIVEN** varios eventos del mismo día, estado y gravedad
- **WHEN** el administrador los lista, en una página o en varias
- **THEN** salen ordenados por su identificador, no por su hora, y ninguna página repite ni se salta un evento
- **Verificado por**: `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_el_orden_dentro_del_dia_no_sigue_la_hora` y `::test_el_dia_que_ordena_es_el_de_bogota` (con PostgreSQL), y sin base, la forma de la consulta y la zona que viaja en sus parámetros: `test_eventos_sin_llaves.py::TestLaHora::test_el_orden_sin_hora_va_por_dia_y_despues_por_identificador`

#### Scenario: El día que filtra es el que se ve
- **GIVEN** un evento de las 23:30 de un día, hora de Bogotá, que en UTC ya es del día siguiente
- **WHEN** se pide la cola filtrada por ese día, y después por el siguiente
- **THEN** el evento sale en la primera y no en la segunda
- **Verificado por**: `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_el_dia_que_filtra_es_el_que_se_ve` (con PostgreSQL) y `backend/tests/test_eventos_sin_llaves.py::TestLaHora::test_el_filtro_por_fechas_corta_el_dia_en_bogota`

#### Scenario: La cifra de hoy no es una ventana móvil
- **GIVEN** el reloj a mediodía, un evento de ayer a las 23:59 y dos de hoy
- **WHEN** el administrador pide el Resumen
- **THEN** `safety_events_today` es 2, y ninguna consulta de eventos del Resumen empieza en un instante que no sea una medianoche de Bogotá
- **Verificado por**: `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_la_cifra_de_hoy_se_vacia_a_medianoche_y_no_evento_a_evento` (con PostgreSQL), `backend/tests/test_eventos_sin_llaves.py::TestElResumenNoEsUnReloj::test_la_cifra_de_hoy_no_es_una_ventana_movil` y, en el panel, `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («la tarjeta dice cuántos ocurrieron hoy, no en las últimas 24 horas»)

#### Scenario: Guarda invertida
- **WHEN** vuelve `created_at` a la vista del administrador, el orden vuelve a ser por hora, el filtro vuelve a cortar el día en UTC o la cifra del Resumen vuelve a ser una ventana de 24 horas
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M4 a A2-M7, A2-M29 a A2-M31, A2-M34, A2-M37, A2-M38 y A2-M42 (`tasks.md`, grupo 3)

### Requirement: El administrador sabe que hay una nota de revisión, no qué dice
En la cola y en la respuesta del PATCH, cada nota de revisión clínica SHALL llegar al administrador con su estado, el rol de quien la escribió y cuándo, con el texto en `null` y marcada como oculta (`note_hidden`). Una nota antigua sin rol SHALL tratarse como clínica. La que escribió otro administrador SHALL llegar con su texto. El revisor clínico SHALL recibir el texto de todas.

#### Scenario: Una nota con un nombre dentro no llega al administrador
- **GIVEN** un evento con una nota del revisor que nombra al estudiante y su correo
- **WHEN** el administrador lista la cola, o marca el evento
- **THEN** recibe que hay una nota, de qué estado y cuándo, y ni el nombre ni el correo aparecen en ninguna parte de la respuesta
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLasNotas`

#### Scenario: Guarda invertida
- **WHEN** vuelve el texto de la nota a la vista del administrador
- **THEN** cae la prueba
- **Verificado por**: mutaciones A2-M8, A2-M9 y A2-M28 (`tasks.md`, grupo 4)

### Requirement: Ninguna salida del administrador cuenta personas con eventos
El panel NO SHALL decir, en ninguna respuesta, cuántas personas distintas tuvieron eventos de seguridad: ni en la pestaña Seguridad de Métricas, ni en el Resumen, ni en un CSV. Las consultas sobre `safety_events` de esas salidas NO SHALL contar ni agrupar por la persona del evento. Con un rango de fechas libre, restar una cifra así entre rangos dice qué eventos son de la misma persona, que es lo que se cerró al quitar el seudónimo de persona de los CSV.

#### Scenario: La pestaña Seguridad no trae ninguna cifra de personas
- **WHEN** el administrador pide `GET /admin/metrics/safety`
- **THEN** la respuesta trae exactamente `safety_events_per_day`, `guardrails_type_distribution`, `infraction_rate` y `top_keywords`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestNadaCuentaPersonas::test_la_pestana_seguridad_no_trae_ninguna_cifra_de_personas`

#### Scenario: Ninguna consulta cuenta ni agrupa por persona
- **WHEN** se ejecutan la pestaña Seguridad, el Resumen y el CSV de Seguridad
- **THEN** ninguna de sus sentencias sobre `safety_events` cuenta ni agrupa por `user_id`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestNadaCuentaPersonas::test_ninguna_consulta_de_eventos_cuenta_ni_agrupa_por_persona`, con su contraprueba `::test_el_detector_reconoce_lo_que_busca`

#### Scenario: Guarda invertida
- **WHEN** la pestaña vuelve a entregar una cifra de personas, o una consulta vuelve a contar personas con eventos
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M32 y A2-M33 (`tasks.md`, grupo 6)

### Requirement: El administrador no recibe la conversación de ningún evento
Para el administrador, ningún evento de seguridad SHALL llegar con su conversación: ni en la cola, ni en la respuesta del PATCH, ni en el Resumen, ni en los dos CSV que tocan eventos. El revisor clínico SHALL seguir recibiéndola.

#### Scenario: Ningún evento lleva conversación
- **GIVEN** una detección de riesgo, un panel de ayuda mostrado y un reporte, los tres en conversaciones existentes
- **WHEN** el administrador los lee en la cola, en la respuesta de su PATCH y en el Resumen
- **THEN** ninguno lleva `session_id_truncated`, y ningún valor de la respuesta contiene el identificador de una de esas conversaciones
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestNingunEventoLlevaConversacion`

#### Scenario: El reporte y el evento no comparten ningún valor
- **GIVEN** un estudiante que reporta una respuesta, con lo que se crea el reporte y, en la misma transacción, su evento
- **WHEN** el administrador lee Reportes y, por otro lado, la cola, la respuesta de su PATCH, el CSV de la cola, el Resumen y el CSV de Métricas → Seguridad
- **THEN** ningún valor de lo que Reportes entrega de ese reporte aparece en las otras cinco salidas, y el evento no comparte ningún valor con los demás eventos de esa persona
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaReproduccion`

#### Scenario: El revisor clínico la conserva
- **WHEN** el revisor clínico lee los mismos eventos
- **THEN** cada uno llega con el prefijo de su conversación
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestLaVistaClinicaNoCambia`

#### Scenario: Guarda invertida
- **WHEN** vuelve la conversación a la vista del administrador, a uno de los CSV o al Resumen
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 2

### Requirement: Lo que el administrador recibe de un evento no cambia por lo que haga un estudiante
Lo que la cola, la respuesta del PATCH, el CSV de la cola, el Resumen y el CSV de Seguridad le entregan al administrador de cada evento SHALL ser lo mismo antes y después de que un estudiante borre la conversación del evento o su cuenta. Lo que entregan la pestaña Seguridad y su CSV SHALL ser lo mismo antes y después de que alguien entre o salga del conjunto de la investigación. Comparar dos lecturas NO SHALL decir de quién son unos eventos.

La tasa de la pestaña Seguridad divide las detecciones entre las respuestas de Mabel guardadas, y las respuestas se borran con su conversación: la tasa de un rango puede cambiar cuando un estudiante borra algo. Eso dice cuántas respuestas tenía lo borrado, que ya dicen las cifras de uso, y no de quién son unos eventos: se acepta.

#### Scenario: Borrar la conversación o la cuenta
- **GIVEN** un evento con su conversación y su persona
- **WHEN** se le ponen `session_id` y `user_id` en nulo, como hace la base al borrar una conversación o una cuenta
- **THEN** cada una de las cinco salidas por evento del administrador entrega exactamente lo mismo que antes
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestBorrarNoCambiaNada`

#### Scenario: Entrar o salir de la investigación
- **GIVEN** los mismos eventos y dos conjuntos de investigación distintos
- **WHEN** se piden la pestaña Seguridad y su CSV con cada uno
- **THEN** las dos respuestas son idénticas
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestSeguridadOperativa::test_entrar_o_salir_de_la_investigacion_no_cambia_nada`

### Requirement: La pestaña Seguridad cuenta todos los eventos
La pestaña Seguridad de Métricas y su CSV SHALL contar todos los eventos del rango, sin el filtro de la investigación: la tasa de respuestas con señal de riesgo (numerador y denominador), las claves más frecuentes y las filas del CSV. Ninguna de sus consultas SHALL filtrar por la persona del evento. Las cifras de seguridad de la tesis SHALL salir de `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, que sí filtra por la investigación, una sola vez al cerrar el estudio.

#### Scenario: Ninguna consulta filtra por la persona
- **WHEN** se piden la pestaña Seguridad y su CSV
- **THEN** ninguna sentencia sobre `safety_events` ni sobre las respuestas de Mabel lleva el filtro de la investigación
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestSeguridadOperativa::test_ninguna_consulta_de_seguridad_filtra_por_la_persona`

#### Scenario: Las cifras de la tesis sí filtran
- **WHEN** se lanza el script de las cifras de la tesis
- **THEN** sus consultas sobre eventos y respuestas solo cuentan a quien entra en la investigación, y su salida no lleva identificadores
- **Verificado por**: `backend/tests/test_cifras_de_seguridad_de_la_tesis.py`

#### Scenario: Guarda invertida
- **WHEN** vuelve el filtro de la investigación a la pestaña o a su CSV
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 3

