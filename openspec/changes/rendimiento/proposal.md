## Why

El estudiante que entra por primera vez descarga sobre todo dibujo. La carga inicial de JavaScript ya se quitó de encima el panel de administración (E-3a, en `flujo-del-estudiante`): JS y CSS de entrada son 182,4 KiB con gzip en el build local del 2026-09-26. Pero el avatar que pinta Home pide 20 archivos SVG que suman 810,5 KiB con gzip. Son capas exportadas en crudo, con coordenadas de hasta 8 decimales, y 8 de esas bocas Home no las pinta nunca.

Durante una respuesta de Mabel, cada token repinta la barra lateral: 300 repintados por cada 300 tokens, según la auditoría. También vuelve a analizar el Markdown de todos los mensajes ya terminados del hilo, que es lo que produce los tirones en el móvil.

En el panel pasa lo siguiente:
- `/admin/users` hace 3 + 2N consultas por página (hasta 203).
- Las exportaciones de la bitácora, de los reportes y de la cola de crisis paginan con OFFSET y cuentan filas en cada página. Medido en PostgreSQL 18.1 local con 50 000 filas, la bitácora tarda 9,1 s y la cola de crisis 48,5 s, por su orden de triaje. Leídas en una sola consulta tardan 0,05 y 0,18 s. Con 100 000 filas, la bitácora sube a 42,1 s.
- El Resumen y el contador del menú del panel siguen consultando `/admin/dashboard` con la pestaña oculta.

Hallazgos: la parte del avatar de E-3 (E-3b), E-5, E-4 y PER2-05, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4 y §5), con el detalle de la ronda 1 en `docs/AUDITORIA_CODIGO_2026-09-20.md` (§4, E-3 a E-5). Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5 y §6, y fila ⑮ del §10).

## Hallazgos, verificados contra el código el 2026-09-27

Verificados sobre `ef68825` (`release/testing`), leyendo el código y midiendo. Las rutas y líneas son las de ese día. Las mediciones están en `design.md`, «Context».

| ID | Estado | Dónde está hoy | Nota |
|---|---|---|---|
| **E-3a** | obsoleto | — | Lo resolvió `flujo-del-estudiante` (⑥): el panel se carga diferido y `frontend/scripts/comprobar-carga-inicial.mjs` falla si vuelve a la carga inicial. |
| **E-3b** | cambiado | Las capas: `frontend/public/avatar/capasAvatar/**` (22 SVG, 2 747,9 KiB crudos y 871,0 KiB con gzip). La precarga: `frontend/src/components/voice/LayeredMabelAvatar.tsx:122-132`. | Sigue, pero con otra forma. (1) La precarga no está en Home: vive en el componente, así que se hace en Home, en el panel del chat y en Voz. Descarga 10 bocas, y de ellas 8 que Home no pinta nunca, porque Home solo usa `idle`, `listening` y `thinking` (`Home.tsx:229`). (2) La preocupación de la propuesta por «conservar ids y clases» no aplica. Las capas se cargan como `<img>`, que aísla su contenido del CSS de la página, y en las 22 capas no hay ni un `id`, ni una `class`, ni un `<style>`. Lo que el CSS necesita es el lienzo común: el `viewBox`, `width` y `height` de cada capa, porque se apilan con `aspect-ratio: 912/1173` y `object-fit: fill`. |
| **E-5** | vigente | Suscriptores sin selector: `StudentSidebarV3.tsx:533-534`, `Chat.tsx:87-99`, `SessionDetail.tsx:116` y `SessionEnd.tsx:45`. Cada token hace `set({ streamingText })` (`chatStore.ts:450-452`). | `Markdown` no está memoizado. Vive en `frontend/src/components/ui/Markdown.tsx:81`, no en `components/chat/` como decía la propuesta, y se usa en `Chat.tsx:1010` y `:1083` y en `SessionDetail.tsx:628`. |
| **E-4** (listado de usuarios) | vigente | `backend/app/services/admin/users_service.py:120-229`. El bucle por usuario está en `:210-213` y el camino con filtro de consentimiento en `:196-200`. El propio código lo reconoce en un `TODO(perf)` (`:67`). | Sin filtro de consentimiento, son 3 + 2N consultas por página. Con filtro, 2 + M + 2P: M es el número de usuarios que pasan los demás filtros y P el tamaño de la página. `privacidad-y-auditoria` (②) solo añadió el desempate por `id`. |
| **E-4** (exportaciones) | cambiado | `audit_logs_router.py:191-330` (bucle `:284-323`) sobre `audit_log_repository.py:39-100`; `reports_service.py:204-242` sobre `message_report_repository.py:34-85`; `safety_events_service.py:307-341` sobre `safety_event_repository.py:64-137`. | ② dio a la bitácora un orden total y un corte fijo, así que ya no repite ni pierde filas. Pero las tres exportaciones siguen pidiendo páginas de 100 con OFFSET, y cada página ejecuta un `COUNT(*)` que se descarta. La de Métricas no pagina: hace una consulta por pestaña (`metrics_service.py:1242`). |
| **PER2-05** | cambiado | `frontend/src/pages/admin/Dashboard.tsx:20` y `:348-354`. | Sigue, y es más amplio de lo que dijo la auditoría. El contador del menú del panel también pide el Resumen entero, cada 60 s y en todas las páginas del panel, sin mirar si la pestaña está visible (`adminStore.ts:21`, `:65` y `:89-97`, arrancado en `AdminLayout.tsx:14-19`). Con el Resumen abierto son 3 llamadas por minuto a `/admin/dashboard`, de unas 16 consultas agregadas cada una, visible o no. |

## What Changes

- **E-3b, el avatar que pide Home**:
  - Las 22 capas pasan por SVGO 4.1.0 con precisión de 2 decimales, conservando exacto el lienzo de cada una. Lo que pide Home pasa de 810,5 a 232,9 KiB con gzip. Medido en Chromium, el dibujo compuesto difiere en el 0,0027 % de los píxeles.
  - La precarga de bocas queda solo donde Mabel habla, es decir, donde el padre le pasa `wordTick`, como hacen Chat y Voz. Home deja de descargar las 8 bocas que no pinta: pasa de 20 peticiones a 11.
  - SVGO queda como dependencia de desarrollo, con su configuración y un script para cuando el equipo vuelva a exportar capas.
- **E-5, el chat mientras llega la respuesta**:
  - `useShallow` en los cuatro suscriptores de `chatStore` que no usan selector.
  - `memo` en `Markdown`.
  - Una prueba de trinquete que impide volver a suscribirse al almacén entero.
- **E-4, el panel**:
  - El listado de usuarios hace siempre el mismo número de consultas (5 por página, 4 con filtro de consentimiento), con el estado de consentimiento calculado por la misma regla de Python que hoy.
  - Reportes y cola de crisis exportan con una sola consulta, sin OFFSET ni recuento.
  - La bitácora exporta paginando por clave (`created_at`, `id`), en lotes de 500 desde el corte fijo, y suelta la conexión entre lote y lote.
  - Los cuatro CSV salen idénticos byte a byte.
- **PER2-05, el sondeo**: el Resumen (cada 30 s) y el contador del menú (cada 60 s) solo consultan con la pestaña visible. Al volver a ella, refrescan en el acto. Un hook compartido, `useSondeoVisible`, sustituye al intervalo propio de cada uno.
- **Un guion de medición de las exportaciones** (`backend/scripts/medir_exportaciones.py`) y otro de comparación del dibujo (`frontend/scripts/comparar-capas-del-avatar.mjs`), para medir antes y después.

Ningún contrato de la API cambia, ni ninguna tabla, ni ningún número que vea el administrador. El estudiante ve el mismo dibujo, con menos descarga y menos trabajo por token.

## Capabilities

### New Capabilities
- `rendimiento-del-chat`: lo que cuesta pintar una respuesta que llega por streaming. Qué se repinta con cada token y qué no.
- `rendimiento-del-panel`: lo que cuestan las consultas del panel y de sus exportaciones, y cuándo consulta el panel por su cuenta.

### Modified Capabilities
- `carga-inicial` (de `flujo-del-estudiante`): se añaden dos requisitos, el peso y la fidelidad de las capas del avatar y que Home no precargue las bocas que no pinta. Ningún requisito existente cambia.
- `bitacora-de-auditoria` (de `privacidad-y-auditoria`): se modifica «El listado y el CSV de la bitácora tienen un orden total». El listado conserva la paginación con total, pero el CSV deja de recorrer las páginas del listado y pasa a recorrer la bitácora por clave.
- `capacidad-del-backend` (de `capacidad-bajo-carga`): se añade un requisito. La exportación de la bitácora no retiene una conexión mientras el navegador descarga.

## Impact

- **Frontend**:
  - `frontend/public/avatar/capasAvatar/**` (22 SVG sustituidos, mismas rutas).
  - `components/voice/LayeredMabelAvatar.tsx`.
  - `components/layout/StudentSidebarV3.tsx`, `pages/Chat.tsx`, `pages/SessionDetail.tsx` y `pages/SessionEnd.tsx`.
  - `components/ui/Markdown.tsx`.
  - `pages/admin/Dashboard.tsx`, `components/admin/AdminLayout.tsx`, `stores/adminStore.ts` y un hook nuevo, `hooks/useSondeoVisible.ts`.
  - `svgo.config.mjs`, `package.json` y `package-lock.json` (SVGO 4.1.0 como dependencia de desarrollo) y `scripts/comparar-capas-del-avatar.mjs`.
- **Backend**:
  - `services/admin/users_service.py`, o el repositorio donde `capas-y-transacciones` haya dejado sus consultas.
  - `repositories/audit_log_repository.py`, `message_report_repository.py` y `safety_event_repository.py`.
  - `routers/admin/audit_logs_router.py`, `services/admin/reports_service.py` y `services/admin/safety_events_service.py`.
  - `scripts/medir_exportaciones.py`.
- **Pruebas**:
  - Nuevas: en vitest, las del avatar, la barra lateral, el hilo, el trinquete de suscriptores y el sondeo; en pytest, las de consultas, sin OFFSET y conexión, y en `backend/tests/postgres/`, la paridad del listado y los CSV byte a byte.
  - Adaptadas: las que montan repositorios falsos para las exportaciones (`test_orden_de_la_bitacora.py`, `test_bitacora_para_el_administrador.py` y `test_espacios_de_seudonimos.py`).
- **Documentación**: `docs/FRONTEND_COMPONENTS.md`, `docs/ADMIN_PANEL.md`, `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/DECISIONES.md`, `docs/TESTING_STRATEGY.md`, `docs/PLAN_DE_MITIGACION_2026-09-24.md` y `CLAUDE.md` (el hook nuevo en «Frontend Structure»).
- Sin migraciones: el índice de la bitácora queda descartado mientras no pase de 100 000 filas (design, D8). Sin cambios de API ni de datos.

## Ventana y orden

**Ventana C**, después de la recogida de datos, como decidió el PO el 2026-09-27 para ⑨ a ⑯. E-3b, E-5 y PER2-05 son P2 y el plan los marca adelantables a la ventana A (hasta el 2026-10-01). No se adelantan salvo que el PO lo pida, y nunca a la ventana B ni con el estudio en marcha: E-3b y E-5 cambian lo que vive el estudiante.

Se implementa en **dos tandas**, cada una con su merge:

1. **Tanda de frontend: E-3b, E-5 y PER2-05.**
   - No depende de ningún otro cambio de arquitectura.
   - Va al principio de la ventana C, en cualquier orden respecto de ⑨, ⑩, ⑫, ⑬, ⑭ y ⑯.
   - Tiene que ir detrás del grupo 7 de ⑧ `limpieza-previa`, que se está haciendo en otra rama y toca `Dashboard.tsx`, `MetricCard.tsx`, `package.json` y `vite.config.js`.
   - Si ⑨ (A-5, capa `api/`) o ⑬ (el Resumen) entran antes, PER2-05 se adapta a lo que dejen: el cambio son unas diez líneas por sondeo.
2. **Tanda de backend: E-4.**
   - Va después de ⑩ `capas-y-transacciones`, por dos motivos. Su A-2b decide en qué repositorio viven las consultas de `users`, y su trinquete de `select(` en servicios obligaría a escribir allí las consultas agregadas. Y su A-4 (los repositorios no confirman) es compatible con el `commit()` entre lotes, que va en la ruta.
   - Mejor después de ⑫ `ci-completo`. Con Q-3, las pruebas de E-4 contra PostgreSQL corren en el CI; sin él, se saltan en el CI y solo se ejecutan a mano con `PRUEBAS_POSTGRES_URL`.
   - Va antes de ⑪ `archivos-grandes`. Su MUE2-02 (`respuesta_csv()`) y su limpieza del generador CSV duplicado reescriben el armazón de las exportaciones, y con las pruebas byte a byte de E-4 delante ese refactor tiene red.

Con ⑭ y ⑯ no hay dependencia. Sí hay un límite: si el trinquete de idioma de ⑯ (CON2-02) entra antes, el código nuevo no puede subir su recuento.

## Decisiones del PO que aplica

- **2026-09-27**: los cambios de arquitectura ⑨ a ⑯ van después del estudio. Se deja listo el diseño.
- **2026-09-25**: formalizar la mitigación en OpenSpec y desplegar cada cambio por separado. Este es del ciclo posterior al estudio, con sus P2 adelantables (plan, §10).
- **2026-09-24**: el estudio corre con Mabel-Gemma4. No cambia nada aquí, pero los tokens llegan al cliente en los trozos del fine-tune, con la retención de 140 caracteres de `ProveedorVigilado`, y a ese ritmo se mide E-5.
- **2026-09-07**: `MabelPortrait` se queda en el repositorio sin uso. Sus dos capas exclusivas (`ojoIzq.svg` y `ojoDer.svg`) se optimizan con las demás, pero ni el componente ni las capas se retiran.

## Qué NO se hace

- **No virtualizar las tablas del panel**: ya paginan en el servidor. **No cambiar la paginación de los listados** de la interfaz, que siguen con páginas numeradas y total. La paginación por clave es solo para las exportaciones.
- **No diferir las rutas del estudiante** con `React.lazy`: E-3a difirió solo el panel, a propósito.
- **No tocar `useLlmPrewarm`**, que ya sondea solo con la pestaña visible, ni la caché de `system_config`, ni la de `/llm/health`.
- **No precomprimir en brotli, no auto-hospedar las fuentes ni añadir `GZipMiddleware`**: Cloudflare ya comprime.
- **No crear el índice de triaje** antes de unos 50 000 eventos, **ni borrar índices** sin mirar `pg_stat_user_indexes` en producción.
- **No crear todavía el índice `(created_at DESC, id DESC)` de la bitácora.** Con los tres índices de hoy, la exportación por clave tarda 0,71 s con 50 000 filas y 2,59 s con 100 000. El índice solo se justifica pasadas las 100 000 (design, D8).
- **No cambiar el orden ni el contenido de ningún CSV**: los análisis de la tesis leen esos archivos. Tampoco se toca la exportación de Métricas, que no pagina, ni su filtro de elegibilidad como lista `IN`, que es de A-2b en ⑩.
- **No cambiar cómo se cargan las capas del avatar**, que siguen como `<img>` desde `public/` y con sus rutas. **No arreglar los lienzos desiguales** de `bata.svg` (922×1174) y `pelo.svg` (912×1174): se estiran así desde siempre, y cambiarlos movería el dibujo. **No bajar la precisión a 1 decimal ni a enteros** (medido en design, D2).
- **No retirar `MabelPortrait`** ni sus capas.
- **No partir `Chat.tsx`, no memoizar cada burbuja del hilo y no tocar el desplazamiento automático por token**: es terreno de ⑪, con más riesgo. Tampoco se optimiza el trabajo de cadenas del modo voz: PER-14 lo midió en 5,5 ms por respuesta. Ni se extiende el trinquete a los demás almacenes, que no cambian con cada token.
- **No sustituir el Resumen por contadores ligeros** en el menú del panel (sería un endpoint nuevo): con uno o dos administradores y la pestaña visible, no aprieta.
- **No añadir workers, réplicas ni `WEB_CONCURRENCY`, ni subir `pool_size`** (decisión de `capacidad-bajo-carga`).
