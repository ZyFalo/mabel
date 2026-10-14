## Why

`eventos-sin-llaves` (A2, desplegado el 2026-10-13) le quitó al administrador lo que unía un evento de seguridad con una persona: la hora, el código del reporte, el texto de las notas clínicas y el seudónimo de persona de los CSV. Al cerrarlo quedaron dos vías de otra familia. En las dos, algo de lo que el administrador ve de un evento **cambia** cuando un estudiante hace algo que el administrador también ve. Comparar dos lecturas dice qué eventos cambiaron, y la otra pantalla dice de quién eran.

- **La conversación de un evento se vacía cuando el estudiante la borra.** Al borrar una conversación, o la cuenta entera, los eventos se conservan con `session_id` en nulo (D-14). Para el administrador pasan de «Sesión a1b2c3d4» a «Sin conversación asociada», con el mismo `id`, y en los dos CSV pierden su seudónimo de conversación. La bitácora le dice qué estudiante borró una conversación y cuándo (oculta cuál, no quién), y Usuarios, qué cuenta ya no está. Lo encontró la revisión de código de A2.
- **Las cifras de investigación de Seguridad cambian cuando alguien entra o sale del estudio.** La tasa de respuestas con señal de riesgo, las claves más frecuentes y el CSV de Métricas → Seguridad solo cuentan los eventos de quien entra en la investigación (`consent_eligibility`: consentimiento con ese alcance y rol de estudiante). El filtro se aplica a los eventos de siempre, así que cuando alguien entra o sale del conjunto, todos sus eventos aparecen o desaparecen de golpe. El administrador sabe quién fue porque lo hizo él (dar el rol clínico a un estudiante lo saca; quitárselo lo devuelve; borrar una cuenta saca sus eventos del CSV) o porque lo ve (un cambio de alcance o una revocación quedan en la bitácora con su autor). Lo encontré al repasar A2.

Decisiones del PO del 2026-10-13 (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §2), las dos con la recomendación:

- **32**: el administrador deja de ver la conversación de cualquier evento. Cada evento sale suelto, como ya los de un reporte. El revisor clínico sigue agrupando por conversación.
- **33**: la pestaña Seguridad de Métricas y su CSV pasan a ser operativos: cuentan todos los eventos. Las cifras de seguridad de la tesis se sacan una sola vez, al cerrar el estudio, de quienes entren entonces.

Y la **34**: que quien tiene el panel abierto vea llegar cada evento se acepta y se documenta. No cambia código.

Es la primera mitad de A3. La segunda, `alcances-del-admin`, es la de los cambios de correo y de rol.

## What Changes

Todo es **solo para el administrador**. El revisor clínico recibe lo mismo que hoy.

- **Ningún evento lleva conversación.** En la cola, en la respuesta del PATCH y en el Resumen, `session_id_truncated` llega en nulo para todos los eventos, no solo para los de un reporte. Los dos CSV que tocan eventos pierden la columna `session_id_hash`.
- **El panel lo pinta como lo que es.** Para el administrador la cola es una lista de eventos: sin la vista por conversaciones, que solo le daría una tarjeta por evento. El widget del Resumen pasa de «Últimas conversaciones con eventos de seguridad» a «Últimos eventos de seguridad», sin la columna de la conversación.
- **La pestaña Seguridad cuenta todos los eventos.** La tasa de respuestas con señal de riesgo, las claves más frecuentes y su CSV dejan de filtrar por quién entra en la investigación, como ya no filtran la cola, el Resumen y las dos gráficas de la misma pestaña. Sus textos lo dicen.
- **Las cifras de la tesis tienen su sitio.** Un script de solo lectura, para el cierre del estudio, saca las cifras de seguridad de quienes entren en la investigación: eventos por día y por tipo, tasa, claves más frecuentes y cuántas personas tuvieron detecciones.
- **Una prueba fija la propiedad, no los campos.** Lo que el administrador recibe de un evento no cambia cuando el estudiante borra la conversación o la cuenta, ni cuando alguien entra o sale del conjunto de la investigación.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `privacidad-d29`: el administrador no recibe la conversación de ningún evento, y nada de lo que recibe cambia por lo que haga un estudiante.
- `exportaciones-csv`: los dos CSV que tocan eventos, sin seudónimo de conversación; el de Seguridad, de todos los eventos.
- `eventos-de-seguridad`: la cola del administrador como lista, y el widget del Resumen.

## Impact

- **Backend**: `services/admin/safety_events_service.py` (la vista del administrador y el CSV de la cola), `services/admin/metrics_service.py` (el widget del Resumen, la pestaña Seguridad y su CSV), `services/consent_eligibility.py` (la tabla de qué se filtra), y un script nuevo en `backend/scripts/`.
- **Frontend**: `pages/admin/SafetyEvents.tsx` (sin vista por conversaciones cuando no llega ninguna), `pages/admin/Dashboard.tsx` (el widget) y `pages/admin/Metrics.tsx` (los textos de Seguridad).
- **Pruebas**: las de A2 que daban por hecha la conversación de los demás eventos cambian de sentido; las nuevas prueban que nada cambia cuando un estudiante borra algo o cambia su consentimiento.
- **Documentación**: `docs/ADMIN_PANEL.md` (§3.3, §4 y §6.5), `docs/API_REFERENCE.md`, `docs/DATA_RETENTION_POLICY.md` (§6.6), `CLAUDE.md` (Roles) y el plan de cierre.
- **Base de datos**: nada.
- **La tesis**: deja de poder agrupar eventos por conversación desde un CSV del panel, y las cifras de seguridad de la pestaña dejan de ser las de la tesis. Las de la tesis salen del script, al cierre.

## Qué NO se hace

- **No se toca la vista del revisor clínico**: sigue agrupando por conversación, con la hora y la identidad.
- **No se guarda nada nuevo en los eventos.** La otra salida que se consideró para la conversación, una marca de grupo que sobreviviera al borrado, deja en la base algo más de lo que hoy queda tras borrar. El PO eligió la otra.
- **No se retrasa lo que ve el administrador** (decisión 34): sigue viendo cada evento al momento.
- **No se toca el consentimiento.** Que los eventos de seguridad cuenten para la operación de todos y solo entren en la tesis por quien acepta la investigación es lo que el consentimiento v3.1 tendrá que decir (bloque G).
