## MODIFIED Requirements

### Requirement: La cola del administrador es una lista, y el Resumen muestra eventos sueltos
Para el administrador, la cola de eventos SHALL pintarse como una lista de eventos, sin la vista por conversaciones ni su conmutador. El conmutador SHALL pintarse para revisión clínica, y decidirse por el rol de quien mira, no por los datos recibidos. El Resumen SHALL pintar «Últimos eventos de seguridad» como una lista con un elemento por evento, con su día, su tipo, su gravedad y su estado, sin conversación.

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
- **THEN** «Últimos eventos de seguridad» tiene un elemento por evento y ninguno lleva conversación
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el conmutador vuelve a pintarse para el administrador, o el Resumen vuelve a agrupar por conversación
- **THEN** cae la prueba correspondiente
- **Verificado por**: las mutaciones de `eventos-sueltos`, grupo 4

## ADDED Requirements

### Requirement: La cola dice cuánto queda sin revisar antes del primer evento
La cola de eventos SHALL decir, antes de los filtros y de la lista, cuántos eventos quedan sin revisar y en qué orden salen («lo pendiente y lo más grave primero»). La cifra SHALL ser la misma que el contador del menú lateral (`useAdminStore.activeSafetyEvents`), sin pedir nada nuevo al servidor. Con cero SHALL decir que no hay nada sin revisar; sin dato todavía, NO SHALL pintar un cero; y si el último sondeo falló, SHALL decir que no se pudo comprobar, nunca que no hay nada. Lo medido para una cuenta NO SHALL valer para la siguiente que entre en la misma pestaña. Al marcar un evento, el contador SHALL volver a pedirse en el momento, sin esperar al sondeo del menú. Bajo 768 px, los filtros y la escala de severidad SHALL empezar plegados, de modo que el contador y el primer evento queden en la primera pantalla.

#### Scenario: El contador
- **GIVEN** el menú lateral con 247 eventos sin revisar
- **WHEN** el revisor clínico, o el administrador, abre la cola
- **THEN** la página dice «247 sin revisar» antes de los filtros
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: En el móvil
- **GIVEN** una pantalla de 390×844
- **WHEN** el revisor clínico abre la cola
- **THEN** los filtros están plegados con la escala dentro (que, al abrirlos, dice «Escala de severidad · Qué significa cada nivel» sin la fila de cinco distintivos), y la primera conversación empieza dentro de la primera pantalla
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx` y `frontend/e2e/panel-estados.spec.ts` («la cola en un móvil: el contador y el primer evento a la vista»)

#### Scenario: Al marcar un evento
- **GIVEN** un evento sin revisar en la cola
- **WHEN** el revisor clínico lo marca como revisado
- **THEN** el contador se vuelve a pedir en ese momento
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: Un sondeo que falla después de un cero
- **GIVEN** un cero medido y, después, un sondeo que falla
- **WHEN** se pinta la cola
- **THEN** dice «No se pudo comprobar cuántos quedan sin revisar» y no «Nada sin revisar», y el contador del menú enseña un «?» con esa frase
- **Verificado por**: `frontend/src/stores/__pruebas__/contadores-del-panel.test.ts`, `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx` y `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`

#### Scenario: Otra cuenta en la misma pestaña
- **GIVEN** contadores medidos para una cuenta
- **WHEN** se cierra la sesión o entra otra cuenta, o llega tarde una respuesta pedida por la anterior
- **THEN** los contadores vuelven a «sin medir» y la respuesta tardía se descarta
- **Verificado por**: `frontend/src/stores/__pruebas__/contadores-del-panel.test.ts`

#### Scenario: Guarda invertida
- **WHEN** la cola deja de pintar el contador, o deja de pedirlo al marcar un evento; o un sondeo fallido deja el cero en pie, o los contadores no se reinician al cambiar de cuenta
- **THEN** cae la prueba
- **Verificado por**: mutaciones D1P-M26, M26b y M48 a M48e del diseño

### Requirement: La vista por conversaciones llega a todos los eventos
La vista por conversaciones de revisión clínica SHALL paginar de 100 en 100 eventos, con el mismo componente de paginación que la lista, y SHALL decir que una conversación con eventos en dos páginas aparece en las dos.

#### Scenario: Más de cien eventos
- **GIVEN** 249 eventos
- **WHEN** el revisor clínico pasa a la página 2 de la vista por conversaciones
- **THEN** se piden los eventos 101 a 200 y se agrupan
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** la vista por conversaciones pierde la paginación
- **THEN** cae la prueba
- **Verificado por**: mutación D1P-M27 del diseño
