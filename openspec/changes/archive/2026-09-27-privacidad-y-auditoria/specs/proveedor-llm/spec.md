## ADDED Requirements

### Requirement: El nombre del motor solo lo ve quien pasa la guarda de administrador
`GET /api/v1/llm/health` SHALL seguir abierta a todo usuario autenticado, porque los estudiantes la usan para despertar el modelo, y SHALL quitar el nombre del motor (`provider`) de la respuesta a quien no sea administrador. La decisión de quién es administrador SHALL tomarse con la misma definición que usa `require_admin` (`is_admin` en `middleware/auth.py`), no con una copia del literal `"admin"`, para que un cambio en la guarda cambie también este filtro (A-9, decisión del PO del 2026-09-26: «usar las guardas igualmente»).

#### Scenario: Cada rol del esquema
- **WHEN** se comprueba cada rol que admite `users.role` (leídos del CHECK `chk_users_role`, así que un rol nuevo entra solo)
- **THEN** ese rol ve el motor si y solo si pasa `require_admin`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_ve_el_motor_quien_pasa_la_guarda_de_administrador`

#### Scenario: Guarda invertida
- **WHEN** el filtro vuelve a decidir con su propia condición y deja ver el motor a un rol que `require_admin` no admite
- **THEN** falla la prueba de ese rol
- **Verificado por**: mutación M13 del diseño
