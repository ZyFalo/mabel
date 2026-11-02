## MODIFIED Requirements

### Requirement: Toda variable declarada en la configuración se lee
`Settings` (`backend/app/core/config.py`) NO SHALL declarar un campo que ningún código lea fuera de `config.py`, ya sea directamente, a través de una propiedad de `Settings` que sí se lea fuera, o porque una ficha de motor lo nombra (`DelEntorno("X")` en `services/llm/motores.py`, que lo lee al usarse). Una variable que nada lee es peor que código muerto: quien opera producción la ajusta creyendo que hace algo.

#### Scenario: Recorrido de los campos declarados
- **GIVEN** los campos de `Settings.model_fields`
- **WHEN** se busca cada uno en `backend/app/`, `backend/scripts/` y `backend/alembic/`, fuera de `config.py`, en una propiedad de `Settings` que se lea fuera, o en un `DelEntorno` de una ficha
- **THEN** todos aparecen al menos una vez
- **Verificado por**: `backend/tests/test_configuracion.py::test_cada_variable_declarada_se_lee`

#### Scenario: Guarda invertida
- **WHEN** alguien vuelve a declarar `LLM_FLAVOR: str = "generic"` en `Settings`, o la ficha de Gemini escribe su tiempo de espera en vez de leer `GEMINI_TIMEOUT_MS`
- **THEN** la prueba anterior falla nombrando la variable
- **Verificado por**: mutación M1 del cambio `limpieza-previa` y C1-M17 del cambio `motores-declarados`
