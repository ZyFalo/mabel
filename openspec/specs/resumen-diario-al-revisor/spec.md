# resumen-diario-al-revisor Specification

## Purpose
TBD - created by archiving change resumen-diario-al-revisor. Update Purpose after archive.
## Requirements
### Requirement: El resumen diario cuenta lo mismo que el contador del menú y no sale con cero pendientes
El guion `backend/scripts/resumen_diario_al_revisor.py` SHALL contar los eventos de seguridad sin revisar con la misma regla que el contador del menú lateral (`GET /admin/safety-events/pending-count`): los eventos con `safety_events.status = 'active'`, de cualquier tipo, sin otro filtro. La regla SHALL estar definida una sola vez (`ESTADO_SIN_REVISAR` en `app/models/safety_event.py` y `SafetyEventRepository.count_sin_revisar()`), y el servicio del contador y el guion SHALL llamarla, sin repetirla. Con cero eventos sin revisar NO SHALL enviar ningún correo, ni siquiera uno que diga que no hay nada. Con uno o más SHALL enviar un correo a cada destinatario.

#### Scenario: Cero pendientes
- **GIVEN** que ningún evento está en `active`
- **WHEN** corre el guion dentro de la ventana de envío
- **THEN** no se envía ningún correo, la línea de registro dice «0 eventos sin revisar» y el guion sale con 0
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestCuandoSale::test_sin_pendientes_no_envia_nada`

#### Scenario: Con pendientes
- **GIVEN** tres eventos en `active` y dos cuentas de revisión clínica activas
- **WHEN** corre el guion dentro de la ventana de envío
- **THEN** se envían dos correos, cuyo asunto dice «Hay 3 eventos de seguridad sin revisar en Mabel»
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestCuandoSale::test_con_pendientes_envia_a_cada_cuenta_de_revision_clinica`

#### Scenario: Un solo pendiente
- **GIVEN** un evento en `active`
- **WHEN** corre el guion
- **THEN** el asunto dice «Hay 1 evento de seguridad sin revisar en Mabel», en singular
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestCuandoSale::test_un_solo_pendiente_va_en_singular`

#### Scenario: La regla es la del menú
- **WHEN** se compara el SQL de `SafetyEventRepository.count_sin_revisar()`, lo que usa `AdminSafetyEventsService.count_pending()` y lo que usa el guion
- **THEN** los tres son la misma consulta, `status = 'active'` y ningún otro filtro
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaRegla::test_la_regla_de_sin_revisar_es_la_del_contador_del_menu`

#### Scenario: La regla está escrita una sola vez
- **GIVEN** que `SafetyEventRepository.count_sin_revisar` devuelve un valor centinela
- **WHEN** se pregunta al servicio del menú y se corre el guion
- **THEN** los dos devuelven el centinela: ninguno repite el estado a mano
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaRegla::test_el_menu_y_el_correo_llaman_a_la_misma_regla`

#### Scenario: Contra PostgreSQL, los tres estados
- **GIVEN** en una base PostgreSQL desechable, eventos `active`, `reviewed` y `resolved`, entre ellos uno de tipo `user_report`
- **WHEN** se cuenta con la regla compartida
- **THEN** el número es el de los `active`, y es el mismo que da el servicio del menú
- **Verificado por**: `backend/tests/postgres/test_resumen_diario_en_postgres.py::test_cuenta_los_eventos_sin_revisar`

#### Scenario: Guarda invertida
- **WHEN** el guion envía con cero pendientes (B3-M1), la constante pasa a otro estado (B3-M2), o el servicio del menú o el guion vuelven a escribir el estado a mano (B3-M3, B3-M3b)
- **THEN** cae la prueba del caso afectado
- **Verificado por**: mutaciones B3-M1 a B3-M3b del diseño

### Requirement: Reciben el resumen las cuentas de revisión clínica activas, y nadie más
El guion SHALL enviar el correo a cada cuenta con `users.role = 'clinical_reviewer'`, `disabled_at IS NULL` y `deleted_at IS NULL`, de cualquier dominio de correo, con un correo por cuenta y ordenadas por correo. NO SHALL enviarlo a administradores, a estudiantes, ni a cuentas deshabilitadas o eliminadas. Solo SHALL leer de `users` las columnas `id`, `email` y `display_name`. Sin ninguna cuenta destinataria NO SHALL fallar: SHALL registrarlo y salir con 0.

#### Scenario: Solo la revisión clínica activa
- **GIVEN** en una base PostgreSQL desechable, dos cuentas de revisión clínica activas (una de otro dominio), una deshabilitada, una eliminada, un administrador y dos estudiantes, y eventos sin revisar
- **WHEN** corre el guion
- **THEN** salen dos correos, uno por cada cuenta de revisión clínica activa, y ninguno a las demás
- **Verificado por**: `backend/tests/postgres/test_resumen_diario_en_postgres.py::test_solo_reciben_las_cuentas_de_revision_clinica_activas`

#### Scenario: La consulta de destinatarios
- **WHEN** se compila la consulta que lee los destinatarios
- **THEN** filtra por el rol `clinical_reviewer`, `disabled_at IS NULL` y `deleted_at IS NULL`, y selecciona solo `id`, `email` y `display_name`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestQuienRecibe::test_la_consulta_pide_solo_revision_clinica_activa`

#### Scenario: Sin cuentas de revisión clínica
- **GIVEN** eventos sin revisar y ninguna cuenta de revisión clínica activa
- **WHEN** corre el guion
- **THEN** no envía nada, la línea de registro dice que no hay cuentas y el guion sale con 0
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestFallos::test_sin_cuentas_de_revision_clinica_no_falla_y_lo_registra`

#### Scenario: Un fallo con una cuenta no impide las demás
- **GIVEN** tres cuentas de revisión clínica y un envío que falla para la segunda
- **WHEN** corre el guion
- **THEN** la primera y la tercera reciben su correo, la línea de registro dice «enviado a 2 de 3» y el guion sale con 1
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestFallos::test_un_fallo_con_una_cuenta_no_impide_las_demas` y `::test_un_fallo_se_ve_en_el_codigo_de_salida`

#### Scenario: Guarda invertida
- **WHEN** la consulta no filtra por rol (B3-M4), no excluye las deshabilitadas (B3-M5) o las eliminadas (B3-M6), un fallo corta el recorrido (B3-M7), un fallo no cambia el código de salida (B3-M8) o la falta de cuentas hace fallar al guion (B3-M9)
- **THEN** cae la prueba del caso afectado, con el motivo
- **Verificado por**: mutaciones B3-M4 a B3-M9 del diseño

### Requirement: El correo no lleva datos del estudiante ni del evento, ni promete inmediatez
El correo SHALL llevar el recuento de eventos sin revisar, el nombre de quien lo recibe, un enlace a la bandeja (`{public_base_url}/admin/safety-events`) y los textos fijos de la plantilla, en texto y en HTML, y NO SHALL llevar nombres ni correos de estudiantes, mensajes ni notas, la gravedad, el tipo, el día o la hora de ningún evento, identificadores ni cuántas personas distintas hay detrás. Las únicas cifras del texto SHALL ser el recuento, la hora de envío y las del pie compartido de los correos (las líneas de crisis 106 y 123 y «24 horas»). El guion NO SHALL leer de `safety_events` nada que no sea el recuento. Todo valor interpolado en el HTML SHALL pasar por `_html`. El texto SHALL decir que el resumen llega una vez al día, que no es una alerta en tiempo real y que el panel es la fuente, y NO SHALL prometer inmediatez.

#### Scenario: Solo el recuento
- **WHEN** se genera el correo para 3 eventos
- **THEN** las cifras de su asunto, su texto y su HTML son 3, la hora de envío y las del pie compartido, y ninguna otra
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElCorreo::test_el_correo_no_lleva_mas_cifras_que_el_recuento`

#### Scenario: Ninguna consulta lee datos del evento
- **WHEN** corre el guion y se recogen las sentencias que emite
- **THEN** la única que toca `safety_events` es un `count(*)` filtrado por estado, y ninguna nombra `payload`, `created_at`, `user_id`, `session_id` ni `event_type`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLoQueLee::test_ninguna_consulta_lee_datos_del_evento`

#### Scenario: Contra datos de verdad
- **GIVEN** en una base PostgreSQL desechable, estudiantes con nombre y correo reconocibles y eventos cuyo `payload` lleva textos, identificadores y horas reconocibles
- **WHEN** corre el guion y se recogen los correos
- **THEN** ninguno de esos textos aparece en el asunto, el texto ni el HTML de ningún correo
- **Verificado por**: `backend/tests/postgres/test_resumen_diario_en_postgres.py::test_el_correo_no_lleva_nada_del_estudiante`

#### Scenario: El nombre de quien recibe se escapa
- **GIVEN** una cuenta de revisión clínica cuyo nombre es `<b>Ana</b> & «Co»`
- **WHEN** se genera el correo
- **THEN** el HTML no contiene la etiqueta viva y el nombre aparece escapado; el texto lo lleva tal cual
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElCorreo::test_el_nombre_de_quien_recibe_se_escapa`

#### Scenario: No promete inmediatez
- **WHEN** se lee el texto del correo
- **THEN** dice que llega una vez al día, que no es una alerta en tiempo real y que el panel es la fuente, y no contiene «al instante», «urgente» ni «inmediat»
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElCorreo::test_el_texto_no_promete_inmediatez`

#### Scenario: Guarda invertida
- **WHEN** la plantilla añade una cifra que no es el recuento (B3-M18), deja de escapar el nombre (B3-M19), promete inmediatez (B3-M20) o el guion lee una columna del evento (B3-M21)
- **THEN** cae la prueba del caso afectado, con un mensaje que cita la regla
- **Verificado por**: mutaciones B3-M18 a B3-M21 del diseño

### Requirement: El resumen sale a las 7:00 de Bogotá, y un despliegue no lo adelanta ni lo repite
El guion SHALL enviar solo entre las 07:00 y las 08:59 de Bogotá (`HORA_DE_ENVIO = 7` y dos horas de ventana). Fuera de la ventana NO SHALL consultar la base ni enviar nada: SHALL escribir su línea de registro y salir con 0. La hora SHALL medirse en la zona `America/Bogota`, no en UTC. Cada correo SHALL llevar una clave de idempotencia de Resend con el día de Bogotá, el id de la cuenta y el recuento, de modo que una segunda corrida del mismo día con el mismo recuento no lo duplique. Con `RESUMEN_DIARIO_FORZAR` en `1` o `true`, SHALL saltar la ventana y NO SHALL usar clave.

#### Scenario: Fuera de la ventana
- **GIVEN** la hora 02:00, 06:59, 09:00 o 14:00 de Bogotá, y eventos sin revisar
- **WHEN** corre el guion
- **THEN** no consulta la base, no envía nada, escribe «fuera de la ventana de envío» y sale con 0
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_fuera_de_la_ventana_no_se_consulta_ni_se_envia_nada`

#### Scenario: Dentro de la ventana, también con retraso
- **GIVEN** las 07:00, las 07:05 y las 08:59 de Bogotá, y eventos sin revisar
- **WHEN** corre el guion
- **THEN** envía los correos
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_dentro_de_la_ventana_envia_aunque_railway_se_retrase`

#### Scenario: La hora es la de Bogotá
- **GIVEN** las 07:00 UTC (las 02:00 en Bogotá) y las 12:00 UTC (las 07:00 en Bogotá)
- **WHEN** corre el guion
- **THEN** a las 07:00 UTC no envía y a las 12:00 UTC sí
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_la_ventana_se_mide_en_hora_de_bogota`

#### Scenario: Solo un sí explícito fuerza
- **GIVEN** las 14:00 de Bogotá, eventos sin revisar y `RESUMEN_DIARIO_FORZAR` con `0`, vacío, `no` o `2`
- **WHEN** corre el guion
- **THEN** la ventana se respeta y no se envía nada
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_solo_un_si_explicito_fuerza`

#### Scenario: La clave de idempotencia
- **WHEN** se envía a una cuenta con 3 eventos sin revisar el 2026-10-18
- **THEN** la clave es `resumen-diario-2026-10-18-{id de la cuenta}-3`, y con otro recuento es otra
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_la_clave_de_idempotencia_es_por_dia_cuenta_y_recuento`

#### Scenario: Comprobar el primer envío
- **GIVEN** `RESUMEN_DIARIO_FORZAR=1`, las 14:00 de Bogotá y eventos sin revisar
- **WHEN** corre el guion
- **THEN** envía sin clave de idempotencia, y la línea de registro dice que fue forzado
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLaVentana::test_forzar_salta_la_ventana_y_no_usa_clave`

#### Scenario: Guarda invertida
- **WHEN** la hora se mide en UTC (B3-M14), se quita la ventana (B3-M15), `RESUMEN_DIARIO_FORZAR` no hace nada (B3-M16) o fuerza con cualquier valor (B3-M30), se quita la clave (B3-M17), o la ventana se acorta (B3-M28, B3-M29)
- **THEN** cae la prueba del caso afectado
- **Verificado por**: mutaciones B3-M14 a B3-M17 y B3-M28 a B3-M30 del diseño

### Requirement: Cada corrida deja una línea de registro, un fallo no se tapa y no se escribe en la base
Cada corrida SHALL escribir en la salida estándar una única línea con el prefijo `[resumen_diario]` que diga qué pasó: fuera de ventana, cero pendientes, o cuántos eventos había y a cuántas cuentas se envió de cuántas. La línea NO SHALL llevar correos ni nombres. El guion SHALL salir con 1 si no pudo enviar algo que debía salir: un envío fallido, `RESEND_API_KEY` sin configurar con pendientes, `CANONICAL_HOST` sin configurar con pendientes (en cuyo caso NO SHALL enviar, para que el enlace no apunte a `localhost`) o un error de base de datos. El guion NO SHALL escribir en ninguna tabla, en particular ninguna fila de `audit_logs`.

#### Scenario: Una línea por corrida
- **WHEN** corre el guion en cada uno de sus casos (fuera de ventana, cero, enviado, parcial, sin cuentas)
- **THEN** la salida estándar tiene exactamente una línea, con el prefijo y el recuento o el motivo
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElRegistro::test_cada_corrida_deja_una_sola_linea`

#### Scenario: La línea no lleva datos de nadie
- **GIVEN** cuentas con correo y nombre reconocibles
- **WHEN** corre el guion
- **THEN** ni el correo ni el nombre aparecen en la salida estándar
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElRegistro::test_la_linea_no_lleva_correos_ni_nombres`

#### Scenario: La línea lleva el día de Bogotá
- **GIVEN** las 22:00 del 18 de octubre en Bogotá, que ya son las 03:00 UTC del 19
- **WHEN** corre el guion
- **THEN** la línea dice 2026-10-18, no 2026-10-19
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElRegistro::test_la_linea_dice_el_dia_de_bogota`

#### Scenario: Sin clave de Resend
- **GIVEN** eventos sin revisar, cuentas destinatarias y `RESEND_API_KEY` vacía
- **WHEN** corre el guion
- **THEN** no se envía nada, la línea dice «RESEND_API_KEY sin configurar» y sale con 1
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestFallos::test_sin_clave_de_resend_y_con_pendientes_sale_con_1`

#### Scenario: Sin dominio canónico
- **GIVEN** eventos sin revisar, cuentas destinatarias y `CANONICAL_HOST` vacío
- **WHEN** corre el guion
- **THEN** no se envía nada, la línea dice «CANONICAL_HOST sin configurar» y sale con 1
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestFallos::test_sin_dominio_canonico_no_envia_un_enlace_a_localhost`

#### Scenario: Error de base de datos
- **GIVEN** una base que no responde
- **WHEN** corre el guion dentro de la ventana
- **THEN** escribe el error en la salida de errores y sale con 1
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestFallos::test_un_error_de_base_de_datos_sale_con_1_y_lo_dice`

#### Scenario: No escribe en la base
- **WHEN** corre el guion en cada caso
- **THEN** no hace `add`, `commit` ni ninguna sentencia que no sea un `SELECT`, y no hay filas de `audit_logs`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestLoQueLee::test_no_escribe_nada`

#### Scenario: Guarda invertida
- **WHEN** desaparece la línea (B3-M12), la línea nombra un correo o un nombre (B3-M13), el guion envía sin `RESEND_API_KEY` o sin `CANONICAL_HOST` y sale con 0 (B3-M10, B3-M11), o escribe en la bitácora (B3-M22)
- **THEN** cae la prueba del caso afectado
- **Verificado por**: mutaciones B3-M10 a B3-M13 y B3-M22 del diseño

### Requirement: El resumen corre en su propio servicio cron, sin migrar y sin reiniciarse
`railway.resumen-diario.toml` SHALL configurar el servicio con `builder = "DOCKERFILE"`, `cronSchedule = "0 12 * * *"` (12:00 UTC, que es la `HORA_DE_ENVIO` del guion en Bogotá), `restartPolicyType = "NEVER"` y `startCommand = "python -m scripts.resumen_diario_al_revisor"` sin `alembic upgrade head`. Su cabecera SHALL decir cómo se crea el servicio (`Config Path`), qué tres variables lleva (`DATABASE_URL`, `RESEND_API_KEY`, `CANONICAL_HOST`) y qué no lleva, y cómo se comprueba el primer envío. La hora del `.toml` y la del guion SHALL poder cambiarse solo juntas: una prueba SHALL fallar si no coinciden.

#### Scenario: A las 7:00 de Bogotá
- **WHEN** se lee el `.toml` y se convierte la `HORA_DE_ENVIO` del guion a UTC
- **THEN** el `cronSchedule` es `0 {esa hora} * * *`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElServicio::test_el_cron_corre_a_las_7_de_bogota`

#### Scenario: Sin migrar y sin reintentos
- **WHEN** se lee el `.toml`
- **THEN** el `startCommand` es exactamente el del guion, sin `alembic`, y la política de reinicio es `NEVER`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElServicio::test_el_servicio_no_migra_ni_se_reinicia`

#### Scenario: La cabecera lleva los pasos
- **WHEN** se lee la cabecera del `.toml`
- **THEN** nombra el `Config Path` con el nombre del archivo, las tres variables y `RESUMEN_DIARIO_FORZAR`
- **Verificado por**: `backend/tests/test_resumen_diario_al_revisor.py::TestElServicio::test_la_cabecera_del_toml_lleva_los_pasos_del_po`

#### Scenario: Guarda invertida
- **WHEN** el `.toml` cambia la hora (B3-M23), la constante cambia sin el `.toml` (B3-M24), el `startCommand` vuelve a migrar (B3-M25) o el reinicio pasa a `ALWAYS` (B3-M26)
- **THEN** cae la prueba del caso afectado
- **Verificado por**: mutaciones B3-M23 a B3-M26 del diseño

