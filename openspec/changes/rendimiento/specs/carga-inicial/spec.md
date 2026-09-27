## ADDED Requirements

### Requirement: Las capas del avatar viajan optimizadas y conservan su dibujo
Las capas SVG de `frontend/public/avatar/capasAvatar/` SHALL guardarse optimizadas: ningún número con más de 2 decimales, y cada capa con el mismo `viewBox`, `width` y `height` que su exportación original. Esto último incluye los dos lienzos desiguales, 922×1174 en `bata.svg` y 912×1174 en `pelo.svg`. Lo que pide el avatar tal como lo pinta Home SHALL pesar como mucho 250 KiB con gzip. El dibujo compuesto de cada estado de `AvatarState` SHALL diferir del original en como mucho el 0,01 % de los píxeles, contando como distinto un píxel con una diferencia mayor que 16 sobre 255 en algún canal, a 190 px con densidad 2 y a 327 px con densidad 3.

#### Scenario: Peso de lo que pide Home
- **WHEN** se pinta `LayeredMabelAvatar` en reposo y sin `wordTick`, como en Home
- **THEN** la suma con gzip de los archivos que pide, las capas pintadas y lo que precargue, es como mucho de 250 KiB (hoy 810,5; con la optimización, 232,9)
- **Verificado por**: `frontend/src/components/voice/__pruebas__/peso-del-avatar.test.tsx`, caso «lo que pide Home pesa como mucho 250 KiB con gzip»

#### Scenario: Precisión
- **WHEN** se lee cualquiera de las 22 capas
- **THEN** ningún número tiene más de 2 decimales
- **Verificado por**: `peso-del-avatar.test.tsx`, caso «ninguna capa lleva coordenadas con más de dos decimales»

#### Scenario: Lienzo
- **WHEN** se lee cualquiera de las 22 capas
- **THEN** su `viewBox`, su `width` y su `height` son los de la tabla de la prueba, copiada de las exportaciones originales
- **Verificado por**: `peso-del-avatar.test.tsx`, caso «cada capa conserva su lienzo»

#### Scenario: Fidelidad del dibujo
- **GIVEN** las capas de antes de la optimización, sacadas de git, y las de después
- **WHEN** se compone cada uno de los ocho estados de `AvatarState`, y en `speaking` cada una de sus cinco bocas abiertas, a 190 px ×2 y a 327 px ×3
- **THEN** ninguna composición pasa del 0,01 % de píxeles distintos, y el PO aprueba a ojo las capturas de antes y después
- **Verificado por**: `frontend/scripts/comparar-capas-del-avatar.mjs`, ejecutado en la tarea 2.4, y la aprobación del PO en la 2.5

#### Scenario: Una capa nueva sin optimizar
- **GIVEN** el equipo entrega una capa exportada en crudo
- **WHEN** se añade sin pasar `npm run optimizar-avatar`
- **THEN** falla la prueba de precisión y, si la capa la pinta Home, también la de peso
- **Verificado por**: mutaciones M1 y M5 del diseño

#### Scenario: Guarda invertida
- **WHEN** una capa vuelve a su exportación original, se optimiza con otra precisión o pierde su `viewBox`
- **THEN** falla la prueba de precisión, la de peso o la del lienzo
- **Verificado por**: mutaciones M1, M4 y M5 del diseño

### Requirement: Home no precarga las bocas que no pinta
`LayeredMabelAvatar` SHALL precargar las bocas del habla y de las expresiones solo cuando recibe `wordTick`, que es la señal de que en esa pantalla Mabel habla, como en Chat y Voz. Sin `wordTick`, como en Home, SHALL pedir solo las capas que pinta. Una boca que Home necesite más tarde, como la de escuchar, SHALL pedirse al usarla.

#### Scenario: Home
- **WHEN** se pinta el avatar en `idle` sin `wordTick`
- **THEN** pide exactamente las 11 capas que pinta y ninguna boca más (hoy pide 20 archivos)
- **Verificado por**: `peso-del-avatar.test.tsx`, caso «en Home el avatar pide solo las capas que pinta»

#### Scenario: Chat y Voz
- **WHEN** se pinta el avatar con `wordTick`
- **THEN** además de sus capas precarga las 10 bocas, como hoy
- **Verificado por**: `peso-del-avatar.test.tsx`, caso «donde Mabel habla precarga las diez bocas»

#### Scenario: Escuchar en Home
- **GIVEN** el avatar de Home en reposo
- **WHEN** pasa a `listening`
- **THEN** pide `sonrisa.svg` en ese momento y la pinta
- **Verificado por**: `peso-del-avatar.test.tsx`, caso «en Home la boca de escuchar se pide al usarla»

#### Scenario: Guarda invertida
- **WHEN** la precarga vuelve a hacerse sin condición, o deja de hacerse donde Mabel habla
- **THEN** falla el caso de Home, o el de Chat y Voz
- **Verificado por**: mutaciones M2 y M3 del diseño
