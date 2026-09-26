## Why

El estudio corre con Mabel-Gemma4 en Modal, y con ese motor el backend entero tiene un techo medido: **unos 45 mensajes por minuto con el modelo caliente y 10-15 en frío** (R2-5 / E-1). No lo fija el modelo, sino el pool de Postgres, de 5 + 10 conexiones: cada mensaje retiene una conexión `idle in transaction` mientras el modelo genera, y la 16.ª petición concurrente muere a los 30 s. Como el pool es uno solo, cuando se agota se caen también el inicio de sesión y `/llm/health` (no el chequeo de Railway, `/api/v1/health`, que no toca la base). En una sesión de clase con 30 estudiantes eso es previsible, no hipotético.

Al mismo pico se le suma bcrypt, que corre en el único event loop: 30 inicios de sesión a la vez congelan las conversaciones de todos (E-2). Y dos defectos agravan cualquier carga: `focus` admite listas sin tope que acaban en el prompt de cada mensaje (PER2-04), y si alguien define `WEB_CONCURRENCY` en Railway, los límites de R-4 se multiplican por N sin ningún aviso (ARQ2-04a).

Hallazgos: R2-5 (con E-1, PER2-01 y PER2-02), E-2, PER2-04 y ARQ2-04a, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§3, §3.bis, §4 y §5). Horas, riesgo y validación de cada uno en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.

## What Changes

- **El chat suelta la conexión antes de llamar al modelo**: un `commit()` inmediatamente antes de `generate_stream` en `send_message`, fuera del `if save_history`, para que valga también sin historial (hoy es la mitad de los usuarios), y otro en `generate_greeting`, que hoy lee la base y llama al modelo sin ningún `commit` en medio (R2-5 / PER2-01).
- **`/llm/health` suelta la conexión antes del ping** al proveedor, que es lo que su propio comentario ya prometía (PER2-02).
- **El pool verifica y recicla sus conexiones**: `pool_pre_ping=True` y `pool_recycle=1800` en `core/database.py` (R2-5).
- **bcrypt sale del event loop** con `asyncio.to_thread` en todas sus llamadas, las de `auth_service` y las de `account_service` (E-2).
- **`focus` tiene tope**: la lista del check-in admite como máximo 8 valores, en la creación y en el ajuste (PER2-04).
- **Aviso al arrancar con más de un proceso**: el `lifespan` avisa si `WEB_CONCURRENCY` pide más de un worker, porque los límites de R-4 y el desbloqueo al recuperar la contraseña viven en la memoria de un solo proceso (ARQ2-04a).
- **Un script de medición** que reproduce la carga contra Postgres local con un modelo falso lento, para medir el techo antes y después del arreglo.

Ningún comportamiento visible cambia para el estudiante salvo el tope de `focus`, que el frontend nunca supera: tiene exactamente 8 opciones.

## Capabilities

### New Capabilities
- `capacidad-del-backend`: cómo reparte el backend sus recursos escasos (conexiones del pool, el event loop, el tamaño de lo que entra al prompt) para seguir respondiendo con carga real.

### Modified Capabilities
- `limites-de-intentos` (capacidad que crea el cambio `red-de-pruebas-y-ci`): se añade un requisito sobre el aviso al arrancar con varios procesos. Ningún requisito existente cambia.

## Impact

- `backend/app/services/chat_service.py` (`send_message` y `generate_greeting`), `backend/app/routers/llm_health_router.py`, `backend/app/core/database.py`, `backend/app/services/auth_service.py`, `backend/app/services/account_service.py`, `backend/app/schemas/chat.py` y `backend/app/main.py`.
- Pruebas nuevas en `backend/tests/` y la ampliación del doble de sesión de `backend/tests/support.py` con un indicador de transacción abierta.
- Un script nuevo, `backend/scripts/medir_pool_bajo_carga.py`, que solo se ejecuta a mano contra la base local.
- Documentación: `docs/BACKEND_SERVICES.md` (transacciones del chat y del saludo, pool), `docs/DEPLOY_RUNBOOK.md` (no definir `WEB_CONCURRENCY`) y el comentario de `/llm/health`.
- Sin migraciones ni cambios de API.

## Ventana y orden

Ventana A. Va después de `red-de-pruebas-y-ci`, que deja la red montada, y **antes de `costura-del-proveedor`**, que envuelve las mismas llamadas a `generate_stream`: así el `commit` entra primero y la envoltura se escribe ya sobre él.

## Decisiones del PO que aplica

- 2026-09-24: el estudio corre con Mabel-Gemma4, lo que devuelve a E-1 la severidad CRÍTICA (con Gemini sería MEDIA).
- 2026-09-23: límites de R-4 por cuenta y en la memoria del proceso; el aviso de ARQ2-04a protege esa decisión, no la cambia.
- 2026-09-25: formalizar en OpenSpec y desplegar cada cambio por separado.

## Qué NO se hace

- **No añadir workers, réplicas ni `WEB_CONCURRENCY`.** Multiplicarían los pools de 15 conexiones contra el mismo Postgres, multiplicarían los límites de R-4 y romperían el desbloqueo al recuperar la contraseña.
- **No subir `pool_size` como arreglo.** Esconde la retención en vez de quitarla, y choca con el máximo de conexiones del Postgres de Railway.
- **No llevar el limitador a Redis ni a Postgres**, ni tocar su interfaz: es ARQ2-04b, en el cambio `capas-y-transacciones`.
- **No tocar `useLlmPrewarm`, la caché de `/llm/health` ni la de `system_config`**, y no optimizar el motor de guardrails: la auditoría midió que no son el problema.
- **No partir `chat_service.py`** en este cambio: primero las operaciones atómicas (ARQ2-02) y después la separación (ARQ2-03b).
