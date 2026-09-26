## Why

La capa compartida del panel se adoptó a medias y abrió variantes paralelas donde antes solo había copias: cinco bases de píldora, tres formas de pintar la severidad, cuatro de «gráfica sin datos», seis copias de las funciones de fecha y dos banners de error. Una de esas copias no recibió el arreglo de accesibilidad y un lector de pantalla anuncia «4» a secas; el arnés de axe no lo ve porque solo recoge violaciones, no resultados incompletos. Quedan dos violaciones de WCAG 2.2 AA que la afirmación «cero violaciones» no vio, dos diálogos sin trampa de foco y 188 tamaños tipográficos fraccionarios. El spec `admin-ui` además sigue describiendo la página de empatía retirada.

Hallazgos: CON2-01 (salvo el vocabulario de estados, que va en `privacidad-y-auditoria`), CAL2-03, C-4, C-1, C-3 (salvo `SessionDetail`, que va en `flujo-del-estudiante`) y CON2-04. Esfuerzo estimado: 20-33 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **CON2-01b**: cerrar la capa compartida en una pasada, empezando por el Resumen (`Chip`, `DistintivoDeSeveridad`, `PanelVacio`, `fechaCorta`, `BannerDeError`); corregir las copias sin `role="img"`; que el arnés de axe falle también con un resultado `incomplete` de `aria-prohibited-attr`.
- **CAL2-03 (P2)**: P50/P95 de Métricas → Rendimiento con tokens -700, el visor del consentimiento desplazable con el teclado, y corregir en `ADMIN_PANEL.md` §13 «21 estados» por 19 y «4,06:1» por 3,87:1.
- **C-4 (P2)**: `useDialogoModal` en los dos diálogos de la detección de riesgo de `Config.tsx`.
- **C-1 (P2)**: el enmascarado de correo del frontend, compartido y con la guarda de una letra.
- **C-3b**: las seis copias de funciones de fecha a `utils/formatoDeFechas.ts`.
- **CON2-04**: los 188 tamaños fraccionarios a los tokens `--text-*`.
- Corregir los requisitos desfasados del spec `admin-ui` que este cambio toque.

## Capabilities

### New Capabilities
- Ninguna.

### Modified Capabilities
- `admin-ui`: una sola forma de pintar píldoras, severidad, estados vacíos, fechas y errores, y los requisitos que hoy describen páginas retiradas.

## Impact

Las ocho páginas del panel y sus componentes compartidos, `frontend/e2e/apoyo-panel.ts`, `frontend/src/index.css` y `docs/ADMIN_PANEL.md`. La red: vitest, los 51 e2e del panel con axe y capturas antes y después.

## Ventana y orden

Ventana C. CAL2-03, C-4 y C-1 (P2) pueden adelantarse a la ventana A o B si sobra tiempo. Después de `privacidad-y-auditoria`, que fija el vocabulario de estados.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- 2026-09-25: los estados de un evento son «Sin revisar / Revisado / Resuelto» (lo aplica `privacidad-y-auditoria`; aquí no se re-discute).

## Qué NO se hace

- No fundir los vocabularios de estado de Reportes, Eventos y Usuarios: cada dominio coherente consigo mismo.
- No poner `role="img"` a ciegas: solo donde el `aria-label` sustituye al contenido visible.
- No migrar Dashboard, Métricas ni Configuración a `useListadoAdmin`.
- No activar `color-contrast` en `render.tsx`: jsdom no resuelve variables CSS.
