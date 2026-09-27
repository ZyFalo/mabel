## ADDED Requirements

### Requirement: La base solo admite los tres roles
Las restricciones de PostgreSQL SHALL admitir `student`, `admin` y `clinical_reviewer` en `users.role` y en `audit_logs.actor_role`, y SHALL rechazar cualquier otro valor. Son las dos restricciones CHECK que ensanchó la migración 014 (D-29). `alembic check` no compara restricciones CHECK, así que las vigila esta prueba contra PostgreSQL.

#### Scenario: Los tres roles
- **GIVEN** la base migrada hasta `head`
- **WHEN** se inserta un usuario con cada uno de los tres roles, y una fila de bitácora con cada uno como `actor_role`
- **THEN** PostgreSQL acepta las seis inserciones
- **Verificado por**: `backend/tests/postgres/test_restricciones_en_postgres.py::test_la_base_admite_los_tres_roles_y_ninguno_mas`

#### Scenario: Un rol que no existe
- **GIVEN** la base migrada hasta `head`
- **WHEN** se inserta un usuario con el rol `superadmin`, o una fila de bitácora con ese `actor_role`
- **THEN** PostgreSQL la rechaza por la restricción
- **Verificado por**: `backend/tests/postgres/test_restricciones_en_postgres.py::test_la_base_admite_los_tres_roles_y_ninguno_mas`

#### Scenario: Guarda invertida
- **WHEN** en la base desechable se quita cualquiera de las dos restricciones CHECK, o se deja sin `clinical_reviewer`
- **THEN** la prueba falla
- **Verificado por**: mutación MB3 del diseño
