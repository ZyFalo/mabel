# Política de retención de datos — Mabel-IA

**Fecha**: 2026-05-24 (última revisión)
**Marco aplicable**: Ley 1581/2012 (Habeas Data Colombia) + Decreto 1377/2013, Ley 1616/2013 (salud mental), Resolución 8430/1993 (investigación con riesgo mínimo), Ley 1419/2010 (telehealth), principios UNESCO 2021 + AI Act UE (transparencia y explicabilidad).
**Auditado por**: Agente 12 — Ethics, Privacy & Compliance (2026-05-23 + ronda de fixes 2026-05-24).

---

## 1. Principios

1. **No engaño en el copy** (Ley 1581 art. 4 lit. d). Si los datos siguen en BD, no decimos "eliminar". Si se ocultan al usuario pero persisten para investigación, decimos exactamente eso.
2. **Información previa** (Decreto 1377 art. 5). Cualquier acción irreversible o asimétrica debe explicarse al usuario ANTES de pedirle confirmación.
3. **Ramificación por consentimiento** (Ley 1581 art. 8 + Decreto 1377 art. 6). El alcance del scope firmado determina si una sesión puede retenerse o debe eliminarse. **Dos scopes posibles** (CHECK constraint en `consents.scope`):
   - `solo_uso` — usar Mabel sin ceder datos a investigación → **no autoriza** retención para análisis.
   - `uso_mejora_anon` — permite uso anonimizado para mejorar el modelo y para la investigación de la tesis (no se separa "uso_investigacion" como tercer scope; el alcance investigativo está cubierto por el consentimiento previo + base legal del estudio cuasiexperimental clasificado como riesgo mínimo por Resolución 8430/1993).
4. **Derecho de supresión efectiva** (Ley 1581 art. 8 lit. e). Independiente del scope firmado, el titular puede pedir borrado real de datos pasados sin tener que revocar consentimientos futuros.
5. **`messages.content` es dato sensible** (Ley 1581 art. 5). Toda lógica que lo manipule aplica el estándar reforzado: autorización expresa, finalidad específica.

---

## 2. Matriz de acciones del usuario

| Acción del usuario | Efecto sobre `messages` / `sessions` | Efecto sobre métricas admin | Reversible | Scope que la condiciona |
|---|---|---|---|---|
| **Toggle OFF `save_history`** (Settings) | `sessions.hidden_at = NOW()` masivo sobre TODAS sus sesiones. `hidden_reason = 'user_toggle_off'` | Sin efecto (métricas siguen contando) | **NO** para sesiones existentes. Las nuevas **no** nacen ocultas (corregido el 2026-10-17: este documento decía que sí, y el código nunca lo hizo): mientras el flag esté OFF no se guardan sus mensajes y la barra lateral no lista nada; al reactivarlo aparecen, sin mensajes | Solo si scope ≠ `solo_uso`. Si es `solo_uso` → **hard DELETE** real (no soft hide) |
| **Toggle ON `save_history`** | Ninguno sobre sesiones existentes (one-way intencional para no engañar). Sesiones nuevas a partir de ahora nacen visibles (`hidden_at = NULL`) | Sin efecto | NO afecta retroactivamente | Cualquiera |
| **"Quitar de mi barra lateral"** (menú 3-puntos por sesión) | `sessions.hidden_at = NOW()` solo en esa sesión. `hidden_reason = 'user_per_session'` | Sin efecto | NO desde UI (admin podría reverter via DB) | Cualquiera |
| **"Eliminar definitivamente esta conversación"** (modal con CONFIRMAR) | Hard DELETE de la sesión + CASCADE messages + safety_events.session_id → NULL | Conteos pre-existentes se conservan; nuevos cálculos excluyen | **NO** (irreversible) | Cualquiera |
| **"Borrar todas mis conversaciones"** (Ajustes → Mis datos; diálogo que pide escribir CONFIRMAR; botón desde el 2026-10-17) | Hard DELETE de TODAS las sesiones del usuario, con sus mensajes, su check-in y sus valoraciones (preserva user, preferences, consents). Los eventos de seguridad se conservan con `session_id` → NULL | Conteos pre-existentes se conservan; nuevos cálculos excluyen | **NO** | Cualquiera |
| **`DELETE /users/me`** (eliminar cuenta entera) | Hard DELETE CASCADE de TODO. `safety_events.user_id` queda NULL. `audit_logs.actor_id` queda NULL y, además, **las filas de esa persona pierden sus datos personales** (correo, nombres, IP) — ver §3.1 | Conteos pre-existentes se conservan | **NO** | D-14: hard delete inmediato, sin periodo de gracia |

---

## 3. Audit trail

Toda acción de §2 emite una fila en `audit_logs` con `actor_role='student'`. Acciones nuevas:

- `history_toggle_off` — `details: { affected_sessions: N, scope: 'uso_mejora_anon'|'uso_investigacion', behavior: 'soft_hide'|'hard_delete' }`
- `history_toggle_on` — `details: {}`
- `session_hidden` — `details: { session_id, reason: 'user_per_session' }`
- `session_deleted_hard` — `details: { session_id, messages_deleted: N }`
- `user_messages_hard_delete` — `details: { sessions_deleted: N, messages_deleted: N }` (desde el 2026-10-17 la ruta exige `{"confirmation": "CONFIRMAR"}`; sin ella responde 422 y no escribe nada)

El usuario puede consultar su audit trail vía `GET /users/me/export` (ya implementado).

### 3.1 Anonimización de la bitácora al eliminar la cuenta (2026-09-17)

`audit_logs.actor_id` es `ON DELETE SET NULL`, así que las filas **sobreviven** al borrado de la cuenta. Hasta esta fecha sobrevivían con los datos personales dentro: el correo del estudiante en texto plano (escrito por el propio `delete_account` justo antes de borrar), el nombre visible anterior y el nuevo de cada `profile_updated`, y la IP de cada acción. La interfaz promete «se borran tu cuenta y tus datos personales» y este documento llamaba a ese correo «identificador anónimo» — un correo institucional (`nombre.apellido@academia.umb.edu.co`) identifica a una persona de forma directa, así que la afirmación era falsa y con ella la promesa.

**Regla actual**: la bitácora conserva **qué pasó y cuándo**, y deja de conservar **quién**.

| Se conserva | Se elimina |
|---|---|
| `action`, `target_type`, `target_id`, `created_at`, `actor_role` | `detail.email`, `detail.email_masked`, `detail.from` / `detail.to` (nombres de `profile_updated`), `ip_address` (→ NULL), `actor_id` (→ NULL por el FK) |

- La fila `user_delete` se escribe ya sin `details` y sin IP: el correo era su único contenido.
- La limpieza encuentra las filas **solo por la cuenta**, con dos criterios: `actor_id = <uuid>`, y `action = 'user_login_failed' AND target_id = <uuid>`. El segundo existe porque `user_login_failed` se escribe con `actor_id = NULL` (en un intento fallido no hay identidad de confianza) y, desde el 2026-09-22 (R-1), con el correo enmascarado —que no identifica una cuenta: `a***@dominio` es de todas las que empiezan por «a»— y la cuenta intentada como destino. Sin él, la IP de esos intentos sobreviviría al borrado. Se acota a esa acción porque las acciones de un administrador sobre la cuenta también la tienen de destino, y su IP es la del administrador, no la de quien se va.
- **Hasta el 2026-10-17 había un tercer criterio**, transitorio: `detail->>'email' = <correo>`, para los logins fallidos anteriores al 2026-09-22, que guardaban lo tecleado y no tenían destino. Se retiró, con el parámetro `email` de `anonimizar_bitacora`, cuando una lectura de producción con el usuario de solo lectura dio 0 filas con `detail ? 'email'` (el orquestador, 2026-10-17), y lo mismo las seis bases locales de Mabel. La de desarrollo, que usan también las e2e, tenía 141, escritas antes de R-1: se le pasó `enmascarar_correos_de_la_bitacora.sql` y quedó en 0. Lo vigila `test_bitacora_tras_eliminar_cuenta.py::TestSoloPorLaCuenta` (D12 de `sesion-y-cabeceras`).
- **Los correos enmascarados también se borran** (`email_masked`). La inicial y el dominio son poco, pero siguen diciendo quién, y la regla es que tras la supresión la bitácora no lo diga. La fila `delete_user` que escribe un **administrador** al borrar una cuenta desde el panel conserva el suyo: es otra vía, y ese rastro es deliberado (`docs/ADMIN_PANEL.md` §10.6). Lo mismo la rectificación de correo que hace un administrador (`anterior_masked`/`nuevo_masked`): la limpieza no la alcanza porque su actor es él.
- **Correos antiguos en claro**: las filas escritas antes del 2026-09-22 se enmascaran en la base con `backend/scripts/enmascarar_correos_de_la_bitacora.sql`, que el PO ejecutó en producción el 2026-09-23, tras el despliegue. El script da primero a los logins fallidos antiguos su cuenta como destino, para que el criterio del destino los siga encontrando. **El script no se retira**: si se restaura una copia de la base anterior al 2026-09-23, hay que correrlo antes de reabrir el servicio, porque la limpieza ya no busca por el correo (`docs/DEPLOY_RUNBOOK.md` §7.2.bis).
- Ocurre **antes** del DELETE y en la **misma transacción**: después, `actor_id` ya es NULL y no habría forma de encontrar las filas. No puede quedar una cuenta borrada con la bitácora a medio limpiar ni al revés.
- **Sobre la IP**: se borra igual, pero conviene saber que no es la del estudiante. En producción **no es la IP del estudiante**: delante están Cloudflare y Railway, y el backend guarda la del proxy (medido el 2026-09-23: las 23 IP distintas de la bitácora están en 100.64.0.0/10, hasta 10 cuentas por IP). El PO decidió no cambiarlo, así que los límites de intentos van por cuenta y no por IP (R-4).
- **Los dos caminos de borrado limpian igual** desde el 2026-09-22: el de la persona (`DELETE /users/me`) y el del panel (`DELETE /admin/users/{id}` y el borrado masivo). La limpieza vive en `audit_service.anonimizar_bitacora`. Hasta esa fecha el panel no limpiaba nada.
- **Lo que no alcanza**: un login fallido hecho **antes de registrarse** no tiene cuenta que anotar como destino, así que si esa cuenta se borra después, la IP y la inicial enmascarada de ese intento se quedan. Es el precio de no guardar el correo en claro. Un intento con mayúsculas o espacios sí queda anotado: el login busca el correo normalizado desde el mismo día.
- **La regla de las tres listas** (2026-10-17, R-1 residual). Cada clave que el código escribe en `details` está en exactamente una de tres listas de `app/services/audit_service.py`, y la lista dice qué le pasa al borrar una cuenta:
  - `_CLAVES_IDENTIFICADORAS` dicen quién es el actor (`email`, `email_masked`, los nombres de una rectificación…) y se borran con su cuenta;
  - `_CLAVES_SIN_DATOS_PERSONALES` (estados, recuentos, filtros, formatos, versiones y referencias a filas, como `student_ids`) se conservan: sin el actor no dicen de quién son;
  - `_CLAVES_DE_TEXTO_LIBRE` (`notes`, `reason`, `disabled_reason`, `previous_reason`, los `old`/`new` y el `cohort` de un grupo, `filename`) es lo que el personal escribe sobre otra persona. La fila es del personal, así que borrar la cuenta del estudiante no la alcanza: su regla es la retención (§10).

  Hasta esa fecha solo existía la primera, mantenida a mano, y cubría 5 de las 53 claves que se escribían. `backend/tests/test_claves_de_la_bitacora.py` recorre con AST las llamadas a `audit_log_action` de `app/` y `scripts/` y falla, con la clave y su `archivo:línea`, si una clave no está clasificada o está en dos listas. Una llamada con un `details` que no es literal tiene que estar en `_LLAMADAS_REVISADAS` con las claves que puede escribir (hoy, el ayudante del consentimiento y el cambio de configuración), y donde se pueden leer del código se comprueba que la lista no se queda corta. Desde el 2026-10-18 lee también el SQL escrito a mano: las claves del `detail` de cada `INSERT INTO audit_logs` de `backend/scripts/*.sql`. Las líneas de crisis y el vocabulario escriben las mismas que `config_router.py`; la limpieza de los datos de prueba (§6.9) escribe `filas_borradas`, sin datos personales.
- Base legal: la trazabilidad exigible (Ley 1581 art. 25) se sostiene con la acción y la marca de tiempo; conservar la identidad tras la supresión contradice el derecho del art. 8 lit. e y el principio de minimización del art. 4.
- Tests: `backend/tests/test_bitacora_tras_eliminar_cuenta.py`.

> **Límite conocido**: `audit_logs.target_id` conserva el UUID de la cuenta borrada. No es re-identificable —no queda ninguna tabla que resuelva ese UUID a una persona: `users` se borró, `safety_events.user_id` es SET NULL y las sesiones caen por CASCADE— pero sí permite agrupar las acciones de un mismo titular ya anónimo.

---

## 4. Ventanas de visualización ≠ política de retención

La interfaz admin muestra ventanas rolling de 30 días (`sessions_per_day_30d`, `latency_per_day_30d`, etc.). Estas son **filtros de visualización**, NO políticas de retención. La data subyacente no se borra a los 30 días — solo deja de aparecer en ese chart específico.

La mención de "cronjob 30 días" en `docs/ADMIN_PANEL.md` (sección L2) es para redaction de `message_id` en payloads de `safety_events`. **Implementado 2026-05-24** — ver §10. No aplica al borrado de cuentas ni de sesiones.

---

## 5. Soft hide vs hard delete — decisión técnica

El campo `sessions.hidden_at TIMESTAMPTZ NULL` distingue ambos casos:

- **`hidden_at IS NULL`**: visible normal. Aparece en sidebar, exportable por el usuario, contable en métricas.
- **`hidden_at IS NOT NULL`**: oculto del usuario. NO aparece en sidebar ni en `GET /sessions`. SÍ aparece en métricas admin y exports de investigación (porque la base legal es el consentimiento).

El campo `sessions.hidden_reason TEXT` distingue el origen (`user_toggle_off`, `user_per_session`, `admin_action`) para explicabilidad ante el titular si reclama.

**Hard delete** (sesiones individuales o masivas) usa `DELETE FROM sessions WHERE id = ...` con CASCADE — los messages se borran físicamente. Las métricas previamente computadas (agregaciones, counts) se conservan; recalcularlas excluiría esos datos.

---

## 6. Casos límite

### 6.1 Usuario firmó `solo_uso` y desactiva historial

El backend lee `consent.scope` del usuario antes de marcar `hidden_at`. Si scope = `solo_uso`, ejecuta `hard_delete_all_user_messages` en lugar de soft hide. Razón: el scope `solo_uso` **no autoriza** retención para análisis o investigación; retener datos contradice la base legal del consentimiento.

El diálogo del toggle (`ConfirmHideHistoryModal`) dice lo que hará el servidor según el consentimiento, con el nombre que el estudiante eligió: con «Solo para acompañarte», que se **borran** para siempre, con las mismas palabras que «Borrar todas mis conversaciones» (decisión 39: qué se borra, qué se queda y que no se puede deshacer; `constants/textosDelHistorial.ts`); con «También para el estudio de la universidad», que se **ocultan**, que la universidad las conserva, que al reactivarlo no vuelven y que «Borrar conversaciones» en Mis datos las borra de verdad, también las ocultas. Mientras Ajustes no sabe el consentimiento, el diálogo no deja confirmar (2026-10-17, P06; antes trataba el «no sé» como «se borra», y si la consulta fallaba a alguien con «También para el estudio…», anunciaba un borrado que el servidor no iba a hacer). Desde el 2026-11-01, lo que anuncia lo dice el servidor, con la misma decisión con que lo hace (`HistoryService.que_hara_apagar_el_historial`), y se pregunta cada vez que se abre el diálogo: antes quien reducía su consentimiento leía «No se borran» y el servidor borraba, y con una versión nueva publicada leía «Se borran para siempre» y el servidor conservaba.

### 6.2 Usuario reduce el alcance (action=reduce-scope)

Endpoint `PATCH /api/v1/consents/current` con `{action: "reduce-scope"}` baja el scope a `solo_uso`. **NO dispara borrado retroactivo** — la data pasada permanece visible para investigación bajo el consentimiento previo. La interfaz informa al usuario de que sus datos pasados no se borran. Si quiere supresión efectiva de las conversaciones sin cerrar la cuenta, la tiene en Ajustes → Mis datos → «Borrar todas mis conversaciones» (desde el 2026-10-17; hasta entonces el botón no existía, aunque esta línea y §2 lo daban por hecho); el diálogo de reducir el alcance no enlaza a ella.

### 6.3 Usuario revoca consentimiento (action=revoke)

Endpoint `PATCH /api/v1/consents/current` con `{action: "revoke"}` marca `consents.revoked_at = NOW()`. El estudiante **pierde acceso al sistema** (los guards `ConsentGuard` redirigen a `/consent-required` variante "revoked") hasta que vuelve a aceptar el consentimiento (`{action: "re-accept"}`). **Sus datos NO se eliminan** — siguen en BD bajo la base legal del consentimiento previo a la revocación. Es **reversible**: re-aceptar restaura el acceso sin pérdida.

Si quiere **eliminación efectiva** (no solo revocación temporal), debe usar `DELETE /api/v1/users/me` (D-14, hard delete CASCADE).

> **Nota legal**: el doc original confundía "revocar consentimiento" con "eliminar datos". La revocación es solo pérdida de acceso; la supresión es DELETE de cuenta. Ambas son derechos del titular pero con efectos distintos.

### 6.4 Admin elimina cuenta de usuario

Existe desde la fase 8 (`DELETE /admin/users/{user_id}` y la acción masiva `delete`); hasta el 2026-09-22 esta sección decía que no estaba implementada. Solo borra cuentas **ya deshabilitadas** (dos pasos) y nunca cuentas de personal. Sigue D-14 —hard delete con CASCADE— y deja una fila `delete_user` con `actor_role='admin'`, el correo enmascarado y el motivo de la deshabilitación: es el rastro deliberado de que un administrador borró una cuenta.

Desde el 2026-09-22 limpia además la bitácora del estudiante exactamente como el borrado de la propia persona (§3.1): antes, borrar desde el panel conservaba su IP, sus nombres y su correo. Decisión del PO de ese día.

Desde el 2026-10-17 los dos caminos retiran también el texto de las notas de revisión clínica de los eventos del estudiante, en sus dos copias (§10, «Las notas de revisión»).

### 6.5 Una conversación sin historial: qué viaja y qué se guarda (2026-09-26)

Con `save_history` apagado, la conversación abierta **recuerda lo hablado sin que el servidor lo guarde** (flujo aprobado por el PO el 2026-09-26, cambio `flujo-del-estudiante`). Hasta esa fecha el servidor mandaba al modelo solo el último mensaje y Mabel respondía cada uno como si fuera el primero.

- **Lo que no se guarda, igual que antes**: ni los mensajes del estudiante ni las respuestas ni el saludo van a `messages`, y la conversación no recibe título automático (un título resume lo que se pidió no guardar).
- **Lo único nuevo que se escribe**: la **hora** del saludo, en `sessions.meta["saludo_generado_at"]`, nunca su contenido. Sirve para que una recarga no vuelva a generar el saludo.
- **Lo que viaja**: con cada mensaje, el navegador devuelve los turnos anteriores de esa conversación —su texto, con una firma HMAC que emitió el servidor— y el servidor los usa para armar la ventana del modelo y los descarta. No se escriben en la base, ni en la bitácora, ni en los logs: el log solo cuenta cuántos turnos se descartaron por firma no válida, sin su contenido. La firma impide que el navegador haga pasar por dicho algo que el servidor no produjo o no recibió, en esa conversación y con ese rol. Lo que **no** impide (riesgo residual aceptado en la validación del 2026-09-26): que quien manipule las peticiones a mano reordene, repita u omita sus propios turnos firmados; se limita a su propia conversación, y el check-in y las líneas de crisis se vuelven a inyectar en cada turno. Y no todo turno firmado pasó por el filtro de riesgo: los mensajes del estudiante pasaron por el de entrada y las respuestas de Mabel por el de salida, pero el saludo no pasa por ninguno, con historial o sin él.
- **El proveedor del modelo** recibe lo mismo que con el historial encendido: la ventana de la conversación (hasta `CONTEXT_WINDOW_SIZE` turnos). Cada uno de esos turnos ya le había llegado una vez; lo que cambia es que ahora vuelve como contexto.
- **En el navegador**, los turnos y sus firmas viven solo en memoria: nada en `localStorage` ni en `sessionStorage`. También el saludo que llega cuando el estudiante ya abrió otra conversación: espera en memoria (`saludosPendientes`) a que vuelva a la suya. Al recargar o salir se pierden, y un aviso permanente en el chat y en el modo voz lo dice antes de que pase: «Tu historial está apagado: esta conversación no se guarda y empezará de cero si recargas o sales».
- **Los eventos de seguridad no cambian**: el filtro de riesgo registra igual que antes el mensaje nuevo; el contexto no se vuelve a analizar.

La clave de las firmas se deriva de `JWT_SECRET` y no se guarda en ningún sitio nuevo; rotarla solo hace que las conversaciones abiertas olviden lo anterior (`docs/BACKEND_SERVICES.md` §7, `firma_de_turnos.py`).

### 6.6 Un evento de riesgo: qué recibe cada rol (2026-10-13)

Un evento de riesgo es un dato de salud de una persona identificable. La minimización (Ley 1581/2012, art. 4) no se cumple solo ocultando el nombre: hay que ocultar también lo que permite llegar a él.

- **Revisión clínica** recibe el evento entero y la identidad del estudiante, y cada lectura deja una fila `view_student_identity`.
- **Administración** recibe lo que necesita para operar la cola, y nada con lo que unir un evento a una persona: el día y no la hora, la gravedad y las claves que casaron, la conversación (salvo en los eventos que nacen de un reporte) y que hay una nota de revisión, sin su texto ni, si es de revisión clínica, si ese texto ya se retiró (§10). Los dos CSV que tocan eventos no llevan ningún seudónimo de persona, y ninguna cifra del panel cuenta personas con eventos. La hora tampoco se deduce de cómo responde el panel: el filtro por fechas corta el día en Bogotá y el Resumen cuenta los eventos de hoy, no una ventana de 24 horas.
- **Lo que queda**: un evento con su día y su gravedad, frente a las sesiones con hora de cada estudiante, que el administrador sí ve. El PO lo aceptó el 2026-10-13: engrosar también esas horas le quitaría al panel la hora en casi todas sus pantallas. Queda también que quien tiene el panel abierto ve llegar cada evento, que el PO aceptó (decisión 34). Lo que cambiaba cuando un estudiante hacía algo se cerró el mismo día (`eventos-sueltos`): el administrador no recibe la conversación de ningún evento, que se vaciaba al borrarla, y la pestaña Seguridad cuenta todos los eventos, porque con el filtro de la investigación quien entraba o salía dejaba ver cuáles eran los suyos (`docs/ADMIN_PANEL.md` §4, «Lo que queda»).
- **Los eventos de seguridad y la investigación.** Cuentan para la operación del sistema de todos los estudiantes, como ya contaban en la cola y el Resumen: es el protocolo SOS. Solo entran en las cifras de la tesis los de quien acepta la investigación, y esas cifras se calculan una sola vez, al cerrar el estudio (`backend/scripts/cifras_de_seguridad_de_la_tesis.py`). El consentimiento v3.2 tiene que decirlo así.

Nada de esto borra ni transforma la base: es lo que sale hacia cada rol lo que cambia. Lo que sí se borra es el texto de las notas de revisión, a su plazo o con la cuenta (§10). Detalle en `docs/ADMIN_PANEL.md` §4 y §10.4.bis.

### 6.7 El check-in: no sale hacia ningún rol del panel (2026-10-17)

El check-in es lo que el estudiante responde antes de conversar: ánimo, energía, agobio, compañía, sueño y preocupaciones, con un texto libre opcional, el de «Otro» (el servidor admite además una nota, que el formulario de hoy no pide). Se guarda en `sessions.checkin_payload` y Mabel lo usa en esa conversación.

- **Hasta el 2026-10-17** el administrador lo veía en la pestaña Bienestar, en el Resumen («Cómo se sienten») y en un CSV con una fila por check-in. Por tres caminos llegaba al de un estudiante con nombre: un grupo de una sola persona, el CSV de Bienestar unido al de Uso (mismo espacio de seudónimos, y las horas de Uso casan con la última sesión de Usuarios), o la media de un día en que solo respondió una persona.
- **Desde entonces** (cambio `alcances-del-admin`, decisión 35 del PO) ninguna salida del panel lee el check-in. Bienestar se queda con la Satisfacción. No se podía convertir en una pestaña operativa, como Seguridad: quien eligió `solo_uso` no entra en ninguna cifra (§6.1). Y una cifra filtrada por la investigación cambia cuando alguien entra o sale de ella.
- **Para la tesis**, los check-ins de quien entra en la investigación salen una sola vez, al cierre, de `backend/scripts/checkins_de_la_tesis.py`, de solo lectura. Van por participante, con una etiqueta que se sortea en cada ejecución, en orden y sin fechas. Los textos libres no salen. Cada fila lleva la primera respuesta, «cómo llegó», aunque la persona la ajustara después (`meta.checkin_original`), y dos marcas, `editado` y `tardio`, para que quien analice decida si excluye esas filas. El número de check-ins de cada participante puede casar con el total de sesiones que el panel enseña de cada cuenta: el archivo se maneja con el protocolo del estudio y no se comparte. La tesis pierde el cruce entre uso y ánimo por participante, que el PO aceptó al decidirlo.
- **El consentimiento v3.2** tiene que decir que el check-in se usa en la conversación y, para quien acepta la investigación, en las cifras de la tesis, sin nombre y al cierre.

Como en §6.6, en la base no cambia nada: solo lo que sale hacia el panel.

### 6.8 Lo que el dispositivo guarda de una sesión (2026-10-17)

Un navegador se comparte —el equipo de la sala de cómputo, el celular de un familiar—, y lo que una sesión deja en él pasa a quien entre después. Esto es lo que la aplicación guarda en el dispositivo y cuándo lo borra (cambio `sesion-y-cabeceras`, D7; el código está en `frontend/src/utils/sesionEnElDispositivo.ts`).

| Qué | Dónde | Lleva algo de la persona | Cuándo se borra |
|---|---|---|---|
| Token y usuario de la sesión | `localStorage`: `mabel_token`, `mabel_user` | Su identidad (id, correo, nombre, rol) | Al salir, al borrar la cuenta y al recibir un 401. Entrar los reemplaza |
| **Historial en caché** | Caché del service worker `mabel-sessions-history` (`GET /api/v1/sessions*`; `NetworkFirst` con 5 s de espera, 100 entradas, 7 días) | Los títulos y los mensajes de las conversaciones que abrió | **Al entrar, al salir, al recibir un 401, al borrar la cuenta, al suprimir el historial, al quitar o borrar una conversación, al apagar el historial (también desde otro aparato, en cuanto este lo sabe), al revocar el consentimiento y cuando el servidor dice que ya no está vigente** (estas cuatro, desde el 2026-12-07) |
| **Borrador del chat** | `localStorage`: `mabel_draft`, como `{cuenta, texto}` | Lo que escribía cuando caducó su sesión | Se devuelve a su cuenta y se retira en el acto. **Entrar con otra cuenta lo borra**, y borrar la cuenta también. **Salir no lo borra**, porque el aviso de sesión caducada pasa por salir antes de que la misma persona vuelva a entrar |
| Preferencias de la pantalla | `localStorage`: `mabel_sidebar_open`, `mabel_avatar_visible`, `mabel_barge_in` y el silencio de la lectura en voz | Nada: son interruptores | No se borran |
| Fuentes, imágenes de la marca y precaché de la aplicación | Cachés del service worker | Nada | No se borran |

- **Sin red, la caché del historial se lee, no se escribe** (2026-12-07): al abrir la aplicación sin conexión, los guardianes del estudiante miran con `hayHistorialGuardado` si la caché guarda la lista de conversaciones de la cuenta y los mensajes de alguna, de menos de siete días (con el historial apagado el servidor no guarda mensajes, así que no hay nada que releer). El servidor solo entrega esas respuestas con un consentimiento vigente, y la caché es de la cuenta con sesión, porque se purga al entrar y cuando el consentimiento deja de estar vigente. Con esa lista dejan releer el historial y vuelven a preguntar cuando hay red. No se guarda nada nuevo en el dispositivo: la tabla de arriba sigue siendo todo lo que queda en él. Lo que se cambie desde otro aparato (revocar el consentimiento, apagar o borrar el historial) llega a este cuando tiene red, y entonces se borra. Es el límite propio de leer sin red, que ya existía con la aplicación abierta.
- **La purga** (`purgarCachesDeLaApi`) borra solo las cachés de la API, nunca falla y no hace nada donde el navegador no tiene `caches` (HTTP sin contexto seguro, navegadores sin service worker). Una prueba (`stores/__pruebas__/sesion-en-el-dispositivo.test.ts`) carga `vite.config.js` y falla si una regla del service worker guarda una ruta de `/api/` en una caché que la purga no conoce.
- **Por qué hace falta**: la caché casa por URL, y `/api/v1/sessions` es la misma para todas las cuentas. Con la red lenta (más de cinco segundos), Workbox responde desde la caché, así que en un navegador compartido quien entra después podría ver los títulos de quien salió. Está **deducido del código de Workbox y no reproducido en un navegador**.
- **Lo que no se cubre**: los metadatos de caducidad de Workbox (una base IndexedDB con la URL y la fecha de cada entrada, sin contenido; la URL puede llevar el id de la conversación) no se tocan, porque borrarlos descaducaría las demás cachés. Y quien cierra la pestaña sin salir deja su sesión abierta en ese navegador: eso es la misma sesión, no un traspaso.
- **Se acepta** que entrar borre la lectura sin conexión de la misma persona: al entrar hay red, y la caché se vuelve a llenar.
- **Sin historial** (§6.5) nada de esto cambia: los turnos de esa conversación nunca pasan por el almacenamiento.

### 6.9 Los datos del periodo de pruebas (2026-10-18)

Justo antes del estudio, el PO borra de producción todo lo que es de prueba (decisión 5): las cuentas de estudiante con todo lo suyo, todas las conversaciones, los eventos de seguridad, los reportes, las valoraciones y la bitácora que no documenta la configuración ni los roles del personal, con `backend/scripts/limpieza_de_datos_de_prueba.sql`, que deja su propia fila en la bitácora (`limpieza_de_datos_de_prueba`) con lo borrado de cada tabla y ningún dato personal; cuándo y cómo, en `docs/DEPLOY_RUNBOOK.md` §7.ter. Conoce las 13 tablas que quedan tras la migración 016 (§6.10): se ejecuta después del despliegue que la aplica.

### 6.10 Los cuestionarios del estudio ya no viven en la aplicación (2026-10-18)

Hasta esta fecha la base tenía dos tablas para los instrumentos del estudio —`survey_responses` (SUS, bienestar antes y después, rúbrica de empatía), que un administrador cargaba por CSV, y `empathy_ratings`— y el panel calculaba con ellas la pestaña «Estudio» y el SUS del Resumen. Por la decisión 63 del PO, los cuestionarios se hacen y se analizan **fuera de la aplicación, en Google Forms**, y la migración `016_retiro_del_estudio` borró las dos tablas, junto con la ruta de importación, la pestaña, el SUS del Resumen y la estadística pre/post (`docs/DB_SCHEMA.md`, Evo 016).

- **Qué guarda ahora la aplicación del estudio**: lo que ya guardaba de la conversación y del uso —sesiones, mensajes, valoraciones de sesión (`session_ratings`, la Satisfacción), eventos de seguridad—, con los mismos plazos y supresiones de este documento, y los **grupos de cuentas** (`users.cohort`). Ya no guarda respuestas de ningún cuestionario: no hay, por tanto, nada de eso que preservar, redactar o suprimir al borrar una cuenta (antes, `survey_responses.user_id` quedaba en `NULL` para conservar los agregados).
- **Qué NO rige esta política**: lo que Google Forms guarda de quien responde (el formulario pide el correo para constar que es de la UMB, decisión 66), cuánto tiempo y quién lo ve. Lo decide el equipo de investigación, y el consentimiento (`docs/CONSENTIMIENTO_v3.2.md`) describe el tratamiento de los datos *dentro* de la aplicación; si tiene que decir algo del cuestionario externo es una decisión del PO.
- **Lo borrado**: la migración borra las filas que hubiera (en producción, las de prueba, que la limpieza de §6.9 habría borrado de todos modos) y deja en el registro del despliegue cuántas eran. No se exportan antes: si alguien las quiere, la copia de la base previa al despliegue (`docs/DEPLOY_RUNBOOK.md` §7.bis) es la única fuente. La bajada de la migración recrea las tablas vacías.

---

## 7. Endpoints

> **Importante**: el toggle `save_history` NO se ejecuta vía `PUT /preferences`. El servicio `history_service.HistoryService.apply_history_toggle_off()` se invoca desde endpoints dedicados en `data_control_router.py` que sí ramifican por scope y emiten el `audit_log` correcto. Desde el 2026-11-03 cada uno de esos flujos (la acción, `save_history` cuando cambia y la fila de bitácora) se confirma una sola vez en `HistoryService`, y si algo falla antes no persiste nada (cambio `capas-y-transacciones`). `PUT /preferences` (preference_router) solo persiste el flag sin lógica adicional — usarlo NO dispara las acciones descritas en §2.

| Verbo | Path | Acción | Audit log action | Implementación |
|---|---|---|---|---|
| `POST` | `/api/v1/users/me/history/toggle-off` | Toggle OFF `save_history` con ramificación por scope (soft hide para `uso_mejora_anon`; hard delete para `solo_uso`) | `history_toggle_off` | `data_control_router.py` → `HistoryService.turn_history_off()`, que llama a `apply_history_toggle_off()` y confirma la acción, `save_history` y la bitácora juntas (desde el 2026-11-03) |
| `POST` | `/api/v1/users/me/history/toggle-on` | Toggle ON `save_history`. Sesiones nuevas nacen visibles; las existentes (soft-hidden previas) NO se re-exponen. | `history_toggle_on` | `data_control_router.py` → `HistoryService.turn_history_on()` |
| `PUT` | `/api/v1/preferences` | Persiste preferencias sin lógica adicional. **NO usar para toggle save_history** — usa los dos endpoints anteriores. | (sin audit) | `preference_router.py:32` |
| `PATCH` | `/api/v1/sessions/{id}/hide` | Soft hide individual | `session_hidden` | `data_control_router.py` → `HistoryService.hide()` |
| `DELETE` | `/api/v1/sessions/{id}` | Hard delete individual | `session_deleted_hard` | `data_control_router.py` → `HistoryService.delete_session()` |
| `DELETE` | `/api/v1/users/me/messages` | Hard delete todas las conversaciones (preserva cuenta). Exige `{"confirmation": "CONFIRMAR"}` | `user_messages_hard_delete` | `data_control_router.py` → `HistoryService.delete_all_sessions()`, sobre `hard_delete_all_user_messages` |
| `PATCH` | `/api/v1/consents/current` action=`re-accept` | Re-acepta consentimiento previo. No toca data. | `consent_granted` | `consent_router.py` |
| `PATCH` | `/api/v1/consents/current` action=`reduce-scope` | Cambia scope a `solo_uso`. No borra retroactivamente. | `consent_revoked` (parcial) | `consent_router.py` |
| `PATCH` | `/api/v1/consents/current` action=`revoke` | Revoca total: `revoked_at = NOW()`. Pierde acceso hasta re-aceptar. Tus datos NO se eliminan. | `consent_revoked` | `consent_router.py` |
| `DELETE` | `/api/v1/users/me` | Hard delete cuenta entera (D-14). CASCADE sobre sessions/messages/preferences/consents. `safety_events.user_id` y `session_id` quedan NULL. Audit emitido ANTES del DELETE **sin `details` y sin IP**, y a continuación se anonimiza la bitácora previa de esa persona (§3.1). | `user_delete` | `account_service.py` |

---

## 8. Cambios al schema (mig 012)

```sql
ALTER TABLE sessions
  ADD COLUMN hidden_at TIMESTAMPTZ NULL,
  ADD COLUMN hidden_reason TEXT NULL,
  ADD CONSTRAINT ck_sessions_hidden_reason CHECK (
    hidden_reason IS NULL
    OR hidden_reason IN ('user_toggle_off', 'user_per_session', 'admin_action')
  );

CREATE INDEX idx_sessions_user_visible
  ON sessions (user_id, started_at DESC)
  WHERE hidden_at IS NULL;
```

---

## 9. Referencias

- Ley 1581/2012 art. 4 (principios), art. 5 (datos sensibles), art. 8 (derechos del titular — incluye supresión lit. e), art. 9 (autorización revocable).
- Decreto 1377/2013 art. 5 (información previa), art. 6 (datos sensibles), art. 21 (derecho de supresión).
- Resolución 8430/1993 art. 11 (clasificación de riesgo en investigación).
- `MEMORY.md` D-14 (Hard DELETE directo MVP).
- `MEMORY.md` Evo 005b (safety_events.user_id SET NULL).
- `docs/ADMIN_PANEL.md` §10 (audit_logs catálogo), §12 (privacidad cruzada).

---

## 10. Cron de redacción L2 — `redact_old_message_ids`

**Implementación**: `backend/scripts/redact_old_message_ids.py` + `railway.cron.toml`. Desde el 2026-10-17 retira además, en la misma corrida, el texto de las notas de revisión con más de 180 días (abajo, «Las notas de revisión»).
**Cadencia**: diaria, 03:00 UTC (22:00 hora Bogotá — off-peak).
**Service Railway**: separado del web (`uvicorn`), mismo Dockerfile, `restartPolicyType="NEVER"`.

### Qué hace

```sql
-- SQL real del script (backend/scripts/redact_old_message_ids.py):
UPDATE safety_events
SET    payload = payload - 'message_id'
WHERE  created_at < NOW() - make_interval(days => :days)
  AND  payload ? 'message_id';
-- :days se bindea como integer (RETENTION_DAYS = 30); make_interval evita
-- string-concat frágil con asyncpg.
```

- **Elimina solo la clave `message_id`** del JSONB `payload`. Resto del payload (`severity`, `matched_keywords`, etc.) intacto.
- **No borra filas**: el `safety_event` sigue contando para métricas (Tab D, dashboard 24h, conteos históricos).
- **Idempotente**: cláusula `payload ? 'message_id'` evita re-tocar filas ya redactadas → re-correr el cron es no-op.
- **Sin índice dedicado**: el único índice con `created_at` (`idx_safety_events_user_time`) es compuesto y lidera con `user_id`, así que Postgres hará seq scan para esta query. Aceptable para el piloto (decenas de filas/día). Si `safety_events` crece a >100k filas tras producción, considerar `CREATE INDEX idx_safety_events_created_at ON safety_events(created_at) WHERE payload ? 'message_id'` (parcial: solo indexa lo que el cron toca).

### Por qué redactar y no borrar

Los `safety_events` son la línea base de alarma de seguridad (suicidio, autolesión, crisis). Eliminarlos rompería:

- Métricas longitudinales (`safety_events_per_day` 14d/30d en panel admin).
- Auditoría legal: si Defensoría del Pueblo pide ver el agregado de eventos de risk_detected históricos, deben existir.
- Investigación de la tesis (anonymizada — el `user_id` ya pudo quedar NULL por D-14, ver Evo 005b).

Redactar solo el `message_id` rompe la correlación con un turno específico (que el estudiante puede haber borrado) sin perder señal estadística.

### Las notas de revisión: 180 días desde cada nota (SEG-09b, 2026-10-17)

Cada nota con que se revisa un evento vive en dos copias: la entrada de `safety_events.payload.admin_notes` (`{at, status, note, by_role, by_id}`) y la fila `review_safety_event` de la bitácora (`details.notes`). Quien la escribe atiende a la persona, y es natural que la nombre. Hasta esta fecha ninguna de las dos copias tenía plazo, y borrar la cuenta no las tocaba.

**Plazo** (decisión 18 del PO, 2026-10-13): el texto se retira a los **180 días**, contados desde la fecha de **cada nota** (`at`, y `created_at` en la bitácora), no desde el evento: una revisión escrita tarde sobre un evento viejo cumple su plazo entero. Lo hace el mismo cron, en la misma transacción que el `message_id`, con su propia constante (`NOTE_RETENTION_DAYS = 180`). Las dos copias se leen con `SELECT … FOR UPDATE` y se reescriben en Python, con las funciones de `backend/app/core/notas_de_revision.py`, que definen qué es retirar una nota también para el borrado de una cuenta. Se leen y se bloquean **solo las vencidas**: el plazo de las entradas lo filtra el SQL, con un cast protegido (`pg_input_is_valid`, PostgreSQL 16 o posterior) y solo sobre el formato exacto que escribe la aplicación; lo que no sabe leer lo decide Python. Hasta la revisión de código del 2026-10-17 se leían todos los eventos con alguna nota con texto, y un PATCH del revisor sobre cualquiera de ellos esperaba al commit del cron.

**Qué se quita y qué se queda**: se quita el texto (`note` en la entrada; `notes` pasa a `null` en la fila). Se quedan la fecha, el estado, el rol y el autor —quién revisó y cuándo es el rastro de la revisión—, más una marca `note_purged_at` con la fecha de la retirada, para que el panel diga «nota retirada» y no «se cambió el estado sin dejar nota». Una revisión sin nota no se toca. Una entrada con una fecha que no se puede leer se deja como está y se cuenta en el registro: no detiene la corrida. Es idempotente: lo retirado ya no tiene texto.

**Al borrar la cuenta** (los dos caminos, §3.1 y §6.4): se retiran en el acto, sin esperar al plazo, las notas de **revisión clínica** de los eventos del estudiante, con la misma regla para las dos copias (quién la escribió: `by_role` en la entrada, `actor_role` en la fila), en las dos copias, antes del DELETE y en la misma transacción que la limpieza de la bitácora (`backend/app/services/notas_de_revision.py`). Las que escribió un administrador esperan a su plazo, y también las anteriores a la migración 014 (2026-09-14), que son suyas porque antes no existía otro rol: su entrada no lleva `by_role` y su fila dice `actor_role='admin'`. El administrador lee el texto de las suyas, y si desapareciera al borrar una cuenta, comparar dos lecturas le diría de quién era el evento, que es lo que cerró `eventos-sueltos` (decisiones 32 y 33). Esa nota no puede nombrar al estudiante: el administrador no sabe quién es (D-29). Por lo mismo, de una nota clínica el administrador no recibe la marca de retirada, y en la bitácora sigue viendo `notes_present: true`.

**Quién lee la nota** (lo dice el aviso del campo, en la cola): la de revisión clínica, solo revisión clínica; la de un administrador, la administración y revisión clínica. Ningún CSV la exporta.

**Registro**: dos líneas por corrida, además de la de `message_id`:

```
[redact_review_notes] removed the text of N review notes from M safety_events (notes older than 180 days; K with an unreadable date left as they were)
[redact_review_notes] removed the text of N review notes from audit_logs (review_safety_event rows older than 180 days)
```

**La primera corrida en producción**: ensayo de solo lectura del 2026-10-17 (el orquestador): 1 nota con texto en `admin_notes` (la más antigua, del 2026-09-20) y 1 fila `review_safety_event` con `notes`. Ninguna pasa de 180 días: la primera corrida no retira nada; la primera nota vence hacia el 2027-03-19. Si la tesis fuera a analizar el texto de las notas, habría que exportarlo antes.

**Pruebas**: `backend/tests/postgres/test_retencion_de_notas.py` (el cron, contra PostgreSQL) y `backend/tests/test_notas_al_eliminar_la_cuenta.py` (los caminos de borrado y que el administrador no vea cambiar nada). Si se cambia el plazo, cambia también `DIAS_DEL_TEXTO_DE_UNA_NOTA` en `frontend/src/constants/notasDeRevision.ts`, que lo dice en pantalla; una prueba de vitest los compara.

### El evento de la segunda capa (2026-10-17)

Desde el cambio `deteccion-en-dos-capas`, un turno también cuenta como evento cuando Mabel deriva a una línea de crisis, aunque ninguna clave haya casado (decisiones 21 y 52 del PO). El evento es un `risk_detected` más, con `payload = {filter: "derivacion", severity: 5, lineas_nombradas, message_id: null}`, y guarda **menos** que uno de la primera capa:

- **ninguna palabra** del estudiante ni de Mabel: ni siquiera las claves que casaron, porque no casó ninguna;
- `lineas_nombradas`: los números de la lista de líneas que nombró (106, 123…), iguales para todo el mundo. Desde la decisión 83 (2026-11-02), solo los que aún no habían contado en esa conversación: volver a nombrar una línea no deja otro evento, y eso significa también menos filas;
- `message_id`, siempre nulo, como el del posfiltro.

Se conserva, se redacta y se borra como cualquier otro `safety_event`: el cron L2 no tiene nada que quitarle, y borrar la conversación o la cuenta lo deja sin `session_id` o sin `user_id` (D-14). No es un dato nuevo del estudiante: es lo que Mabel hizo, sin lo que dijo. Lo que ve cada rol, en `docs/ADMIN_PANEL.md`.

### Operación manual

```bash
# Local
cd backend && source .venv/bin/activate
python -m scripts.redact_old_message_ids

# Producción (Railway shell del cron service)
python -m scripts.redact_old_message_ids
```

### Validación: las pruebas (2026-10-17, cambio `ci-completo`, Q-2)

Hasta el 2026-10-17 el cron corría cada noche en producción sin ninguna prueba que lo ejecutara; se validaba a mano con un guion de un solo uso (el «smoke test» que estaba aquí, que además usaba una base y un puerto, `mabel_dev` en el 5433, que ya no son los de desarrollo). Lo sustituyen estas pruebas, que lanzan el cron **como lo lanza Railway** (`python -m scripts.redact_old_message_ids`, en un proceso aparte, con `DATABASE_URL` apuntando a una base desechable) y miran la salida, el código de salida y las filas:

- `backend/tests/postgres/test_cron_l2_en_postgres.py` (contra PostgreSQL; corre en el job `postgres` del CI en cada push, `docs/TESTING_STRATEGY.md` §5):
  - `test_redacta_solo_los_eventos_viejos_con_message_id`: los dos lados del límite de 30 días (30 días y una hora se redacta; 29 días y 23 horas no), el evento con la clave nula (así la escribe el prefiltro), el que no tiene la clave y el de `payload` nulo. Conserva el resto del `payload` y la salida dice cuántos eventos redactó.
  - `test_una_segunda_pasada_no_toca_nada`: la segunda corrida dice 0 y no cambia ninguna fila (la idempotencia de `payload ? 'message_id'`).
  - `test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje`: el evento lo escribe `GuardrailsService.post_filter` con el repositorio real, se envejece 31 días y se exige que **el id del mensaje no aparezca en ninguna parte del `payload`**, con ningún nombre de clave. Es la que cae si el escritor guarda el id como `mensaje_id`: el cron saldría con 0 cada noche sin redactar nada, que es el fallo silencioso de verdad.
- `backend/tests/test_cron_l2.py` (sin base): con la base inalcanzable el cron **sale con 1 y escribe `ERROR` en la salida de errores**, que Railway registra como una corrida fallida. La auditoría (Q-2) creía que este camino callaba; medido el 2026-09-27 no es así, y la prueba lo fija. Lo silencioso es otra cosa: un `UPDATE` que no casa nada sale con 0.

El cron actúa sobre toda la tabla y la base de pruebas es compartida: cada prueba marca sus eventos con un tipo propio y mira solo esos, y el número de eventos del registro se compara con el que cuenta la prueba justo antes. La retención de las notas de revisión, que hace la misma corrida, tiene las suyas (`test_retencion_de_notas.py`). Para correrlas en local: `docs/LOCAL_DEV_SETUP.md` §9.bis (cambiando `tests/postgres` por `tests/postgres/test_cron_l2_en_postgres.py` si se quiere solo esta). Si alguna prueba destapara un defecto del cron, no se arregla en el mismo cambio: arreglarlo cambia qué se conserva de los eventos de seguridad, y lo decide el PO.

### Cuándo cambiar `RETENTION_DAYS`

La constante está al inicio de `backend/scripts/redact_old_message_ids.py` (buscar `RETENTION_DAYS =`). Si se mueve, actualizar también — todos los puntos donde el número "30" aparece junto a "días" o "retención":

- `docs/ADMIN_PANEL.md` § 12.1 (fila L2 de la tabla de privacidad).
- `docs/DATA_RETENTION_POLICY.md`: el cuerpo de §10 y el bloque SQL al inicio de §10.
- Manual técnico y de usuario (si mencionan la ventana).

> Nota: §4 de este documento describe **ventanas de visualización de UI**, no la ventana de retención de payloads. Cambiar `RETENTION_DAYS` no obliga a editar §4.

---

## Voz — actualización 2026-09-06 (D-23)

El reconocimiento (ASR) y la síntesis de voz (TTS) se ejecutan **en el navegador** con la Web Speech API. Consecuencias para retención y minimización:

- El backend **ya no recibe ni almacena audio**: `POST /asr/transcribe`, `UPLOAD_DIR` y los `attachments` de audio fueron retirados. Solo llega al servidor el texto transcrito, como cualquier mensaje.
- En navegadores cuyo motor de reconocimiento es remoto (p. ej. Chrome), **el audio del usuario se envía al proveedor del navegador** para su transcripción. Mabel IA no controla esa transferencia ni su retención.
- **Pendiente antes del piloto**: reflejar este flujo en el texto del consentimiento informado (nueva fila en `consent_versions`, re-aceptación obligatoria) y en la política de privacidad visible en la app. Hasta entonces, el consentimiento vigente describe un tratamiento de voz que ya no coincide con la implementación.
