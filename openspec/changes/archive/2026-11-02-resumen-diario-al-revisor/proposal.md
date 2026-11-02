## Why

Hoy nadie le dice a la persona de revisión clínica que hay eventos de seguridad esperándola. La bandeja (`/admin/safety-events`) cuenta los pendientes en el menú lateral, pero ese contador solo se ve con la sesión abierta: si ella no entra, el evento espera. Es el defecto que `docs/PLAN_DE_CIERRE_2026-10-13.md` §2 (fila 11) nombró al preguntar cómo se entera Bienestar.

Decisión del PO (§2 fila 11, 2026-10-13; §2 fila 44, «Resumen diario a Bienestar», 2026-10-17):

- Un correo diario a la persona de revisión clínica con **cuántos eventos hay sin revisar**, y nada más: ni nombres, ni correos, ni textos, ni horas, ni identificadores. El correo es una señal para entrar al panel, no un canal de datos del estudiante. Eso mantiene la regla de D-29: la identidad detrás de un evento solo se ve en el panel, con la consulta registrada.
- **A las 7:00 de Bogotá, y solo los días con eventos sin revisar.** La recomendación era todos los días; el PO decidió con 0 no enviar nada.
- Riesgos aceptados (§3 del plan): un evento grave puede esperar hasta 24 horas (fila 11), y el correo no acorta esa espera, solo evita que dependa de que alguien abra la bandeja; y un fallo del envío se confunde con un día sin eventos pendientes (fila 44), que acotan el registro del servicio, que dice cada día si lo mandó, y la guía del revisor, que dirá que el panel es la fuente.
- Va en un **servicio cron nuevo de Railway**, que crea el PO con los pasos que este cambio le deja.

Pertenece al bloque **B** del plan de cierre (§4), fila B3 (`resumen-diario-al-revisor`). Es independiente de B1 y B2 (toca detección y saludo; este cambio solo lee el recuento de eventos que ya existen) y de B4.

## What Changes

- **Un guion de cron nuevo**, `backend/scripts/resumen_diario_al_revisor.py`. Cuenta los eventos `safety_events.status = 'active'` —la misma regla del contador del menú lateral, definida una sola vez— y, si hay al menos uno, manda un correo a cada cuenta `clinical_reviewer` activa (sin `disabled_at` ni `deleted_at`, de cualquier dominio). A nadie más: ni administradores ni estudiantes.
- **Una plantilla de correo**, `resumen_diario_de_eventos` en `email_templates.py`: asunto «Hay N eventos de seguridad sin revisar en Mabel», texto y HTML, con un botón al panel (`/admin/safety-events`). Lleva el recuento y el nombre de quien lo recibe, y nada del estudiante. Dice que es un resumen diario y no una alerta en tiempo real.
- **Un servicio cron propio**, configurado por `railway.resumen-diario.toml`: `cronSchedule = "0 12 * * *"` (12:00 UTC = 07:00 de Bogotá, que no tiene horario de verano), `restartPolicyType = "NEVER"` y un `startCommand` que solo corre el guion. Variables: `DATABASE_URL`, `RESEND_API_KEY` y `CANONICAL_HOST`.
- **El guion se defiende de los despliegues.** Railway ejecuta el `startCommand` de un cron también en cada despliegue (`docs/DEPLOY_RUNBOOK.md` §5.3), y cada push a `master` redespliega todos los servicios del repositorio. Por eso el guion solo envía de 07:00 a 08:59 de Bogotá y marca cada correo con una clave de idempotencia de Resend por día, cuenta y recuento. Una variable de un solo uso, `RESUMEN_DIARIO_FORZAR=1`, salta la ventana para que el PO compruebe el primer envío.
- **Una línea de registro cada día** que dice si mandó, cuántos eventos había y a cuántas cuentas, y un código de salida distinto de cero si algo que debía salir no salió. El PO lo ve en Railway como una corrida fallida.
- **Nada en la bitácora.** No se escribe ninguna fila en `audit_logs`: leer un recuento no es consultar la identidad de nadie, y otro agente cierra a la vez el contrato de las claves de la bitácora.
- **La regla de «sin revisar» pasa a un solo sitio**: `ESTADO_SIN_REVISAR` en `models/safety_event.py` y `SafetyEventRepository.count_sin_revisar()`, que usan el contador del menú (`GET /admin/safety-events/pending-count`) y el guion.
- **La imagen lleva el guion nuevo**: `.dockerignore` lo permite y `test_despliegue.py` lo vigila, junto con el `.toml` nuevo.

## Capabilities

### New Capabilities

- `resumen-diario-al-revisor`: qué manda el correo diario, a quién, cuándo, qué no lleva y cómo se ve si falla.

### Modified Capabilities

- `despliegue`: la lista de guiones que viajan en la imagen pasa de tres a cuatro, y la prueba que vigila lo que ejecuta producción lee también el `.toml` nuevo.

## Impact

- **Backend**:
  - `scripts/resumen_diario_al_revisor.py` (nuevo);
  - `app/services/email_templates.py` (la plantilla);
  - `app/models/safety_event.py`, `app/repositories/safety_event_repository.py` y `app/services/admin/safety_events_service.py` (la regla de «sin revisar» en un solo sitio).
- **Configuración e imagen**: `railway.resumen-diario.toml` (nuevo), `.dockerignore`.
- **Pruebas**: `tests/test_resumen_diario_al_revisor.py` (nuevo), `tests/postgres/test_resumen_diario_en_postgres.py` (nuevo, contra PostgreSQL) y `tests/test_despliegue.py`.
- **Documentación**: `docs/DEPLOY_RUNBOOK.md` (el servicio nuevo, paso a paso), `docs/BACKEND_SERVICES.md`, `docs/ADMIN_PANEL.md` (lo que recibe revisión clínica) y `CLAUDE.md` (Hosting: un segundo servicio cron).
- **Fuera del repositorio** (lo hace el PO): crear el servicio en Railway con el `Config Path` y las tres variables, y comprobar el primer envío.
- **Datos**: ninguna migración y ninguna escritura. El guion solo lee `safety_events.status` (para contar) y `users` (`id`, `email`, `display_name`, de las cuentas de revisión clínica).

## Qué NO se hace

- **No se manda nada del evento ni del estudiante**: ni la gravedad, ni el tipo, ni el día o la hora, ni cuántos estudiantes distintos. El recuento ya es todo lo que el PO pidió. Contar personas distintas, o dar la hora del más antiguo, abriría justo lo que A2 y A3 cerraron para el administrador.
- **No se manda a los administradores.** El resumen es de revisión clínica (fila 11). El administrador ve el mismo contador en el menú del panel.
- **No se manda un correo con 0 pendientes**, ni siquiera «hoy no hay nada» (decisión 44).
- **No es una alerta inmediata.** Un evento grave puede esperar hasta 24 horas, riesgo aceptado (§3 del plan). Los textos no prometen otra cosa.
- **No se escribe en `audit_logs`** ni se crea una acción nueva de bitácora. El rastro es la línea de registro.
- **No corre `alembic upgrade head`.** El servicio solo lee, el web es quien migra, y un tercer servicio migrando a la vez en cada despliegue añade una carrera sin proteger nada (`design.md`, D5).
- **No se añade una tabla ni una columna** para recordar «ya se envió hoy». La idempotencia la da Resend, con una clave por día.
- **No se cambia la hora por cuenta.** La pregunta 6 de la guía (a qué hora prefiere la persona recibirlo) queda para ella: cambiar la hora es cambiar una línea del `.toml` y la constante del guion, y una prueba las mantiene juntas.
- **No se escribe la guía del revisor** (§4 del plan, «Manuales»): este cambio deja en `ADMIN_PANEL.md` lo que ella tiene que explicar del correo.

## Decisiones del PO que aplica

- **2026-10-13, §2 fila 11**: un correo diario con cuántos eventos hay sin revisar. Sin datos del estudiante.
- **2026-10-17, §2 fila 44**: a las 7:00 de Bogotá y solo con eventos pendientes, contra la recomendación de todos los días. Necesita un servicio cron nuevo, que crea el PO con los pasos que deja este cambio.
- **2026-10-13, §3**: un evento grave puede esperar hasta 24 horas, y un fallo del envío puede confundirse con un día sin pendientes. Aceptados.
- **2026-09-13, D-29**: la identidad detrás de un evento solo la ve revisión clínica, en el panel y con la consulta registrada. El correo no la lleva.
- **2026-10-17, decisión 37**: prisa, sin bajar las validaciones.
