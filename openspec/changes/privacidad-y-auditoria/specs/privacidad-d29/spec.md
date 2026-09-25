## ADDED Requirements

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
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/metricas-seguridad-sin-grupo.test.tsx` y el caso «Seguridad con un grupo elegido muestra el aviso» en `frontend/e2e/panel-estados.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** la ruta de Seguridad o la exportación vuelven a aceptar `cohort`, el Resumen vuelve a filtrar por grupo una cifra de seguridad, o el panel vuelve a enviar el grupo a Seguridad
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M1 a M5 del diseño

### Requirement: La ficha del estudiante que abre el revisor clínico se registra como consulta de identidad
Cuando `get_user_detail` entrega la identidad de un estudiante, es decir, cuando quien la pide es `clinical_reviewer`, el sistema SHALL escribir una fila `view_student_identity` con el estudiante como destino, y NO SHALL escribir `view_user`. Para `admin`, que no recibe el correo, SHALL seguir escribiendo `view_user`. La bitácora que lee el administrador SHALL seguir ocultando el destino de esa fila, como hace con toda consulta del revisor sobre otra persona (R-1).

#### Scenario: El revisor abre la ficha
- **WHEN** un `clinical_reviewer` pide `GET /admin/users/{id}` de un estudiante
- **THEN** se escribe una sola fila, con acción `view_student_identity` y destino ese estudiante
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::test_la_ficha_que_abre_el_revisor_se_registra_como_consulta_de_identidad`

#### Scenario: El administrador abre la ficha
- **WHEN** un `admin` pide la misma ficha
- **THEN** se escribe una sola fila `view_user`, como hoy
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::test_la_ficha_que_abre_el_administrador_sigue_siendo_view_user`

#### Scenario: El administrador lee esa fila en la bitácora
- **WHEN** el administrador lista la bitácora y aparece la fila `view_student_identity` que escribió el revisor al abrir la ficha
- **THEN** la fila llega sin destino, con `target_hidden`
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py::test_la_ficha_que_abre_el_revisor_no_revela_su_destino`

#### Scenario: Guarda invertida
- **WHEN** la ficha vuelve a registrar `view_user` para el revisor, o registra `view_student_identity` para el administrador
- **THEN** falla la prueba del rol correspondiente
- **Verificado por**: mutaciones M6 y M7 del diseño
