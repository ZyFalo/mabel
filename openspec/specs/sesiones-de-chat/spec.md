# sesiones-de-chat Specification

## Purpose
Que las escrituras de una conversación no se pisen entre sí: el saludo tiene un contrato de respuesta declarado, el título automático respeta un nombre puesto a mano y las escrituras de `sessions.meta` se fusionan sobre el valor vigente. Nació en el cambio `flujo-del-estudiante`.
## Requirements
### Requirement: El saludo tiene un contrato de respuesta declarado
`POST /sessions/{id}/greeting` SHALL declarar su `response_model`: `{"greeting": null}` o `{"greeting": {id, role, content, created_at}}`, con `id` anulable (nulo cuando no se guardó), `role` igual a `assistant` y `created_at` como fecha serializada en ISO 8601. El formato de `created_at` SHALL ser el mismo con y sin historial.

#### Scenario: Saludo guardado
- **GIVEN** un estudiante con `save_history=true`
- **WHEN** pide el saludo de una conversación sin mensajes
- **THEN** la respuesta trae `id` no nulo y `created_at` en ISO 8601
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_saludo_guardado_con_fecha_iso`

#### Scenario: Saludo sin guardar
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** pide el saludo
- **THEN** la respuesta trae `id` nulo y `created_at` en el mismo formato ISO 8601
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_saludo_sin_guardar_con_el_mismo_formato`

#### Scenario: No hay saludo que dar
- **WHEN** la conversación ya tiene mensajes guardados o está terminada
- **THEN** la respuesta es `{"greeting": null}`
- **Verificado por**: `backend/tests/test_contrato_del_saludo.py::test_sin_saludo_responde_null`

#### Scenario: Guarda invertida
- **WHEN** se quita el `response_model` o el servicio vuelve a serializar `created_at` con `str()`
- **THEN** falla la prueba del formato
- **Verificado por**: mutación M3 del diseño

### Requirement: El título automático no pisa un nombre puesto durante la primera respuesta
El título automático SHALL escribirse con una sola sentencia condicionada a que la sesión no tenga nombre **en la base** (`UPDATE … WHERE id = :id AND topic_hint IS NULL`), y no según el objeto cargado al empezar el turno. El renombrado manual SHALL seguir escribiendo sin condición.

#### Scenario: El estudiante renombra mientras llega la primera respuesta
- **GIVEN** una conversación sin nombre al empezar el primer turno
- **WHEN** el estudiante la renombra antes de que termine ese turno y después se genera el título automático
- **THEN** la conversación conserva el nombre que puso el estudiante
- **Verificado por**: `backend/tests/test_escrituras_de_la_sesion.py::test_el_titulo_automatico_no_pisa_uno_manual` y `backend/tests/postgres/test_sesion_atomica_en_postgres.py::test_titulo_condicionado_en_postgres`

#### Scenario: Guarda invertida
- **WHEN** el título automático vuelve a escribirse sin condición
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M6 del diseño

### Requirement: Las escrituras de sessions.meta se fusionan sobre el valor vigente
Toda escritura de `sessions.meta` (rastro de turnos sin respuesta, `checkin_original`, `checkin_ediciones`, `checkin_tardio`) SHALL releer la fila bajo bloqueo (`SELECT … FOR UPDATE`) en la misma transacción, aplicar solo sus claves sobre el valor vigente y escribir el resultado. Ninguna escritura de `meta` SHALL partir de una copia cargada antes en el turno.

#### Scenario: Un turno falla mientras el estudiante ajusta el check-in
- **GIVEN** un turno en curso sobre una conversación
- **WHEN** el estudiante ajusta el check-in durante el turno y después el turno falla
- **THEN** `meta` conserva el ajuste (`checkin_ediciones`) y además el turno fallido (`turnos_sin_respuesta`)
- **Verificado por**: `backend/tests/test_escrituras_de_la_sesion.py::test_un_turno_fallido_no_borra_el_ajuste_del_checkin`

#### Scenario: Un ajuste del check-in después de un turno fallido
- **GIVEN** una conversación con un turno fallido anotado después de cargarse la sesión del ajuste
- **WHEN** se guarda el ajuste
- **THEN** el turno fallido sigue anotado
- **Verificado por**: `backend/tests/test_escrituras_de_la_sesion.py::test_un_ajuste_del_checkin_no_borra_un_turno_fallido`

#### Scenario: Carrera real en PostgreSQL
- **GIVEN** dos conexiones a una base PostgreSQL local
- **WHEN** las dos escriben claves distintas de `meta` sobre la misma sesión a la vez
- **THEN** el valor final contiene las dos
- **Verificado por**: `backend/tests/postgres/test_sesion_atomica_en_postgres.py::test_dos_escrituras_concurrentes_conservan_las_dos` (se salta si no hay `PRUEBAS_POSTGRES_URL`)

#### Scenario: Guarda invertida
- **WHEN** `_anotar_turno_fallido` o el ajuste del check-in vuelven a escribir el `meta` de una copia cargada antes
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M4 y M5 del diseño

