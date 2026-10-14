## ADDED Requirements

### Requirement: La cola del administrador es una lista, y el Resumen muestra eventos sueltos
Para el administrador, la cola de eventos SHALL pintarse como una lista de eventos, sin la vista por conversaciones ni su conmutador. El conmutador SHALL pintarse para revisión clínica, y decidirse por el rol de quien mira, no por los datos recibidos. El widget del Resumen SHALL llamarse «Últimos eventos de seguridad» y pintar una fila por evento, con su fecha, su tipo, su gravedad y su estado, sin columna de conversación.

#### Scenario: El administrador ve la lista
- **WHEN** el administrador abre la cola de eventos
- **THEN** ve la lista de eventos y no hay conmutador «Por sesión / Lista de eventos»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx` y el caso «sueltos: el administrador ve la lista, sin conmutador» de `frontend/e2e/panel-estados.spec.ts`, con axe

#### Scenario: Revisión clínica conserva la vista por conversaciones
- **WHEN** el revisor clínico abre la cola
- **THEN** ve el conmutador, y por defecto la vista por conversaciones
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: El Resumen
- **GIVEN** cinco eventos recientes
- **WHEN** el administrador abre el Resumen
- **THEN** el widget se llama «Últimos eventos de seguridad», tiene una fila por evento y ninguna columna de conversación
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el conmutador vuelve a pintarse para el administrador, o el widget vuelve a agrupar por conversación
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 4

## MODIFIED Requirements

### Requirement: Un evento sin conversación es su propio grupo en la cola
En la vista por conversaciones de la cola, que solo tiene revisión clínica, un evento que llega sin conversación SHALL pintarse como un grupo propio. NO SHALL agruparse con los demás eventos sin conversación.

#### Scenario: Dos eventos sin conversación no caen en la misma tarjeta
- **GIVEN** dos eventos sin conversación, vistos por el revisor clínico
- **WHEN** se pinta la cola por conversaciones
- **THEN** hay dos grupos, no uno, y ninguno se llama «(sin sesión)»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («dos eventos sin conversación son dos tarjetas, no una»)
