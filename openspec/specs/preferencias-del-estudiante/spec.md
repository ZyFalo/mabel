# preferencias-del-estudiante Specification

## Purpose
TBD - created by archiving change pulido-del-estudiante. Update Purpose after archive.
## Requirements
### Requirement: Las preferencias retiradas no se guardan
`contrast`, `font_size` y `subtitles` se retiraron (decisiones 25 y 49). `PUT /preferences` SHALL quitarlas de `accessibility` antes de guardar, aunque un cliente las mande, y SHALL guardar intactas las demás claves (los tres interruptores de voz y cualquier otra).

#### Scenario: Un cliente viejo en caché las manda
- **WHEN** llega `accessibility` con `subtitles`, `font_size`, `contrast` y `voice_enabled`
- **THEN** se guarda solo `voice_enabled`
- **Verificado por**: `backend/tests/test_preferencias_retiradas.py`

#### Scenario: Guarda invertida
- **WHEN** el esquema vuelve a dejar pasar `subtitles`
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M15

### Requirement: Las filas que ya las tenían las pierden
La migración de solo datos `017_preferencias_retiradas` SHALL quitar `contrast`, `font_size` y `subtitles` de `preferences.accessibility` en toda fila que las tenga, sin tocar las demás claves, las filas sin ellas ni las de `accessibility` nulo, y SHALL poder ejecutarse dos veces con el mismo resultado. Su bajada NO SHALL reponer nada.

#### Scenario: Contra PostgreSQL
- **GIVEN** una fila con las tres claves y `voice_enabled`, otra sin ellas y otra con `accessibility` nulo
- **WHEN** se aplica la subida, dos veces
- **THEN** la primera fila conserva solo `voice_enabled` y las otras dos quedan iguales
- **Verificado por**: `backend/tests/postgres/test_preferencias_retiradas_en_postgres.py`

#### Scenario: Guarda invertida
- **WHEN** la migración deja de quitar `font_size`
- **THEN** cae `test_preferencias_retiradas.py` (que lee la sentencia de la migración)
- **Verificado por**: mutación D1E-M16

### Requirement: La interfaz no ofrece lo retirado
Ni Ajustes ni el onboarding SHALL mostrar alto contraste, tamaño de letra ni el interruptor de resaltar palabras, ni guardarlos.

#### Scenario: El onboarding guarda solo la voz
- **WHEN** un estudiante termina el onboarding
- **THEN** `accessibility` lleva solo `voice_enabled`, `voice_mode_enabled` y `tts_enabled`
- **Verificado por**: `frontend/src/pages/__pruebas__/resaltado-siempre.test.tsx`

