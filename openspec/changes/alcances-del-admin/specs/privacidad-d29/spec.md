## ADDED Requirements

### Requirement: El administrador no recibe datos del check-in
Ninguna salida del administrador SHALL leer el check-in de una conversación: ni sus valores (`sessions.checkin_payload`) ni cuándo se respondió (`sessions.checkin_completed_at`). Eso incluye el Resumen, las cinco pestañas de Métricas y sus CSV. La pestaña Bienestar SHALL quedarse con la Satisfacción, que no es check-in. Los check-ins de la tesis SHALL salir de `backend/scripts/checkins_de_la_tesis.py`, una sola vez al cerrar el estudio, solo de quien entra entonces en la investigación, por participante con una etiqueta sorteada en cada ejecución, en orden, sin fechas y sin texto libre. Cada fila SHALL llevar la primera respuesta, «cómo llegó», y marcar si la persona la ajustó después o la respondió tarde.

#### Scenario: Ninguna consulta del administrador lee el check-in
- **GIVEN** una sesión de base de datos que guarda cada sentencia
- **WHEN** se piden el Resumen, las cinco pestañas de Métricas y los CSV de las cuatro pestañas que los tienen
- **THEN** ninguna sentencia nombra `checkin_payload` ni `checkin_completed_at`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestNingunaConsultaLeeElCheckin`

#### Scenario: El código del panel no nombra el check-in
- **WHEN** se leen los módulos de `backend/app/services/admin/` y `backend/app/routers/admin/`
- **THEN** ninguno nombra las columnas del check-in
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::test_el_codigo_del_panel_no_nombra_el_checkin`

#### Scenario: Lo que queda en Bienestar y en el Resumen
- **WHEN** se piden la pestaña Bienestar y el Resumen
- **THEN** Bienestar devuelve solo `session_rating_summary`, y el Resumen no lleva `mood_distribution_30d`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestLoQueQueda`

#### Scenario: Los check-ins de la tesis
- **WHEN** se lanza el script de los check-ins de la tesis
- **THEN** solo salen check-ins de quien entra en la investigación, sus columnas no llevan fechas ni identificadores, cada participante lleva una etiqueta sorteada y sus check-ins van en orden, con la primera respuesta y las marcas `editado` y `tardio`
- **Verificado por**: `backend/tests/test_checkins_de_la_tesis.py` y, con filas de verdad, `backend/tests/postgres/test_checkins_de_la_tesis_en_postgres.py`

#### Scenario: Guarda invertida
- **WHEN** vuelve una lectura del check-in al Resumen, a la pestaña Bienestar o a un CSV, o el script deja de filtrar por la investigación, o vuelve a sacar fechas, o deja de sortear las etiquetas
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupos 2 y 3

### Requirement: El correo de una cuenta solo cambia dentro del dominio institucional
`PATCH /admin/users/{id}/email` SHALL rechazar con 422 un correo que no sea de `INSTITUTIONAL_EMAIL_DOMAINS`, con el mismo validador que el registro. El panel NO SHALL dejar enviar un correo de otro dominio. El cambio SHALL seguir avisando a las dos direcciones, y su fila de la bitácora SHALL llevar los dos correos enmascarados.

#### Scenario: Un dominio de fuera
- **WHEN** el administrador pide cambiar el correo de un estudiante a una dirección de otro dominio
- **THEN** recibe 422, la cuenta conserva su correo y no se escribe ninguna fila
- **Verificado por**: `backend/tests/test_admin_cambio_de_correo.py::TestSoloElDominioInstitucional`

#### Scenario: El panel no lo deja enviar
- **WHEN** el administrador escribe en el diálogo un correo de otro dominio
- **THEN** el diálogo lo marca como error y el botón de enviar queda desactivado
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cambio-de-correo-institucional.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el esquema vuelve a admitir cualquier dominio, o el diálogo vuelve a dejar enviarlo
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 4

### Requirement: Cada cambio de rol se le avisa a la persona afectada, y solo a ella
Cuando el sistema cambia el rol de una cuenta, SHALL mandar un correo a esa cuenta y a ninguna otra, después de guardar el cambio. Eso ocurre al conceder o retirar el rol clínico desde el panel, al dar de alta una cuenta de revisión clínica y cuando el seed crea o asciende a un administrador. El correo SHALL decir qué puede hacer ahora la persona y qué hacer si no esperaba el cambio. NO SHALL llevar el motivo ni quién lo hizo. Un fallo del envío NO SHALL deshacer el cambio. Retirar a un administrador es un SQL (17d) que no puede mandar correo, y el runbook SHALL decirlo.

#### Scenario: Conceder y retirar el rol clínico
- **WHEN** el administrador concede o retira el rol clínico a una cuenta
- **THEN** sale un solo correo, a la dirección de esa cuenta, con el texto de su caso y sin el motivo
- **Verificado por**: `backend/tests/test_avisos_de_cambio_de_rol.py::TestDesdeElPanel`

#### Scenario: El seed crea o asciende a un administrador
- **WHEN** el seed crea la cuenta de `ADMIN_EMAIL`, o asciende la que ya existía
- **THEN** sale un solo correo, a esa dirección; si la cuenta ya era administradora, no sale ninguno
- **Verificado por**: `backend/tests/test_seed_admin.py::TestAvisaYDejaFila`

#### Scenario: Un correo que no sale
- **WHEN** el envío falla
- **THEN** el cambio de rol queda hecho y la respuesta es la misma
- **Verificado por**: `backend/tests/test_avisos_de_cambio_de_rol.py::TestDesdeElPanel::test_un_correo_que_no_sale_no_deshace_nada`

#### Scenario: Lo que el correo interpola va escapado
- **GIVEN** un nombre con marcas de HTML
- **WHEN** se arma cualquier plantilla de correo
- **THEN** el HTML lleva el nombre escapado
- **Verificado por**: `backend/tests/test_avisos_de_cambio_de_rol.py::test_las_plantillas_escapan_lo_que_interpolan`

#### Scenario: Guarda invertida
- **WHEN** se quita el aviso del panel o del seed, o el correo vuelve a llevar el motivo
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 5

### Requirement: La revisión clínica se da de alta desde el panel
`POST /admin/users/clinical-reviewers`, solo para el administrador, SHALL crear una cuenta con `role = "clinical_reviewer"` y sin una contraseña que alguien conozca, con el correo, el nombre y el motivo que recibe. Admite cualquier dominio de correo. En la misma transacción SHALL escribir `grant_clinical_reviewer` con `previous_role: null` y `new_account: true`, y SHALL crear un enlace para elegir contraseña que caduca a las 72 horas. Después SHALL mandar ese enlace a la persona y decir en la respuesta si el correo salió. Si el correo ya tiene cuenta, también cuando dos altas del mismo correo llegan a la vez, SHALL responder 409 sin crear nada. Usar un enlace para elegir contraseña SHALL dar por usados los demás enlaces abiertos de esa cuenta, y retirarle el rol clínico también.

#### Scenario: El alta
- **WHEN** el administrador da de alta a una persona con un correo de cualquier dominio
- **THEN** existe una cuenta de revisión clínica con ese correo, nadie puede iniciar sesión con ella hasta usar el enlace, hay una fila `grant_clinical_reviewer` con `new_account` y el motivo, y el enlace caduca a las 72 horas
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestElAlta`

#### Scenario: El enlace sirve para elegir la contraseña
- **WHEN** la persona abre el enlace y elige una contraseña
- **THEN** inicia sesión con ella y entra como revisión clínica
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestElAlta::test_el_enlace_sirve_para_elegir_la_contrasena`

#### Scenario: Un correo que ya tiene cuenta
- **WHEN** el correo pertenece a una cuenta, en mayúsculas o en minúsculas
- **THEN** responde 409 y no se crea nada ni se escribe ninguna fila
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestLasGuardas`

#### Scenario: Dos altas del mismo correo a la vez
- **WHEN** la base rechaza el INSERT porque otra alta del mismo correo se guardó antes
- **THEN** responde 409, no se guarda nada y no sale ningún correo
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestLasCarreras`

#### Scenario: El enlace deja de servir
- **WHEN** la persona elige su contraseña con otro enlace, o se le retira el rol clínico
- **THEN** los demás enlaces abiertos de la cuenta quedan usados, y los de otras cuentas no se tocan
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestElEnlaceDejaDeServir` y `::TestElAlta::test_el_enlace_sirve_para_elegir_la_contrasena`; con filas de verdad, `backend/tests/postgres/test_enlaces_de_contrasena_en_postgres.py`

#### Scenario: Solo el administrador
- **WHEN** lo pide un estudiante o la revisión clínica
- **THEN** responde 403
- **Verificado por**: `backend/tests/test_alta_de_revision_clinica.py::TestLasGuardas::test_solo_el_administrador`

#### Scenario: El panel
- **WHEN** el administrador usa «Dar de alta a revisión clínica» en Usuarios
- **THEN** el diálogo pide correo, nombre y motivo, y al terminar dice si el correo salió y abre la ficha de la cuenta nueva
- **Verificado por**: `frontend/src/components/admin/__pruebas__/alta-de-revision-clinica.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el alta deja de escribir su fila, o le pone a la cuenta una contraseña utilizable, o el enlace pasa a durar lo de la recuperación, o usar un enlace deja abiertos los demás, o retirar el rol no los cierra
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 6
