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

`GET /api/v1/admin/dashboard` con `cohort` SHALL seguir filtrando por grupo las cifras que no son de seguridad. NO SHALL calcular las cinco de seguridad (`safety_events_24h`, `safety_events_active`, `safety_events_by_type_30d`, `guardrails_activations_14d` y `last_5_safety_events`): esas SHALL llegar nulas, con `safety_hidden_for_cohort: true` en la respuesta. Sin `cohort`, la respuesta SHALL ser la de hoy.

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

