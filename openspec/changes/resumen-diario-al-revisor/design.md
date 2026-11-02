## Context

Verificado el 2026-10-17 sobre `c8f7f43` (`release/testing`). Las rutas y líneas son de ese día; la tarea 1 las vuelve a comprobar antes de tocar nada.

**Qué es «sin revisar»**
- `safety_events.status` admite tres valores (`models/safety_event.py:23`): `active`, `reviewed` y `resolved`. El evento nace `active` (`server_default`, `:40`) y solo la persona de revisión lo mueve (`_ALLOWED_TRANSITIONS`, `safety_events_service.py:34-38`).
- El contador del menú lateral es `GET /admin/safety-events/pending-count` (`safety_events_router.py:94-109`, para el administrador y para revisión clínica). Llama a `AdminSafetyEventsService.count_pending()` (`safety_events_service.py:341-343`), que escribe a mano `count_by_status("active")`, y este cuenta `status = 'active'` sin ningún otro filtro (`safety_event_repository.py:165-175`). Incluye los eventos de tipo `user_report`, que nacen con cada reporte de una respuesta. El Resumen del panel lo cuenta aparte, con otra consulta (`metrics_service.py:340`), por razones suyas (grupo, investigación).
- El literal `"active"` está en tres sitios del código de eventos (el servicio, el orden de triaje del repositorio, `:42`, y las transiciones). No hay una constante.

**El correo**
- `EmailService` (`email_service.py:54-152`) manda por Resend con httpx. `send()` devuelve el id o `None` y nunca levanta; sin `RESEND_API_KEY` registra y devuelve `None`. Acepta una `idempotency_key` que viaja en la cabecera `Idempotency-Key` (`:117-120`). Enmascara el destinatario en sus registros (`_enmascarar`, `:34-51`).
- Las plantillas (`email_templates.py`) devuelven `(asunto, html, texto)`, escapan todo lo que interpolan con `_html` (`:68-74`) y comparten `_envoltorio`, `_boton` y `_PIE_EN_TEXTO`. El pie ya lleva las líneas de crisis y «Este es un mensaje automático».
- El enlace sale de `settings.public_base_url` (`config.py:91-105`): con `CANONICAL_HOST` vacío apunta a `http://localhost:5173`.

**El cron que ya existe**
- `railway.cron.toml` (servicio `cron-redact`): `0 3 * * *`, `restartPolicyType = "NEVER"`, y `startCommand = "alembic upgrade head && python -m scripts.redact_old_message_ids"` (`:36`, `:63`, `:67`). Su cabecera dice cómo se crea el servicio (`Config Path`) y que **Railway ejecuta el `startCommand` también en cada despliegue** (`:60-62`); el runbook lo repite como «by-design de Railway» (`DEPLOY_RUNBOOK.md` §5.3). Cada push a `master` redespliega todos los servicios del repositorio.
- `redact_old_message_ids.py` abre su propio motor, usa SQL con `text()` y no importa modelos, con `connect_args = {"timeout": 10, "command_timeout": 30}`. `seed_admin.py` es el modelo de un guion que importa `app.models`, abre una sesión, manda correos con `EmailService` y lee variables de entorno directamente (`ADMIN_RESET_PASSWORD`).
- `.dockerignore` deja pasar solo `__init__.py`, `seed_admin.py` y `redact_old_message_ids.py` (lista de permitidos, SEG2-03). `tests/test_despliegue.py` lo vigila con un comparador de las reglas de Docker, y su prueba `test_lo_que_ejecuta_produccion_esta_permitido` lee solo `Dockerfile` y `railway.cron.toml` (`:108-123`).

**La hora**
- Colombia es UTC-5 todo el año. 07:00 de Bogotá son las 12:00 UTC, y `app/core/fechas.py` ya define `BOGOTA = ZoneInfo("America/Bogota")`.

**La bitácora**
- Otro agente cierra a la vez el contrato de claves de `audit_log_action` (una prueba AST falla por cada acción o clave sin clasificar). Una acción nueva de este cambio entraría sin clasificar.

## Goals / Non-Goals

**Goals:**
- Que la persona de revisión clínica reciba, cada mañana con eventos pendientes, cuántos son, con un enlace al panel.
- Que el correo no lleve nada del estudiante ni del evento, y que una prueba lo fije por las dos puntas: lo que se lee de la base y lo que se escribe en el correo.
- Que un despliegue no mande correos fuera de hora ni duplique el de la mañana.
- Que un día en que algo no salió deje rastro: una línea en el registro y una corrida fallida en Railway.
- Una sola definición de «sin revisar», usada por el menú y por el correo.
- Pasos exactos para que el PO cree el servicio y compruebe el primer envío.

**Non-Goals:**
- Una alerta inmediata ni un reintento al fallar (el riesgo está aceptado, §3 del plan).
- Un recuento por gravedad, por día o por persona.
- Avisar a otros roles, ni una hora por cuenta.
- Guardar en la base que ya se mandó hoy.
- Escribir la guía del revisor.

## Decisions

### D1. «Sin revisar» es `status = 'active'`, definido una sola vez

El correo cuenta lo mismo que el contador del menú: `SafetyEventRepository.count_sin_revisar()`, que usa la constante `ESTADO_SIN_REVISAR = "active"` de `models/safety_event.py` (donde ya vive `TIPO_DE_REPORTE`). `AdminSafetyEventsService.count_pending()` pasa a llamarlo, y el guion también. Cuenta todos los tipos de evento, incluido `user_report`, como el menú: quien abre el panel tiene que encontrar en la bandeja tantos eventos como el correo dijo.

- **Alternativa descartada: repetir `status == 'active'` en el guion.** Es lo más corto, y la próxima vez que cambie el significado de «pendiente» (un cuarto estado, por ejemplo) el menú y el correo dirían números distintos sin que nada fallara.
- **Alternativa descartada: llamar al servicio `AdminSafetyEventsService.count_pending()` desde el guion.** Funciona, pero el guion tendría que construir un servicio de administración entero (con su sesión, su bitácora y sus esquemas) para un `COUNT`. El repositorio es la capa de acceso a datos, y es donde la regla cabe.
- **Alternativa descartada: usar el recuento del Resumen** (`metrics_service.py:340`). Ese lleva sus propios filtros por grupo y por investigación, y por decisión 33 (A3a) cuenta cada evento. No es el contador del menú, y el correo tiene que decir lo que el menú dice. No se toca: cambiarlo no pertenece a este cambio.

### D2. Reciben las cuentas `clinical_reviewer` activas, de cualquier dominio, y nadie más

```
users.role = 'clinical_reviewer' AND users.disabled_at IS NULL AND users.deleted_at IS NULL
```

Se leen solo `id`, `email` y `display_name`, ordenadas por correo. No se carga la fila del modelo: así el guion no depende de columnas que una migración todavía no aplicada pudiera no tener, y no arrastra datos que no necesita.

- **No recibe un administrador.** El plan dice «la persona de revisión clínica» (fila 11). El correo es una señal para quien atiende; el administrador ve el mismo contador en el menú del panel.
- **Una cuenta deshabilitada no recibe nada**, como no puede entrar. Una con `deleted_at` tampoco (la columna está reservada, pero `AuthService.forgot_password` ya la trata como inexistente).
- **Una cuenta recién dada de alta**, que todavía no eligió contraseña (decisión 36), sí recibe: está activa y su correo es el que el administrador escribió. El correo del alta y el resumen son independientes.
- **Una dirección por cuenta**: un correo por cuenta, no una copia oculta a todas. Cada una ve su nombre y no sabe quién más lo recibe.

### D3. El contenido: el recuento, el enlace, y lo que el correo no es

Asunto: «Hay 3 eventos de seguridad sin revisar en Mabel» («Hay 1 evento…» en singular). Cuerpo: un saludo con el nombre de quien lo recibe (el suyo, no el de nadie más), el recuento, un botón «Abrir la bandeja» hacia `{public_base_url}/admin/safety-events` y un recuadro:

> Este resumen llega una vez al día, a las 7:00 (hora de Bogotá), y solo cuando hay eventos sin revisar. No es una alerta en tiempo real: un evento puede esperar hasta un día. El panel es la fuente: si no recibes este correo, no significa que no haya eventos.

- **Lo que no lleva**: nombres ni correos de estudiantes, mensajes ni notas, gravedad, tipo, día ni hora de un evento, identificadores, ni cuántas personas distintas hay detrás. Una prueba lo comprueba con el correo generado (un conjunto de cifras permitidas y un conjunto de palabras prohibidas) y otra con las consultas que el guion emite.
- **Lo que dice sobre la espera** repite el riesgo aceptado sin disimularlo y no lo mitiga: no promete inmediatez ni dice «urgente».
- **El pie** es el compartido, con las líneas de crisis. Es un servicio de salud mental y el correo puede abrirse en un mal momento.
- **Alternativa descartada: un `<table>` de recuento por gravedad.** Daría más señal a quien lee y rompe la regla de la fila 11 («ningún dato»). La gravedad de los eventos de un día, cruzada con quién conversó ese día (que el administrador ve en Usuarios), es el vector que A2 cerró; el correo no lo reabre aunque el destinatario sea revisión clínica, porque un correo sale de la plataforma y se queda en un buzón.

### D4. Un servicio cron nuevo, con su `.toml`

`railway.resumen-diario.toml`: `builder = "DOCKERFILE"`, `cronSchedule = "0 12 * * *"`, `restartPolicyType = "NEVER"` y `startCommand = "python -m scripts.resumen_diario_al_revisor"`. El servicio se llama `cron-resumen` en Railway, por el nombre del existente.

- **Alternativa descartada: una segunda ranura en `cron-redact`.** Railway admite un solo `cronSchedule` por servicio.
- **Alternativa descartada: un planificador dentro del web** (APScheduler o similar). El web puede reiniciarse a las 6:59, y con más de un proceso mandaría varios correos; el límite de procesos del web ya es una restricción conocida (`CLAUDE.md`, R-4). Un cron de Railway es el mecanismo que el proyecto ya usa.
- **Alternativa descartada: GitHub Actions con `schedule`.** Necesitaría la URL de la base de producción y la clave de Resend como secretos del repositorio, fuera de Railway, y su cron no tiene precisión (a veces se retrasa media hora).
- **Alternativa descartada: una ruta HTTP del web que dispare el envío, llamada desde un planificador externo.** Es una puerta nueva con un secreto compartido por cada mañana.
- **Por qué `0 12 * * *`:** Railway programa en UTC, Colombia no tiene horario de verano, y el guion lleva la hora de Bogotá como constante (`HORA_DE_ENVIO = 7`). Una prueba exige que el `.toml` y la constante digan lo mismo, para que cambiar una y olvidar la otra no se note solo al día siguiente.

### D5. El servicio no corre `alembic upgrade head`

`redact_old_message_ids` antepone la migración «contra el día-0 race»: que el cron arranque antes de que el web termine la primera migración. Aquí no aplica, y migrar desde un tercer servicio es peor:

- **El servicio solo lee.** Cuenta filas de `safety_events` y lee tres columnas de `users` que existen desde las primeras migraciones. Si el esquema todavía no está al día en una corrida de despliegue (el web migra en su `CMD`), esa corrida está fuera de la ventana de envío (D6) y termina sin consultar nada.
- **Migrar desde tres servicios a la vez añade una carrera.** Un push a `master` redespliega el web y los dos crons al mismo tiempo. Con una migración pendiente, tres procesos ejecutarían el mismo DDL: Alembic no toma un cerrojo, y el que llega segundo falla con «ya existe» o duplica el paso. Con dos servicios ya existe ese riesgo; no se amplía.
- **El guion elige sus columnas** (`select(User.id, User.email, User.display_name)`), así que no depende de que cada columna del modelo exista en la base.

La alternativa —copiar el `startCommand` del otro— se descarta por lo anterior, y una prueba fija que el nuevo no migra, para que nadie lo «arregle» copiando el de al lado.

### D6. Un despliegue no manda el correo fuera de hora ni lo repite

Dos defensas, porque Railway ejecuta el `startCommand` en cada despliegue y se despliega varias veces al día durante el cierre:

1. **Ventana de envío: de las 07:00 a las 08:59 de Bogotá.** Fuera de ella el guion no consulta nada: escribe una línea («fuera de la ventana de envío») y sale con 0. Dos horas, y no el minuto exacto, porque Railway puede arrancar el contenedor unos minutos tarde y un retraso no debe costar el correo del día.
2. **Clave de idempotencia de Resend por día, cuenta y recuento**: `resumen-diario-{día de Bogotá}-{id de la cuenta}-{recuento}`. Una segunda corrida dentro de la ventana (un despliegue a las 7:30) con el mismo recuento no duplica el correo, porque Resend devuelve el id del primero. Si el recuento cambió, la clave es otra y sale un segundo correo con la cifra nueva; eso es correcto, y evita que Resend responda 409 por mandar un cuerpo distinto con la misma clave.
3. **`RESUMEN_DIARIO_FORZAR=1`** salta la ventana, y entonces no usa clave. Es para que el PO compruebe el primer envío sin esperar a las 7:00 (un redespliegue del servicio, con la variable puesta una vez y quitada después, como `ADMIN_RESET_PASSWORD`). Un envío forzado no gasta la clave del día: no impide el de las 7:00.

- **Alternativa descartada: sin defensas, confiando en que Railway no corre el `startCommand` al desplegar.** Contradice el runbook, y el coste de equivocarse es un correo a cada despliegue.
- **Alternativa descartada: guardar en la base la fecha del último envío** (`system_config` o una tabla). Es una escritura y, para una tabla, una migración, para algo que Resend ya resuelve con una cabecera. Y escribir en `system_config` desde un cron lo mezcla con la configuración que edita el administrador.
- **Alternativa descartada: comparar la hora exacta (`hour == 7 and minute < 5`).** Un retraso de diez minutos pierde el correo sin dejar nada.
- Si Railway **no** ejecutara el `startCommand` en los despliegues, la ventana nunca se ejercitaría y no estorba.

### D7. Códigos de salida y la línea de registro

Cada corrida escribe **una** línea en la salida estándar, con el prefijo `[resumen_diario]`, y sale así:

| Caso | Línea (resumida) | Salida |
|---|---|---|
| Fuera de la ventana | «fuera de la ventana de envío (07:00–08:59 de Bogotá); no se consulta nada» | 0 |
| Sin pendientes | «2026-10-18: 0 eventos sin revisar; no se envía nada» | 0 |
| Pendientes y todo salió | «2026-10-18: 3 eventos sin revisar; correo enviado a 2 de 2 cuentas de revisión clínica» | 0 |
| Pendientes y alguna falló | «…enviado a 1 de 2 cuentas de revisión clínica (1 sin enviar)» | **1** |
| Pendientes y ninguna cuenta | «…no hay ninguna cuenta de revisión clínica activa; no se envía» | 0 |
| Pendientes y sin `RESEND_API_KEY` | «…RESEND_API_KEY sin configurar; no se envió nada» | **1** |
| Pendientes y sin `CANONICAL_HOST` | «…CANONICAL_HOST sin configurar; el enlace apuntaría a localhost; no se envió nada» | **1** |
| Error de base de datos | «ERROR: …» (en `stderr`) | **1** |

La línea lleva el recuento y las cuentas contadas, ningún correo ni nombre. Los registros de `EmailService` (con el destinatario enmascarado) salen aparte, con `logging` hacia la salida estándar.

- **Por qué un código distinto de cero.** El riesgo aceptado dice que un fallo del envío se confunde con un día sin pendientes. Una corrida que termina con 1 aparece en Railway como fallida (Deployments → estado), y se ve sin abrir el registro. No cambia la decisión del PO —no hay reintento, `restartPolicyType = "NEVER"`— solo le da otro lugar donde verse.
- **Por qué sin cuentas sale con 0.** La instrucción de este cambio es que no falle. Es el estado de un piloto antes del alta de la persona de revisión, y lo registra.
- **Por qué sin clave o sin host sí falla.** Con pendientes y sin poder mandar un enlace que funcione, el servicio no cumple su único trabajo, y es una configuración que el PO puede arreglar. Sin pendientes no se comprueba: «con 0 no sale nada».

### D8. Variables: tres, y ninguna más

| Variable | Para qué | Si falta |
|---|---|---|
| `DATABASE_URL` | contar eventos y leer las cuentas de revisión | el guion sale con 1 |
| `RESEND_API_KEY` | mandar | sale con 1 si había pendientes (D7) |
| `CANONICAL_HOST` | el enlace al panel (`soymabel.com`) | sale con 1 si había pendientes (D7) |

`EMAIL_FROM` y `EMAIL_REPLY_TO` tienen en `config.py` los valores de producción (`Mabel IA <no-reply@soymabel.com>`), y `EMAIL_TIMEOUT_MS`, 10 s. Ni `JWT_SECRET`, ni `LLM_*`, ni `ADMIN_*`. Las tres se añaden como referencias de las variables del web en el panel de Railway, que es como el runbook ya hace con `DATABASE_URL`. `RESUMEN_DIARIO_FORZAR` no está en `Settings`: se lee de `os.environ` como `ADMIN_RESET_PASSWORD`, porque es de un solo uso y nada más la lee; `test_configuracion.py` exige que cada campo de `Settings` lo lea algo.

### D9. Nada en la bitácora

El guion no importa `audit_log_action` ni escribe en ninguna tabla. Leer un recuento no es consultar la identidad de un estudiante (esa fila, `view_student_identity`, la escribe el panel cuando la persona abre la ficha), y la acción nueva entraría en el contrato de claves que otro agente cierra a la vez. **Alternativa descartada**: una fila `send_daily_digest` por día. Se reconsidera si el PO la pide, junto con su clasificación en el contrato.

### D10. La plantilla es una función más de `email_templates.py`

`resumen_diario_de_eventos(*, nombre, pendientes, enlace, hora_de_envio) -> (asunto, html, texto)`, con `_envoltorio`, `_boton` y `_html` como las demás. La hora se pasa como argumento desde la constante del guion, para que el texto no repita el número aparte. Todo lo que se interpola pasa por `_html`: el nombre lo escribe el administrador en el alta.

### D11. Las consultas, a la medida de lo que se necesita

El guion abre su propio motor (`create_async_engine` con `connect_args = {"timeout": 10, "command_timeout": 30}`, como el otro cron), lee dentro de una sesión y la **cierra antes de mandar los correos**, para no tener una conexión del pool abierta durante la red. Importa `app.models` entero, como `seed_admin.py`, para que los mapeadores se resuelvan.

## Risks / Trade-offs

- **[Un evento grave espera hasta 24 horas]** → Aceptado (§3 del plan, fila 11). El correo no lo agrava ni lo mitiga, y sus textos lo dicen (D3). El panel SOS del estudiante se abre al instante.
- **[Un fallo del envío se confunde con un día sin pendientes]** → Aceptado. Lo acotan la línea diaria, el código de salida 1 (D7), que Railway enseña como corrida fallida, y la guía del revisor.
- **[Rebote o buzón equivocado]** → Resend acepta el envío y el rebote llega después; el guion no lo ve. Lo detecta quien mira el panel de Resend, y la guía dice que el panel es la fuente.
- **[Correos por despliegue]** → D6: ventana y clave. La prueba usa la hora de las 14:00.
- **[Railway retrasa o se salta la ranura]** → La ventana de dos horas cubre un retraso. Una ranura que Railway no dispara no deja ninguna línea; es el caso «sin línea», que el runbook enseña a distinguir (si falta la línea del día, el servicio no corrió).
- **[Dos servicios migran a la vez]** → D5: este no migra.
- **[El enlace sale a `localhost`]** → D7: sin `CANONICAL_HOST` no se envía y sale con 1.
- **[El cambio de regla de «pendiente» deja el menú y el correo en desacuerdo]** → D1: una sola definición, y una prueba que fija que el servicio y el guion la comparten.
- **[Alguien añade al correo un dato del evento «porque ayuda»]** → Las pruebas de D3 (cifras permitidas, palabras prohibidas, columnas leídas) fallan con un mensaje que cita la regla y la fila 11.
- **[El recuento en sí informa de que hay riesgo en curso]** → Va a la persona que ya ve todos los eventos con nombre. El buzón es el riesgo de cualquier correo; por eso no lleva nada más.
- **[Un redespliegue manual a las 7:30 duplica]** → D6, clave por día, cuenta y recuento.
- **[`RESUMEN_DIARIO_FORZAR` se queda puesta]** → Solo salta la ventana: sigue sin mandar nada con 0 pendientes, pero mandaría un correo por cada despliegue con pendientes. El runbook manda quitarla, y el guion lo escribe en la línea cuando está activa.

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite completa (`PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, y las de `tests/postgres/` con una base desechable). Se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| B3-M1 | El guion envía aunque haya 0 pendientes (deja de comprobar el cero y lee las cuentas siempre) | `tests/test_resumen_diario_al_revisor.py::TestCuandoSale::test_sin_pendientes_no_envia_nada` |
| B3-M2 | `ESTADO_SIN_REVISAR` pasa a `"reviewed"` | `::TestLaRegla::test_la_regla_de_sin_revisar_es_la_del_contador_del_menu` y `tests/postgres/test_resumen_diario_en_postgres.py::test_cuenta_los_eventos_sin_revisar` |
| B3-M3 | `count_pending` vuelve a escribir `count_by_status("active")` a mano | `::TestLaRegla::test_el_menu_y_el_correo_llaman_a_la_misma_regla` (con la misma consulta, la otra prueba no lo vería) |
| B3-M3b | El guion escribe `count_by_status("active")` en vez de llamar a la regla compartida | ídem |
| B3-M4 | La consulta de destinatarios no filtra por rol | `::TestQuienRecibe::test_la_consulta_pide_solo_revision_clinica_activa` y `…en_postgres.py::test_solo_reciben_las_cuentas_de_revision_clinica_activas` |
| B3-M5 | La consulta de destinatarios no excluye las deshabilitadas | ídem |
| B3-M6 | La consulta de destinatarios no excluye las eliminadas | ídem |
| B3-M7 | Un fallo con una cuenta corta el recorrido | `::TestFallos::test_un_fallo_con_una_cuenta_no_impide_las_demas` |
| B3-M8 | El fallo no cambia el código de salida | `::TestFallos::test_un_fallo_se_ve_en_el_codigo_de_salida` |
| B3-M9 | Sin cuentas de revisión clínica, el guion falla | `::TestFallos::test_sin_cuentas_de_revision_clinica_no_falla_y_lo_registra` |
| B3-M10 | Sin `RESEND_API_KEY` y con pendientes, sale con 0 | `::TestFallos::test_sin_clave_de_resend_y_con_pendientes_sale_con_1` |
| B3-M11 | Sin `CANONICAL_HOST` envía un enlace a `localhost` | `::TestFallos::test_sin_dominio_canonico_no_envia_un_enlace_a_localhost` |
| B3-M12 | Desaparece la línea de registro | `::TestElRegistro::test_cada_corrida_deja_una_sola_linea` |
| B3-M13 | La línea nombra un correo o un nombre | `::TestElRegistro::test_la_linea_no_lleva_correos_ni_nombres` |
| B3-M14 | La ventana se mide en UTC | `::TestLaVentana::test_la_ventana_se_mide_en_hora_de_bogota` |
| B3-M15 | Se quita la ventana | `::TestLaVentana::test_fuera_de_la_ventana_no_se_consulta_ni_se_envia_nada` |
| B3-M16 | `RESUMEN_DIARIO_FORZAR` no salta la ventana | `::TestLaVentana::test_forzar_salta_la_ventana_y_no_usa_clave` |
| B3-M17 | Se quita la clave de idempotencia | `::TestLaVentana::test_la_clave_de_idempotencia_es_por_dia_cuenta_y_recuento` |
| B3-M18 | La plantilla añade una cifra que no es el recuento | `::TestElCorreo::test_el_correo_no_lleva_mas_cifras_que_el_recuento` |
| B3-M19 | La plantilla deja de escapar el nombre | `::TestElCorreo::test_el_nombre_de_quien_recibe_se_escapa` |
| B3-M20 | El texto promete inmediatez | `::TestElCorreo::test_el_texto_no_promete_inmediatez` |
| B3-M21 | El guion lee una columna del evento | `::TestLoQueLee::test_ninguna_consulta_lee_datos_del_evento` |
| B3-M22 | El guion escribe en la bitácora | `::TestLoQueLee::test_no_escribe_nada` |
| B3-M23 | El `.toml` cambia la hora | `::TestElServicio::test_el_cron_corre_a_las_7_de_bogota` |
| B3-M24 | La constante `HORA_DE_ENVIO` cambia y el `.toml` no | ídem |
| B3-M25 | El `startCommand` vuelve a migrar | `::TestElServicio::test_el_servicio_no_migra_ni_se_reinicia` |
| B3-M26 | `restartPolicyType = "ALWAYS"` | ídem |
| B3-M27 | El `.dockerignore` no permite el guion | `tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` y `::test_lo_que_ejecuta_produccion_esta_permitido` |
| B3-M28 | La ventana dura una hora | `::TestLaVentana::test_dentro_de_la_ventana_envia_aunque_railway_se_retrase` (a las 8:59) |
| B3-M29 | La ventana no incluye las 07:00 en punto | ídem (a las 7:00) |
| B3-M30 | `RESUMEN_DIARIO_FORZAR` fuerza con cualquier valor | `::TestLaVentana::test_solo_un_si_explicito_fuerza` |
| B3-M31 | El asunto con un solo pendiente no va en singular | `::TestCuandoSale::test_un_solo_pendiente_va_en_singular` |
| B3-M32 | Con cero pendientes se leen las cuentas igualmente | `::TestCuandoSale::test_con_cero_pendientes_ni_siquiera_se_leen_las_cuentas` |
| B3-M33 | El texto del correo pierde el enlace | `::TestCuandoSale::test_con_pendientes_envia_a_cada_cuenta_de_revision_clinica` y `::TestElCorreo::test_texto_y_html_llevan_el_enlace_a_la_bandeja_y_la_hora` |

**Mediciones:**
- Contra PostgreSQL desechable, con cuentas de los tres roles, deshabilitadas y eliminadas, y eventos en los tres estados: el recuento y los destinatarios que salen de la consulta de verdad, y el correo generado sin ninguno de los textos sembrados en los eventos.
- Todo el correo (texto y HTML) con una persona de nombre `<b>Ana</b> & «Co»`: escapado y sin etiquetas vivas.

**En producción, tras crear el servicio (lo hace el PO, con los pasos de `DEPLOY_RUNBOOK.md` §5.bis):**
- El primer despliegue del servicio escribe una línea «fuera de la ventana…» (si no es entre 7:00 y 8:59) o el resultado real; en ambos casos la corrida termina en verde.
- `RESUMEN_DIARIO_FORZAR=1` una vez, con al menos un evento pendiente: llega el correo a la bandeja de la persona de revisión clínica, el asunto dice la cifra que el menú del panel muestra, y el botón abre la bandeja. Se quita la variable.
- A la mañana siguiente, la línea de las 12:00 UTC.

## Efecto sobre los datos del estudio

Ninguno. El guion solo lee (un recuento y las cuentas de revisión clínica) y no escribe en ninguna tabla.

## Migration Plan

- Sin migración ni escritura manual en producción.
- **Orden del despliegue:** el código entra a `master` con el cambio; el servicio nuevo no existe hasta que el PO lo crea, así que el merge no cambia nada en producción por sí solo. Cuando lo crea y lo configura, el primer despliegue del servicio es la primera corrida (fuera de ventana, salvo que caiga entre 7:00 y 8:59).
- **Marcha atrás:** pausar el servicio en Railway o poner `startCommand = "echo 'resumen pausado'"` y empujar; o borrar el servicio. El guion y la plantilla pueden quedarse en el repositorio sin efecto.

## Open Questions

Ninguna bloquea. Dos quedan para la persona de revisión clínica, y están en el plan (§5.2, pregunta 6): a qué hora prefiere recibirlo, y cada cuánto revisará la bandeja. Cambiar la hora es una línea del `.toml` y la constante `HORA_DE_ENVIO`, que una prueba obliga a mantener juntas.
