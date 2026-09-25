## ADDED Requirements

### Requirement: Sin historial, el saludo se muestra y no se vuelve a generar mientras el hilo siga en memoria
Cuando el estudiante tiene `save_history` apagado y la conversación tiene el check-in hecho, el cliente SHALL añadir al hilo en memoria el saludo que devuelve `POST /sessions/{id}/greeting` con `id` nulo, en el chat y en el modo voz. Mientras ese hilo siga en memoria para esa conversación, el cliente NO SHALL volver a pedir el saludo. El contenido del saludo NO SHALL guardarse en el servidor ni en el almacenamiento del navegador.

#### Scenario: Primera entrada con el historial apagado
- **GIVEN** un estudiante con `save_history=false` y una conversación con el check-in hecho y sin mensajes
- **WHEN** entra en el chat
- **THEN** el saludo aparece en el hilo, el servidor no guardó ningún mensaje y no hay nada del saludo en `localStorage` ni en `sessionStorage`
- **Verificado por**: `frontend/src/pages/__pruebas__/saludo-sin-historial.test.tsx`, caso «muestra el saludo cuando no se guardó», y `frontend/e2e/saludo-sin-historial.spec.ts`, caso «el saludo aparece sin interceptar /greeting»

#### Scenario: Volver a entrar sin recargar la página
- **GIVEN** que el saludo ya está en el hilo en memoria de esa conversación
- **WHEN** el estudiante sale a otra pantalla y vuelve a entrar en la conversación
- **THEN** no hay una segunda petición a `/greeting` y el saludo sigue en el hilo
- **Verificado por**: `saludo-sin-historial.test.tsx`, caso «no vuelve a pedir el saludo al volver a entrar», y `saludo-sin-historial.spec.ts`, que cuenta las peticiones a `/greeting`

#### Scenario: Entrada directa al modo voz
- **GIVEN** las mismas condiciones
- **WHEN** el estudiante entra por `/voice`
- **THEN** el saludo aparece en el hilo en memoria igual que en el chat
- **Verificado por**: `saludo-sin-historial.test.tsx`, caso «en modo voz también se muestra»

#### Scenario: Guarda invertida
- **WHEN** el cliente vuelve a recargar el hilo sin añadir el saludo devuelto, o lo vuelve a pedir aunque el hilo ya lo tenga
- **THEN** fallan los casos correspondientes
- **Verificado por**: mutaciones M1 y M2 del diseño
