## ADDED Requirements

### Requirement: Toda lectura analítica de los datos del estudio aplica el filtro de elegibilidad
Cada consulta de `survey_responses` o de `empathy_ratings` en `backend/app/services/admin/metrics_service.py` y en `backend/app/repositories/` SHALL aplicar el filtro de elegibilidad de investigación (`research_user_id_filter` o la lista de ids elegibles), de modo que ningún dato de quien no consintió llegue a métricas ni exportaciones. La importación de instrumentos (`study_import_service.py`) queda fuera, porque solo compara filas para no duplicarlas y no devuelve datos a nadie.

#### Scenario: Recorrido de las consultas
- **WHEN** se recorren las consultas de `survey_responses` y `empathy_ratings` en esos módulos
- **THEN** cada una está en una función que aplica el filtro de elegibilidad
- **Verificado por**: `backend/tests/test_datos_de_investigacion.py::test_toda_lectura_analitica_aplica_el_filtro`

#### Scenario: La regla de elegibilidad sigue igual
- **WHEN** corren las pruebas de la regla de elegibilidad
- **THEN** pasan sin cambios
- **Verificado por**: `backend/tests/test_research_eligibility.py` (existente)

#### Scenario: Guarda invertida
- **WHEN** alguien restaura `SurveyResponseRepository` o uno de los métodos retirados de `EmpathyRatingRepository`
- **THEN** la prueba de recorrido falla nombrando la consulta sin filtro
- **Verificado por**: mutación M9 del diseño
