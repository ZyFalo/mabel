# enmascarado-de-correo Specification

## Purpose
TBD - created by archiving change repaso-del-panel. Update Purpose after archive.
## Requirements
### Requirement: El correo se enmascara con la misma regla en el frontend y en el backend
El frontend SHALL enmascarar un correo con `frontend/src/utils/enmascaradoDeCorreo.ts`, que aplica la regla de `backend/app/core/enmascarado.py`:
- la primera letra de la parte local, `***@` y el dominio, sin cambiar las mayúsculas;
- `***@dominio` cuando la parte local tiene menos de dos caracteres, contados como los cuenta Python (un emoji es uno);
- `***@***` cuando no hay correo o no tiene arroba.

Una sola tabla de casos, `frontend/src/utils/__pruebas__/enmascarado-de-correo.casos.json`, SHALL recorrerse en vitest y en pytest. La barra lateral del panel SHALL enmascarar con esa función el correo de quien la usa.

#### Scenario: La tabla común
- **WHEN** se recorre la tabla en los dos lados
- **THEN** cada correo da la máscara que dice la tabla
- **Verificado por**: `frontend/src/utils/__pruebas__/enmascarado-de-correo.test.ts` y `backend/tests/test_email_masking.py::TestLaMismaTablaQueElPanel::test_cumple_la_tabla_compartida`

#### Scenario: Parte local de una letra
- **WHEN** se enmascara `a@academia.umb.edu.co`
- **THEN** los dos lados dan `***@academia.umb.edu.co`, porque `a***@` reconstruiría el correo
- **Verificado por**: las dos pruebas del escenario anterior

#### Scenario: La barra lateral
- **GIVEN** una cuenta de personal con el correo `a@academia.umb.edu.co`
- **WHEN** se pinta el pie de la barra lateral
- **THEN** dice `***@academia.umb.edu.co`, y el correo completo no aparece en ningún nodo
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el pie enmascara el correo con la regla común»

#### Scenario: Guarda invertida
- **WHEN** se quita la guarda de una letra en el frontend o en el backend, o la barra lateral vuelve a su propia función
- **THEN** falla el caso de una letra en la suite de ese lado, o la prueba de la barra lateral
- **Verificado por**: mutaciones D1P-M7, D1P-M40 y D1P-M8 del diseño

