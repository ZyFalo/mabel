## ADDED Requirements

### Requirement: El correo se enmascara con la misma regla en el frontend y en el backend
El frontend SHALL enmascarar un correo con `frontend/src/utils/enmascaradoDeCorreo.ts`, que aplica la regla de `backend/app/core/enmascarado.py`:
- la primera letra de la parte local, `***@` y el dominio, sin cambiar las mayúsculas;
- `***@dominio` cuando la parte local tiene menos de dos caracteres;
- `***@***` cuando no hay correo o no tiene arroba.

Una sola tabla de casos, `frontend/src/utils/__pruebas__/enmascarado-de-correo.casos.json`, SHALL recorrerse en vitest y en pytest. La barra lateral del panel SHALL enmascarar con esa función el correo de quien la usa.

#### Scenario: Correo normal
- **WHEN** se enmascara `juan.perez@academia.umb.edu.co`
- **THEN** los dos lados dan `j***@academia.umb.edu.co`
- **Verificado por**: `frontend/src/utils/__pruebas__/enmascarado-de-correo.test.ts`, caso «cumple la tabla de casos compartida con el backend» (por crear), y `backend/tests/test_email_masking.py::TestLaMismaTablaQueElPanel::test_cumple_la_tabla_compartida` (por crear)

#### Scenario: Parte local de una letra
- **WHEN** se enmascara `a@academia.umb.edu.co`
- **THEN** los dos lados dan `***@academia.umb.edu.co`, porque `a***@` reconstruiría el correo
- **Verificado por**: las dos pruebas del escenario anterior

#### Scenario: Sin arroba y con mayúsculas
- **WHEN** se enmascara un texto sin arroba, o `JOSE.MARTINEZ@ACADEMIA.UMB.EDU.CO`
- **THEN** los dos lados dan `***@***`, o `J***@ACADEMIA.UMB.EDU.CO`
- **Verificado por**: las dos pruebas del primer escenario

#### Scenario: La barra lateral
- **GIVEN** una cuenta de personal conectada con el correo `a@academia.umb.edu.co`
- **WHEN** se pinta el pie de la barra lateral
- **THEN** dice `***@academia.umb.edu.co`, y el correo completo no aparece en ningún nodo
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el pie enmascara el correo con la regla común» (por crear)

#### Scenario: Guarda invertida
- **WHEN** se quita la guarda de una letra en el frontend o en el backend, o la barra lateral vuelve a su propia función
- **THEN** falla el caso de una letra en la suite de ese lado, o la prueba de la barra lateral
- **Verificado por**: mutaciones M7, M7b y M8 del diseño
