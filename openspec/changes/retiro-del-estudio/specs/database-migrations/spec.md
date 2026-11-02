## ADDED Requirements

### Requirement: La migración 016 retira las tablas del estudio y se puede deshacer
La migración `016_retiro_del_estudio` (`down_revision = "015_users_token_version"`) SHALL borrar `survey_responses` y `empathy_ratings` con `DROP TABLE` sin `CASCADE`, tras fijar `SET LOCAL lock_timeout`, de modo que una transacción larga sobre `users` o `messages` (a las que apuntan sus claves foráneas, y sobre las que el `DROP` toma `ACCESS EXCLUSIVE`) haga abortar la migración en vez de dejar el servicio en cola. Su bajada SHALL recrear las dos tablas **vacías** con la estructura exacta que la 015 les dejó (columnas, tipos, valores por defecto, CHECK, UNIQUE, índices —incluido el parcial `idx_survey_user`— y claves foráneas con su `ON DELETE`), para que `alembic downgrade base` siga funcionando y sus bajadas anteriores (`009`, `007`, `006` y la inicial) encuentren las tablas. La bajada NO devuelve los datos, y su cabecera lo SHALL decir.

La migración SHALL NOT tocar `users.cohort`, `session_ratings` ni `system_config` (incluido `study_lock_enabled`).

#### Scenario: Subir, bajar y volver a subir
- **GIVEN** una base desechable en la 015
- **WHEN** se aplica `alembic upgrade head`, `alembic downgrade -1` y `alembic upgrade head`, y se corre `alembic check` al final
- **THEN** la subida deja 14 tablas (13 del modelo y `alembic_version`) y la bajada deja las 16 de la 015; `alembic check` no encuentra diferencias
- **Verificado por**: el job de CI (`alembic upgrade head`, `check`, `downgrade base`, `upgrade head`, `check`; `backend/tests/test_integracion_continua.py` exige que el job las corra) y la corrida a mano del 2026-10-18 anotada en `tasks.md`

#### Scenario: La bajada deja el esquema como la 015
- **GIVEN** el `pg_dump -s` de una base en la 015
- **WHEN** se sube a la 016 y se baja a la 015
- **THEN** el `pg_dump -s` es idéntico, salvo las líneas de `\restrict`
- **Verificado por**: la corrida a mano del 2026-10-18 anotada en `tasks.md`

#### Scenario: La forma de la migración
- **WHEN** se lee `backend/alembic/versions/016_retiro_del_estudio.py`
- **THEN** su `down_revision` es la 015, su subida borra las dos tablas sin `CASCADE` tras un `lock_timeout`, y su bajada crea las dos con sus índices; el historial de Alembic tiene una sola cabeza
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestLaMigracion`

#### Scenario: Guarda invertida
- **WHEN** la 016 no borra una de las tablas, apunta a otra `down_revision`, no recrea una en la bajada, usa `CASCADE` o pierde el `lock_timeout`
- **THEN** cae la prueba de la forma de la migración
- **Verificado por**: mutaciones RE-M10 a RE-M14 de `design.md`
