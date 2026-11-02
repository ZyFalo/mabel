# estadistica-de-la-tesis Specification

## Purpose
Qué calcula el sistema para la comparación pre/post del estudio: la prueba según la normalidad de las diferencias, el intervalo de confianza con t de Student, los días contados en hora de Bogotá, y ninguna estadística muerta con aproximación normal. Nació en el cambio `limpieza-previa` (T-3).
## Requirements
### Requirement: Los días del estudio se cuentan en hora de Bogotá
`_bogota_today` SHALL devolver la fecha de calendario de America/Bogota, no la del reloj del servidor (UTC en Railway), y `_date_range` sin fechas SHALL terminar ese día.

#### Scenario: Una petición a las 22:00 de Bogotá
- **GIVEN** el reloj en 2026-10-02 03:00 UTC, que en Bogotá es 2026-10-01 22:00
- **WHEN** se pide el día de hoy
- **THEN** es 2026-10-01
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_hoy_es_el_dia_de_bogota_a_las_tres_utc`

#### Scenario: Guarda invertida
- **WHEN** `_bogota_today` usa la fecha UTC
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M7 del diseño

