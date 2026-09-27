## ADDED Requirements

### Requirement: La exportación de la bitácora no retiene una conexión mientras el navegador descarga
La exportación CSV de la bitácora SHALL confirmar la transacción después de leer cada lote y antes de emitir sus filas. Así ninguna transacción queda abierta mientras la respuesta espera a que el navegador descargue. Las filas del lote SHALL seguir legibles tras confirmar, porque la sesión no las expira (`expire_on_commit=False`), y el CSV SHALL salir completo.

#### Scenario: Varios lotes
- **GIVEN** una bitácora con más filas de las que caben en un lote
- **WHEN** la exportación emite cada fila del CSV
- **THEN** en ese momento la sesión de base de datos no tiene ninguna transacción abierta, y el CSV trae todas las filas
- **Verificado por**: `backend/tests/test_exportacion_suelta_la_conexion.py::test_la_bitacora_suelta_la_conexion_entre_lotes`, con el indicador `transaccion_abierta` de `FakeAsyncSession` (`backend/tests/support.py`)

#### Scenario: Guarda invertida
- **WHEN** se quita el `commit()` que sigue a la lectura de cada lote
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M16 del diseño
