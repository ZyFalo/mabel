## ADDED Requirements

### Requirement: El diálogo de apagar el historial dice lo que hará el servidor
Al apagar «Guardar historial», el diálogo SHALL decir, en pocas líneas, lo que hará `HistoryService.apply_history_toggle_off` con el alcance del estudiante: con «También para el estudio de la universidad», que las conversaciones salen de la barra lateral, que la universidad las conserva para el estudio, que las nuevas no se guardan y cómo borrarlas de verdad; con «Solo para acompañarte», que se borran para siempre, qué se queda y que no se puede deshacer. SHALL nombrar el alcance con el rótulo que el estudiante eligió, nunca con el código. Con el alcance sin comprobar, NO SHALL dejar confirmar.

#### Scenario: Lo anuncia el servidor, en cada estado de consentimiento
- **GIVEN** un estudiante sin consentimiento, con `solo_uso`, `uso_mejora_anon` o `uso_investigacion`, con el suyo revocado, con una versión nueva publicada o con la v2 revocada y la v1 vigente
- **WHEN** Ajustes pregunta qué hará apagar el historial y el estudiante lo apaga
- **THEN** lo que anunció `al_apagar_historial` en `GET /users/me/consent-status` es lo que `POST /users/me/history/toggle-off` hace de verdad con sus sesiones: las oculta y conserva, o las borra
- **Verificado por**: `backend/tests/test_lo_que_anuncia_apagar_el_historial.py` y `backend/tests/postgres/test_apagar_el_historial_en_postgres.py`

#### Scenario: El diálogo pregunta cada vez que se abre
- **GIVEN** que el estudiante redujo su consentimiento, o que el servidor dijo otra cosa la última vez
- **WHEN** vuelve a abrir el diálogo de apagar el historial
- **THEN** dice que está comprobando y no deja confirmar hasta que el servidor responda, y una respuesta vieja que llegue después no cambia lo que anuncia
- **Verificado por**: `frontend/src/components/settings/__pruebas__/ocultar-historial.test.tsx`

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
