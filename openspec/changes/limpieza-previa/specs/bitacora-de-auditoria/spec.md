## ADDED Requirements

### Requirement: El vocabulario de la bitácora es exactamente lo que se escribe
Toda acción de `ALLOWED_ACTIONS` (`backend/app/services/audit_service.py`) SHALL tener en el código al menos un escritor, es decir, una llamada a `audit_log_action` que la pase como `action`. Ninguna acción que se escriba SHALL quedar fuera de ese vocabulario. El filtro «Acción» de la Bitácora SHALL ofrecer solo acciones del vocabulario. Una acción sin escritor es una opción del filtro que siempre sale vacía, como salía `update_system_config` hasta el 2026-09-27 (MUE2-05). Una acción fuera del vocabulario llega a la base, pero el filtro no la ofrece nunca.

#### Scenario: Cada acción del vocabulario tiene quien la escriba
- **GIVEN** el AST de `backend/app/` y `backend/scripts/`
- **WHEN** se buscan las llamadas a `audit_log_action` y sus valores de `action`: una cadena, una rama de un `if` en línea, un nombre asignado, o el parámetro de un ayudante contado en sus llamadores
- **THEN** cada acción de `ALLOWED_ACTIONS` aparece
- **Verificado por**: `backend/tests/test_vocabulario_de_la_bitacora.py::test_cada_accion_del_vocabulario_tiene_quien_la_escriba`

#### Scenario: Nada se escribe fuera del vocabulario
- **WHEN** se reúnen las acciones que escribe el código
- **THEN** ninguna falta en `ALLOWED_ACTIONS`
- **Verificado por**: `backend/tests/test_vocabulario_de_la_bitacora.py::test_nada_escribe_una_accion_fuera_del_vocabulario`

#### Scenario: El filtro solo ofrece acciones del vocabulario
- **WHEN** se pinta la Bitácora y se leen las opciones del filtro «Acción»
- **THEN** cada una está en `ALLOWED_ACTIONS`, leído de `audit_service.py`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/filtro-de-acciones-de-la-bitacora.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se devuelve `update_system_config` al vocabulario o al filtro, o se renombra una acción escrita a un nombre fuera del vocabulario
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.2a, M-7.2c-filtro y R-10 (`tasks.md`, grupo 7)
