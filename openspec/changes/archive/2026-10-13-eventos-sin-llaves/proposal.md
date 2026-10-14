## Why

El administrador técnico no debe saber qué estudiante está detrás de un evento de riesgo: esa identidad es del revisor clínico, y cada vez que la mira queda registrado (D-29). La tercera ronda de la auditoría encontró que el administrador llega a ella por tres vías, sin exportar nada raro y sin dejar una sola fila `view_student_identity` (`docs/AUDITORIA_CODIGO_2026-09-27.md`, §3). Comprobadas en el código de hoy:

- **Un reporte delata al estudiante y todo su historial de crisis (R3-1, crítica).**
  1. Al reportar una respuesta de Mabel, `report_service.py` crea en la misma transacción un evento `user_report` con el `user_id` de quien reporta, la conversación y `payload={"report_id": …}`. Lo hace con **todo** reporte, no solo con los graves, que es lo que decía `docs/API_REFERENCE.md`.
  2. `_sanitize_payload` solo oculta el contenido de los mensajes y las notas, así que `report_id` llega al administrador. La cola lo rotula «Código del reporte».
  3. Reportes le entrega ese mismo código junto al `reporter_id` completo, con enlace a la ficha. La hora coincide al microsegundo y el prefijo de la conversación también: la unión ni siquiera necesita el código.
  4. El CSV de la cola lleva un seudónimo **fijo por persona**. Desde ese único evento se llega a todos los eventos de crisis del estudiante, de cualquier día y conversación. El CSV de Métricas → Seguridad lleva el mismo seudónimo.
- **Las notas del revisor clínico le llegan en claro (R3-2, alta).** La cola le entrega el texto de cada nota (`notes_history`) y la bitácora lo guarda en `details.notes`. Si el revisor escribe el nombre o el correo del estudiante, cosa natural en su trabajo, el administrador lo lee junto al evento.
- **La hora exacta de cada evento se cruza con las horas de sesión de cada estudiante con nombre (R3-3).** El administrador ve unas en la cola, el Resumen y el CSV, y las otras en el CSV de Uso y en la última sesión de Usuarios. La auditoría estima que así atribuye entre el 60 y el 100 % de las personas con eventos, y que ninguna de las cuatro opciones que se le habían planteado al PO lo cierra sola.

Hoy la base de producción solo tiene datos de prueba. Con el primer reporte de un participante, la primera vía queda abierta.

Decisiones del PO que aplica, del 2026-10-13 (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §2):

- **Pregunta 15**: cortar del lado del evento. En los eventos que nacen de un reporte, el administrador deja de ver el código del reporte y el prefijo de la conversación; de las notas del revisor ve solo que existen y cuándo. Reportes no cambia.
- **Pregunta 16**: el administrador ve los eventos con fecha y sin hora, en la cola, el Resumen y el CSV, y el CSV de la cola pierde el seudónimo fijo por persona. El revisor clínico conserva la hora.

Es el cambio A2 del plan de cierre. Va después de `arreglos-de-la-ronda-3` y antes de `alcances-del-admin`, que cierra las otras tres cosas que el administrador puede hacer.

## What Changes

Todo lo que sigue es **solo para el administrador**. El revisor clínico recibe lo mismo que hoy.

- **Eventos que nacen de un reporte**: llegan sin `report_id` y sin el prefijo de la conversación, en la cola y en el Resumen. En los dos CSV salen sin seudónimo de conversación.
- **Lo que viaja del evento es una lista de permitidos**, no una lista de prohibidos: la gravedad, las claves que casaron y qué filtro lo detectó. Una clave nueva en `payload` no llega al administrador hasta que alguien la permita.
- **Notas del revisor**: el administrador recibe que hay una nota, de qué estado, de qué rol y cuándo se escribió. No el texto. Lo mismo en la bitácora y en su CSV.
- **La hora**: el administrador recibe la fecha del evento, no la hora. Dentro de un mismo día, el orden en que los ve no sigue la hora. Tampoco la puede deducir de cómo responde el panel: el filtro por fechas de la cola corta el día en Bogotá, como la fecha que se ve, y el Resumen cuenta los eventos de hoy en vez de los de las últimas 24 horas, que era una ventana que se vaciaba evento a evento.
- **Los dos CSV que tocan eventos** (el de la cola y el de Métricas → Seguridad) dejan de llevar un seudónimo por persona. Ninguna salida da a cambio una cifra de personas con eventos: la primera versión de este cambio la añadía a Métricas → Seguridad, y se retiró antes de salir porque, con un rango de fechas libre, restando rangos dice qué eventos son de la misma persona (`design.md`, D5).
- **El panel** pinta lo anterior: fecha sin hora, los eventos de un reporte sin conversación (cada uno suelto, no todos juntos en un grupo sin nombre) y las notas como «hay una nota de revisión clínica», sin texto.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `privacidad-d29`: lo que el administrador recibe de un evento, de sus notas y de su hora.
- `exportaciones-csv`: los dos CSV que tocan eventos, sin seudónimo de persona.
- `bitacora-de-auditoria`: el texto de las notas de revisión, oculto para el administrador.
- `eventos-de-seguridad`: el orden de la cola para el administrador y los eventos sin conversación.

## Impact

- **Backend**: `services/admin/safety_events_service.py`, `repositories/safety_event_repository.py` (el orden), `services/admin/metrics_service.py` (el Resumen, la pestaña Seguridad y su CSV), `services/admin/bitacora_para_el_administrador.py`, `schemas/admin.py`.
- **Frontend**: `pages/admin/SafetyEvents.tsx`, `pages/admin/Dashboard.tsx`, `pages/admin/Metrics.tsx` y el tipo del evento.
- **Pruebas**: el montaje que reproduce la unión (crear un reporte y leer como administrador la cola, el Resumen, los dos CSV y la bitácora), con una mutación por cada llave.
- **Documentación**: `docs/ADMIN_PANEL.md` (§4.bis y §10.4.bis), `docs/API_REFERENCE.md`, `docs/DATA_RETENTION_POLICY.md`, `CLAUDE.md` (sección Roles) y la guía del revisor clínico, que nace aquí.
- **Base de datos**: nada. Se filtra al leer, así que cubre también las filas que ya existen.
- **Despliegue**: uno solo. La tesis pierde, a sabiendas, poder contar eventos por participante desde un CSV.

## Qué NO se hace

- **No se toca Reportes.** El administrador sigue viendo quién reportó: es lo que le permite moderar (pregunta 15, y `docs/AUDITORIA_CODIGO_2026-09-27.md`, §6).
- **No se quita nada al revisor clínico.** Ni la hora, ni la conversación, ni sus propias notas.
- **No se engruesan las horas del lado identificado**: las de sesión en Uso, la última sesión en Usuarios y la bitácora se quedan como están (pregunta 16). Lo que queda de correlación se documenta.
- **No se borra ni se reescribe ninguna fila.** Las notas y los eventos siguen guardados enteros; lo que cambia es qué sale hacia cada rol.
- **No se alinea el código de la bitácora con lo que decía el documento** (SEG3-03, ya corregido en `arreglos-de-la-ronda-3`).
