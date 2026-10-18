## ADDED Requirements

### Requirement: El diálogo de apagar el historial dice lo que hará el servidor
Al apagar «Guardar historial», el diálogo SHALL decir, en pocas líneas, lo que hará `HistoryService.apply_history_toggle_off` con el alcance del estudiante: con «También para el estudio de la universidad», que las conversaciones salen de la barra lateral, que la universidad las conserva para el estudio, que las nuevas no se guardan y cómo borrarlas de verdad; con «Solo para acompañarte», que se borran para siempre, qué se queda y que no se puede deshacer. SHALL nombrar el alcance con el rótulo que el estudiante eligió, nunca con el código. Con el alcance sin comprobar, NO SHALL dejar confirmar.

#### Scenario: Las dos variantes
- **WHEN** se abre el diálogo con `uso_mejora_anon` y con `solo_uso`
- **THEN** el primero dice que oculta y nombra «También para el estudio de la universidad»; el segundo dice que borra para siempre y que no se puede deshacer
- **Verificado por**: `frontend/src/components/settings/__pruebas__/ocultar-historial.test.tsx`

#### Scenario: El consentimiento sin comprobar
- **GIVEN** que Ajustes todavía no sabe el alcance (`null`)
- **WHEN** se abre el diálogo
- **THEN** dice que está comprobando el consentimiento y el botón de confirmar está deshabilitado aunque se escriba CONFIRMAR
- **Verificado por**: `ocultar-historial.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el diálogo vuelve a imprimir `uso_mejora_anon`, o a dejar confirmar sin el alcance
- **THEN** cae `ocultar-historial.test.tsx`
- **Verificado por**: mutaciones D1E-M8 y D1E-M9
