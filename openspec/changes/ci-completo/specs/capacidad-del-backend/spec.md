## ADDED Requirements

### Requirement: La retención de conexiones se vigila contra PostgreSQL en cada push
El job `postgres` del CI SHALL ejecutar en cada push una prueba contra PostgreSQL real. Esa prueba usa el motor y el pool de `app.core.database`. Con cinco mensajes simultáneos esperando al modelo, con historial y sin él, ninguna conexión del backend SHALL quedar `idle in transaction`. Cuando el modelo responda, los cinco mensajes SHALL terminar. Es la versión corta y determinista de la medición manual `backend/scripts/medir_pool_bajo_carga.py`, que sigue existiendo para las mediciones con volumen.

#### Scenario: Cinco mensajes a la vez mientras el modelo genera
- **GIVEN** cinco estudiantes con consentimiento, y un proveedor que se detiene al empezar a generar hasta que la prueba lo suelta
- **WHEN** envían un mensaje a la vez a través de la app real, y los cinco están generando
- **THEN** `pg_stat_activity` no muestra ninguna conexión a la base de pruebas `idle in transaction`, aparte de la que usa la propia prueba
- **AND** al soltar el proveedor, los cinco reciben su respuesta completa
- **Verificado por**: `backend/tests/postgres/test_conexiones_en_postgres.py::test_ninguna_conexion_queda_en_transaccion_mientras_el_modelo_genera` (parametrizada: `con-historial` y `sin-historial`)

#### Scenario: Guarda invertida
- **WHEN** se quita el `commit()` previo a `generate_stream` en `send_message`, o se vuelve a meter dentro de `if save_history:`
- **THEN** la prueba falla en los dos casos, o solo en `sin-historial`, y dice cuántas conexiones quedaron en una transacción
- **Verificado por**: mutaciones MR1 y MR2 del diseño
