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

### Requirement: Cada clave que se escribe en la bitácora está clasificada
Toda clave de `details` que el código escribe con `audit_log_action`, en `backend/app` o en `backend/scripts`, SHALL estar en exactamente una de tres listas de `audit_service.py`:
- `_CLAVES_IDENTIFICADORAS`: dicen quién es el actor, y se borran con su cuenta;
- `_CLAVES_SIN_DATOS_PERSONALES`: estados, recuentos, filtros, formatos, versiones;
- `_CLAVES_DE_TEXTO_LIBRE`: lo que el personal escribe sobre otra persona, gobernado por su retención.

Una llamada cuyo `details` no sea un literal SHALL estar en la lista de llamadas revisadas, con las claves que puede producir. Añadir una clave o una llamada sin clasificarla SHALL hacer fallar la suite, con el nombre de la clave y su `archivo:línea`.

#### Scenario: Todas las claves de hoy
- **WHEN** se recorren con AST todas las llamadas a `audit_log_action` de `backend/app` y `backend/scripts`
- **THEN** cada una de las claves escritas está en exactamente una de las tres listas
- **Verificado por**: `backend/tests/test_claves_de_la_bitacora.py::test_toda_clave_escrita_esta_clasificada` y `::test_ninguna_clave_esta_en_dos_listas`

#### Scenario: Una clave nueva sin clasificar
- **WHEN** una llamada escribe una clave que no está en ninguna lista
- **THEN** la prueba falla y su mensaje dice la clave y su `archivo:línea`
- **Verificado por**: `backend/tests/test_claves_de_la_bitacora.py::test_toda_clave_escrita_esta_clasificada`

#### Scenario: Las llamadas con un `details` no literal
- **WHEN** aparece una llamada con `details` calculado que no está en la lista de revisadas (hoy, `consent_service.py:175` y `config_router.py:121`)
- **THEN** la prueba falla nombrándola
- **Verificado por**: `backend/tests/test_claves_de_la_bitacora.py::test_las_llamadas_no_literales_son_las_revisadas`

#### Scenario: Guarda invertida
- **WHEN** se añade a una llamada una clave sin clasificar, se pone una clave en dos listas, o se añade una llamada con `details` no literal
- **THEN** falla la prueba del caso
- **Verificado por**: mutaciones M31, M32 y M33 del diseño

### Requirement: Las filas de la recuperación de contraseña llevan el rol de la cuenta
`POST /auth/forgot-password` y `POST /auth/reset-password` SHALL escribir `password_reset_requested` y `password_reset_completed` con `actor_role` igual al rol de la cuenta (`student`, `admin` o `clinical_reviewer`), y con la cuenta como `actor_id` y `target_id`. El rol SHALL salir de la cuenta que el servicio ya cargó, sin otra consulta. Si el correo no tiene cuenta, `forgot-password` no SHALL escribir ninguna fila, como hasta ahora.

#### Scenario: El personal pide un enlace y elige su contraseña
- **GIVEN** una cuenta de revisión clínica, o de administración
- **WHEN** pide un enlace de recuperación y lo usa para elegir su contraseña
- **THEN** las dos filas de la bitácora llevan su rol, y no `student`
- **Verificado por**: `backend/tests/test_contrasena_del_personal.py::test_pedir_un_enlace_queda_con_el_rol_de_la_cuenta` y `::test_restablecer_queda_con_el_rol_de_la_cuenta`

#### Scenario: Un correo sin cuenta
- **WHEN** se pide un enlace para un correo que no tiene cuenta
- **THEN** la respuesta es la de siempre y la bitácora no gana ninguna fila
- **Verificado por**: `backend/tests/test_contrasena_del_personal.py::test_un_correo_sin_cuenta_no_deja_fila`

#### Scenario: Guarda invertida
- **WHEN** una de las dos rutas vuelve a escribir `student` fijo, o escribe una fila sin cuenta
- **THEN** falla la prueba del caso
- **Verificado por**: mutaciones AR-M1, AR-M2 y AR-M3 (`tasks.md`, 13.1)

### Requirement: La limpieza al borrar una cuenta no compara correos en claro
Cuando una lectura de producción con el usuario de solo lectura confirme que ninguna fila de `audit_logs` guarda `email` en claro, y lo mismo en las bases locales, `anonimizar_bitacora` SHALL encontrar las filas de una cuenta solo por su identificador: como actor, o como destino de sus `user_login_failed`. No SHALL recibir el correo ni compararlo. `backend/scripts/enmascarar_correos_de_la_bitacora.sql` se conserva, y el runbook SHALL decir que se ejecute antes de reabrir el servicio si se restaura una copia anterior al 2026-09-23, el día en que se enmascararon en producción las filas escritas antes de R-1 (2026-09-22).

#### Scenario: La consulta de la limpieza
- **WHEN** se compila la consulta con la que `anonimizar_bitacora` busca las filas de una cuenta
- **THEN** filtra por `actor_id` y por `target_id` de los `user_login_failed`, y no compara `detail ->> 'email'`
- **Verificado por**: `backend/tests/test_bitacora_tras_eliminar_cuenta.py::test_la_limpieza_no_compara_correos`

#### Scenario: Lo que sigue limpiando
- **WHEN** se borra una cuenta con filas propias y con inicios de sesión fallidos contra ella
- **THEN** esas filas pierden sus claves identificadoras y su IP, como hasta ahora, por los dos caminos de borrado
- **Verificado por**: las pruebas existentes de `backend/tests/test_bitacora_tras_eliminar_cuenta.py`, que siguen en verde

#### Scenario: Antes de retirar el criterio
- **WHEN** el orquestador ejecuta en producción `SELECT count(*) FROM audit_logs WHERE detail ? 'email'`
- **THEN** el resultado es 0. Si no lo es, el criterio no se retira y se decide con el PO
- **Verificado por**: tarea 8.4

#### Scenario: Guarda invertida
- **WHEN** la limpieza vuelve a comparar el correo en claro
- **THEN** falla la prueba de la consulta
- **Verificado por**: mutación M34 del diseño

