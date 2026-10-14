## ADDED Requirements

### Requirement: Un consentimiento de una versión anterior obliga a aceptar la nueva
Cuando el último consentimiento de un estudiante no está revocado y es de una versión distinta de la activa, `get_consent_status` SHALL devolver `new_version_required` con la versión activa en `new_version`, y NO SHALL darlo por vigente. Un consentimiento revocado SHALL seguir devolviendo `revoked`, sea de la versión que sea.

#### Scenario: Otra versión no está vigente
- **GIVEN** un estudiante cuyo consentimiento es de una versión distinta de la activa
- **WHEN** se calcula su estado
- **THEN** es `new_version_required` y `new_version` es la versión activa
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::TestElEstado::test_el_de_una_version_anterior_pide_la_nueva`

#### Scenario: Revocado gana a versión anterior
- **GIVEN** un consentimiento revocado y de una versión anterior
- **WHEN** se calcula su estado
- **THEN** es `revoked`
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::TestElEstado::test_revocado_y_de_una_version_anterior_sigue_siendo_revocado`

#### Scenario: Guarda invertida
- **WHEN** se quita la comparación de versiones
- **THEN** cae `test_el_de_una_version_anterior_pide_la_nueva`
- **Verificado por**: mutación A1-M8 (`tasks.md`, grupo 7)
