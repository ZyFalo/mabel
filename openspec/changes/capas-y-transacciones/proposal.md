## Why

`docs/BACKEND_SERVICES.md` declara un patrón estricto de capas (router → servicio → repositorio) que el código no sigue: hay 85 `select(` en servicios y 7 en routers, y los servicios del panel importan modelos ORM en vez de repositorios. La regla que decide qué estudiante entra en las métricas de la tesis (`research_user_id_filter`) se repite a mano en doce sitios de `metrics_service`: olvidarla una vez es publicar datos de alguien que no consintió. Y la frontera de transacción no tiene dueño: hay `commit()` en las cuatro capas, cuatro de ellos en repositorios, contra D-12, lo que ya empujó a meter ORM en un router para esquivar un commit prematuro.

Hallazgos: A-2 (regla escrita y extracción), A-3, A-4 y ARQ2-04b. Esfuerzo estimado: 21-33 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **A-2a (P2, adelantable a la ventana B)**: escribir en `BACKEND_SERVICES.md` la regla real («repositorios obligatorios para escrituras y para toda lectura con regla de privacidad; los agregados analíticos pueden vivir en el servicio») y un trinquete `tests/test_capas.py` para que el número de `select(` en servicios solo pueda bajar.
- **A-2b**: extraer `research_user_id_filter` y las consultas de `users` a los repositorios.
- **A-3**: las valoraciones de sesión pasan del router a un repositorio y un método de servicio.
- **A-4**: los repositorios solo hacen `flush`; el servicio decide el `commit`.
- **ARQ2-04b**: un `AlmacenDeLimites(Protocol)` con una sola operación atómica, y la traducción a 429 fuera de `core/`, que hoy importa FastAPI.

## Capabilities

### New Capabilities
- `capas-del-backend`: qué capa puede consultar la base, quién es dueño de la transacción y cómo se vigila que no retroceda.

### Modified Capabilities
- `limites-de-intentos`: el limitador detrás de un puerto con operación atómica.

## Impact

`backend/app/services/admin/metrics_service.py`, `repositories/`, `routers/session_router.py`, `core/limites.py`, `routers/auth_router.py`, `docs/BACKEND_SERVICES.md` y pruebas nuevas.

## Ventana y orden

Ventana C. A-2b toca la regla que decide quién entra en la tesis y A-4 la atomicidad de las escrituras: nada de eso durante la recogida de datos. A-2a no cambia comportamiento y puede adelantarse a la ventana B. Depende de `red-de-pruebas-y-ci`.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio.

## Qué NO se hace

- No reescribir `metrics_service.py` entero: se extrae lo que tiene regla de privacidad y se dejan los agregados.
- No sacar `anonimizacion.py` ni `enmascarado.py` de `core/`: su sitio está justificado. El único fuera de lugar es `limites.py`.
- No llevar el limitador a Redis ni a Postgres conservando `espera()` + `anotar()`.
