## ADDED Requirements

### Requirement: Un evento sin conversación es su propio grupo en la cola
En la vista por conversaciones de la cola, un evento que llega sin prefijo de conversación SHALL pintarse como un grupo propio. NO SHALL agruparse con los demás eventos sin conversación.

#### Scenario: Dos reportes de dos personas no caen en la misma tarjeta
- **GIVEN** dos eventos `user_report` sin conversación, vistos por el administrador
- **WHEN** se pinta la cola por conversaciones
- **THEN** hay dos grupos, no uno, y ninguno se llama «(sin sesión)»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx`

### Requirement: La cola pinta la fecha cuando no hay hora, y las notas sin texto como tales
Cuando un evento llega sin hora, la cola y el Resumen SHALL pintar su fecha. Cuando una nota llega sin texto, la ficha del evento SHALL decir que hay una nota de revisión clínica, con su estado y su fecha, y NO SHALL pintar un texto vacío ni el rótulo «Código del reporte».

#### Scenario: Lo que ve el administrador
- **GIVEN** la cola con eventos sin hora y con notas sin texto
- **WHEN** el administrador abre un evento
- **THEN** ve la fecha, «Hay una nota de revisión clínica» con su estado y su fecha, y ninguna hora
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` y `frontend/e2e/panel-estados.spec.ts` (los casos de la cola, con axe)

#### Scenario: Lo que ve el revisor clínico no cambia
- **WHEN** el revisor clínico abre el mismo evento
- **THEN** ve la hora y el texto de sus notas
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx`
