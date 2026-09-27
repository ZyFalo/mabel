# historial-opcional Specification

## Purpose
Lo que Mabel genera y guarda cuando el estudiante apaga el historial (`save_history=false`). Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).

## Requirements
### Requirement: Sin historial no se genera título de la conversación
Cuando el estudiante tiene `save_history` apagado, el sistema NO SHALL llamar al modelo para titular la conversación ni enviar `topic_hint` en el evento de cierre: un título es un resumen de un contenido que el estudiante pidió no guardar.

#### Scenario: Primer intercambio sin historial
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** termina el primer intercambio de una conversación
- **THEN** no hay llamada de titulado y el evento `done` no trae `topic_hint`
- **Verificado por**: `backend/tests/test_titulo_sin_historial.py::test_sin_historial_no_se_genera_titulo`

#### Scenario: Guarda invertida
- **WHEN** se quita la condición `not save_history` de `_maybe_title_session`
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M10 del diseño

