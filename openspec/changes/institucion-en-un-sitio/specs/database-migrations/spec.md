## ADDED Requirements

### Requirement: La migración 018 corrige la semilla de las líneas de crisis solo donde nadie la tocó
La migración `018_lineas_de_la_semilla` (`down_revision = "017_preferencias_retiradas"`) SHALL cambiar el valor de `system_config.sos_hotline_numbers` por las tres líneas nacionales con sus rótulos («Línea 106 — Apoyo psicológico», «Línea 123 — Emergencias», «Línea 155 — Mujeres víctimas de violencia») y su descripción por una con tildes, **únicamente si el valor es exactamente la semilla que sembró `a1b2c3d4e5f6`**. Si el valor es otro (el administrador lo cambió, o está vacío, como en producción), NO SHALL tocar la fila. Su bajada SHALL restaurar la semilla original con la misma condición sobre el valor corregido. NO SHALL reescribir la migración original, ni crear la fila si falta, ni tocar otra clave de `system_config`.

#### Scenario: Una instalación nueva recibe las líneas correctas
- **GIVEN** una base recién migrada hasta la `a1b2c3d4e5f6` (con la semilla vieja)
- **WHEN** se aplica la 018
- **THEN** `sos_hotline_numbers` son las tres líneas nacionales con sus rótulos y tildes, y los números son los de 106, 123 y 155
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_una_instalacion_nueva_recibe_las_lineas_correctas`

#### Scenario: Lo que alguien cambió no se toca
- **GIVEN** `sos_hotline_numbers` con otra lista, o vacía
- **WHEN** se aplica la 018
- **THEN** el valor, la descripción y `updated_at` no cambian
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_no_toca_lo_que_alguien_cambio` y `::test_no_toca_una_lista_vacia`

#### Scenario: La bajada restaura la semilla solo si sigue siendo la corregida
- **WHEN** se baja la 018
- **THEN** una semilla corregida vuelve a la original; una lista distinta se queda como está
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_la_bajada_restaura_solo_la_semilla_corregida`

#### Scenario: La semilla corregida es usable
- **WHEN** se leen los valores de la migración
- **THEN** cada número lo acepta `validate_sos_hotline_numbers`, cada rótulo lleva tildes donde corresponde, ninguno nombra a una entidad que no es la suya ni lleva marcador de «por definir», y nombran las tres líneas del prompt fijo
- **Verificado por**: `backend/tests/test_semilla_de_las_lineas.py::TestLaSemilla`

#### Scenario: Guarda invertida
- **WHEN** la semilla vuelve a llevar «Linea 106 ICBF» (C2-M24) o la 018 pisa el valor aunque se hubiera cambiado (C2-M25)
- **THEN** caen las pruebas anteriores
- **Verificado por**: mutaciones C2-M24 y C2-M25 de `design.md`
