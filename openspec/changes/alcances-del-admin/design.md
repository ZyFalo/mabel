## Context

Tras A2 y A3a, el administrador no recibe nada de un evento de seguridad que lo una con una persona, ni nada que cambie por lo que haga un estudiante. Quedan tres alcances que no son de eventos, y que el PO decidió cerrar (17a, 17b y 17c):

- **El check-in.** Vive en `sessions.checkin_payload` (ánimo de 0 a 10 que el panel convierte a 1-5; energía, agobio y compañía de 1 a 4; calidad del sueño, horas de sueño y preocupaciones), con su hora en `sessions.checkin_completed_at`. El administrador lo lee por tres salidas, todas en `services/admin/metrics_service.py`:
  - `metrics_wellbeing`: medias por día, distribuciones y resumen del ánimo, con rango de fechas libre y filtro de grupo;
  - `_mood_distribution`: «Cómo se sienten», en el Resumen, a 30 días y con grupo;
  - el CSV `tab=wellbeing`: una fila por check-in, con `session_id_hash` y `user_id_hash` en el espacio `INVESTIGACION`.
- **El correo.** Solo el administrador lo cambia (`AdminUsersService.change_user_email`). Valida el formato y no el dominio, por decisión del 2026-09-19. Avisa a las dos direcciones, después del commit.
- **Los roles.**
  - `PATCH /admin/users/{id}/role` concede o retira `clinical_reviewer`, con sus guardas y su fila en la bitácora, y sin avisar a nadie.
  - `scripts/seed_admin.py` corre en cada arranque. Crea o asciende la cuenta de `ADMIN_EMAIL`, y solo escribe en la bitácora cuando restablece la contraseña.
  - Retirar un administrador es un SQL del runbook, que no deja fila.
- **El alta del revisor.** El rol solo se da a una cuenta que existe, y el registro solo admite `INSTITUTIONAL_EMAIL_DOMAINS`. El aviso de `ChangeRoleModal` le dice hoy al administrador que pida abrir el dominio de la persona antes de que se registre.

## Goals / Non-Goals

**Goals:**
- Que ninguna salida del administrador lea el check-in, y que una prueba lo fije sobre las consultas, no sobre los campos.
- Que la tesis conserve los check-ins por participante, sacados una vez al cierre y solo de quien aceptó la investigación.
- Que el administrador no pueda mover una cuenta a un dominio que no sea el institucional.
- Que cada cambio de rol que hace el sistema llegue por correo a la persona afectada, y solo a ella, y quede en la bitácora.
- Que la persona de Bienestar se pueda dar de alta sin abrir el registro a nadie más.

**Non-Goals:**
- Tocar la Satisfacción, la vista del revisor clínico o el lado identificado de Uso y Usuarios.
- Crear o retirar administradores desde el panel (17d).
- Cambiar el registro de estudiantes.

## Decisions

### D1 · El check-in sale del panel (decisión 35)

- `metrics_wellbeing` devuelve solo `session_rating_summary`. La ruta conserva su nombre, que es la clave de la pestaña (`?tab=wellbeing`).
- `dashboard_kpis` pierde `mood_distribution_30d`, y `_mood_distribution` desaparece.
- `export_csv` pierde la pestaña `wellbeing`, y la ruta ya no la admite (422).
- Con ellos se van los ayudantes que solo servían al check-in: `_avg_per_day` y la semana de Bogotá. La conversión del ánimo a 1-5 se muda al script de la tesis, que es quien la usa ahora.

**Por qué esta y no una pestaña protegida.** Se le presentaron tres salidas al PO, con sus costes:
- **Quitar el check-in del panel.** No deja ningún camino, y se pierde el seguimiento del ánimo durante el estudio.
- **Una pestaña sin grupo, sin el día en curso y solo con días de 3 personas o más.** Cerraba los tres caminos de hoy, pero no el de A3a: cuando alguien entra o sale de la investigación, comparar la pestaña antes y después da sus valores. Hacerla operativa, como Seguridad, no se puede: contaría a quien eligió «solo uso».
- **Cortar solo la unión con Uso**, con seudónimos propios. No cerraba: el grupo de una persona y los días con un solo check-in seguían dando valores con nombre, y las fechas de cada seudónimo casan con las sesiones de cada persona.

**Lo que no cambia.** La Satisfacción (los corazones) sigue en la pestaña, con su grupo: no es check-in. La pestaña lo dice con un aviso fijo y no ofrece CSV. El Resumen se queda con tres gráficas.

**Las guardas miran las consultas, no los campos.**
- Una sesión que guarda las sentencias recorre el Resumen, las cinco pestañas y los cuatro CSV, y ninguna sentencia nombra `checkin_payload` ni `checkin_completed_at`.
- Además, ninguna línea de `services/admin/` ni de `routers/admin/` nombra el check-in.

La segunda guarda cubre las ramas que la primera no recorra.

### D2 · Los check-ins de la tesis, al cierre

`backend/scripts/checkins_de_la_tesis.py`, de solo lectura como el de seguridad de A3a: conexión con `default_transaction_read_only` y la base de las variables `PG*`. Saca un CSV por la salida estándar:

- **Solo de quien entra en la investigación** en el momento de lanzarlo (`get_research_eligible_user_ids`, que exige rol de estudiante).
- **Por participante, con una etiqueta sorteada** (`P01`, `P02`…) con `secrets.SystemRandom` en cada ejecución. Ni el orden de las cuentas ni el de su registro sirven para casarlas con Usuarios, y dos ejecuciones no se pueden cruzar entre sí.
- **En orden y sin fechas**: `orden` cuenta los check-ins de cada participante del primero al último. Para ver cómo evoluciona cada uno basta el orden, y una fecha volvería a casar con las sesiones.
- **Columnas**: `participante, orden, animo, energia, agobio, compania, calidad_del_sueno, horas_de_sueno, preocupaciones, editado, tardio`.
  - El ánimo va como la carita que eligió (1 a 5), con los límites que usaba el Resumen, y las preocupaciones, unidas con `|`. El texto libre («Otro» y la nota) no sale.
  - **Los valores son los de la primera respuesta**, «cómo llegó». Si la persona ajustó su check-in, `update_checkin` guarda la primera en `meta["checkin_original"]`, y el script toma esa. `editado` marca esas filas, y `tardio` las que se respondieron después de haber escrito (`meta["checkin_tardio"]`). Lo pidió la revisión: ese rastro existe para que quien analice pueda excluirlas.

**El residuo, dicho.** El número de check-ins de cada participante puede casar con el «Total de sesiones» de Usuarios. El archivo es para el análisis de la tesis y se maneja con el protocolo del estudio. El script lo dice al imprimirse.

### D3 · El correo, solo institucional (17b)

`ChangeUserEmailRequest.email` pasa a `validar_correo_institucional`, el mismo validador del registro: una sola regla de qué es institucional. Un dominio de fuera responde 422 con el mensaje del registro.

- La fila de la bitácora deja de llevar `institucional`, que ahora valdría siempre `true`.
- `es_dominio_institucional` desaparece, porque solo servía a ese campo.
- `validar_correo` (formato y tamaño, sin dominio) se queda: lo usa el alta del revisor (D5).
- `ChangeEmailModal` deja de avisar de un correo externo: lo marca como error y no deja enviar.

### D4 · Cada cambio de rol se le avisa a la persona (17c)

Los avisos salen de una plantilla nueva, `aviso_de_cambio_de_rol`, con un texto por caso: revisión concedida, revisión retirada, administración creada y administración concedida.

- **Qué lleva.** Qué puede hacer ahora la persona y qué no, y qué hacer si no esperaba el cambio. **No lleva el motivo**: es la justificación para la bitácora y puede contener datos internos. Tampoco quién lo hizo.
- **Panel.** `change_admin_user_role` avisa después del commit, como el cambio de correo. Un fallo del envío no deshace nada: `EmailService.send` nunca levanta, y el resultado queda en el log.
- **Seed.**
  - Al crear o ascender, escribe `grant_admin` como `system`, con `{source: "seed_admin", previous_role, new_account}`, en la misma transacción que el cambio (D-12).
  - Después del commit, avisa.
  - Para tener el `id` en la fila sin un `flush`, el seed le da el `id` a la cuenta al crearla.
  - Una cuenta que ya es administradora no escribe nada ni avisa: el seed corre en cada arranque.
- **Retirar un administrador** sigue siendo un SQL (17d), ahora en un solo bloque `DO`. Comprueba que queda otra cuenta administradora activa, deshabilita la cuenta y escribe `disable_user` como `system`, con `{reason, source: "sql", role: "admin"}`, en la misma transacción. **Un SQL no puede mandar correo**: es la única excepción al aviso, y el runbook dice que a la persona le avisa quien la retira. Si el PO lo quiere automático, la salida es una variable de despliegue en el seed, como para crear.

### D5 · El alta del revisor, desde el panel (decisión 36)

`POST /admin/users/clinical-reviewers`, solo para el administrador. Recibe `email`, `display_name` y `reason`:

- `email` pasa por `validar_correo`, sin exigir dominio.
- `display_name` pasa por `validar_nombre_visible`.
- `reason` lleva de 10 a 500 caracteres, como en el cambio de rol.

En una transacción:
1. Si el correo ya tiene cuenta, sin distinguir mayúsculas, responde 409. El mensaje dice que se le dé el rol desde su ficha.
2. Crea la cuenta con `role = "clinical_reviewer"` y una contraseña que nadie conoce: el hash, calculado en un hilo, de un secreto aleatorio que no se guarda.
3. Escribe `grant_clinical_reviewer` con `{reason, previous_role: null, new_account: true}`: la misma acción que conceder el rol, para que el filtro de la bitácora responda «quién recibió acceso a identidades y por qué» sin leer `details`.
4. Crea un enlace en `password_reset_tokens` que caduca a las 72 horas. La tabla guarda su propia caducidad, así que no hace falta migración.

Después del commit manda `alta_de_revision_clinica`, con el enlace. La respuesta es `201 {id, invitation_sent}`, sin la ficha: el panel abre la ficha con `?user=<id>`, y esa lectura escribe su propio `view_user`, como siempre.

Si el correo no salió (sin `RESEND_API_KEY`, o un rebote), el panel lo dice: la persona puede usar «¿Olvidaste tu contraseña?», que funciona con la cuenta ya creada.

Dos arreglos que pidió la revisión:
- **El enlace no sobrevive a su propósito.** Usar cualquier enlace para elegir contraseña da por usados los demás enlaces abiertos de la cuenta (`PasswordResetRepository.anular_los_abiertos`, desde `AuthService.reset_password`). Retirar el rol clínico también los cierra. Antes, el enlace de 72 horas seguía abriendo después de que la persona eligiera su contraseña con el de recuperación, o de que se le retirara el rol. Una cuenta dada de alta con un correo equivocado quedaba al alcance de quien lo recibiera.
- **Dos altas del mismo correo a la vez** pasan las dos la consulta, y la base deja entrar a una. La otra recibía un 500; ahora, al fallar el INSERT por `users.email` UNIQUE, recibe el 409 de siempre.

- **Por qué cualquier dominio.** Es lo que pide el caso, y lo que deja abierto ya estaba aceptado (§3 del plan): un administrador puede dar el rol clínico a una cuenta que controle. No queda impedido; queda registrado, y el correo llega a esa cuenta.
- **Por qué 72 horas.** La persona puede tardar en abrir el correo. Si caduca, la recuperación de siempre sigue funcionando.
- **Lo que no se toca.** `ChangeRoleModal` sigue dando el rol a cuentas que existen. Su aviso deja de remitir a abrir el dominio y remite al alta.

### D6 · Las plantillas escapan lo que interpolan

`recuperacion_de_contrasena` y `aviso_de_cambio_de_correo` metían el nombre y los correos en el HTML sin escapar. Era inofensivo mientras el nombre lo escribía la propia persona, que solo se lo mandaba a sí misma. Con el alta, el nombre lo escribe el administrador y el correo lo recibe otra persona. Todas las plantillas pasan lo interpolado por `html.escape`. El texto plano no se escapa.

## Risks / Trade-offs

- **[La tesis pierde el seguimiento del ánimo durante el estudio]** → Aceptado al decidir 35. Los check-ins por participante salen al cierre.
- **[El número de check-ins por participante del script puede casar con el total de sesiones de Usuarios]** → Lo dice el script. El archivo se maneja con el protocolo del estudio y no se comparte.
- **[Retirar un administrador no avisa por correo]** → Lo dice el runbook. La alternativa automática está en D4.
- **[Un correo no sale]** → Ningún cambio depende de él. El panel avisa en el alta, y en los demás casos el resultado queda en el log.
- **[Satisfacción con un grupo de una persona da sus calificaciones]** → Lo señaló también la revisión: es la misma familia que el check-in, en el Resumen (`rating_avg_30d`) y en Bienestar. No es check-in ni dato de salud, y el PO decidió que Bienestar se quedara con ella (35). Se queda como estaba.

Lo que la revisión de código encontró y se acepta, o se lleva a otro cambio:

- **[Con el alta, un administrador puede darse el rol con cualquier buzón suyo]** → Es el riesgo que el PO aceptó en 17c: «registrado, no impedido» (§3 del plan). El alta lo abarata un poco: antes hacía falta un correo institucional que no tuviera cuenta, y ahora vale uno de cualquier dominio. Queda la fila `grant_clinical_reviewer` con el motivo. El aviso, por decisión del PO, va solo a la cuenta afectada: nadie independiente se entera. Se le dice al PO al cerrar el bloque.
- **[El dominio institucional acota la toma de una cuenta, no la cierra]** → Un administrador con un buzón institucional sin cuenta todavía puede mover a él la cuenta de un estudiante y pedir la recuperación. Lo que cambia: ya no vale cualquier buzón, y la dirección anterior recibe el aviso. Cerrarlo del todo pide otra cosa: bloquear la recuperación unos días tras un cambio de correo, o la confirmación del buzón anterior. Queda como propuesta para el PO.
- **[Retirarle el rol a una cuenta del alta la deja como estudiante con un correo de fuera del dominio]** → Puede iniciar sesión, pasar por el consentimiento y, si acepta la investigación, entrar en sus datos. Para retirarla del todo: quitarle el rol, y después deshabilitarla y eliminarla desde su ficha, que ya es de estudiante. Lo dice `docs/ADMIN_PANEL.md` §4.bis. Sus enlaces abiertos se cierran al quitarle el rol.
- **[El diálogo de cambio de correo solo conoce un dominio]** → `INSTITUTIONAL_EMAIL_DOMAIN`, en el frontend, es uno; el servidor admite la lista de `INSTITUTIONAL_EMAIL_DOMAINS`. Ya era así en el registro. Se resuelve en C2 (`institucion-en-un-sitio`), con la institución en un solo sitio por lado.
- **[El restablecimiento escribe `actor_role="student"` también para el personal]** → Es el hueco conocido de `/auth/forgot-password` y `/auth/reset-password` (`auth_router.py`). Con el alta, la primera acción de una persona de revisión clínica, elegir su contraseña, queda firmada como de estudiante; `actor_id` sí es el suyo. Va a A4 (`sesion-y-cabeceras`), que toca esas dos rutas.

## Migration Plan

Sin migraciones ni variables nuevas. Cambia el contrato de cuatro salidas del administrador: `GET /admin/dashboard`, `GET /admin/metrics/wellbeing`, `export.csv` y `PATCH /admin/users/{id}/email`. Además hay una ruta nueva. El panel y el servidor van en el mismo despliegue. Para volver atrás, se revierte el commit: no hay datos que deshacer.
