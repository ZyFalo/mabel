## ADDED Requirements

### Requirement: El panel SOS se abre en el chat y en el modo voz, por cualquier capa
Cuando el chat detecta riesgo en un turno —por una clave en el mensaje, al empezar, o por una clave en la respuesta o porque Mabel derivó a una línea de crisis, al cerrar—, el panel SOS SHALL abrirse en la pantalla en que esté el estudiante, el chat de texto o el modo voz. En el modo voz, mientras el panel está abierto, Mabel NO SHALL hablar y el micrófono NO SHALL escuchar: ni la escucha continua lo reabre al terminar una respuesta, ni lo abre la interrupción por voz.

#### Scenario: El modo voz abre el panel
- **WHEN** el chat marca riesgo con el modo voz abierto
- **THEN** se abre el panel SOS y Mabel deja de hablar
- **Verificado por**: vitest `frontend/src/pages/__pruebas__/panel-sos-en-voz.test.tsx` › «abre el panel SOS cuando el chat detecta riesgo, como el chat de texto» y › «al abrirse el panel, Mabel deja de hablar»

#### Scenario: El micrófono no escucha detrás del panel
- **GIVEN** la escucha continua encendida
- **WHEN** termina una respuesta con el panel abierto, y cuando termina sin él
- **THEN** con el panel no se reabre el micrófono; sin él, sí
- **Verificado por**: vitest `frontend/src/pages/__pruebas__/panel-sos-en-voz.test.tsx` › «con el panel abierto, el micrófono no se reabre al terminar la respuesta» y › «sin el panel, la escucha continua sí lo reabre»

#### Scenario: De punta a punta, contra el modelo falso
- **GIVEN** el backend contra el modelo falso de las e2e, que responde como deriva v1 a un mensaje con la marca de prueba
- **WHEN** el estudiante escribe en el chat, o dicta en el modo voz, un mensaje sin claves con la marca
- **THEN** el panel se abre, se registra su apertura automática, y en el modo voz el micrófono no vuelve a abrirse; un mensaje tranquilo no lo abre
- **Verificado por**: `frontend/e2e/sos-por-derivacion.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** el modo voz deja de mirar la señal, o la escucha continua reabre con el panel abierto
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M18 y B1-M19 del diseño
