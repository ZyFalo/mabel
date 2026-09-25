## Why

Después de sacar el panel del paquete del estudiante (E-3a, en `flujo-del-estudiante`), la primera visita sigue siendo pesada: las capas del avatar son unos 837 KB de SVG exportados en crudo y Home precarga las ocho bocas. Durante la respuesta, cada token repinta el hilo entero y la barra lateral (300 repintados por cada 300 tokens), que es lo que produce los tirones en el móvil. En el panel, `/admin/users` hace 2N+1 consultas y las exportaciones paginan con OFFSET y un `COUNT(*)` por página: a 100 000 filas, 11,67 s frente a 0,15 s paginando por clave. Y el Resumen lanza 16 consultas cada 30 s aunque la pestaña esté oculta.

Hallazgos: E-3 (la parte del avatar), E-5, E-4 y PER2-05. Esfuerzo estimado: 14-22 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **E-3b (P2)**: SVGO sobre las capas del avatar con una configuración que conserve los ids y las clases que el CSS construye por plantilla, y quitar la precarga de las ocho bocas en Home.
- **E-5 (P2)**: `useShallow` en los suscriptores de `chatStore` sin selector y `memo` en `Markdown`.
- **E-4**: consultas agregadas en `/admin/users` y paginación por clave en las exportaciones.
- **PER2-05 (P2)**: el Resumen deja de consultar con la pestaña oculta (Page Visibility).

## Capabilities

### New Capabilities
- `rendimiento-del-chat`: el coste de pintar una respuesta en streaming.
- `rendimiento-del-panel`: el coste de las consultas del panel y de las exportaciones.

### Modified Capabilities
- `carga-inicial`: el peso de la primera visita del estudiante, con el avatar optimizado.

## Impact

`frontend/src/components/voice/` y sus SVG, `pages/Home.tsx`, `stores/chatStore.ts` y sus suscriptores, `components/chat/Markdown`, `backend/app/services/admin/users_service.py`, las exportaciones CSV y `pages/admin/Dashboard.tsx`.

## Ventana y orden

Ventana C. E-3b, E-5 y PER2-05 (P2) pueden adelantarse a la ventana A si sobra tiempo; E-3b exige comparar visualmente los siete estados del avatar antes y después.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio.

## Qué NO se hace

- No virtualizar las tablas del panel: ya paginan en servidor.
- No diferir las rutas del estudiante con `React.lazy`: solo las del panel.
- No tocar `useLlmPrewarm`, la caché de `system_config` ni la de `/llm/health`.
- No precomprimir en brotli, no auto-hospedar fuentes ni añadir `GZipMiddleware`: Cloudflare ya comprime.
- No crear el índice de triaje antes de unos 50 000 eventos, ni borrar índices sin mirar `pg_stat_user_indexes` en producción.
