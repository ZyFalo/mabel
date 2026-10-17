# bitacora-de-auditoria Specification

## Purpose
Que la bitácora de auditoría se pueda leer y exportar entera y sin ambigüedad: su listado y su CSV tienen un orden total, por fecha e id. Nació en el cambio `privacidad-y-auditoria` (PER2-03).
## Requirements
### Requirement: El listado y el CSV de la bitácora tienen un orden total
`AuditLogRepository.list_with_filters` SHALL ordenar por `created_at` descendente y desempatar por `id` descendente. Así, recorrer todas las páginas, como hace la exportación CSV, SHALL entregar cada fila exactamente una vez aunque muchas compartan la misma marca de tiempo. Pasa siempre en las acciones en bloque, porque `now()` devuelve en PostgreSQL la hora de inicio de la transacción.

#### Scenario: La sentencia desempata
- **WHEN** se construye la consulta del listado con cualquier combinación de filtros
- **THEN** su `ORDER BY` es `created_at DESC, id DESC`
- **Verificado por**: `backend/tests/test_orden_de_la_bitacora.py::test_el_listado_desempata_por_id`

#### Scenario: Filas con la misma marca de tiempo
- **GIVEN** 250 filas con la misma `created_at` en una base PostgreSQL local
- **WHEN** se recorren las páginas de 100 en 100, como la exportación
- **THEN** se obtienen 250 ids distintos, sin repetidos ni ausentes
- **Verificado por**: reproducción contra Postgres local (tarea 5.3), porque los dobles de prueba no ejecutan `ORDER BY` ni `OFFSET`

#### Scenario: Guarda invertida
- **WHEN** se quita el desempate por `id`
- **THEN** falla `test_el_listado_desempata_por_id`, y la reproducción vuelve a dar repetidos o ausentes
- **Verificado por**: mutación M8 del diseño

### Requirement: El vocabulario de la bitácora es exactamente lo que se escribe
Toda acción de `ALLOWED_ACTIONS` (`backend/app/services/audit_service.py`) SHALL tener en el código al menos un escritor, es decir, una llamada a `audit_log_action` que la pase como `action`. Ninguna acción que se escriba SHALL quedar fuera de ese vocabulario. El filtro «Acción» de la Bitácora SHALL ofrecer solo acciones del vocabulario. Una acción sin escritor es una opción del filtro que siempre sale vacía, como salía `update_system_config` hasta el 2026-09-27 (MUE2-05). Una acción fuera del vocabulario llega a la base, pero el filtro no la ofrece nunca.

#### Scenario: Cada acción del vocabulario tiene quien la escriba
- **GIVEN** el AST de `backend/app/` y `backend/scripts/`
- **WHEN** se buscan las llamadas a `audit_log_action` y sus valores de `action`: una cadena, una rama de un `if` en línea, un nombre asignado, o el parámetro de un ayudante contado en sus llamadores
- **THEN** cada acción de `ALLOWED_ACTIONS` aparece
- **Verificado por**: `backend/tests/test_vocabulario_de_la_bitacora.py::test_cada_accion_del_vocabulario_tiene_quien_la_escriba`

#### Scenario: Nada se escribe fuera del vocabulario
- **WHEN** se reúnen las acciones que escribe el código
- **THEN** ninguna falta en `ALLOWED_ACTIONS`
- **Verificado por**: `backend/tests/test_vocabulario_de_la_bitacora.py::test_nada_escribe_una_accion_fuera_del_vocabulario`

#### Scenario: El filtro solo ofrece acciones del vocabulario
- **WHEN** se pinta la Bitácora y se leen las opciones del filtro «Acción»
- **THEN** cada una está en `ALLOWED_ACTIONS`, leído de `audit_service.py`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/filtro-de-acciones-de-la-bitacora.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se devuelve `update_system_config` al vocabulario o al filtro, o se renombra una acción escrita a un nombre fuera del vocabulario
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.2a, M-7.2c-filtro y R-10 (`tasks.md`, grupo 7)

### Requirement: La bitácora no le entrega al administrador el texto de una nota de revisión
En el listado de la bitácora, una fila de revisión de un evento escrita por revisión clínica SHALL llegar al administrador sin el texto de la nota: la clave `notes` de sus `details` se sustituye por `notes_present`, que dice si hubo nota. La que escribió un administrador SHALL entregarse. La fila guardada NO SHALL modificarse. El CSV de la bitácora no exporta `details`.

#### Scenario: El texto de la nota clínica no sale
- **GIVEN** una fila de revisión de un evento, de revisión clínica, cuya nota nombra a un estudiante
- **WHEN** el administrador lista la bitácora
- **THEN** la fila llega con `notes_present: true`, el nombre no aparece, y el estado y el estado anterior siguen ahí
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py::TestLasNotasDeLaRevision::test_el_texto_de_la_nota_clinica_no_sale`, `::test_dice_que_hubo_nota_y_conserva_lo_demas`

#### Scenario: Sin nota, lo dice
- **WHEN** la revisión se hizo sin nota, con una vacía o con una de solo espacios
- **THEN** la fila llega con `notes_present: false`
- **Verificado por**: `TestLasNotasDeLaRevision::test_sin_nota_lo_dice`

#### Scenario: Lo que no es una nota clínica no se toca
- **WHEN** la nota la escribió un administrador al marcar un evento, o es la de un reporte
- **THEN** llega con su texto
- **Verificado por**: `TestLasNotasDeLaRevision::test_la_nota_de_un_administrador_si_sale`, `::test_las_notas_de_un_reporte_no_se_tocan`

#### Scenario: Guardas invertidas
- **WHEN** el filtro deja pasar la nota clínica, u oculta también la del administrador
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M18 y A2-M19 (`tasks.md`, grupo 4)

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

