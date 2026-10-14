## ADDED Requirements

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
