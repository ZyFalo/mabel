# voz-de-mabel Specification

## Purpose
TBD - created by archiving change pulido-del-estudiante. Update Purpose after archive.
## Requirements
### Requirement: Una sola regla elige la voz de Mabel, femenina por defecto
La voz con la que Mabel habla SHALL elegirla una sola función, `elegirVoz`, que usan la reproducción (`useTts`) y «Probar voz» de Ajustes. SHALL preferir una voz en español de una lista de voces femeninas conocidas (primero de Colombia, luego del resto de Latinoamérica, luego de España, y las de calidad antes que las robóticas), y NO SHALL elegir una de la lista de masculinas conocidas mientras haya otra. Sin ninguna conocida, SHALL aplicar la regla anterior. No SHALL haber selector de voz, y el cliente NO SHALL leer ni escribir `tts_voice`.

#### Scenario: Chrome en un Mac
- **GIVEN** las voces de Chrome en macOS, con «Eddy (Español (México))» antes que «Paulina»
- **WHEN** se elige la voz
- **THEN** sale una femenina conocida, no Eddy
- **Verificado por**: `frontend/src/utils/__pruebas__/voz-de-mabel.test.tsx`

#### Scenario: Edge en Windows
- **GIVEN** las voces de Edge, con «Microsoft Alvaro Online (Natural) - Spanish (Spain)» primero y «Microsoft Salome Online (Natural) - Spanish (Colombia)» después
- **WHEN** se elige la voz
- **THEN** sale Salome
- **Verificado por**: `voz-de-mabel.test.tsx`

#### Scenario: «Probar voz» suena como Mabel
- **WHEN** el estudiante pulsa «Probar voz»
- **THEN** el enunciado lleva la misma voz, idioma, velocidad y tono que la reproducción
- **Verificado por**: `voz-de-mabel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** `elegirVoz` deja de preferir la femenina, o «Probar voz» vuelve a su propia regla
- **THEN** cae `voz-de-mabel.test.tsx`
- **Verificado por**: mutaciones D1E-M12 y D1E-M13

### Requirement: El chat resalta siempre la palabra que dice Mabel
Mientras Mabel lee una respuesta en el chat, SHALL resaltarse la palabra que pronuncia, siempre, como en el modo voz (decisión 49). No SHALL haber interruptor para apagarlo, ni en Ajustes ni en el onboarding.

#### Scenario: Una cuenta con `subtitles: false` guardado
- **GIVEN** una cuenta que guardó `subtitles: false` antes de la retirada
- **WHEN** Mabel lee una respuesta en el chat
- **THEN** la palabra que dice se resalta
- **Verificado por**: `frontend/src/pages/__pruebas__/resaltado-siempre.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el chat vuelve a leer `subtitles`
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M14

