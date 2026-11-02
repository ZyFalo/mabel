## ADDED Requirements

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
