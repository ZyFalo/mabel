# database-migrations Specification

## Purpose
Creada al archivar fase-1-infraestructura-bd (marzo-mayo de 2026). El 2026-09-26 se le dio el formato de especificación (seguía escrita como delta y OpenSpec no podía fusionar en ella los cambios que la amplían), sin revisar sus requisitos: lo viejo no se reconstruye (decisión del PO del 2026-09-25).
## Requirements
### Requirement: Alembic configuration
Alembic SHALL be configured within the `backend/` directory with async support and connection to PostgreSQL via the `DATABASE_URL` environment variable.

#### Scenario: Alembic initialization
- **WHEN** Alembic is initialized
- **THEN** `backend/alembic.ini` and `backend/alembic/` directory SHALL exist
- **THEN** `env.py` SHALL import all SQLAlchemy models and use async engine

#### Scenario: Environment variable for database URL
- **WHEN** Alembic runs a migration
- **THEN** it SHALL read `DATABASE_URL` from the `.env` file or environment
- **THEN** the URL format SHALL be `postgresql+asyncpg://user:password@host:port/database` (e.g., `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia`)

### Requirement: Initial migration creates complete schema
The first migration SHALL create all 13 tables with all constraints, indices, and extensions.

#### Scenario: pgcrypto extension
- **WHEN** the initial migration runs
- **THEN** it SHALL execute `CREATE EXTENSION IF NOT EXISTS pgcrypto` before creating tables

#### Scenario: All 13 tables created
- **WHEN** the initial migration is applied
- **THEN** the following tables SHALL exist: `users`, `consent_versions`, `consents`, `preferences`, `sessions`, `messages`, `message_reports`, `attachments`, `safety_events`, `password_reset_tokens`, `audit_logs`, `survey_responses`, `system_config`

#### Scenario: 13 CHECK constraints applied
- **WHEN** the migration completes
- **THEN** all 13 CHECK constraints from the DDL SHALL be active:
  1. `users.role` IN ('student', 'admin')
  2. `users.chk_users_disabled_reason` (disabled_at IS NULL OR disabled_reason IS NOT NULL)
  3. `consent_versions.status` IN ('draft', 'active', 'archived')
  4. `consents.scope` IN ('solo_uso', 'uso_mejora_anon')
  5. `preferences.preferred_chat_mode` IN ('chat', 'avatar')
  6. `messages.role` IN ('system', 'user', 'assistant')
  7. `message_reports.reason` IN ('hallucination', 'harmful', 'privacy', 'low_empathy', 'other')
  8. `message_reports.status` IN ('open', 'triaged', 'resolved', 'dismissed')
  9. `message_reports.severity` IS NULL OR (severity >= 1 AND severity <= 5)
  10. `attachments.kind` IN ('audio', 'image', 'doc')
  11. `safety_events.status` IN ('active', 'reviewed', 'resolved')
  12. `survey_responses.instrument` IN ('sus', 'empathy_rubric', 'wellbeing_pre', 'wellbeing_post')
  13. `survey_responses.phase` IN ('pre', 'post')

#### Scenario: 16 Foreign keys with correct ON DELETE behavior
- **WHEN** the migration completes
- **THEN** CASCADE FKs (8) SHALL exist for: `consents.user_id`, `preferences.user_id` (PK+FK), `sessions.user_id`, `messages.session_id`, `message_reports.message_id`, `message_reports.reporter_id`, `attachments.message_id`, `password_reset_tokens.user_id`
- **THEN** SET NULL FKs (7) SHALL exist for: `consent_versions.created_by`, `safety_events.user_id`, `safety_events.session_id`, `audit_logs.admin_id`, `survey_responses.user_id`, `survey_responses.imported_by`, `system_config.updated_by`
- **THEN** RESTRICT FK (1) SHALL exist for: `consents.consent_version_id`

#### Scenario: 20 explicit indices created
- **WHEN** the migration completes
- **THEN** all 20 explicit indices SHALL exist (see database-models spec for full list)
- **THEN** 4 partial indices SHALL have correct WHERE clauses: `idx_consent_versions_active`, `idx_messages_latency`, `idx_prt_token_active`, `idx_survey_user`
- **THEN** 1 partial UNIQUE index SHALL exist: `uq_sessions_user_active` WHERE ended_at IS NULL

#### Scenario: 7 UNIQUE constraints created
- **WHEN** the migration completes
- **THEN** all 7 UNIQUE constraints SHALL exist (see database-models spec for full list)

#### Scenario: Migration is reversible
- **WHEN** the migration is downgraded
- **THEN** all 13 tables SHALL be dropped in correct dependency order
- **THEN** the pgcrypto extension SHALL remain (not dropped, as other projects may use it)

### Requirement: Database creation script
A helper script SHALL exist to create the `mabel_ia` database if it doesn't exist.

#### Scenario: First-time setup
- **WHEN** a developer runs the setup script
- **THEN** the `mabel_ia` database SHALL be created in the local PostgreSQL instance
- **THEN** the pgcrypto extension SHALL be enabled in the new database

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

### Requirement: La migración 018 corrige la semilla de las líneas de crisis solo donde nadie la tocó
La migración `018_lineas_de_la_semilla` (`down_revision = "017_preferencias_retiradas"`) SHALL cambiar el valor de `system_config.sos_hotline_numbers` por las tres líneas nacionales con sus rótulos («Línea 106 — Apoyo psicológico», «Línea 123 — Emergencias», «Línea 155 — Mujeres víctimas de violencia») y su descripción por una con tildes, **únicamente si el valor es exactamente la semilla que sembró `a1b2c3d4e5f6`**. Si el valor es otro (el administrador lo cambió, o está vacío, como en producción), NO SHALL tocar la fila. Su bajada SHALL restaurar la semilla original con la misma condición sobre el valor corregido. NO SHALL reescribir la migración original, ni crear la fila si falta, ni tocar otra clave de `system_config`.

#### Scenario: Una instalación nueva recibe las líneas correctas
- **GIVEN** una base recién migrada hasta la `a1b2c3d4e5f6` (con la semilla vieja)
- **WHEN** se aplica la 018
- **THEN** `sos_hotline_numbers` son las tres líneas nacionales con sus rótulos y tildes, y los números son los de 106, 123 y 155
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_una_instalacion_nueva_recibe_las_lineas_correctas`

#### Scenario: Lo que alguien cambió no se toca
- **GIVEN** `sos_hotline_numbers` con otra lista, o vacía
- **WHEN** se aplica la 018
- **THEN** el valor, la descripción y `updated_at` no cambian
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_no_toca_lo_que_alguien_cambio` y `::test_no_toca_una_lista_vacia`

#### Scenario: La bajada restaura la semilla solo si sigue siendo la corregida
- **WHEN** se baja la 018
- **THEN** una semilla corregida vuelve a la original; una lista distinta se queda como está
- **Verificado por**: `backend/tests/postgres/test_semilla_de_lineas_en_postgres.py::test_la_bajada_restaura_solo_la_semilla_corregida`

#### Scenario: La semilla corregida es usable
- **WHEN** se leen los valores de la migración
- **THEN** cada número lo acepta `validate_sos_hotline_numbers`, cada rótulo lleva tildes donde corresponde, ninguno nombra a una entidad que no es la suya ni lleva marcador de «por definir», y nombran las tres líneas del prompt fijo
- **Verificado por**: `backend/tests/test_semilla_de_las_lineas.py::TestLaSemilla`

#### Scenario: Guarda invertida
- **WHEN** la semilla vuelve a llevar «Linea 106 ICBF» (C2-M24) o la 018 pisa el valor aunque se hubiera cambiado (C2-M25)
- **THEN** caen las pruebas anteriores
- **Verificado por**: mutaciones C2-M24 y C2-M25 de `design.md`

