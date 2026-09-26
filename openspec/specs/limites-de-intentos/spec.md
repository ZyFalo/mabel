# limites-de-intentos Specification

## Purpose
Los límites por cuenta de inicio de sesión, recuperación de contraseña y llamadas al modelo (R-4), y sus excepciones. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).

## Requirements
### Requirement: El envío de mensajes consulta la detección de riesgo real antes de aplicar el límite
Al recibir un mensaje, el router SHALL preguntar a `ChatService.es_de_riesgo` si el texto tiene señales de riesgo. Un mensaje sin señales SHALL contar para el límite de llamadas al modelo, y uno con señales SHALL pasar siempre sin contar (decisión del PO del 2026-09-23).

#### Scenario: Mensaje sin riesgo con el cupo agotado
- **GIVEN** un estudiante que agotó su cupo de llamadas por minuto
- **WHEN** envía un mensaje sin señales de riesgo, evaluado por el `es_de_riesgo` real con el detector de pruebas
- **THEN** recibe 429
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestCableadoDelRiesgo::test_sin_riesgo_y_sin_cupo_recibe_429`

#### Scenario: Guarda invertida
- **WHEN** `es_de_riesgo` devuelve siempre `True`
- **THEN** la prueba anterior falla, porque el mensaje pasa sin límite
- **Verificado por**: mutación M9 del diseño

