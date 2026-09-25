## Why

Los contratos que cruzan el proceso no están declarados en ningún sitio ejecutable: el sobre SSE del chat se arma pegando texto dentro del servicio, las seis rutas de métricas que sostienen los números de la tesis devuelven `dict[str, Any]`, y el frontend los replica a mano en tipos de TypeScript que ya divergieron en cuatro puntos medidos. Solo 44 de 72 rutas declaran `response_model` y no hay ningún tipo generado. Añadir o renombrar un campo no rompe nada en compilación en ninguno de los dos lados, y ya costó un incidente: un `aviso` que viajaba como `error` hacía que el cliente borrara una respuesta que el estudiante estaba leyendo.

Hallazgos: ARQ2-05, T-2, A-1 y A-5, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4 y §5) y `docs/AUDITORIA_CODIGO_2026-09-20.md` (§3 y §5). Esfuerzo estimado en `docs/PLAN_DE_MITIGACION_2026-09-24.md`: 27-45 h.

## What Changes

- **ARQ2-05, primero**: alias `Literal` compartidos en `backend/app/schemas/` para los vocabularios cerrados (estados, motivos, roles), también en las respuestas. Sin esto, generar tipos desde OpenAPI empeoraría el contrato.
- **T-2**: `response_model` en las seis rutas de métricas, con sus modelos de respuesta en `schemas/admin.py`.
- **A-1**: modelos `TokenEvent`, `RiskEvent`, `DoneEvent` y `ErrorEvent` para el sobre SSE; el servicio emite objetos y solo el router serializa. Se elimina el segundo productor del sobre en `session_router.py`.
- **A-5**: una capa `api/` en el frontend con tipos generados desde OpenAPI, y `openapi.json` exportado en el CI para que la deriva sea un error de compilación.

## Capabilities

### New Capabilities
- `contratos-api`: los contratos de las fronteras entre procesos (SSE, métricas, ficha) declarados, validados en la salida y generados en el cliente.

### Modified Capabilities
- `integracion-continua`: el CI exporta `openapi.json` y comprueba que los tipos generados están al día.

## Impact

`backend/app/schemas/`, los routers de métricas y de sesiones, el formato de cable en `chat_service.py`, `frontend/src/api/`, `chatStore.ts` y las páginas del panel que hoy declaran sus propios tipos; `.github/workflows/ci.yml`.

## Ventana y orden

Ventana C, después de la recogida de datos: cambia el protocolo del chat y las rutas de las que salen los números de la tesis. El orden interno es fijo: ARQ2-05 → T-2 → A-1 → A-5. Depende de `red-de-pruebas-y-ci`.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio.

## Qué NO se hace

- No generar tipos TypeScript desde OpenAPI antes de poner `Literal` en los schemas de respuesta.
- No completar `types/admin.ts` copiando a mano: serían terceras copias sin verificación.
- No cambiar el protocolo SSE mientras se recogen datos del estudio.
