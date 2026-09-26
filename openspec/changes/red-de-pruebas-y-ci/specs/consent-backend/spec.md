## ADDED Requirements

### Requirement: La puerta de consentimiento y la revocación tienen garantías verificadas
`require_consent` SHALL responder 403 con el estado del consentimiento a todo estudiante cuyo estado no sea `ok`. `get_consent_status` NO SHALL dar por vigente un consentimiento revocado. Revocar SHALL escribir `revoked_at`. Con el alcance `solo_uso`, `_scope_allows_retention` SHALL devolver `False`.

#### Scenario: Estudiante sin consentimiento vigente
- **GIVEN** un estudiante cuyo estado de consentimiento es cualquiera distinto de `ok`
- **WHEN** llama a una ruta protegida por `require_consent`
- **THEN** recibe 403 con `consent_status` igual a su estado
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::test_require_consent_rechaza_cada_estado_distinto_de_ok`

#### Scenario: Consentimiento revocado
- **GIVEN** un estudiante que revocó su consentimiento
- **WHEN** se consulta su estado
- **THEN** el estado no es `ok`
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::test_un_consentimiento_revocado_no_esta_vigente`

#### Scenario: Revocar deja rastro
- **WHEN** un estudiante revoca su consentimiento
- **THEN** la fila queda con `revoked_at` escrito
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::test_revocar_escribe_revoked_at`

#### Scenario: Solo uso no retiene
- **WHEN** se evalúa la retención con el alcance `solo_uso`
- **THEN** `_scope_allows_retention` devuelve `False`
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::test_solo_uso_no_retiene_el_historial` y, en su cableado, `::test_apagar_el_historial_borra_u_oculta_segun_el_alcance`: con `solo_uso` se ejecuta un DELETE sobre `sessions` y ningún UPDATE; con los alcances que permiten retener, un UPDATE de `hidden_at` y ningún DELETE (mutaciones M14 y M15)

#### Scenario: Contrapruebas
- **WHEN** el estado es `ok`, o el consentimiento no está revocado
- **THEN** la puerta deja pasar y el estado es `ok`, de modo que una puerta que rechazara a todos no pasaría en verde
- **Verificado por**: `backend/tests/test_puerta_de_consentimiento.py::test_con_consentimiento_vigente_pasa` y `::test_sin_revocar_esta_vigente`

#### Scenario: Guarda invertida
- **WHEN** `require_consent` consulta la base y no rechaza nunca, `get_consent_status` trata el revocado como vigente, `revoke` no escribe `revoked_at`, o `_scope_allows_retention` acepta `solo_uso`
- **THEN** falla al menos una prueba de este requisito por cada mutación
- **Verificado por**: mutaciones M4 a M7 del diseño
