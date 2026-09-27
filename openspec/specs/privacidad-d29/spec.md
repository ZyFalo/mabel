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

