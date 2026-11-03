## ADDED Requirements

### Requirement: La clave primaria UUID se declara una sola vez
Los modelos cuya clave primaria es un UUID generado por la base SHALL heredarla de `UUIDMixin` (`app/models/base.py`). El mixin la declara como `UUID(as_uuid=True)`, `primary_key=True` y `server_default=text("gen_random_uuid()")`, y la coloca la primera entre las columnas (`sort_order=-1`).
- Ningún modelo SHALL repetir esa declaración.
- Quedan fuera `preferences`, cuya clave es `user_id`, y `system_config`, con clave de texto.
- Adoptar el mixin NO SHALL cambiar el esquema: el orden de las columnas de cada tabla sigue igual y `alembic check` no da diferencias.

#### Scenario: Los once modelos la heredan
- **WHEN** se recorren los modelos de `app/models/`
- **THEN** los once con clave UUID heredan `UUIDMixin` y ninguno declara su propio `id` (eran trece hasta que la migración 016 retiró `empathy_ratings` y `survey_responses`)
- **Verificado por**: `backend/tests/test_clave_primaria_uuid.py::test_los_modelos_con_clave_uuid_la_heredan`

#### Scenario: El orden de las columnas no cambia
- **WHEN** se lee `__table__.columns` de las trece tablas
- **THEN** el orden coincide con el guardado antes del cambio, con `id` la primera donde la hay
- **Verificado por**: `backend/tests/test_clave_primaria_uuid.py::test_el_orden_de_las_columnas_no_cambia`

#### Scenario: La definición es la de siempre
- **WHEN** se inspecciona la columna `id` de cualquiera de los once modelos
- **THEN** es `UUID(as_uuid=True)`, es la clave primaria y su valor por defecto lo pone el servidor con `gen_random_uuid()`
- **Verificado por**: `backend/tests/test_clave_primaria_uuid.py::test_la_clave_del_mixin_es_la_de_siempre`

#### Scenario: El esquema no cambia
- **GIVEN** el Postgres local con todas las migraciones aplicadas
- **WHEN** se ejecuta `alembic check`
- **THEN** no hay diferencias entre los modelos y la base
- **Verificado por**: la tarea 3.8 (`alembic upgrade head` y `alembic check` en una base desechable), y el job `postgres` del CI, que corre `alembic check` desde `ci-completo` (Q-3)

#### Scenario: Guarda invertida
- **WHEN** se quita `sort_order=-1`, se cambia el valor por defecto del servidor por uno de Python o un modelo vuelve a declarar su `id`
- **THEN** falla la prueba del caso
- **Verificado por**: mutaciones M23, M24 y M25 del diseño
