## Why

Trece archivos pasan de 1 000 líneas y veinte del frontend de 600. `pages/admin/Config.tsx` tiene 2 553 líneas con cinco secciones que no comparten estado, lo que garantiza conflictos de merge sin comprar nada. `chat_service.py` creció un 22 % hasta 1 242 líneas al absorber cinco responsabilidades nuevas. Hay unas 825 líneas de duplicación consolidable, y `Settings.tsx` vive en `pages/` sin ser una ruta, importada por un componente de layout.

Hallazgos: A-7, ARQ2-03b, A-10, MUE2-06, la duplicación de la ronda 1 (DUP) y MUE2-02. Esfuerzo estimado: 34-54 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **A-7**: partir `Config.tsx` por secciones (el corte es mecánico) y sacar de `metrics_service.py` solo lo que tiene regla de privacidad.
- **ARQ2-03b**: separar un `SessionService` de `chat_service.py`, después de las operaciones atómicas de ARQ2-02 (cambio `flujo-del-estudiante`) y del proveedor envuelto de `costura-del-proveedor`.
- **A-10**: mover `Settings.tsx` a `components/settings/` y corregir en el mismo commit las rutas que lo citan en la documentación.
- **MUE2-06**: un `ActionsForm` compartido entre Reportes y la cola de crisis, y el renombrado y el diálogo de finalizar compartidos entre Chat y Voz.
- **Duplicación**: la capa del modal (×5), el cascarón de página del panel (×5), el banner de error (×6), el generador de filas CSV (×2) y la PK UUID (×15, con `UUIDMixin`).
- **MUE2-02**: un `respuesta_csv()` que incluya `exigir_clave()`.

## Capabilities

### New Capabilities
- `organizacion-del-codigo`: invariantes verificables de la estructura, como un trinquete de tamaño por archivo y que `pages/` solo contenga rutas.

### Modified Capabilities
- `exportaciones-csv`: las cuatro exportaciones pasan por un solo `respuesta_csv()`.

## Impact

`frontend/src/pages/admin/Config.tsx`, `pages/Settings.tsx`, `pages/admin/Reports.tsx`, `pages/admin/SafetyEvents.tsx`, `pages/Chat.tsx`, `pages/Voice.tsx`, `backend/app/services/chat_service.py`, `services/admin/metrics_service.py`, los modelos ORM y los routers de exportación. Sin cambios de comportamiento: la red son las suites completas y los 121 e2e.

## Ventana y orden

Ventana C. Toca el camino principal del chat y la cola de crisis: no durante la recogida de datos. ARQ2-03b va después de `flujo-del-estudiante` y `costura-del-proveedor`.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio.

## Qué NO se hace

- No partir `chat_service.py` por rangos de líneas: primero las operaciones atómicas, después la separación por responsabilidad.
- No migrar Dashboard, Métricas ni Configuración a `useListadoAdmin`: no son listados.
- No mover archivos sin corregir la documentación que los cita en el mismo commit.
