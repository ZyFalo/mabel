## ADDED Requirements

### Requirement: Solo el dueño de una conversación la valora y ve su valoración
`GET` y `PUT /api/v1/sessions/{id}/rating` SHALL exigir consentimiento vigente (`require_consent`). Si la conversación no existe, SHALL responder 404 con «Sesión no encontrada». Si es de otra persona, SHALL responder 403 con «Acceso denegado». En los dos casos NO SHALL leer ni escribir ninguna valoración ni ninguna fila de bitácora. La comprobación de propiedad SHALL vivir en el servicio de las valoraciones, `SessionRatingService` (o el `SessionService` de `archivos-grandes`, si llegó antes), y el router solo traduce sus centinelas (`SESSION_NOT_FOUND` y `ACCESS_DENIED`), comparados por igualdad, a esas respuestas. Los textos son los de hoy, que ya llevan sus tildes (C-2).

#### Scenario: Conversación ajena
- **GIVEN** una conversación de otro estudiante
- **WHEN** un estudiante pide su valoración o la valora
- **THEN** recibe 403 con «Acceso denegado», y no se escribe ninguna valoración ni ninguna fila de bitácora
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_una_conversacion_ajena_da_403` (parametrizada: `GET` y `PUT`)

#### Scenario: Conversación inexistente
- **WHEN** un estudiante pide o escribe la valoración de un id que no existe
- **THEN** recibe 404 con «Sesión no encontrada», y no se escribe nada
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_una_conversacion_inexistente_da_404` (parametrizada: `GET` y `PUT`)

#### Scenario: Sin consentimiento vigente
- **GIVEN** un estudiante con el consentimiento revocado
- **WHEN** valora una conversación suya
- **THEN** recibe 403 con su `consent_status`, como en toda ruta protegida por `require_consent`
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_sin_consentimiento_vigente_da_403`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación de propiedad del servicio de las valoraciones
- **THEN** `test_una_conversacion_ajena_da_403` falla en sus dos casos
- **Verificado por**: mutación M10 del diseño

### Requirement: Cada valoración se guarda con su rastro en una sola transacción
El `PUT` SHALL crear la valoración (1 a 5) si el estudiante no tenía una para esa conversación, y cambiar su valor y su `updated_at` si ya la tenía, sin duplicar filas, con una sola sentencia `INSERT … ON CONFLICT DO UPDATE` para que dos primeras valoraciones simultáneas terminen las dos bien (añadido en la revisión de código del 2026-11-03, hallazgo 2). Solo cuando el valor cambia, SHALL escribir en la bitácora `session_rated` con `{rating, previous_rating}`. La valoración y su fila de bitácora SHALL confirmarse con un único `commit()` de ese servicio, a través de `SessionRatingRepository`, que solo hace `flush`. El `GET` SHALL devolver `null` si el estudiante no la valoró nunca. Una conversación propia oculta se valora igual que una visible, como antes de este cambio.

#### Scenario: Sin valorar
- **WHEN** el estudiante pide la valoración de una conversación suya que nunca valoró
- **THEN** recibe `null`
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_sin_valorar_devuelve_null`

#### Scenario: Primera valoración
- **WHEN** el estudiante valora con 4 una conversación suya sin valorar
- **THEN** queda una fila con 4, la bitácora recibe `session_rated` con `{"rating": 4, "previous_rating": null}`, y las dos se confirman con un único `commit()` posterior a la bitácora
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_valorar_crea_y_anota_en_la_bitacora` y `::test_valorar_confirma_una_vez_con_su_bitacora`

#### Scenario: Cambiar el valor
- **GIVEN** una conversación valorada con 4
- **WHEN** el estudiante la valora con 2
- **THEN** la misma fila pasa a 2 con `updated_at` nuevo, y la bitácora recibe `{"rating": 2, "previous_rating": 4}`
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_cambiar_el_valor_anota_el_anterior`

#### Scenario: Repetir el mismo valor
- **GIVEN** una conversación valorada con 4
- **WHEN** el estudiante vuelve a enviar 4
- **THEN** responde con la valoración y no escribe ninguna fila de bitácora
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_repetir_el_mismo_valor_no_escribe_bitacora`

#### Scenario: Dos primeras valoraciones a la vez
- **GIVEN** una conversación sin valorar y dos peticiones `PUT` simultáneas que ya leyeron que no hay valoración
- **WHEN** las dos se resuelven
- **THEN** ninguna falla, queda una sola fila con el valor de la última, y cada petición devuelve el valor que escribió
- **Verificado por**: `backend/tests/postgres/test_valoracion_concurrente_en_postgres.py::test_dos_primeras_valoraciones_a_la_vez_dan_una_sola_fila_y_ninguna_falla` y, sin base, `backend/tests/test_valoracion_de_sesiones.py::test_la_valoracion_se_escribe_con_un_solo_insert_on_conflict`

#### Scenario: Conversación oculta
- **GIVEN** una conversación propia oculta (`hidden_at` escrito)
- **WHEN** el estudiante la valora o pide su valoración
- **THEN** funciona como con una visible
- **Verificado por**: `backend/tests/test_valoracion_de_sesiones.py::test_una_conversacion_oculta_se_puede_valorar`

#### Scenario: En la interfaz
- **GIVEN** un estudiante con una conversación abierta
- **WHEN** la valora con los corazones de la cabecera del chat, recarga, y después cambia el valor desde el detalle de la conversación
- **THEN** tras recargar ve el valor que eligió, y después el nuevo
- **Verificado por**: `frontend/e2e/valoracion-de-sesion.spec.ts` (nueva)

#### Scenario: Guarda invertida
- **WHEN** se audita aunque el valor no cambie, se quita el `commit()` del servicio, se carga la conversación sin `include_hidden=True` o se anota siempre `previous_rating` nulo
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M11, M12, M13 y M14 del diseño
