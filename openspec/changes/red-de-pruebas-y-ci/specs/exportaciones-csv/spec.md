## ADDED Requirements

### Requirement: Ninguna exportación CSV empieza sin clave de seudónimos
Las cuatro exportaciones CSV del panel (métricas, bitácora, cola de crisis y reportes) SHALL comprobar que existe la clave de seudónimos antes de abrir el flujo de respuesta, y SHALL responder con error sin enviar ninguna fila si no existe.

#### Scenario: Exportación sin clave
- **GIVEN** un entorno sin clave de seudónimos
- **WHEN** el administrador pide cualquiera de las cuatro exportaciones
- **THEN** la respuesta es un error y no contiene ninguna fila
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py::test_ninguna_exportacion_empieza_sin_clave` (parametrizada por ruta)

#### Scenario: Guarda invertida
- **WHEN** se quita la llamada a `exigir_clave()` de cualquiera de las cuatro rutas
- **THEN** falla el caso de esa ruta
- **Verificado por**: mutación M8 del diseño, una vez por ruta
