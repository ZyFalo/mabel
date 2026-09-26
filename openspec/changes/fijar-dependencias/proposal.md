## Why

`backend/requirements.txt` solo declara rangos (`fastapi>=0.115,<1`, `starlette` de rebote…) y no hay archivo de bloqueo. Cada construcción de la imagen de producción instala lo último dentro de esos rangos: hoy, una instalación limpia trae FastAPI 0.141 con Starlette 1.7, mientras el entorno donde se validaron las 121 pruebas de extremo a extremo tiene FastAPI 0.135 con Starlette 0.52. Durante el estudio, cualquier despliegue de un arreglo pequeño podría traer además una versión mayor nueva de algo, sin que nadie lo decida ni lo pruebe. Hallazgo del 2026-09-25 al validar `red-de-pruebas-y-ci`; no estaba en las auditorías.

Es la dependencia que falta para congelar de verdad antes del 8 de octubre: el frontend ya instala con `npm ci` desde `package-lock.json`.

## What Changes

- **Un archivo de bloqueo para el backend**, `backend/requirements.lock`, con todas las dependencias (también las transitivas) en versión exacta y con hashes, válido para Python 3.11 (producción) y 3.14 (desarrollo). Otro para desarrollo, `backend/requirements-dev.lock`, con pytest.
- **El `Dockerfile` y el CI instalan desde el bloqueo**, no desde los rangos. `requirements.txt` sigue siendo la fuente de lo que se pide; el bloqueo, de lo que se instala.
- **Una prueba que falla si el bloqueo se desfasa** de `requirements.txt` o deja de estar fijado, y el procedimiento para actualizarlo a propósito.

## Capabilities

### New Capabilities
- Ninguna.

### Modified Capabilities
- `despliegue`: se añade que la imagen y el CI instalan versiones fijadas. La capacidad la crea `red-de-pruebas-y-ci`.
- `backend-scaffold`: el requisito «Python dependencies» decía que el desarrollador instala con `pip install -r requirements.txt`; pasa a instalar desde el bloqueo de desarrollo (hallazgo de la revisión del 2026-09-26).

## Impact

`backend/requirements.lock` y `backend/requirements-dev.lock` (nuevos), `Dockerfile`, `.github/workflows/ci.yml`, `docs/LOCAL_DEV_SETUP.md`, `docs/DEPLOY_RUNBOOK.md` y una prueba nueva. El `.venv` local se sincroniza con el bloqueo. No toca `app/`.

## Ventana y orden

Ventana A, antes de `privacidad-y-auditoria`, por decisión del PO del 2026-09-26 («cambio pequeño, ya»). Después de él, cada cambio se valida y se despliega con las mismas versiones.

## Decisiones del PO que aplica

- 2026-09-26: fijar las versiones del backend antes del estudio, en un cambio pequeño y ya.

## Qué NO se hace

- **No subir versiones más allá de lo que resuelve hoy una instalación limpia.** Se congela eso, que es lo que instalaría el próximo despliegue (decisión del PO del 2026-09-26); cualquier actualización posterior es un cambio aparte, después del estudio.
- **No sacar `ruff` de las dependencias de producción** en este cambio, aunque no pinte nada en la imagen: tiene su propio riesgo y va con `convenciones-y-herramientas`.
- **No declarar `numpy` explícitamente**: queda fijado de rebote por el bloqueo; declararlo es de `limpieza-previa`.
