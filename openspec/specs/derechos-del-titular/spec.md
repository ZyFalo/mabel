# derechos-del-titular Specification

## Purpose
TBD - created by archiving change sesion-y-cabeceras. Update Purpose after archive.
## Requirements
### Requirement: El estudiante puede borrar todas sus conversaciones desde Ajustes
Ajustes → «Mis datos» SHALL ofrecer «Borrar todas tus conversaciones», que abre un diálogo modal (foco atrapado, Escape cierra, el foco vuelve a su sitio). El diálogo SHALL decir, antes de confirmar:
- qué se borra: todas las conversaciones, con sus mensajes, su check-in y su valoración;
- qué se conserva: la cuenta, las preferencias, el consentimiento y los avisos de seguridad, sin la conversación;
- que no se puede deshacer.

El botón de borrar SHALL quedar deshabilitado hasta que el estudiante escriba «CONFIRMAR».

`DELETE /api/v1/users/me/messages` SHALL exigir en el cuerpo `{"confirmation": "CONFIRMAR"}` y responder 422 sin borrar nada si falta o no coincide. Con la confirmación, SHALL borrar todas las sesiones de la cuenta con lo que cae en cascada, conservar la cuenta, las preferencias, los consentimientos y los eventos de seguridad (con `session_id` a `NULL`), y escribir en la misma transacción una fila `user_messages_hard_delete` con los recuentos.

Tras borrar, la aplicación SHALL vaciar las cachés de la API del navegador y el estado del chat, avisar de cuántas conversaciones se borraron y volver a Inicio. El texto final del diálogo lo aprueba el PO.

#### Scenario: El diálogo dice lo que va a pasar
- **GIVEN** un estudiante en Ajustes → «Mis datos»
- **WHEN** pulsa «Borrar todas tus conversaciones»
- **THEN** se abre un diálogo modal que nombra lo que se borra, lo que se conserva y que no se puede deshacer, con el botón de borrar deshabilitado
- **Verificado por**: `frontend/src/pages/__pruebas__/supresion-del-historial.test.tsx` › «el diálogo dice qué se borra y qué se conserva», y axe sobre el diálogo en `frontend/e2e/supresion-del-historial.spec.ts`

#### Scenario: Sin la palabra no se borra
- **WHEN** el estudiante escribe cualquier cosa distinta de «CONFIRMAR»
- **THEN** el botón de borrar sigue deshabilitado y no sale ninguna petición
- **Verificado por**: `frontend/src/pages/__pruebas__/supresion-del-historial.test.tsx` › «no se puede borrar sin escribir CONFIRMAR»

#### Scenario: El servidor exige la confirmación
- **WHEN** llega `DELETE /api/v1/users/me/messages` sin cuerpo, o con otra palabra
- **THEN** responde 422, no se borra ninguna sesión y la bitácora no gana ninguna fila
- **Verificado por**: `backend/tests/test_supresion_del_historial.py::test_sin_confirmacion_no_se_borra_nada`

#### Scenario: Con la confirmación
- **GIVEN** un estudiante con tres conversaciones, una de ellas oculta, y un evento de seguridad en una de ellas
- **WHEN** confirma la supresión
- **THEN** no le queda ninguna conversación ni mensaje; su cuenta, sus preferencias y su consentimiento siguen; el evento sigue, sin conversación; y la respuesta dice `affected_sessions: 3`
- **Verificado por**: `backend/tests/test_supresion_del_historial.py::test_con_confirmacion_borra_las_conversaciones_y_conserva_la_cuenta`

#### Scenario: Queda constancia
- **WHEN** se confirma la supresión
- **THEN** la bitácora gana, en la misma transacción, una fila `user_messages_hard_delete` con `sessions_deleted` y `messages_deleted`, y ningún texto de las conversaciones
- **Verificado por**: `backend/tests/test_supresion_del_historial.py::test_deja_su_fila_en_la_bitacora`

#### Scenario: Después de borrar
- **WHEN** el servidor responde bien a la supresión
- **THEN** las cachés de la API del navegador quedan vacías, el chat sin conversación abierta, aparece un aviso con el número de conversaciones borradas y el estudiante vuelve a Inicio
- **Verificado por**: `frontend/src/pages/__pruebas__/supresion-del-historial.test.tsx` › «tras borrar se vacía la caché de la API»; de extremo a extremo, `frontend/e2e/supresion-del-historial.spec.ts`, con una cuenta creada para la prueba

#### Scenario: Guarda invertida
- **WHEN** el backend borra sin confirmación, el botón se habilita sin la palabra, la supresión no vacía la caché o no deja su fila en la bitácora
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M14 a M17 del diseño

