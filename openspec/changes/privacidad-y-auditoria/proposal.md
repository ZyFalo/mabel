## Why

El contrato D-29 dice que el administrador técnico nunca sabe qué estudiante está detrás de un evento de crisis. La ronda 2 encontró una cuarta vía para saberlo (R2-1): el administrador puede asignar a un estudiante un grupo en el que solo esté él, filtrar Métricas → Seguridad por ese grupo y ver qué palabras de crisis disparó esa persona y en qué días. Además, la ficha que abre el revisor clínico no queda registrada como consulta de identidad (SEG-10), el CSV de la bitácora, que es un artefacto de cumplimiento, duplica unas filas y pierde otras (PER2-03), y el mismo evento se llama «Revisado» en la cola de crisis y «En revisión» en el Resumen (CON2-01a). Con 30 estudiantes entrando hacia el 8 de octubre, todo esto tiene que estar cerrado antes.

Hallazgos: R2-1, SEG-10, PER2-03, CON2-01a, SEG-09a y A-9, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§3, §3.bis y §4) y `docs/AUDITORIA_CODIGO_2026-09-20.md` (A-9). Horas, riesgo y validación de cada uno en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.

## What Changes

- **Las salidas que tocan eventos de seguridad dejan de filtrarse por grupo** (R2-1):
  - `GET /admin/metrics/safety` y la exportación `export.csv?tab=safety` rechazan el parámetro `cohort` con un 400 explícito. La exportación rechaza antes de escribir su fila de auditoría.
  - `GET /admin/dashboard` con `cohort` sigue filtrando por grupo las cifras que no son de seguridad, pero no calcula ni entrega las cinco de seguridad y lo dice en la respuesta.
  - En el panel, la pestaña Seguridad no envía el grupo, lo explica en pantalla, y su CSV sale sin grupo.
  - La exportación CSV de la pestaña Seguridad es una quinta superficie que la auditoría no listaba.
- **La ficha del estudiante que abre el revisor clínico se registra como `view_student_identity`**, no como `view_user`. El administrador sigue registrando `view_user` (SEG-10).
- **La ficha de una cuenta de personal no revela su correo al revisor** (tarea pendiente #46, parte 1, incorporada al implementar el 2026-09-26): la identidad que D-29 le reserva es la del estudiante. Sin esto, SEG-10 habría registrado como «identidad de estudiante» la lectura de la ficha de un administrador.
- **El listado y el CSV de la bitácora ordenan por `created_at` y desempatan por `id`**, así que la paginación deja de duplicar y perder filas (PER2-03).
- **Un solo vocabulario para los estados de un evento de seguridad**: «Sin revisar / Revisado / Resuelto», el mismo en la cola de crisis y en el Resumen, declarado en un único sitio (CON2-01a).
- **Las notas de revisión tienen un tope de 2 000 caracteres**, en eventos y en reportes, en el schema y en el formulario (SEG-09a; decisión del PO del 2026-09-26).
- **A-9: la decisión de mostrar el motor en `/llm/health` usa la definición de administrador de la guarda** (`is_admin`), con una prueba de equivalencia por rol (decisión del PO del 2026-09-26: «usar las guardas igualmente»).

## Capabilities

### New Capabilities
- `bitacora-de-auditoria`: las garantías de la bitácora como registro de cumplimiento (orden, completitud de su CSV).
- `eventos-de-seguridad`: cómo se nombran y se anotan los eventos de seguridad en el panel.
- `proveedor-llm`: quién ve el nombre del motor. La capacidad la crea también `costura-del-proveedor`; cada cambio añade sus propios requisitos.

### Modified Capabilities
- `privacidad-d29`: la crea el cambio `red-de-pruebas-y-ci`. Este cambio le añade dos requisitos, las salidas de seguridad sin filtro por grupo y el registro de la ficha que abre el revisor. No modifica los que añade aquel cambio.

## Impact

- Backend: `routers/admin/metrics_router.py`, `services/admin/metrics_service.py` (`dashboard_kpis`, `metrics_safety`, `export_csv`), `services/admin/users_service.py` (`get_user_detail`), `repositories/audit_log_repository.py` (`list_with_filters`) y `schemas/admin.py` (`SafetyEventStatusUpdate`).
- Frontend: `pages/admin/Metrics.tsx` (pestaña Seguridad y botón de exportación), `pages/admin/SafetyEvents.tsx`, `pages/admin/Dashboard.tsx` y un módulo nuevo con el vocabulario de estados.
- API: nuevo 400 en `metrics/safety` y en `export.csv?tab=safety` con `cohort`; nuevo campo `safety_hidden_for_cohort` en `dashboard` cuando llega `cohort`. Se documenta en `docs/API_REFERENCE.md`.
- Documentación: `docs/ADMIN_PANEL.md` (§3, §4, §4.bis, §6.1, §6.5 y §10) y la sección Roles de `CLAUDE.md`.
- Sin cambios de esquema ni de datos en producción.

## Ventana y orden

Ventana A. Va después de `red-de-pruebas-y-ci`, porque este cambio toca la cola de crisis y la ficha del estudiante, y aquel deja las pruebas que fallan si se rompe la revelación de identidad. Es independiente del resto de los cambios previos al estudio.

## Decisiones del PO que aplica

- 2026-09-25: R2-1 se cierra **quitando el filtro por grupo** en las salidas que tocan eventos de seguridad, sin supresión con umbral k.
- 2026-09-25: los estados de un evento se llaman **«Sin revisar / Revisado / Resuelto»**, igual en la cola de crisis y en el Resumen.
- 2026-09-25: cada cambio se despliega por separado.

## Qué NO se hace

- **No se suprime con umbral k**: el PO eligió quitar el filtro. Si algún día hace falta comparar grupos, sería un cambio aparte después del estudio.
- **No se fusionan los vocabularios de estado de Reportes, Eventos y Usuarios**: cada dominio es coherente consigo mismo. Reportes conserva «En revisión» para `triaged`, que ahí sí es correcto.
- **No se cierra la capa compartida del panel entera** (píldoras, severidad, fechas, banners): es CON2-01b, en el cambio `coherencia-del-panel`, después del estudio.
- **No se migran el Resumen ni Métricas a `useListadoAdmin`**: no son listados.
- **No se toca la revelación de identidad de la cola**: la fija `red-de-pruebas-y-ci`.
- **No se pone `role="img"` a ciegas** en ninguna etiqueta.
