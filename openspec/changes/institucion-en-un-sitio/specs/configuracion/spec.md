## ADDED Requirements

### Requirement: El dominio de correo por defecto sale del archivo de la institución
`Settings.INSTITUTIONAL_EMAIL_DOMAINS` SHALL tener por valor por defecto los dominios de `INSTITUCION.dominios_de_correo` (`backend/app/core/institucion.py`), unidos por comas, y NO SHALL escribirlos. La variable de entorno del mismo nombre SHALL seguir mandando sobre el valor por defecto.

#### Scenario: El valor por defecto
- **GIVEN** un entorno sin `INSTITUTIONAL_EMAIL_DOMAINS`
- **WHEN** se lee `Settings().INSTITUTIONAL_EMAIL_DOMAINS` y `institutional_email_domains_list`
- **THEN** son los dominios de la institución
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_el_valor_por_defecto_sale_de_la_institucion`

#### Scenario: La variable manda
- **GIVEN** `INSTITUTIONAL_EMAIL_DOMAINS=otra.edu.co`
- **WHEN** se lee `institutional_email_domains_list`
- **THEN** es `["otra.edu.co"]`
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_la_variable_de_entorno_manda`

#### Scenario: Guarda invertida
- **WHEN** `Settings` vuelve a escribir el dominio (C2-M14)
- **THEN** caen el guardián del servidor (el dominio queda escrito en una cadena de `backend/app`) y la prueba de «otra institución» (con otra institución, el valor por defecto seguiría siendo el de la UMB)
- **Verificado por**: mutación C2-M14 de `design.md`
