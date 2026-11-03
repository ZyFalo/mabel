## ADDED Requirements

### Requirement: Finalizar y renombrar una conversación funcionan igual en el chat y en el modo voz
Chat y Voz SHALL finalizar y renombrar la conversación con una sola lógica, `useFinalizarYRenombrar`.
- El diálogo de finalizar SHALL decir, según `save_history`, si la conversación se guardará.
- Al confirmar, SHALL terminar la conversación y llevar a `/session/{id}/end`. Si terminarla falla, SHALL avisar «No pudimos finalizar la conversación. Inténtalo de nuevo.» y no navegar.
- En el modo voz, antes de terminar la conversación SHALL callar a Mabel y soltar el micrófono.
- Renombrar SHALL guardar el nombre con `renameSession`, y si falla SHALL avisar «No pudimos cambiar el nombre. Inténtalo de nuevo.».
- Sin una conversación abierta NO SHALL ofrecerse renombrar.

#### Scenario: El aviso de finalizar
- **GIVEN** el historial apagado
- **WHEN** el estudiante pide finalizar, en el chat o en el modo voz
- **THEN** el diálogo dice «Tienes el historial apagado, así que esta conversación no se guardará.»; con el historial encendido dice «Podrás ver esta conversación en tu historial.»
- **Verificado por**: `frontend/src/pages/__pruebas__/finalizar-y-renombrar.test.tsx`, caso «el aviso de finalizar dice si la conversación se guardará» (en Chat y en Voz)

#### Scenario: Confirmar
- **WHEN** el estudiante confirma finalizar
- **THEN** la conversación se termina y la aplicación va a `/session/{id}/end`
- **Verificado por**: `frontend/src/pages/__pruebas__/finalizar-y-renombrar.test.tsx`, caso «finalizar termina la conversación y lleva a su cierre» (en Chat y en Voz)

#### Scenario: El modo voz se calla antes de terminar
- **GIVEN** el modo voz, con Mabel hablando y el micrófono abierto
- **WHEN** el estudiante confirma finalizar
- **THEN** la voz se detiene y el micrófono se suelta antes de que se termine la conversación
- **Verificado por**: `frontend/src/pages/__pruebas__/finalizar-y-renombrar.test.tsx`, caso «calla a Mabel y suelta el micrófono antes de finalizar»

#### Scenario: Un fallo al finalizar
- **WHEN** terminar la conversación falla
- **THEN** aparece el aviso de error y la aplicación no navega
- **Verificado por**: `frontend/src/pages/__pruebas__/finalizar-y-renombrar.test.tsx`, caso «si finalizar falla, avisa y no navega»

#### Scenario: Renombrar
- **WHEN** el estudiante renombra la conversación
- **THEN** se guarda el nombre; si el guardado falla, aparece el aviso de error; sin conversación abierta no se ofrece el lápiz
- **Verificado por**: `frontend/src/pages/__pruebas__/finalizar-y-renombrar.test.tsx`, casos «renombrar guarda el nombre y avisa si falla» y «sin una conversación abierta no se ofrece renombrar»

#### Scenario: Guarda invertida
- **WHEN** el modo voz deja de callar a Mabel antes de finalizar, el diálogo ignora `save_history`, un fallo al finalizar no avisa o se ofrece renombrar sin conversación
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones M14, M15, M16 y M17 del diseño
