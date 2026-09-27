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

### Requirement: Arrancar con más de un proceso produce un aviso
Al arrancar, el `lifespan` de la aplicación SHALL registrar un aviso de nivel `WARNING` si `WEB_CONCURRENCY` pide más de un worker, explicando que los límites de intentos y el desbloqueo al recuperar la contraseña viven en la memoria de cada proceso. Con un solo proceso, o sin la variable, NO SHALL avisar. El aviso NO SHALL impedir el arranque.

#### Scenario: Dos workers configurados
- **GIVEN** `WEB_CONCURRENCY=2`
- **WHEN** arranca la aplicación
- **THEN** queda registrado un aviso que nombra los límites de intentos y el desbloqueo, y la aplicación arranca
- **Verificado por**: `backend/tests/test_aviso_de_varios_procesos.py::test_avisa_si_web_concurrency_pide_mas_de_un_worker`

#### Scenario: Un solo proceso
- **GIVEN** `WEB_CONCURRENCY` ausente o igual a 1
- **WHEN** arranca la aplicación
- **THEN** no se registra el aviso
- **Verificado por**: `backend/tests/test_aviso_de_varios_procesos.py::test_no_avisa_con_un_solo_proceso`

#### Scenario: Guarda invertida
- **WHEN** se quita el aviso o se invierte su condición
- **THEN** falla una de las dos pruebas anteriores
- **Verificado por**: mutación M8 del diseño

