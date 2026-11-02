## REMOVED Requirements

### Requirement: Toda lectura analítica de los datos del estudio aplica el filtro de elegibilidad
**Reason**: Vigilaba las consultas de `survey_responses` y `empathy_ratings`, que el cambio `retiro-del-estudio` retira (decisión 63 del PO: los cuestionarios del estudio se hacen y se analizan fuera de la aplicación). Sin las tablas, el recorrido del AST no encuentra ninguna lectura y el detector (`backend/tests/test_datos_de_investigacion.py`, 29 formas sintéticas) no protege nada; sus pruebas se retiran con el archivo.
**Migration**: Las demás superficies de investigación (Uso, Rendimiento, Bienestar y el Resumen) siguen filtrando con `research_user_id_filter`, como antes; ninguna estaba cubierta por este detector. Extenderlo a `sessions`, `messages` y `session_ratings` es A-2b de `capas-y-transacciones` (pendiente). El código del detector queda en el historial de git.

## ADDED Requirements

### Requirement: El servidor no guarda ni lee instrumentos del estudio
`backend/app/` SHALL NOT definir, importar ni consultar las tablas `survey_responses` y `empathy_ratings`, ni servir ninguna ruta que cargue o muestre los instrumentos del estudio (SUS, bienestar antes y después, rúbrica de empatía): esos cuestionarios se hacen y se analizan fuera de la aplicación (decisión 63 del PO). En concreto, y comprobable leyendo el código sin ejecutarlo:
- ningún módulo de `backend/app/` SHALL nombrar `SurveyResponse`, `EmpathyRating`, `survey_responses`, `empathy_ratings`, `StudyImport…`, `study_import`, `metrics_study`, `sus_avg`, `_compute_paired_block` ni importar `scipy`;
- la API SHALL NOT tener `POST /admin/study-imports` ni `GET /admin/metrics/study`;
- `GET /admin/metrics/export.csv` con `tab=study` SHALL responder 422 y no escribir ninguna fila `export_data`;
- `GET /admin/dashboard` SHALL NOT llevar `sus_avg`, y ninguna de sus consultas SHALL nombrar `survey_responses`;
- `study_import` SHALL NOT estar en `ALLOWED_ACTIONS`.

Se quedan, y no son instrumentos del estudio: los grupos de cuentas (`users.cohort`), la valoración al terminar una sesión (`session_ratings`) y el bloqueo del estudio (`study_lock_enabled`).

#### Scenario: El código del servidor no nombra lo retirado
- **WHEN** se recorren los nombres, las importaciones y las cadenas (no los comentarios ni los docstrings) de todos los módulos de `backend/app/`
- **THEN** ninguno nombra lo de la lista anterior
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestLoQueYaNoExiste`

#### Scenario: La importación y la pestaña ya no existen
- **WHEN** se pide el OpenAPI de la aplicación y se consulta `GET /admin/metrics/study`
- **THEN** ninguna ruta empieza por `/admin/study-imports` ni es `/admin/metrics/study`, y la consulta da 404
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestLaImportacion` y `::TestLaPestanaEstudio`

#### Scenario: El CSV de Estudio ya no existe
- **WHEN** el administrador pide el CSV con `tab=study`
- **THEN** recibe 422 y no se escribe ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElCsvDeEstudio`

#### Scenario: El Resumen no lleva el SUS
- **WHEN** se pide el Resumen con una sesión de base de datos que guarda cada sentencia
- **THEN** la respuesta no tiene la clave `sus_avg` y ninguna sentencia nombra `survey_responses`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElResumen`

#### Scenario: La bitácora no ofrece la acción de la importación
- **WHEN** se lee `ALLOWED_ACTIONS`
- **THEN** no contiene `study_import`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::test_study_import_ya_no_es_una_accion_de_la_bitacora` y `backend/tests/test_vocabulario_de_la_bitacora.py`

#### Scenario: Guarda invertida
- **WHEN** alguien vuelve a registrar una ruta de importación, vuelve `tab=study` o `sus_avg`, devuelve `study_import` al vocabulario, importa `scipy` o un modelo retirado, o restaura la pestaña
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones RE-M1 a RE-M9 de `design.md`
