# cliente-del-chat Specification

## Purpose
Que el cliente del chat trate de forma coherente los errores y los datos del servidor: el envío por streaming responde a una sesión caducada igual que el cliente HTTP, y una conversación terminada nunca pinta fechas inválidas. Nació en el cambio `flujo-del-estudiante`.
## Requirements
### Requirement: El envío por streaming trata los errores de sesión igual que el cliente HTTP
Cuando `POST /sessions/{id}/messages` responde 401, el cliente SHALL guardar el texto que se intentaba enviar como borrador (`mabel_draft`), limpiar el token y el usuario guardados y abrir el aviso de sesión caducada. Cuando responde 403 con `consent_status`, SHALL redirigir a `/consent-required` sin limpiar el token. Esa lógica SHALL vivir en una sola función, compartida por el interceptor de `api/client.ts` y la ruta `fetch` de `chatStore`. Los demás errores SHALL seguir como hoy: el mensaje no se da por enviado y el aviso lleva el `detail` del servidor.

#### Scenario: El token caduca al enviar desde el chat
- **GIVEN** un estudiante con el token caducado
- **WHEN** envía un mensaje
- **THEN** el texto queda en `mabel_draft`, el token se limpia, se abre el aviso de sesión caducada y el mensaje no aparece como enviado
- **Verificado por**: `frontend/src/stores/__pruebas__/chatStore.test.ts`, caso «con 401 guarda el borrador y avisa de la sesión caducada»

#### Scenario: El token caduca al enviar desde el modo voz
- **WHEN** el envío del modo voz recibe 401
- **THEN** ocurre lo mismo que en el chat
- **Verificado por**: `chatStore.test.ts`, caso «con 401 en modo voz también»

#### Scenario: El consentimiento quedó desactualizado
- **GIVEN** un estudiante cuya versión de consentimiento ya no es la activa
- **WHEN** envía un mensaje y recibe 403 con `consent_status`
- **THEN** se le redirige a `/consent-required` y el token no se limpia
- **Verificado por**: `chatStore.test.ts`, caso «con 403 de consentimiento manda a re-aceptar»

#### Scenario: Un 429 sigue como hoy
- **WHEN** el envío recibe 429
- **THEN** el mensaje no aparece como enviado y el aviso lleva el `detail` del servidor
- **Verificado por**: los casos existentes de `chatStore.test.ts` para `MensajeNoEnviado`

#### Scenario: Guarda invertida
- **WHEN** la ruta `fetch` deja de llamar a la función compartida para el 401 o para el 403
- **THEN** fallan los casos correspondientes
- **Verificado por**: mutaciones M7 y M8 del diseño

### Requirement: La vista de una conversación terminada no pinta fechas inválidas
`SessionDetail` SHALL mostrar «—» ante una fecha que no se pueda interpretar, y SHALL conservar para las válidas el formato que ve hoy el estudiante: día, mes abreviado, año y hora.

#### Scenario: Fecha inválida
- **WHEN** `started_at` o `ended_at` llegan con un valor que no es una fecha
- **THEN** la vista muestra «—» y nunca «Invalid Date»
- **Verificado por**: `frontend/src/pages/__pruebas__/vistas-de-sesion.test.tsx`, caso «una fecha inválida se muestra como —»

#### Scenario: Fecha válida
- **WHEN** las fechas son válidas
- **THEN** el texto es idéntico al de hoy
- **Verificado por**: `vistas-de-sesion.test.tsx`, caso «el formato de una fecha válida no cambia»

#### Scenario: Guarda invertida
- **WHEN** el formateador pierde la guarda
- **THEN** falla el caso de la fecha inválida
- **Verificado por**: mutación M9 del diseño

### Requirement: Los errores de validación llegan sin el prefijo del validador
`formatApiError` SHALL quitar el prefijo «Value error, » del principio de cada mensaje de un error 422 antes de devolverlo. NO SHALL tocar ese texto si aparece en otra posición, ni los errores cuyo detalle llega como texto.

#### Scenario: El mensaje llega limpio
- **GIVEN** un 422 cuyo `msg` es «Value error, La contraseña debe tener al menos 8 caracteres»
- **WHEN** se formatea para mostrarlo
- **THEN** el texto es «La contraseña debe tener al menos 8 caracteres»
- **Verificado por**: `frontend/src/utils/__pruebas__/errores-de-validacion.test.ts`

#### Scenario: Solo el prefijo, y solo al principio
- **WHEN** el mensaje no lleva el prefijo, lo lleva en medio de la frase o llega como texto
- **THEN** queda igual
- **Verificado por**: `frontend/src/utils/__pruebas__/errores-de-validacion.test.ts`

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

