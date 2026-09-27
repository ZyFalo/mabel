## ADDED Requirements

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
