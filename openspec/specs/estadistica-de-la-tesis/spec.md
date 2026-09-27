# estadistica-de-la-tesis Specification

## Purpose
Qué calcula el sistema para la comparación pre/post del estudio: la prueba según la normalidad de las diferencias, el intervalo de confianza con t de Student, los días contados en hora de Bogotá, y ninguna estadística muerta con aproximación normal. Nació en el cambio `limpieza-previa` (T-3).
## Requirements
### Requirement: La comparación pre/post elige la prueba según la normalidad de las diferencias
`_compute_paired_block` SHALL calcular sobre las diferencias post − pre:
- la d de Cohen para muestras pareadas, como media de las diferencias dividida por su desviación estándar muestral (`ddof=1`);
- Wilcoxon de rangos con signo cuando Shapiro-Wilk da p < 0,05, y t de Student pareada en otro caso;
- ninguna prueba cuando hay menos de 10 pares (`n_paired < 10`) o todas las diferencias son iguales (`zero_variance`).

#### Scenario: Conjunto clásico de Student (1908)
- **GIVEN** los 10 pares del conjunto `sleep` de Student (1908), con el grupo 1 como pre y el grupo 2 como post
- **WHEN** se calcula la comparación
- **THEN** `test_used` es `wilcoxon`, `shapiro_p` ≈ 0,0333, `diff` = 1,58, `cohens_d` ≈ 1,2846 y `p_value` ≈ 0,0039
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_conjunto_sleep_elige_wilcoxon_y_calcula_d_z`

#### Scenario: Diferencias normales
- **GIVEN** 12 pares cuyas diferencias pasan Shapiro-Wilk (p ≥ 0,05)
- **WHEN** se calcula la comparación
- **THEN** `test_used` es `paired_t` y `p_value` coincide, con tolerancia de 1e-9, con 2·(1 − F_t(|t|; n − 1)) calculado aparte a partir de t = media/(DE/√n)
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_diferencias_normales_usan_t_pareada`

#### Scenario: Muestra pequeña o sin varianza
- **WHEN** hay 9 pares, o 12 pares con todas las diferencias iguales
- **THEN** `test_skipped_reason` es `n_paired < 10` o `zero_variance`, y `p_value` y `cohens_d` quedan nulos
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_sin_prueba_con_menos_de_diez_pares_o_sin_varianza`

#### Scenario: El umbral de Shapiro-Wilk es 0,05
- **GIVEN** unas diferencias cuyo Shapiro-Wilk devuelve exactamente p = 0,05, y otras con p = 0,0499
- **WHEN** se calcula la comparación
- **THEN** con p = 0,05 usa `paired_t`, y con p = 0,0499, `wilcoxon`
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_el_umbral_de_shapiro_es_0_05`, que sustituye Shapiro por uno que devuelve ese p (añadido tras la validación del 2026-09-26, P4)

#### Scenario: Guarda invertida
- **WHEN** alguien cambia una de estas cosas:
  - la desviación usa `ddof=0`;
  - las diferencias se calculan pre − post;
  - el umbral de Shapiro se invierte, se mueve (0,1 o 0,5) o incluye el 0,05;
  - el mínimo de pares baja a 2.
- **THEN** falla al menos una de las pruebas anteriores por cada mutación
- **Verificado por**: mutaciones M3, M4, M5 y M8 del diseño, y V-P4-0.1, V-P4-0.5 y M5b (`<= 0.05`)

### Requirement: El intervalo de confianza del 95 % de la media usa t de Student
`_ci95` SHALL devolver media ± t(0,975; n − 1)·s/√n, con `s` la desviación estándar muestral (`ddof=1`), y `(None, None)` con menos de 2 valores.

#### Scenario: Valores de ánimo
- **GIVEN** una lista fija de valores de ánimo
- **WHEN** se calcula el intervalo
- **THEN** coincide con el calculado aparte con la t de Student
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_el_ic95_usa_t_de_student`

#### Scenario: Guarda invertida
- **WHEN** el intervalo usa z = 1,96
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M6 del diseño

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

### Requirement: No quedan estadísticas muertas con aproximación normal
`metrics_service.py` NO SHALL conservar `_paired_stats` ni `_normal_two_tail_p`: calculan el valor p con una aproximación normal que no vale para muestras pequeñas, y nadie las llama.

#### Scenario: Funciones retiradas
- **WHEN** se inspecciona el módulo
- **THEN** ninguna de las dos existe
- **Verificado por**: `backend/tests/test_estadistica_de_la_tesis.py::test_no_quedan_estadisticas_muertas`; su guarda invertida son las mutaciones M11a y M11b, que vuelven a poner cada una de las dos funciones

