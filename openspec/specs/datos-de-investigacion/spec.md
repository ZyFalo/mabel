# datos-de-investigacion Specification

## Purpose
Que ninguna lectura de los datos del estudio se salte el consentimiento para investigación: toda lectura analítica aplica el filtro de elegibilidad sin condición, como término conjuntivo y sobre la columna de la persona. Nació en el cambio `limpieza-previa`.
## Requirements
### Requirement: Toda lectura analítica de los datos del estudio aplica el filtro de elegibilidad
Cada consulta de `survey_responses` o de `empathy_ratings` en `backend/app/` SHALL llevar el filtro de elegibilidad de investigación (`research_user_id_filter` o la lista de ids elegibles), de modo que ningún dato de quien no consintió llegue a métricas ni exportaciones. Eso incluye `backend/app/services/admin/metrics_service.py` y `backend/app/repositories/`, y también cualquier módulo nuevo. El filtro SHALL cumplir tres condiciones, que se comprueban sin ejecutar nada:
- **sin condición**: en la sentencia que crea la consulta, o en `x = x.where(<filtro>)` o `x = ayudante(x)` del mismo bloque, fuera de cualquier `if`, `try` o bucle y antes de cualquier otro uso de `x`. Un ayudante anidado cuenta solo si filtra sin condición y devuelve la consulta;
- **como término conjuntivo**: un argumento del `where`, o parte de un `and_(...)` o de un `&`, nunca bajo `or_`, `|`, `not_` ni `~`;
- **sobre la columna de la persona**: `SurveyResponse.user_id` en `survey_responses`, y `SessionModel.user_id` con la cadena de uniones `empathy_ratings → messages → sessions` en `empathy_ratings`.

La importación de instrumentos (`study_import_service.py`) queda fuera, porque solo compara filas para no duplicarlas y no devuelve datos a nadie.

#### Scenario: Recorrido de las consultas
- **WHEN** se recorren las consultas de `survey_responses` y `empathy_ratings` en `backend/app/`
- **THEN** cada una cumple las tres condiciones del requisito
- **Verificado por**: `backend/tests/test_datos_de_investigacion.py::test_toda_lectura_analitica_aplica_el_filtro`

#### Scenario: Una función con varias consultas
- **GIVEN** `AdminMetricsService.export_csv`, que filtra cada pestaña por separado
- **WHEN** la consulta de su pestaña Estudio pierde `.where(eligible_survey_filter)`
- **THEN** la prueba falla nombrando `AdminMetricsService.export_csv`, aunque las otras pestañas de la misma función sigan filtradas
- **Verificado por**: mutación M9c

#### Scenario: El detector distingue las formas que filtran de las que no
- **GIVEN** 21 funciones sintéticas que no filtran y 8 que sí, entre ellas las formas que la validación del 2026-09-26 encontró sin detectar:
  - el filtro solo en una rama;
  - la variable del filtro reasignada;
  - el filtro después del `execute`;
  - el filtro bajo `or_`, `|`, `not_` o `~`;
  - el filtro de otra tabla;
  - la empatía sin la cadena de uniones;
  - un ayudante que filtra en una rama.
- **WHEN** se pasan por el detector
- **THEN** rechaza las 21 y acepta las 8
- **Verificado por**: `backend/tests/test_datos_de_investigacion.py::test_el_detector_rechaza_las_formas_que_no_filtran` y `::test_el_detector_acepta_las_formas_que_filtran`; cada regla del detector, invertida (mutaciones DT1-DT8), deja pasar su forma

#### Scenario: La regla de elegibilidad sigue igual
- **WHEN** corren las pruebas de la regla de elegibilidad
- **THEN** pasan sin cambios
- **Verificado por**: `backend/tests/test_research_eligibility.py` (existente)

#### Scenario: Guarda invertida
- **WHEN** alguien hace cualquiera de estas cosas:
  - restaura `SurveyResponseRepository` o uno de los métodos retirados de `EmpathyRatingRepository`;
  - quita el filtro de una lectura viva;
  - lo deja solo en un camino (el `else` o la rama con grupo de `if cohort is not None:`) o después del `execute`;
  - lo cambia por el de otra tabla, lo mete en un `|`, lo niega o quita las uniones de la empatía.
- **THEN** la prueba de recorrido falla nombrando la consulta
- **Verificado por**: mutaciones M9a, M9b, M9d y M9e; M-B1 a M-B4 (el filtro solo en el `else` en `_sus_scores`, la pestaña Estudio, `_attach_chain` y `_wellbeing_pair_data`); V-P1-sangria y V-P1-orden; V-P2-variable, V-P2-columna, V-P2-or, V-P2-not y V-P2-sin-uniones

