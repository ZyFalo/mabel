## ADDED Requirements

### Requirement: Un token de la respuesta no repinta la barra lateral
`StudentSidebarV3` SHALL suscribirse solo a los campos de `chatStore` que pinta o usa: `sessions`, `isLoadingSessions`, `saveHistoryEnabled` y sus acciones. Así, un cambio de `streamingText` no la repinta. Un cambio en la lista de conversaciones SHALL seguir repintándola.

#### Scenario: Llega una respuesta de 300 tokens
- **GIVEN** la barra lateral montada con una lista de conversaciones
- **WHEN** `streamingText` cambia 300 veces seguidas, como durante una respuesta
- **THEN** la barra lateral no se vuelve a pintar ninguna vez (hoy, 300)
- **Verificado por**: `frontend/src/components/layout/__pruebas__/barra-lateral-sin-repintados.test.tsx`, caso «300 tokens no repintan la barra lateral» (cuenta los commits con `React.Profiler`)

#### Scenario: El título nuevo llega a la barra
- **GIVEN** la barra lateral montada
- **WHEN** el cierre de una respuesta trae `topic_hint` y el almacén actualiza `sessions`
- **THEN** la barra se repinta y muestra el título nuevo
- **Verificado por**: `barra-lateral-sin-repintados.test.tsx`, caso «un título nuevo tras la respuesta llega a la barra lateral», y `frontend/e2e/renombrar-y-checkin-tardio.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** la barra vuelve a suscribirse al almacén entero
- **THEN** falla el caso de los 300 tokens, y el trinquete del requisito siguiente nombra el archivo
- **Verificado por**: mutación M6 del diseño

### Requirement: Ningún componente se suscribe al almacén del chat entero
Todo uso de `useChatStore` en `frontend/src/`, fuera de las pruebas, SHALL llevar un selector, o `useShallow` si toma varios campos. Un componente suscrito al almacén entero se repinta con cada token de cada respuesta aunque no pinte nada de ella.

#### Scenario: Recorrido del código
- **WHEN** se recorren los archivos `.ts` y `.tsx` de `frontend/src/`, sin contar las pruebas
- **THEN** no aparece ninguna llamada `useChatStore()` sin argumentos; si aparece, la prueba falla y nombra el archivo y la línea
- **Verificado por**: `frontend/src/stores/__pruebas__/suscriptores-del-chat.test.ts`, caso «ningún componente se suscribe al almacén entero» (hoy encuentra cuatro: `StudentSidebarV3.tsx`, `Chat.tsx`, `SessionDetail.tsx` y `SessionEnd.tsx`)

#### Scenario: Guarda invertida
- **WHEN** cualquiera de los cuatro vuelve a `useChatStore()` sin argumentos
- **THEN** el trinquete falla nombrándolo
- **Verificado por**: mutaciones M6 y M7 del diseño

### Requirement: Un token no vuelve a analizar los mensajes ya terminados
`Markdown` SHALL memorizarse por su texto. Mientras llega una respuesta, el Markdown de los mensajes ya terminados del hilo NO SHALL volver a analizarse, y la burbuja en curso SHALL mostrar cada token que llega.

#### Scenario: Un hilo con veinte mensajes de Mabel
- **GIVEN** el chat con 20 mensajes de Mabel ya terminados
- **WHEN** llegan 50 tokens de una respuesta nueva
- **THEN** el tokenizador de `Markdown` solo analiza la burbuja en curso, una vez por token, y ninguno de los 20 mensajes terminados
- **Verificado por**: `frontend/src/pages/__pruebas__/hilo-durante-el-streaming.test.tsx`, caso «los mensajes terminados no se vuelven a analizar mientras llega la respuesta» (cuenta los análisis, no el tiempo)

#### Scenario: La burbuja en curso
- **WHEN** llegan los tokens de una respuesta
- **THEN** la burbuja en curso muestra, tras cada uno, el texto acumulado hasta ese token
- **Verificado por**: `hilo-durante-el-streaming.test.tsx`, caso «la burbuja en curso muestra cada token», y las e2e del chat con el modelo falso (`frontend/e2e/saludo-sin-historial.spec.ts`)

#### Scenario: Guarda invertida
- **WHEN** se quita el `memo`, o se memoriza con una comparación que ignora el texto
- **THEN** falla, respectivamente, el caso de los mensajes terminados o el de la burbuja en curso
- **Verificado por**: mutaciones M8 y M9 del diseño
