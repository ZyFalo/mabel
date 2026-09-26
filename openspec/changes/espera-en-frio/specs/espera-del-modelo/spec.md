## ADDED Requirements

### Requirement: La espera distingue el modelo caliente del arranque en frío
Mientras el estudiante espera la primera palabra de una respuesta, la interfaz SHALL elegir el perfil de espera según el estado vivo del modelo que devuelve `GET /api/v1/llm/health`: el perfil de arranque en frío cuando el estado es `cold` y el perfil caliente en cualquier otro caso. Si el estado cambia a mitad de la espera, el perfil SHALL cambiar con él sin que la etapa mostrada retroceda. Los cortes de cada perfil SHALL salir de una medición del motor activo, documentada en `frontend/src/constants/llmWait.ts` con su fecha y su tamaño de muestra.

#### Scenario: Modelo frío al empezar la espera
- **GIVEN** que `/llm/health` informa `cold`
- **WHEN** el estudiante envía un mensaje y aún no llega ninguna palabra
- **THEN** el aviso dice que Mabel está despertando y que esta primera respuesta puede tardar, sin los textos del perfil caliente
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «con el modelo frío, la espera usa el perfil de arranque en frío»

#### Scenario: Modelo caliente
- **GIVEN** que `/llm/health` informa `warm`
- **WHEN** el estudiante espera una respuesta
- **THEN** los avisos siguen los cortes medidos del modelo caliente
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «con el modelo caliente, la espera sigue el perfil medido del caliente»

#### Scenario: El modelo termina de arrancar a mitad de la espera
- **GIVEN** una espera que empezó con el modelo `cold`
- **WHEN** el estado pasa a `warm` antes de la primera palabra
- **THEN** el aviso no vuelve a una etapa anterior a la que ya mostraba
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «si el modelo pasa de frío a caliente a mitad de la espera, la etapa no retrocede»

#### Scenario: Guarda invertida
- **WHEN** la elección de perfil ignora el estado del modelo y usa siempre el caliente
- **THEN** falla el caso del modelo frío
- **Verificado por**: mutación M1 del diseño

### Requirement: En un arranque en frío ninguna espera se da por fallida antes del tope
En el perfil de arranque en frío, ningún aviso (el texto del hilo, la píldora bajo el avatar ni el chip de la cabecera) SHALL decir que algo va mal ni invitar a reintentar mientras no se alcance el tope de espera del servidor (`LLM_TIMEOUT_MS`, 180 s en producción) o el servidor no responda con error. Pasado el tope o ante el error, SHALL mostrarse el aviso de error que ya existe.

#### Scenario: Arranque en frío largo pero normal
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera llega a los 139 s sin primera palabra
- **THEN** ningún aviso visible contiene una invitación a reintentar ni afirma que algo va mal
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en frío, ningún texto da la espera por fallida antes del tope»

#### Scenario: El servidor responde con error
- **GIVEN** una espera en frío
- **WHEN** el servidor devuelve un error
- **THEN** se muestra el aviso de error de siempre y la espera termina
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «un error del servidor corta la espera en frío con el aviso de siempre»

#### Scenario: Guarda invertida
- **WHEN** el perfil de arranque en frío usa los cortes del caliente
- **THEN** falla el caso de los 139 s
- **Verificado por**: mutación M2 del diseño

### Requirement: La cuenta atrás nunca se congela ni promete lo que no sostiene
En el perfil caliente, la cuenta atrás SHALL conservar su comportamiento actual: sin cifra antes de `COUNTDOWN_APPEARS_AT_SECONDS`, los segundos que faltan hasta el objetivo, «ya casi» solo hasta el corte anómalo, y nada después. En el perfil de arranque en frío NO SHALL mostrarse una cuenta atrás por segundos. Como mucho, SHALL mostrarse una indicación gruesa del tiempo restante que nunca llega a cero ni se queda fija en «ya casi».

#### Scenario: Espera en frío larga
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera pasa por los 30, 60, 100 y 139 s
- **THEN** en ningún momento se ve «0 s», «ya casi» ni una cifra que cambie cada segundo
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en frío no hay cuenta atrás por segundos ni un «ya casi» fijo»

#### Scenario: Espera caliente
- **GIVEN** el perfil caliente
- **WHEN** la espera recorre sus cortes
- **THEN** la cuenta atrás se comporta como hoy
- **Verificado por**: `frontend/src/utils/__pruebas__/cuenta-atras-de-espera.test.tsx` (los seis casos de «Cuándo se ve la cuenta atrás»)

#### Scenario: Guarda invertida
- **WHEN** el perfil de arranque en frío devuelve la cuenta atrás por segundos del caliente
- **THEN** falla el caso de la espera en frío larga
- **Verificado por**: mutación M3 del diseño

### Requirement: La espera del saludo cuenta y escala igual que la de un mensaje
Mientras se genera el saludo inicial de una conversación, la interfaz SHALL contar el tiempo de espera y escalar los avisos, el estado del avatar y la píldora bajo el avatar igual que en la espera de un mensaje, tanto en Chat (rama `awaitingFirstResponse`) como en Voz.

#### Scenario: Saludo en Chat con el modelo frío
- **GIVEN** una sesión con check-in completado, sin mensajes, y `/llm/health` en `cold`
- **WHEN** el saludo tarda 90 s en llegar
- **THEN** el aviso del hilo pasa del primer texto al del arranque en frío y el avatar avanza de etapa
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Chat escala mientras el modelo despierta»

#### Scenario: Saludo en Voz
- **GIVEN** una sesión de Voz con check-in completado y sin mensajes
- **WHEN** el saludo se está generando
- **THEN** la píldora bajo el avatar muestra un estado de espera, no «Toca el micrófono para hablar»
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Voz se muestra como espera»

#### Scenario: Guarda invertida
- **WHEN** el contador de Chat vuelve a depender solo de `isStreaming`, o Voz deja de marcar la espera del saludo
- **THEN** falla el caso e2e correspondiente
- **Verificado por**: mutaciones M4 y M5 del diseño

### Requirement: El lector de pantalla recibe solo los cambios de etapa
Durante toda la espera, en los dos perfiles, las regiones vivas (`aria-live` y `role="status"`) SHALL cambiar solo cuando cambia la etapa, a lo sumo seis veces entre el envío y el tope de 180 s. Ninguna cifra ni indicación de tiempo restante SHALL estar dentro de una región viva.

#### Scenario: Recorrido completo de una espera en frío
- **GIVEN** el perfil de arranque en frío
- **WHEN** se simulan los segundos 0 a 180 sin primera palabra
- **THEN** el texto de la región viva cambia seis veces o menos, y la indicación de tiempo queda fuera de ella con `aria-hidden`
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en toda la espera, la región viva cambia pocas veces», y `cuenta-atras-de-espera.test.tsx`, bloque «La cifra no se anuncia; el cambio de etapa sí»

#### Scenario: Guarda invertida
- **WHEN** la indicación de tiempo se pinta dentro de la región viva
- **THEN** fallan las dos pruebas anteriores
- **Verificado por**: mutación M6 del diseño
