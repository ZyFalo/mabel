## ADDED Requirements

### Requirement: Ningún texto del estudiante usa un color por debajo de 4,5:1
En las pantallas del estudiante, todo texto SHALL tener un contraste de al menos 4,5:1 sobre blanco y sobre papel (`--ink-50`). Los usos de tokens por debajo de ese umbral como `color` SHALL limitarse a una lista de excepciones justificadas en la propia prueba: controles deshabilitados, iconos con al menos 3:1 y marcadores de posición. `tokens-de-color.test.ts` SHALL medir los **usos** de los tokens en el código del estudiante, además de sus valores, y SHALL fallar ante cualquier uso nuevo fuera de la lista.

#### Scenario: Opciones del check-in no seleccionadas
- **WHEN** el estudiante ve las opciones de ánimo sin seleccionar
- **THEN** su texto cumple 4,5:1 sobre el fondo en que se pinta
- **Verificado por**: `frontend/src/test/tokens-de-color.test.ts`, caso «ningún texto del estudiante usa un token bajo 4,5:1», y `frontend/e2e/contraste-del-estudiante.spec.ts` (axe con `color-contrast` en Chromium)

#### Scenario: Fuerza de la contraseña y contacto tras rechazar el consentimiento
- **WHEN** se muestran las etiquetas «Regular», «Buena» o «Fuerte», o el texto de contacto de la pantalla de rechazo del consentimiento
- **THEN** cumplen 4,5:1
- **Verificado por**: los mismos dos

#### Scenario: Guarda invertida
- **WHEN** alguien vuelve a pintar texto con `var(--ink-400)`, `var(--warn-600)` o `var(--success-600)` fuera de la lista de excepciones
- **THEN** la prueba de usos falla y nombra el archivo
- **Verificado por**: mutaciones M10 y M11 del diseño
