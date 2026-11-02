## MODIFIED Requirements

### Requirement: La espera del saludo cuenta y escala igual que la de un mensaje
Mientras se genera el saludo inicial de una conversación, la interfaz SHALL contar el tiempo de espera y escalar los avisos, el estado del avatar y la píldora bajo el avatar igual que en la espera de un mensaje, tanto en Chat (rama `awaitingFirstResponse`) como en Voz. En Voz, el micrófono SHALL esperar al saludo desde que se abre la pantalla: no se habilita mientras se comprueba si habrá saludo ni mientras llega (decisión del PO del 2026-09-26). El saludo llega por un stream con latido (cambio `saludo-con-latido`), así que el proxy ya no corta la espera de un arranque en frío. Si aun así el saludo no llega —la conexión se corta, el proxy o el servidor responden con un error, o el stream termina sin el evento del saludo—, la espera SHALL terminar y mostrarse un aviso de error, en Chat y en Voz.

#### Scenario: Saludo en Chat con el modelo frío
- **GIVEN** una sesión con check-in completado, sin mensajes, y `/llm/health` en `cold`
- **WHEN** el saludo tarda 90 s en llegar
- **THEN** el aviso del hilo pasa del primer texto al del arranque en frío y el avatar avanza de etapa
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Chat escala mientras el modelo despierta»

#### Scenario: Saludo en Voz
- **GIVEN** una sesión de Voz con check-in completado y sin mensajes
- **WHEN** el saludo se está generando
- **THEN** la píldora bajo el avatar muestra un estado de espera, no «Toca el micrófono para hablar», y el botón «Hablar» está deshabilitado hasta que llega el saludo
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Voz se muestra como espera»

#### Scenario: El micrófono espera desde que se abre Voz
- **GIVEN** una sesión de Voz cuya conversación todavía se está cargando
- **WHEN** aún no se sabe si habrá saludo
- **THEN** el botón «Hablar» está deshabilitado y la píldora no invita a tocarlo
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «en Voz, el micrófono espera desde que se abre, hasta saber si habrá saludo»

#### Scenario: El proxy responde con un error
- **GIVEN** un saludo en frío en curso
- **WHEN** el proxy responde con un 524 en vez del stream
- **THEN** la espera termina, se muestra un aviso de error y se puede escribir (Chat) o hablar (Voz)
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, casos «un saludo que el proxy corta termina la espera en Chat con el aviso de siempre» y «un saludo que el proxy corta termina la espera en Voz con aviso»

#### Scenario: El stream del saludo se corta sin el saludo
- **GIVEN** un saludo en frío cuyo stream ya trajo latidos
- **WHEN** el stream termina sin el evento del saludo
- **THEN** la espera termina con el mismo aviso de error, en Chat y en Voz, y se puede escribir o hablar
- **Verificado por**: `frontend/src/pages/__pruebas__/saludo-sin-historial.test.tsx`, casos «si el stream del saludo se corta, la espera termina con el aviso» y «en modo voz, si el stream del saludo se corta, avisa y deja hablar», y `frontend/e2e/espera-en-frio.spec.ts`, caso «un saludo cuyo stream se corta tras los latidos termina la espera con el aviso»

#### Scenario: Guarda invertida
- **WHEN** el contador de Chat vuelve a depender solo de `isStreaming`, Voz deja de marcar la espera del saludo, Voz deja de avisar cuando el saludo falla, no vuelve a reposo después o habilita el micrófono antes de saber si habrá saludo; o el cliente da por bueno un stream sin el evento del saludo, o Chat deja de avisar cuando se corta
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones M4 y M5 del diseño de `espera-en-frio`, M5b y M5c de su implementación (tarea 4.5) y M18 de su validación (tarea 8.2); y B2-M18 y B2-M22 del diseño de `saludo-con-latido`
