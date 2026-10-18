> **Absorbido por `repaso-del-panel` (2026-10-17, decisión 50 del PO).** Este cambio no se implementa por separado: todo lo que propone se hace dentro del repaso del panel, con los ajustes que dice su `design.md` (decisión 3), salvo la segunda pasada de CON2-04 (los tamaños fraccionarios del lado del estudiante), que queda fuera. Al archivar `repaso-del-panel`, este directorio se retira sin archivarse: sus requisitos entran por aquel.

## Why

La capa compartida del panel (`Chip`, `DistintivoDeSeveridad`, `PanelVacio`, `BannerDeError`, `RangoDeFechas` y `utils/formatoDeFechas.ts`) nació en la reforma del 2026-09-21/22. Se adoptó en los cuatro listados, pero no en el Resumen, Configuración, Métricas ni las dos fichas laterales, y donde no llegó conviven copias que ya divergen:

- la severidad se pinta de tres formas;
- las píldoras de estado o de categoría tienen ocho bases además de `Chip`;
- el rol `admin` es gris en Usuarios y rojo en la Bitácora.

El arreglo de accesibilidad de la severidad (`role="img"`) no llegó a las copias de Reportes ni del Resumen, ni al contador de la barra lateral, y la red de axe no lo ve: esos defectos llegan como resultados «incompletos» y el arnés solo recoge violaciones.

Quedan además:

- dos violaciones de WCAG 2.2 AA en estados que la red no pinta, y una tercera que apareció al verificar: el contador de reportes pendientes, blanco sobre `--warn-600`, a 3,19:1;
- dos diálogos de Configuración sin trampa de foco;
- un enmascarado de correo en el frontend con una regla distinta de la del backend;
- seis copias de las funciones de fecha;
- 188 tamaños tipográficos fraccionarios, contra la regla de `CLAUDE.md`.

Y el spec `admin-ui` sigue nombrando la página de empatía retirada y describe las píldoras con unos tonos que ya no se usan.

Hallazgos: CON2-01b (con MUE2-01), CAL2-03, C-4, C-1, C-3b y CON2-04, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§3.bis, §4 y §5). El detalle de C-1, C-3 y C-4 está en `docs/AUDITORIA_CODIGO_2026-09-20.md` (§6 y §11). Horas, riesgo y validación, en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5, §6 y §10).

## Estado de los hallazgos

Verificado el 2026-09-27 sobre `eb92db2` (el frontend es idéntico al de `ef68825`), leyendo el código y midiendo con `git grep`.

| ID | Estado | Dónde está hoy |
|---|---|---|
| CON2-01a (vocabulario de estados) | obsoleto | Lo resolvió ② `privacidad-y-auditoria`: `constants/estadosDeEventos.ts` y el spec `eventos-de-seguridad`. Este cambio lo conserva. |
| CON2-01b · severidad | vigente | Tres formas: `components/admin/Severidad.tsx:70` (con `role="img"`); `pages/admin/Reports.tsx:140` y `:261` (`SeverityBadge`, sin rol); `pages/admin/Dashboard.tsx:238` y `:284` (`Chip` local, sin rol). |
| CON2-01b · píldoras | vigente | `Chip` solo en Reportes y la cola. Ocho bases más: `Reports.tsx:234` (`chipBaseStyle`), `Users.tsx:90` (`RoleChip`) y `:125` (`ConsentChip`), `AuditLogs.tsx:371` (`chipStyle`), `Dashboard.tsx:284`, `SafetyEvents.tsx:148` (`ESTILO_DE_ESTADO`, línea de tiempo), `Metrics.tsx:1441` (tamaño del efecto) y `components/admin/MetricCard.tsx:169` (distintivo). |
| CON2-01b · rol | vigente | `admin` gris en `Users.tsx:83-87` y rojo de marca en `AuditLogs.tsx:299-303`. |
| CON2-01b · «gráfica sin datos» | vigente | Cuatro formas: `PanelVacio` (12 usos en Métricas); `EmptyChart` (`Dashboard.tsx:1080`, 5 usos); «Sin datos suficientes» en los tres envoltorios (`charts/BarChartWrapper.tsx:56`, `DonutChartWrapper.tsx:46` y `LineChartWrapper.tsx:60`); y en línea en `Metrics.tsx:871`. |
| CON2-01b · aviso de error | cambiado | `BannerDeError` en los cuatro listados. Hay copias en `Dashboard.tsx:579`, `Config.tsx:2500` y `Metrics.tsx:156` (`TabState`), y avisos propios en `UserDetailDrawer.tsx:359` y `StudentFilePanel.tsx:291`. `Config.tsx:1167` no es una copia, aunque la cabecera de `BannerDeError` la cuente: es el aviso persistente de «Detección de riesgo apagada». |
| CON2-01b · rango de fechas | vigente | Métricas conserva el suyo, con ids fijos (`Metrics.tsx:1784-1812`). Lo declaran la cabecera de `RangoDeFechas` y `ADMIN_PANEL.md` §13.5. |
| CON2-01b · arnés de axe | vigente | `frontend/e2e/apoyo-panel.ts:117`, con `resultTypes: ['violations']`. En axe-core 4.13, un `aria-label` sobre un `<span>` sin rol y con texto visible sale como `incomplete` y no como violación. |
| CAL2-03 | cambiado | Las fichas P50 y P95 (`Metrics.tsx:886-888` y `:899`) siguen a 3,77:1 y 3,19:1. El visor del consentimiento (`Config.tsx:237-242`) sigue sin desplazarse con el teclado. ⑧ `limpieza-previa` ya corrigió `ADMIN_PANEL.md` §13: dice 20 estados, porque ② añadió uno, y 3,87:1. `CLAUDE.md:209` sigue diciendo «22 screens + 21 states». |
| C-4 | vigente | En `Config.tsx`: `OverrideConfirmModal` (`:639-712`), sin foco inicial, sin Escape y sin trampa; y `DisableGuardrailsModal` (`:731-895`), con el foco inicial en «Mantener la detección activa» (`:750-752`) y Escape escuchado en `window` (`:754-761`), pero sin trampa del tabulador y sin devolver el foco. Los dos se montan en `:1568` y `:1576`. |
| C-1 | vigente | `components/admin/AdminSidebar.tsx:100-105`: no tiene la guarda de una letra, pasa la inicial a minúscula y devuelve el texto tal cual si no hay «@». El backend tiene una sola regla, `core/enmascarado.py:15-34`. No es una fuga: enmascara el correo del propio personal conectado (ronda 1, §11). |
| C-3b | vigente | Seis copias: `Config.tsx:58`, `Dashboard.tsx:190`, `StudentFilePanel.tsx:56` y `:73`, `UserDetailDrawer.tsx:77` y `:94`. `fechaCorta` (`utils/formatoDeFechas.ts:85`) sigue sin consumidores. |
| C-3a | obsoleto | Lo resolvió ⑥ `flujo-del-estudiante` con `fechaDelEstudiante`. |
| CON2-04 | vigente | 188 tamaños fraccionarios en 51 archivos: 183 en estilos en línea y 5 en clases de Tailwind. 108 son del panel (23 archivos) y 80 del resto (28). Valores: 10,5 px (22), 11,5 (43), 12,5 (61), 13,5 (54) y 14,5 (8). |
| ⑬-N1 (nuevo) | vigente | Un reporte sin severidad, que el estudiante puede no indicar, se pinta en Reportes como un cuadro gris vacío con el nombre «Severidad null» (`Reports.tsx:261`; `schemas/admin.py:146`; `ReportModal.tsx:41`). |
| ⑬-N2 (nuevo) | vigente | El contador de la barra lateral lleva `aria-label` sin rol (`AdminSidebar.tsx:325-349`). Es el mismo defecto de la severidad, y el arnés endurecido lo verá en toda pantalla con pendientes. |
| ⑬-N3 (nuevo) | vigente | El contador de reportes pendientes es blanco sobre `--warn-600` (`AdminSidebar.tsx:330`): 3,19:1, calculado con la fórmula de WCAG sobre los tokens. Ninguna e2e pinta un estado con reportes pendientes, así que la red no lo ha medido. |
| ⑬-N4 (nuevo) | vigente | `Config.tsx:1997` usa `text-warning-700`, una utilidad que no existe: el CSS construido no tiene ninguna regla para ella y el texto hereda el color. |
| ⑬-N5 (nuevo) | vigente | El Resumen remite a «Métricas → Técnicas» (`Dashboard.tsx:697`), pero la pestaña se llama «Rendimiento» (`Metrics.tsx:25`). |
| Spec `admin-ui` | vigente | «Tablas operativas (patrón canónico SafetyEvents)» nombra `EmpathyRatings`, retirada el 2026-09-13. Pinta las píldoras con texto `-600`, cuando desde el 2026-09-22 es `-700`. Da los seudónimos como `sha256[:16]`, pero desde T-4 (2026-09-21) son HMAC con clave. Y audita `safety_event.update_status`, cuando la acción real es `review_safety_event`. |

## What Changes

- **CAL2-03 (P2)**:
  - Con un solo día de datos, las fichas P50, P95 y P99 de Métricas → Rendimiento pintan su valor con `--success-700`, `--warn-700` y `--danger-700`.
  - El visor del texto completo del consentimiento en Configuración recibe `keyboardScrollable` y un `ariaLabel` con la versión.
  - Dos estados de `panel-estados.spec.ts` los fijan con axe y contraste, sobre datos simulados. `CLAUDE.md` deja de decir «21 states».
- **C-4 (P2)**:
  - `OverrideConfirmModal` y `DisableGuardrailsModal` salen de `Config.tsx` a `components/admin/`, con el mismo nombre, y pasan a `useDialogoModal`.
  - El foco sigue empezando en «Mantener la detección activa», y Escape no cierra mientras se aplica el cambio.
  - Entran en la prueba de contrato de los diálogos.
- **C-1 (P2)**: `utils/enmascaradoDeCorreo.ts` aplica la regla de `core/enmascarado.py`, con una tabla de casos en JSON que recorren vitest y pytest. La barra lateral lo usa.
- **CON2-01b**:
  - El arnés de axe del panel falla también con un `aria-prohibited-attr` incompleto, y una metaprueba comprueba que lo ve.
  - La severidad pasa a `DistintivoDeSeveridad` en la cola, en Reportes y en el Resumen, con dos variantes: `origen="reporte"`, para el 5 en rojo claro de Reportes, y `conEtiqueta`, para el «4 · Alta» visible del Resumen. Cuando no hay nivel, pinta un guion con su explicación (arregla ⑬-N1).
  - `Chip` gana `color` para categorías y `tamano="compacto"`, y absorbe las ocho bases.
  - `ChipDeRol` pinta el rol igual en Usuarios y en la Bitácora, con la paleta que documenta `ADMIN_PANEL.md` §10.4.
  - `PanelVacio`, con un `titulo` opcional, llega al Resumen, a Métricas y a los envoltorios de gráficas.
  - `BannerDeError`, con un `titulo` opcional, llega al Resumen, Configuración, Métricas y las dos fichas.
  - Métricas usa `RangoDeFechas`.
  - El contador de la barra lateral lleva `role="img"`, y el de reportes va sobre `--warn-700` (arregla ⑬-N2 y ⑬-N3).
  - De paso, ⑬-N4 y ⑬-N5.
- **C-3b**: las seis copias pasan a ser alias de `utils/formatoDeFechas.ts`, con la misma salida byte a byte. `fechaCorta` gana su consumidor, el Resumen.
- **CON2-04**:
  - Los 188 tamaños fraccionarios pasan al token `--text-*` más cercano; en empate, al mayor.
  - Primero el panel y después el resto, con capturas antes y después.
  - Una prueba falla con cualquier tamaño fraccionario nuevo.
- **`admin-ui`**: se reescribe el requisito «Tablas operativas (patrón canónico SafetyEvents)» con lo que hay hoy. La auditoría de las revisiones, que ninguna prueba vigilaba, gana una.

## Capabilities

### New Capabilities
- `capa-compartida-del-panel`: una sola forma de pintar la severidad, las píldoras y el rol, el hueco de una gráfica sin datos, el aviso de error de carga, las fechas y el rango de fechas del panel.
- `accesibilidad-del-panel`: lo que el panel garantiza a quien usa teclado o lector de pantalla y lo que mide su red de axe. Incluye los contrastes de Métricas y de la barra lateral, el visor del consentimiento, los diálogos de la detección de riesgo y los nombres accesibles de los distintivos.
- `escala-tipografica`: ningún tamaño de letra fraccionario en el frontend; todos salen de la escala `--text-*`.
- `enmascarado-de-correo`: el frontend enmascara el correo con la misma regla que el backend, y una sola tabla de casos lo comprueba en los dos lados.

### Modified Capabilities
- `admin-ui`: solo el requisito «Tablas operativas (patrón canónico SafetyEvents)», porque describe las píldoras y la severidad que este cambio altera y nombra una página retirada. Los demás requisitos de `admin-ui` no se tocan (ver «Qué NO se hace»).

## Impact

- **Panel, páginas**: `pages/admin/Dashboard.tsx`, `Reports.tsx`, `Users.tsx`, `AuditLogs.tsx`, `SafetyEvents.tsx`, `Metrics.tsx`, `Config.tsx` y `StudyImports.tsx`.
- **Panel, componentes**:
  - de `components/admin/`: `Chip`, `Severidad`, `PanelVacio`, `BannerDeError`, `AdminSidebar`, `MetricCard`, `UserDetailDrawer`, `StudentFilePanel` y los tres envoltorios de `charts/`;
  - los componentes del panel con tamaños fraccionarios;
  - tres nuevos: `ChipDeRol`, y `OverrideConfirmModal` y `DisableGuardrailsModal`, extraídos de `Config.tsx`.
- **Utilidades y constantes**: `utils/formatoDeFechas.ts`, `utils/enmascaradoDeCorreo.ts` (nuevo) y `constants/estadosDeEventos.ts`, que gana el tono de cada estado.
- **Lado del estudiante**: solo por CON2-04, 28 archivos, con 80 tamaños. No cambia nada más.
- **Pruebas**:
  - vitest nuevas y ampliadas;
  - `frontend/e2e/apoyo-panel.ts`, `panel-estados.spec.ts` y `panel-accesibilidad.spec.ts`;
  - dos pruebas del backend: `tests/test_email_masking.py` lee la tabla compartida, y `tests/test_revision_deja_rastro.py` es nueva. Ningún archivo de `backend/app` cambia.
- **Documentación**: `docs/ADMIN_PANEL.md` (§10.4 y §13), `docs/FRONTEND_COMPONENTS.md`, `docs/TESTING_STRATEGY.md`, `CLAUDE.md` (la fila 10 y el sistema de diseño) y la fila ⑬ del plan.
- **Sin** migraciones, cambios de API, variables de entorno ni escrituras en producción.

## Ventana y orden

**Ventana C**, después de la recogida de datos. Las partes P2 (CAL2-03, C-4 y C-1, unas 5-8 h) pueden adelantarse a la ventana A (hasta el 2026-10-01) o a la B como arreglos pequeños, si el PO lo pide; no tocan la cola de crisis ni el lado del estudiante. CON2-04 no se adelanta, porque cambia 80 tamaños de letra del lado del estudiante, el check-in y el consentimiento incluidos.

Orden respecto de los demás cambios:

| Cambio | Relación con ⑬ |
|---|---|
| ⑧ `limpieza-previa`, grupo 7 | **Antes**. Retira `TrendIcon` y la prop `trend` de `MetricCard`, la variante `verification` de `ConfirmModal`, `update_system_config` de `AuditLogs.tsx`, `severityShort` y `formatRoleCompact`: son archivos que ⑬ también edita. El bloque P2 no comparte trozos con él y puede ir antes si se adelanta; la tarea 1.1 lo comprueba. |
| ⑨ `contratos-en-las-fronteras` | Después de ⑬. A-5 reescribe las llamadas HTTP de las mismas páginas del panel. |
| ⑩ `capas-y-transacciones` | Sin solape de código. La prueba nueva de la bitácora de revisiones deja red a A-4 antes de que mueva los `commit` de esos servicios. |
| ⑪ `archivos-grandes` | Después de ⑬. A-7 parte `Config.tsx`, que ⑬ ya adelgaza al extraer los dos diálogos. Su punto «banner de error (×6)» queda cubierto por ⑬: los cuatro listados ya estaban hechos y ⑬ hace el Resumen, Configuración, Métricas y las dos fichas. |
| ⑫ `ci-completo` | No a la vez: la siembra de CAL2-04 toca los mismos ayudantes e2e (`apoyo-panel.ts`). Las e2e nuevas de ⑬ simulan sus datos y no dependen de la siembra. |
| ⑬ | Este cambio. |
| ⑭ `sesion-y-cabeceras` | Sin solape. |
| ⑮ `rendimiento` | En cualquier orden, pero no a la vez: PER2-05 toca el refresco de `Dashboard.tsx`. |
| ⑯ `convenciones-y-herramientas` | CON2-03 (el formato de ocho archivos del panel) mejor antes. Muerto-4 (los 42 tokens CSS muertos) después, porque ⑬ empieza a usar `--text-*` en el panel. |

## Decisiones del PO que aplica

- **2026-09-21**, encargo de la reforma del panel: construir primero la capa compartida, 768 px como frontera y, como audiencia, el personal de Bienestar y el jurado (`ADMIN_PANEL.md` §13.1). Este cambio termina esa capa.
- **2026-09-22**, regla de idioma de los identificadores: se sigue el idioma del módulo y no se renombra nada solo por idioma. Los dos diálogos extraídos conservan `OverrideConfirmModal` y `DisableGuardrailsModal`; las copias de fechas pasan a alias sin renombrar sus llamadas; los módulos nuevos se nombran en español.
- **2026-09-25**, los estados de un evento son «Sin revisar / Revisado / Resuelto». Lo aplicó ②; aquí no se re-discute y el Resumen lo conserva al pasar a `Chip`.
- **2026-09-25**, formalizar la mitigación en OpenSpec, desplegar cada cambio por separado y hacer el merge a `master` solo cuando lo pida el PO.
- **2026-09-27**, los cambios de arquitectura ⑨-⑯ van después del estudio, y se dejan listos ahora con propuesta, diseño, specs y tareas.

## Qué NO se hace

- **No fundir** los vocabularios de estado de Reportes, Eventos y Usuarios en un mapa único: cada dominio sigue coherente consigo mismo. Lo que se unifica es la base de la píldora, no lo que dice.
- **No poner `role="img"` a ciegas**, solo donde el `aria-label` sustituye al contenido visible y lo incluye: la severidad, el contador de la barra lateral y `Chip` con `descripcion`.
- **No migrar** el Resumen, Métricas ni Configuración a `useListadoAdmin`: no son listados.
- **No activar `color-contrast`** en `src/test/render.tsx`, porque jsdom no resuelve variables CSS. El contraste se mide en las e2e y sobre los tokens. Tampoco se cambia el conjunto de reglas del ayudante de jsdom, que usa el lado del estudiante.
- **No convertir los tamaños enteros** fuera de la escala: 133 en línea (9, 10, 12, 17, 19, 22, 26, 28 y 40 px) y 96 en clases (`text-[10px]` ×50 y `text-[12px]` ×46). La regla de `CLAUDE.md` prohíbe los fraccionarios; llevar los enteros a la escala es otra decisión visual, en todo el producto.
- **No reescribir los requisitos de `admin-ui`** que este cambio no altera, aunque estén desfasados. Siguen así:
  - el layout: «Calificación empatía» y «Logs» en la navegación;
  - el Resumen: siete tarjetas con nombres viejos, «Últimos 5 safety events»;
  - Métricas: la pestaña «Empatía»;
  - Configuración: `system_config.update`, cuando la acción es `change_config`;
  - la Bitácora: sus columnas;
  - `DisableUserModal`: `/admin/users/abc123`.

  Reescribirlos sería reconstruir un spec viejo, contra la regla del PO. ⑮ alterará el refresco del Resumen y es quien debe tocar ese requisito.
- **No sustituir** el aviso de «Detección de riesgo apagada» (`Config.tsx:1167`) por `BannerDeError`: no es un error de carga, sino un estado que dura y que lleva su propia acción.
- **No partir `Config.tsx`** (A-7, ⑪). Solo salen los dos diálogos, que C-4 necesita probar.
- **No unificar** los formateadores de fecha del estudiante (`SessionSearchModal`, `StudentSidebarV3`, `Chat`), ni `formatDateTick` de las gráficas, ni la hora de «Actualizado» del Resumen: son otros formatos con otro propósito.
- **No compartir** `ActionsForm` entre Reportes y la cola (MUE2-06, ⑪), ni tocar `DataTable` ni `useListadoAdmin`.
- **No retirar** `TrendIcon`, `update_system_config` ni la variante `verification` de `ConfirmModal`: es el grupo 7 de ⑧.
- **No renombrar** identificadores ni pruebas solo por idioma.
