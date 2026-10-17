## ADDED Requirements

### Requirement: Crear o ascender a un administrador deja fila en la bitácora
Cuando `scripts/seed_admin.py` crea la cuenta de `ADMIN_EMAIL`, o asciende a administradora una cuenta que ya existía, SHALL escribir `grant_admin` como `system`, con `{source: "seed_admin", previous_role, new_account}`, en la misma transacción que el cambio. Si la cuenta ya era administradora, NO SHALL escribir nada. El SQL del runbook que retira a un administrador SHALL escribir su fila `disable_user` como `system` en la misma transacción que la deshabilita.

#### Scenario: Crear
- **WHEN** el seed no encuentra la cuenta de `ADMIN_EMAIL` y la crea
- **THEN** hay una sola fila `grant_admin`, con `previous_role` nulo y `new_account` verdadero, y apunta a la cuenta creada
- **Verificado por**: `backend/tests/test_seed_admin.py::TestAvisaYDejaFila::test_crear_deja_fila`

#### Scenario: Ascender
- **WHEN** la cuenta de `ADMIN_EMAIL` existe con otro rol
- **THEN** hay una sola fila `grant_admin`, con el rol anterior y `new_account` falso
- **Verificado por**: `backend/tests/test_seed_admin.py::TestAvisaYDejaFila::test_ascender_deja_fila`

#### Scenario: Nada que hacer
- **WHEN** la cuenta ya es administradora
- **THEN** no se escribe ninguna fila
- **Verificado por**: `backend/tests/test_seed_admin.py::test_una_cuenta_que_ya_existe_conserva_la_contrasena_del_panel`

#### Scenario: Guarda invertida
- **WHEN** el seed deja de escribir la fila al crear o al ascender
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 5
