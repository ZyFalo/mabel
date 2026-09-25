## ADDED Requirements

### Requirement: Un solo vocabulario para los estados de un evento de seguridad
Los estados `active`, `reviewed` y `resolved` de un evento de seguridad SHALL mostrarse como «Sin revisar», «Revisado» y «Resuelto» en toda pantalla del panel que muestre eventos: la cola de crisis y el Resumen. El mapa SHALL declararse en un único módulo del frontend. NO SHALL incluir estados de otros dominios, como los de Reportes (`open`, `triaged`, `dismissed`), que conservan su propio vocabulario.

#### Scenario: El mismo evento en las dos pantallas
- **GIVEN** un evento en estado `reviewed` y otro en estado `active`
- **WHEN** se muestran en la cola de crisis y en el widget de últimas conversaciones con eventos del Resumen
- **THEN** las dos pantallas dicen «Revisado» y «Sin revisar»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: El mapa no mezcla dominios
- **WHEN** se lee el módulo del vocabulario de estados de eventos
- **THEN** solo contiene `active`, `reviewed` y `resolved`
- **Verificado por**: `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts`

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a usar un mapa propio que dice «En revisión» para `reviewed`
- **THEN** falla la prueba de las dos pantallas
- **Verificado por**: mutación M9 del diseño

### Requirement: Las notas de revisión de un evento tienen un tope de longitud
`SafetyEventStatusUpdate.notes` SHALL aceptar como máximo 2 000 caracteres y responder 422 por encima. El campo de notas de la cola de crisis SHALL impedir escribir más allá de ese tope. Las notas se acumulan en `safety_events.payload.admin_notes` y hoy no tienen límite alguno.

#### Scenario: Nota en el límite
- **WHEN** el revisor o el administrador cambian el estado de un evento con una nota de 2 000 caracteres
- **THEN** el cambio se acepta
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_2000_caracteres_se_acepta`

#### Scenario: Nota por encima del límite
- **WHEN** la nota tiene 2 001 caracteres
- **THEN** la petición recibe 422 y el evento no cambia
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_mas_de_2000_caracteres_se_rechaza`

#### Scenario: El formulario respeta el tope
- **WHEN** se escribe en el campo de notas de la cola
- **THEN** el campo no admite más de 2 000 caracteres
- **Verificado por**: el caso «el campo de notas no admite más de 2 000 caracteres» en `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se quita `max_length` del schema
- **THEN** falla `test_una_nota_de_mas_de_2000_caracteres_se_rechaza`
- **Verificado por**: mutación M10 del diseño
