## Why

El CI no levanta ninguna base de datos: las 12 migraciones nunca se aplican en él, el SQL de los repositorios no se valida, y el cron de retención L2 (Ley 1581, art. 4) corre a diario sin ninguna prueba que lo vigile, capturando `Exception` de forma amplia, de modo que un fallo sería silencioso. Los 121 e2e, la única evidencia de la afirmación WCAG del panel, solo corren en esta máquina: usan una contraseña que la política rechaza y un dominio retirado, no hay script de siembra, y el veredicto depende del orden y del volumen de las filas. Y el verificador de documentación es `continue-on-error` con 46 avisos.

Hallazgos: Q-3, Q-2, CAL2-04, Q-4, el verificador de documentación y Q-6. Q-7 va en `seguridad-del-estudiante`, con el vocabulario de riesgo. Esfuerzo estimado: 27,5-41,5 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **Q-3**: un servicio Postgres en el CI con `alembic upgrade head`, la vuelta atrás y `alembic check`.
- **Q-2**: una prueba del cron `redact_old_message_ids` contra esa base.
- **CAL2-04**: `backend/scripts/sembrar_e2e.py` idempotente; los 14 archivos e2e con el dominio y la contraseña vigentes; pruebas independientes del orden y del volumen; corregir `TESTING_STRATEGY.md`, que afirma que los e2e no escriben en la base.
- **Q-4**: un job e2e en el CI con `workflow_dispatch`, sobre la siembra.
- **Verificador de documentación (P2)**: depurar sus falsos positivos conocidos y quitarle `continue-on-error`.
- **Q-6 (P2)**: las reversiones de estado de tres e2e pasan a `afterEach`.

## Capabilities

### New Capabilities
- Ninguna.

### Modified Capabilities
- `integracion-continua`: el CI aplica las migraciones sobre una base real, prueba el cron, corre los e2e sembrados a demanda y falla con una ruta muerta en la documentación.

## Impact

`.github/workflows/ci.yml`, `backend/scripts/`, `backend/tests/`, `frontend/e2e/`, `scripts/verify_docs.py` y `docs/TESTING_STRATEGY.md`. No toca el producto.

## Ventana y orden

Ventana C. No cambia el producto, pero la siembra y los e2e en el CI son un proyecto en sí y no deben competir con los ocho cambios previos al estudio. El verificador y Q-6 (P2) pueden adelantarse a la ventana B si sobra tiempo. Depende de `red-de-pruebas-y-ci`.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio.

## Qué NO se hace

- No meter los e2e en el CI antes de la siembra: darían fallos ajenos al código y enseñarían a ignorar el CI otra vez.
- No optimizar el cron L2: necesita una prueba, no una optimización.
- No reformatear `alembic/versions/`.
