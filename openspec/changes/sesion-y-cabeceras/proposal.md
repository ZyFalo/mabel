## Why

Quedan cinco frentes de seguridad y privacidad abiertos, ninguno bloqueante para el estudio pero todos reales. Reiniciar o cambiar la contraseña no invalida las sesiones abiertas, porque el JWT no tiene estado. La aplicación no envía cabeceras de seguridad. Las notas clínicas no tienen retención. La limpieza de la bitácora al borrar una cuenta depende de una lista mantenida a mano (`_CLAVES_IDENTIFICADORAS`), y aún busca por el correo en claro como criterio transitorio. Y el derecho de supresión del historial (`DELETE /users/me/messages`) existe sin un botón que lo ejerza.

Hallazgos: SEG-07, SEG-08, SEG-09 (retención; el tope de longitud va en `privacidad-y-auditoria`), la deuda residual de R-1, el botón de supresión, y SEG-11 y SEG-13, que la ronda 2 da por abiertos sin describirlos. Esfuerzo estimado: 23-36 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **SEG-07 (P2)**: una versión de token por usuario (columna nueva y migración, diseñada con el skill `database-schema-designer`) que el middleware compara, de modo que cambiar o reiniciar la contraseña cierre las demás sesiones.
- **SEG-08a (P2)**: HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy` y `frame-ancestors`.
- **SEG-08b**: una Content-Security-Policy compatible con Google Fonts, el service worker y los estilos en línea.
- **SEG-09b**: un plazo de retención para las notas clínicas, probablemente en el cron L2.
- **R-1 residual**: una prueba de contrato sobre las claves que se escriben en la bitácora, y retirar el criterio del correo en claro de `anonimizar_bitacora` cuando termine el periodo transitorio.
- **Supresión (P2)**: un botón con confirmación en Ajustes para borrar el historial.
- **SEG-11 y SEG-13**: pedir su detalle al agente de arquitectura y completarlos aquí.

## Capabilities

### New Capabilities
- `cabeceras-de-seguridad`: las cabeceras HTTP que envía la aplicación.
- `derechos-del-titular`: cómo ejerce el estudiante la supresión de sus datos.

### Modified Capabilities
- `auth-backend`: cambiar o reiniciar la contraseña invalida las sesiones anteriores.
- `privacidad-d29`: retención de notas clínicas y contrato de la limpieza de la bitácora.

## Impact

`backend/app/middleware/auth.py`, `services/auth_service.py`, `services/account_service.py`, una migración de Alembic, `main.py`, `scripts/redact_old_message_ids.py`, `services/audit_service.py`, `frontend/src/pages/Settings.tsx` y `docs/DATA_RETENTION_POLICY.md`.

## Ventana y orden

Ventana C. SEG-07 toca todas las peticiones y exige migración; SEG-08b puede romper la SPA. SEG-08a y el botón de supresión (P2) pueden adelantarse si el PO lo pide. Depende de `red-de-pruebas-y-ci`.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- Pendientes: la prioridad de SEG-07, el plazo de retención de las notas clínicas y el botón de supresión.

## Qué NO se hace

- No rotar `JWT_SECRET` (decisión del PO del 2026-09-08).
- No pasar los límites de R-4 a por-IP (decisión del PO del 2026-09-23).
- No retirar `enmascarar_correos_de_la_bitacora.sql`: es el remedio si se restaura una copia anterior al 22 de septiembre.
