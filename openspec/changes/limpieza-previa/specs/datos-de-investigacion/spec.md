## ADDED Requirements

### Requirement: Toda lectura analítica de los datos del estudio aplica el filtro de elegibilidad
Cada consulta de `survey_responses` o de `empathy_ratings` en `backend/app/` SHALL acabar filtrada por la elegibilidad de investigación (`research_user_id_filter` o la lista de ids elegibles), de modo que ningún dato de quien no consintió llegue a métricas ni exportaciones. Eso incluye `backend/app/services/admin/metrics_service.py` y `backend/app/repositories/`, y también cualquier módulo nuevo. La importación de instrumentos (`study_import_service.py`) queda fuera, porque solo compara filas para no duplicarlas y no devuelve datos a nadie.

#### Scenario: Recorrido de las consultas
- **WHEN** se recorren las consultas de `survey_responses` y `empathy_ratings` en `backend/app/`
- **THEN** cada una acaba en un `.where(...)` con el filtro de elegibilidad, de una de tres maneras:
  - en la misma sentencia;
  - continuando una consulta ya filtrada;
  - en una sentencia posterior que usa su variable junto con el filtro, directamente o a través de una función anidada que lo aplica.
- **Verificado por**: `backend/tests/test_datos_de_investigacion.py::test_toda_lectura_analitica_aplica_el_filtro`

#### Scenario: Una función con varias consultas
- **GIVEN** `AdminMetricsService.export_csv`, que filtra cada pestaña por separado
- **WHEN** la consulta de su pestaña Estudio pierde `.where(eligible_survey_filter)`
- **THEN** la prueba falla nombrando `AdminMetricsService.export_csv`, aunque las otras pestañas de la misma función sigan filtradas
- **Verificado por**: mutación M9c, añadida en la implementación

#### Scenario: La regla de elegibilidad sigue igual
- **WHEN** corren las pruebas de la regla de elegibilidad
- **THEN** pasan sin cambios
- **Verificado por**: `backend/tests/test_research_eligibility.py` (existente)

#### Scenario: Guarda invertida
- **WHEN** alguien restaura `SurveyResponseRepository` o uno de los métodos retirados de `EmpathyRatingRepository`, o quita el filtro de una lectura viva
- **THEN** la prueba de recorrido falla nombrando la consulta sin filtro
- **Verificado por**: mutaciones M9a y M9b del diseño (restaurar `list_by_filters`; restaurar el repositorio entero), y M9d y M9e (quitar el filtro de `stats()` y de `_sus_scores`)
