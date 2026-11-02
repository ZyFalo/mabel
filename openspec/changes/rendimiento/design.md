## Context

Verificado el 2026-09-27 sobre `ef68825` (`release/testing`), leyendo el código y midiendo. Las mediciones se hicieron fuera del repositorio: SVGO en una carpeta temporal y PostgreSQL en una base desechable local, que se borró al terminar. No se tocó la base de producción.

### E-3b: el avatar que pide Home

- **Las capas.** `frontend/public/avatar/capasAvatar/` guarda 22 SVG (2 747,9 KiB crudos, 871,0 KiB con gzip).
  - Son exportaciones en crudo: comandos absolutos con hasta 8 decimales (284 960 números con más de 2).
  - No tienen ni un `id`, ni una `class`, ni un `<style>`, `<defs>` o `url(#…)`: solo `path` con su `fill`.
  - Dos de ellas, `SonrisaBase.svg` y `Sorpresa.svg`, llevan un mapa de bits incrustado que SVGO no reduce.
- **Cómo se pintan.** `LayeredMabelAvatar` las carga como `<img>` (`LayeredMabelAvatar.tsx:323-325`), apiladas con `position: absolute`, `object-fit: fill` y `aspect-ratio: 912/1173` (`LayeredMabelAvatar.css`).
  - Un `<img>` aísla el SVG del CSS de la página, así que lo único que el CSS necesita de cada capa es su lienzo: `viewBox`, `width` y `height`.
  - Todas miden 912×1173 salvo `bata.svg` (922×1174) y `pelo.svg` (912×1174), que se estiran al lienzo común desde que existen.
- **Qué pide Home.**
  - Home pinta el avatar sin `wordTick` y solo en `idle`, `listening` y `thinking` (`Home.tsx:229` y `:316`).
  - El componente pinta 11 capas (las diez fijas y `boca.svg`) y además precarga, en cualquier pantalla, 10 bocas (`:122-132`). Son 20 archivos distintos, y 8 de ellos Home no los pinta nunca: las cinco bocas del habla, `triste`, `Sorpresa` y `SonrisaBase`.
  - Chat y Voz sí pasan `wordTick`, que siempre es un número (`Chat.tsx:244` y `:1264-1269`; `Voice.tsx:339` y `:884-889`).
- **La caché.** Las capas no están en el precache del service worker: el `sw.js` del build lleva solo JS, CSS, HTML y los iconos. Se guardan al pedirlas en `mabel-static-images`, con `CacheFirst` durante 30 días (`vite.config.js:167-183`), y se sirven sin hash, siempre con la misma ruta.
- **`MabelPortrait`** (sin uso desde el 2026-09-07) es el único que pinta `ojoIzq.svg` y `ojoDer.svg`.

Medido con SVGO 4.1.0 (`preset-default`, `multipass`), variando solo `floatPrecision`. Tamaños en KiB, crudo / gzip (nivel 6 de Node) / brotli:

| Precisión | Las 22 capas | Lo que pide Home hoy (20) | Home sin la precarga (11) |
|---|---|---|---|
| original | 2 747,9 / 871,0 / 591,6 | 2 524,6 / 810,5 / 545,9 | 2 203,4 / 707,6 / 460,6 |
| 3 decimales (valor por defecto) | 1 133,1 / 405,9 / 345,0 | 1 037,9 / 374,9 / 317,4 | 872,3 / 310,2 / 257,5 |
| **2 decimales** | 886,6 / 308,2 / 263,5 | 813,6 / 284,8 / 242,7 | **680,5 / 232,9 / 194,9** |
| 1 decimal | 638,3 / 212,2 / 185,3 | 587,8 / 196,5 / 171,5 | 486,7 / 156,7 / 134,4 |
| enteros | 330,1 / 108,0 / 97,6 | 306,8 / 101,4 / 91,7 | 240,3 / 74,1 / 65,4 |

Ninguna configuración cambió el `viewBox`, `width` o `height` de ninguna capa.

Fidelidad, medida en Chromium 1243 (Playwright 1.63). Cada capa de antes y de después se pintó en un lienzo, y también la figura en reposo compuesta como la apila el componente. Se contó el porcentaje de píxeles cuya diferencia en algún canal pasa de 16 sobre 255, y la diferencia máxima:

| Precisión | Figura en reposo, 190 px ×2 | Figura en reposo, 327 px ×3 | Peor capa |
|---|---|---|---|
| 3 | 0,0022 % · 22 | 0,0003 % · 34 | `pelo`, 0,0022 % |
| **2** | **0,0027 % · 22** | **0,0027 % · 39** | `pelo`, 0,0027 % |
| 1 | 0,0253 % · 44 | 0,0427 % · 52 | `pelo`, 0,0321 % |
| enteros | 0,4488 % · 72 | 0,9094 % · 169 | `bata`, 0,4412 % |

Lo que no se midió aquí:
- La composición de cada uno de los ocho estados. Se midieron las 22 capas por separado y la figura en reposo; las composiciones de cada estado las mide la tarea 2.4.
- El render en Safari.
- La primera visita completa, con fuentes y API. Como referencia, el JS y el CSS de entrada del build local del 2026-09-26 son 182,4 KiB con gzip. Hoy, las capas son el 82 % de lo estático que baja la primera visita a Home.

### E-5: el chat mientras llega la respuesta

- **Cada token hace `set({ streamingText })`** en `chatStore.ts:450-452`.
- **Cuatro componentes se suscriben al almacén entero**, sin selector, y se repintan con cualquier cambio: `StudentSidebarV3.tsx:533-534` (la barra lateral, montada durante toda la conversación), `Chat.tsx:87-99`, `SessionDetail.tsx:116` y `SessionEnd.tsx:45`. Voz ya usa un selector por campo (`Voice.tsx:70-79`). La auditoría midió 300 repintados de la barra lateral por cada 300 tokens, y 0 con `useShallow`. No se repitió la medición aquí.
- **`Markdown`** (`components/ui/Markdown.tsx:81`) es una función sin `memo`. En cada token, `Chat` vuelve a pintar el hilo entero (`:895-1058`), y cada mensaje terminado de Mabel vuelve a pasar por el tokenizador de `Markdown` (`:1010`), además de la burbuja en curso (`:1083`).
- **Queda otro coste por token que este cambio no quita.** `formatTime` (`Chat.tsx:36-41`) llama a `toLocaleTimeString('es-CO', {…})` por cada mensaje que muestra su hora. Medido en V8 (Node 24.10): 24,8 µs por llamada, frente a 1,0 µs con un `Intl.DateTimeFormat` reutilizado. Por qué no se toca: D6.
- **El desplazamiento automático** también corre en cada token (`Chat.tsx:558-570`, con `matchMedia` y `scrollIntoView`). Se ajustó a raíz de incidentes y no se toca.

### E-4: el panel y sus exportaciones

- **`/admin/users`** (`users_service.py:120-229`):
  - Sin filtro de consentimiento: la versión activa, un recuento, la página, y por cada usuario su último consentimiento (`_get_latest_consent`) y sus conversaciones (`_get_session_stats`). En total, 3 + 2N consultas; con páginas de 100, 203.
  - Con filtro de consentimiento: lee todos los usuarios que pasan los demás filtros, pide el consentimiento de cada uno (M consultas), filtra en Python y después repite las dos consultas por usuario de la página: 2 + M + 2P.
  - El estado se deriva en Python (`_derive_consent_status`, `:91-104`), con la misma semántica que `ConsentService.get_consent_status`.
  - Los índices que servirían a consultas por lotes ya existen: `idx_consents_user_latest (user_id, accepted_at DESC)` e `idx_sessions_user_time (user_id, started_at)`.
- **Exportaciones.** Las tres del panel que paginan pasan por `list_with_filters`, que hace OFFSET y además un `COUNT(*)` en cada página, que la exportación descarta.
  - **Bitácora**: emite página a página mientras lee (`audit_logs_router.py:284-323`). ② le dio un orden total (`created_at DESC, id DESC`) y un corte fijo.
  - **Reportes y cola de crisis**: reúnen todas las filas en memoria antes de escribir su fila `export_data`, que lleva `rows`, y de emitir (`reports_service.py:229-242`, `safety_events_service.py:328-341`). La cola ordena como cola de triaje: estado, severidad sacada del JSONB con `NULLS LAST`, fecha e `id` (`safety_event_repository.py:110-130`).
  - **Métricas** no pagina: hace una consulta por pestaña (`metrics_service.py:1242`).
  - **La conexión.** La transacción que abre la lectura de la bitácora sigue abierta mientras se emite el CSV, hasta que termina la respuesta.
  - **Los índices de la bitácora**: solo tiene `(actor_id, created_at DESC)`, `(action, created_at DESC)` y `(actor_role, created_at DESC)`. Ninguno empieza por `created_at`.

Medido en PostgreSQL 18.1 local (Homebrew, Apple Silicon), en una base desechable, con tablas de las mismas columnas e índices que los modelos. Las filas de la bitácora van en grupos de 50 con la misma `created_at`, como las acciones en bloque. Tiempo total de recorrer la tabla entera; entre paréntesis, el número de consultas. Todas las variantes entregaron cada fila exactamente una vez.

| Bitácora | 10 000 filas | 50 000 | 100 000 |
|---|---|---|---|
| Hoy: OFFSET + COUNT, páginas de 100 | 0,41 s (202) | 9,25 s (1 002) | 42,08 s (2 002) |
| OFFSET sin COUNT | 0,27 s | 8,78 s | 38,23 s |
| Por clave, lotes de 100 | 0,13 s | 3,21 s | 13,27 s |
| **Por clave, lotes de 500** | **0,03 s (21)** | **0,71 s (101)** | **2,59 s (201)** |
| Una sola consulta | 0,01 s | 0,05 s | — |
| Con índice `(created_at DESC, id DESC)`: hoy / por clave, 500 | 0,11 s / 0,01 s | 2,55 s / 0,05 s | 11,16 s / 0,10 s |

| Cola de crisis (orden de triaje) | 10 000 filas | 50 000 |
|---|---|---|
| Hoy: OFFSET + COUNT, páginas de 100 | 1,71 s (202) | 48,45 s (1 002) |
| **Una sola consulta con el mismo orden** | **0,02 s** | **0,18 s** |

La cifra de la auditoría, «11,67 s frente a 0,15 s paginando por clave (×78)», coincide con la fila del índice: su base tenía un índice sobre `created_at` que los modelos no declaran. Sin él, la paginación por clave necesita lotes grandes para ir rápida y sigue creciendo de forma cuadrática: a 100 000 filas, 2,59 s.

### PER2-05: lo que consulta el panel por su cuenta

- **El Resumen** refresca `/admin/dashboard` cada 30 s con un `setInterval` que no mira la visibilidad (`Dashboard.tsx:20` y `:348-354`). Cada llamada son unas 16 consultas agregadas, según la auditoría (`metrics_service.py:313-476`).
- **El contador del menú del panel** también pide `/admin/dashboard` entero, para leer solo dos números, cada 60 s y en todas las páginas del panel (`adminStore.ts:21`, `:65` y `:89-97`, arrancado por `AdminLayout.tsx:14-19`).
- Con el Resumen abierto son 3 llamadas por minuto, visible o no.
- `useLlmPrewarm` ya sondea solo con la pestaña visible (`useLlmPrewarm.ts:135-171`).
- **`admin-ui`** («Dashboard ejecutivo brand-styled») dice «Auto-refresh cada 30 s SHALL preservarse».

### Comprobado el 2026-10-17 (tarea 1.1, sobre `545620e`; solo E-4 y E-3b)

Lo de arriba sigue siendo cierto en E-4 y E-3b, con estas diferencias. E-5 y PER2-05 no se releyeron: van en otro encargo y se releerán entonces.
- **⑩ y ⑫ no han entrado** (`capas-y-transacciones` y `ci-completo` siguen en `openspec/changes/`). Las consultas de `users` siguen en `users_service.py` (D7), y las pruebas de PostgreSQL siguen saltándose en el CI: las de este cambio se corren a mano con `PRUEBAS_POSTGRES_URL`.
- **Las líneas se movieron**: `list_users` está en `users_service.py:131-229` (los bucles por usuario, en `:207` y `:221`, y el `TODO(perf)` en `:78`); la exportación de la bitácora, en `audit_logs_router.py:192-329` (el bucle, en `:284-323`); la de reportes, en `reports_service.py:204-291` (`:229-242`) y la de la cola, en `safety_events_service.py:428-` (`:449-465`).
- **La cola de crisis ya no firma nada** (A2 y A3a, 2026-10-13): su CSV son cinco columnas (`id`, `event_type`, `severity`, `status`, `created_on`), sin `*_hash`, y ordena por día de Bogotá (`sin_hora=True`). La guarda de M18 para la cola es `test_espacios_de_seudonimos.py::TestLoQueSaleEnElCsv::test_la_cola_de_crisis_no_lleva_seudonimos` (ya no «firma en eventos»), y para los reportes, `::test_reportes_escribe_en_su_propio_espacio`. Además hay que conservar `sin_hora=True` en `list_for_export` de la cola: una exportación en orden de hora volvería a decirle al administrador qué evento fue antes (`test_eventos_sin_llaves.py`).
- **Los dobles que hay que adaptar** son seis: el `RepoFalso` de `test_espacios_de_seudonimos.py` y de `test_bitacora_para_el_administrador.py`, el `_Repo` de `test_eventos_sin_llaves.py`, los `list_with_filters` sustituidos de `test_orden_de_la_bitacora.py` y de `test_identidad_en_la_cola_de_crisis.py` (este último solo sirve el listado de la cola) y el de `montar_datos`, que también sirve el listado. Los de listado no cambian.
- **La base local de desarrollo es PostgreSQL 18.1** (Homebrew, 5432), la misma de las mediciones del 27 de septiembre. Se mide en una base propia y desechable, `mabel_rend_prueba`, con las tablas de los modelos (`create_all`, los mismos índices), y se borra al terminar.
- **E-3b**: las 22 capas siguen en `frontend/public/avatar/capasAvatar/` (2 788 KiB en disco), la precarga sigue sin condición en `LayeredMabelAvatar.tsx` (efecto «Precarga de bocas», 10 bocas), Home sigue pintando el avatar sin `wordTick` (`Home.tsx:316`) y Chat (`:1275`) y Voz (`:924`) lo pasan siempre. `MabelPortrait.tsx` sigue siendo el único que pinta `ojoIzq.svg` y `ojoDer.svg`.

## Goals / Non-Goals

**Goals:**
- Que la primera visita a Home descargue solo las capas que pinta, optimizadas, sin que el dibujo cambie de forma apreciable.
- Que un token de la respuesta no repinte la barra lateral ni vuelva a analizar los mensajes ya terminados.
- Que el listado de usuarios haga un número de consultas que no dependa del tamaño de la página, con los mismos valores.
- Que ninguna exportación use OFFSET ni cuente filas por página, que los CSV salgan idénticos byte a byte y que la bitácora no retenga una conexión mientras el navegador descarga.
- Que el panel no consulte por su cuenta con la pestaña oculta.
- Medir antes y después cada cosa, en vez de suponerla.

**Non-Goals:**
- Cambiar cómo se cargan las capas (`<img>` desde `public/`), sus rutas o sus lienzos, o retirar `MabelPortrait`.
- Partir `Chat.tsx`, memoizar cada burbuja o tocar el desplazamiento automático (⑪).
- Cambiar la paginación de los listados de la interfaz, el orden o el contenido de ningún CSV, o la exportación de Métricas y su filtro de elegibilidad (A-2b, en ⑩).
- Crear índices, salvo que la bitácora de producción ya pase de 100 000 filas (D8).
- Tocar `useLlmPrewarm` o añadir endpoints.

## Decisions

### E-3b: el avatar

1. **SVGO 4.1.0 se pasa una vez sobre las 22 capas y se guardan optimizadas.** Queda como dependencia de desarrollo con versión exacta, con `frontend/svgo.config.mjs` (`multipass`, `floatPrecision: 2`, `preset-default`) y un script `optimizar-avatar` para cuando el equipo vuelva a exportar capas. Los originales quedan en el historial de git.
   - *Descartado*: optimizar en cada build con un plugin de Vite. Vite copia `public/` tal cual. Habría que mover las capas a `src/assets` e importarlas, y eso cambia sus rutas (llevarían hash), la caché del service worker y los dos componentes que las pintan.
   - *Descartado*: `npx svgo@4.1.0` sin dependencia. No queda fijado en el lock, y la próxima exportación dependería de que alguien recuerde la versión y la configuración.
   - *Descartado*: convertir las capas en componentes (SVGR) o en un sprite en línea. El `<img>` aísla cada capa del CSS de la página y de las demás capas, y es la carga que ya funciona.
2. **Precisión de 2 decimales.** Con la precarga fuera, lo que pide Home baja de 810,5 a 232,9 KiB con gzip (−71 %), y la figura difiere en el 0,0027 % de los píxeles.
   - *Descartado*: 3 decimales, el valor por defecto. Da la misma fidelidad (0,0022 %) con 77 KiB más en Home.
   - *Descartado*: 1 decimal. Ahorra 76 KiB más, pero multiplica por diez los píxeles distintos (0,025-0,043 %, con diferencia máxima de 44-52), casi todos en el pelo. Si el PO lo pide tras ver las capturas, es un cambio de una línea.
   - *Descartado*: enteros. Se ve: hasta el 0,91 % de los píxeles, con diferencia máxima de 169.
3. **El lienzo de cada capa se conserva exacto**, desiguales incluidos. SVGO 4 ya no quita el `viewBox` (`removeViewBox` salió de `preset-default` en la versión 4, según su guía de migración, consultada en Context7), y `removeDimensions` no está en el preset. Una prueba fija la tabla de lienzos de hoy.
   - No hace falta configurar nada para los ids ni las clases, porque no hay ninguno. La preocupación de la propuesta del 2026-09-25 venía de las clases que el CSS de la página construye por plantilla, y esas no entran en un `<img>`.
4. **La precarga, solo donde Mabel habla.** El efecto de `LayeredMabelAvatar.tsx:122-132` se condiciona a `wordTick !== undefined`, que el componente ya calcula como `hasWordSignal` (`:120`). Chat y Voz lo pasan siempre y siguen precargando las 10 bocas; Home no lo pasa y deja de pedir 9 archivos (44,4 KiB con gzip, y los 7,5 KiB de `sonrisa.svg`).
   - Cuando Home pasa a `listening`, `sonrisa.svg` se pide en ese momento. Mientras llega, el `<img>` sigue mostrando la boca anterior: el estándar HTML guarda la petición nueva como pendiente hasta que se completa.
   - *Descartado*: una prop nueva (`preloadMouths`) que pasen Chat y Voz. Son tres archivos, y una cosa más que olvidar en la próxima pantalla. El componente ya sabe si va a hablar por la señal de palabra.
   - *Descartado*: diferir la precarga (`requestIdleCallback`). Home seguiría descargando lo que no pinta, solo que más tarde.
   - *Descartado*: precargar al entrar en `thinking`. Son más estados que razonar para ahorrar 44 KiB.
   - *Riesgo aceptado*: si algún día una pantalla hace hablar a Mabel sin `wordTick` (el ciclo fijo), cada boca se descargaría la primera vez que se usa. El comentario del efecto lo dice.
5. **La guarda del peso es una prueba de vitest que pinta el componente**, no una comprobación del build. Recoge exactamente lo que pide (los `<img>` y los `new Image()` de la precarga) y suma esos archivos de `public/` con gzip. Así sigue al componente si cambian sus capas, sin copiar su lista en un script.
   - *Descartado*: ampliar `comprobar-carga-inicial.mjs`. Tendría que copiar la lista de capas del componente y se desincronizaría.

### E-5: el chat

6. **`useShallow` (zustand 5, `zustand/react/shallow`, consultado en Context7) en los cuatro suscriptores**, con los mismos campos que hoy desestructuran. **`memo` en `Markdown`.** Y un trinquete que falla si reaparece `useChatStore()` sin argumentos en `src/`.
   - Con esto, un token repinta `Chat`, que lo necesita, y solo la burbuja en curso vuelve a pasar por el tokenizador.
   - `export default memo(Markdown)` rompe, en ese archivo, el patrón `export default function` de todos los componentes. Se acepta y se comenta en el propio archivo.
   - *Descartado*: un selector por campo, como en Voz. Son once campos en `Chat` sin ninguna ganancia sobre `useShallow`.
   - *Descartado por ahora*: memoizar cada burbuja del hilo. Quitaría también las llamadas a `formatTime` por token, pero obliga a estabilizar los manejadores de cada burbuja en un `Chat.tsx` de 1 322 líneas que ⑪ va a partir, y aumenta el riesgo de que algo deje de actualizarse.
   - *Descartado por ahora*: un `Intl.DateTimeFormat` compartido para la hora. `format()` lanza una excepción con una fecha inválida donde `toLocaleTimeString` devuelve texto, así que necesitaría la guarda de `fechaDelEstudiante`.
   - Estos dos últimos quedan anotados como siguiente paso si la medición de después (tarea 3.5) lo pide.
   - *Descartado*: extender el trinquete a los demás almacenes. Hay seis usos sin selector de `useAuthStore`, `usePreferencesStore` y `useToastStore`, pero no cambian con cada token.

### E-4: el panel

7. **El listado de usuarios pide por lotes y deriva el estado en Python, como hoy.**
   - Sin filtro son 5 consultas: la versión activa, el recuento, la página, el último consentimiento de los usuarios de la página en una sola consulta (`DISTINCT ON (user_id) … ORDER BY user_id, accepted_at DESC`, que usa `idx_consents_user_latest`) y sus conversaciones en otra (`GROUP BY user_id`, que usa `idx_sessions_user_time`).
   - Con filtro de consentimiento son 4: la versión activa, los usuarios que pasan los filtros, sus últimos consentimientos en una sola consulta (con los mismos filtros como subconsulta, no como una lista de ids) y las conversaciones de la página.
   - `_derive_consent_status` no cambia. *Corregido tras la revisión de código (2026-10-17):* la ficha (`get_user_detail`) ya no tiene su propia consulta del último consentimiento; llama a la de lotes con un solo usuario, y la regla desempata (`accepted_at` y después `id`, descendentes). Dos aceptaciones empatadas hacían que el listado y la ficha pudieran elegir filas distintas.
   - Las consultas nuevas van donde ⑩ haya dejado las de `users`: en su repositorio, si ya existe, o en el servicio, y ⑩ las moverá.
   - *Descartado*: una sola consulta con `LATERAL` y el estado en un `CASE` de SQL, filtrando y paginando en la base. Escala mejor, pero copia en SQL la regla del estado de consentimiento, mientras la de Python sigue viva para la ficha: serían dos copias que mantener iguales, y con 30 estudiantes no hace falta.
8. **Cada exportación se arregla según su forma.**
   - **Reportes y cola de crisis: una sola consulta** con los mismos filtros y el mismo orden que su listado, sin OFFSET ni recuento (`list_for_export`). Ya reunían todas las filas en memoria antes de emitir, así que la memoria es la misma que hoy. El filtro y el orden se comparten con `list_with_filters` en una función privada del repositorio, para que listado y exportación no puedan separarse.
   - **Bitácora: por clave**, en lotes de 500 filas en el orden del listado, cada uno a partir de `(created_at, id) < (:c, :i)` de la última fila del anterior, y siempre con el corte fijo que ya tiene.
   - **Lotes de 500 y no de 100.** El tope de 100 es del listado de la interfaz. Con 500, a 100 000 filas son 201 consultas en lugar de 1 001, y 2,59 s en lugar de 13,27.
   - **Sin índice nuevo** mientras la bitácora de producción no pase de 100 000 filas. Por debajo, la exportación tarda como mucho 2,6 s en local. Si la tarea 1.2 encuentra más, el índice `(created_at DESC, id DESC)` entra en el grupo 5 con su migración, diseñada con el skill `database-schema-designer`.
   - *Descartado para la cola*: paginar por clave con el orden de triaje. Mezcla direcciones, una expresión sobre JSONB y `NULLS LAST`: el predicado es difícil de verificar y ningún índice lo serviría.
   - *Descartado para la bitácora*: una sola consulta. Subiría a memoria la bitácora entera en un contenedor pequeño, y es la tabla que más crece.
   - *Descartado*: un cursor de servidor (`stream` con `yield_per`). Es una sola consulta con memoria acotada, pero mantiene la transacción abierta durante toda la descarga, justo lo que quita la decisión 9.
   - *Descartado*: dejar OFFSET y quitar solo el recuento. Pasa de 42,1 a 38,2 s con 100 000 filas: sigue siendo cuadrático.
9. **La bitácora confirma la transacción tras leer cada lote y antes de emitir sus filas.** Es el principio de `capacidad-bajo-carga`: ninguna transacción abierta mientras se espera algo de fuera, que aquí es el navegador descargando.
   - Con `expire_on_commit=False` (`core/database.py`), las filas del lote se siguen pudiendo leer.
   - El corte fijo se mantiene. Con la paginación por clave ninguna fila se repite. Una transacción que empezó antes del corte y confirma durante la exportación puede quedarse fuera si su clave ya quedó atrás; hoy, en cambio, con OFFSET esa fila podía salir repetida.
   - *Descartado*: una sesión propia por lote. Son más piezas, y la de la petición basta con confirmar.
10. **Los CSV salen idénticos byte a byte.** Se fija con pruebas contra PostgreSQL escritas antes del cambio, que pasan con el código de hoy y deben seguir pasando. Las pruebas de privacidad de las exportaciones (espacios de seudónimos, destinos ocultos de la bitácora) montan repositorios falsos con `list_with_filters`. Sus dobles pasan a ofrecer también el método nuevo antes del arreglo, y sus mutaciones de R-1 se repiten después (M18).

### PER2-05: el sondeo

11. **Un hook, `hooks/useSondeoVisible.ts`.**
    - Recibe la consulta y el intervalo, y solo mantiene el intervalo con `document.visibilityState === 'visible'`. Al volver a la pestaña, consulta en el acto y reanuda.
    - El Resumen lo usa para su refresco de 30 s, y su carga inicial al abrirse no cambia.
    - `AdminLayout` lo usa con `fetchOnce` cada 60 s. `startPolling` y `stopPolling` salen de `adminStore`, porque solo los usaba `AdminLayout`.
    - *Descartado*: copiar la guarda de `useLlmPrewarm` en cada sitio. Serían tres implementaciones del mismo patrón. `useLlmPrewarm` no se toca, por regla de la auditoría.
    - *Descartado*: contadores ligeros para el menú. `/admin/safety-events/pending-count` ya existe, pero faltaría uno de reportes: sería un endpoint nuevo, un contrato nuevo que ⑨ tendría que tipar, para ahorrar unas 16 consultas por minuto por administrador con la pestaña visible.
    - *Descartado*: pausar también con la ventana visible y sin foco. El administrador puede estar mirándola en otro monitor.
    - **No se modifica `admin-ui`.** «Auto-refresh cada 30 s SHALL preservarse» sigue siendo cierto con la pestaña visible, y reescribir ese requisito obligaría a copiar entero un texto desfasado que ⑬ va a corregir. Cuando lo corrija, que diga «cada 30 s con la pestaña visible».

### El despliegue

12. **Dos tandas con su merge cada una**, y un commit por grupo, para que cada grupo se pueda revertir solo:
    - la de frontend (grupos 2, 3 y 6), sin dependencias entre los cambios de arquitectura;
    - la de backend (grupos 4 y 5), después de ⑩ y preferiblemente de ⑫.

    El cambio se archiva tras la segunda.

## Cómo quedó (2026-10-17, E-4 y E-3b)

Hecho en una rama aparte, sobre `release/testing` (`545620e`), con un commit por parte. E-5 y PER2-05 siguen pendientes (grupos 3 y 6 de `tasks.md`). Lo que se apartó del diseño o se añadió, y por qué:

**E-4, el panel**
- **Nombres.** `MessageReportRepository.list_for_export` y `SafetyEventRepository.list_for_export` (la cola, con `sin_hora`), como decía el diseño. La bitácora, `AuditLogRepository.list_for_export_batch(…, after, batch_size)`, con `LOTE_DE_EXPORTACION = 500` en el módulo del repositorio. El filtro (`_condiciones`) y el orden (`_ORDEN`, `_orden(sin_hora)`) de cada repositorio los comparten el listado y la exportación.
- **La clave del lote** compara la tupla entera, `tuple_(created_at, id) < tuple_(…)`, con las dos mitades atadas a los tipos de las columnas. Es la forma que un índice `(created_at DESC, id DESC)` serviría si D8 lo pide un día.
- **`distinct_on` de SQLAlchemy 2.1** (`select(Consent).ext(distinct_on(Consent.user_id))`) y no `.distinct(columna)`, que la 2.1 da por obsoleto. El `requirements.lock` fija la 2.1.1, y `requirements.txt` dice `>=2.0,<3`: con una 2.0 suelta, el módulo no importaría. Lo que cuentan el CI y la imagen es el lock.
- **Una prueba que el diseño no tenía**: `test_la_exportacion_filtra_como_el_listado` (tres casos, `bitacora`, `reportes` y `cola-de-crisis`). Comparte el filtro, y sin ella se podía perder uno (por ejemplo `severity` de reportes) sin que cayera nada: ni los CSV de PostgreSQL filtran por todo, ni las mutaciones M13 a M17 tocan el `WHERE`. Cae con las mutaciones F1, F2 y F3.
- **M18, adaptada.** La cola de crisis ya no firma seudónimos (A2 y A3a): la guarda de «la cola firma en el espacio de investigación» pasa a ser «la cola vuelve a exportar la hora» (`test_la_cola_exporta_el_dia_y_no_la_hora`). Los reportes siguen con `test_reportes_escribe_en_su_propio_espacio`, y la bitácora con `test_la_ficha_que_abre_el_revisor_sale_oculta`. Las tres caen.
- **Mutaciones propias** (además de M10 a M18): una fecha de última conversación para quien no tiene ninguna (M12b), la consulta de consentimientos sin ids (M12c) y la limitada a un usuario (M12d); el recorrido de la bitácora con las páginas del listado (M14b); el cursor con la clave de la primera fila del lote (M15e), con `<=` (M15c) y con `>` (M15d), y que se pare al llenar un lote en vez de al quedarse corto (M15f); el lote de 100 (M15g); los reportes del más antiguo al más nuevo (M17c); y la cola con la hora (M17b). Caen todas.
- **`export_data` no cambió**: sigue escribiéndose antes de emitir y registrando `rows`. La prueba de PostgreSQL lo comprueba.
- **El guion de medición** es determinista hasta en los identificadores (salen de `md5`): dos corridas con los mismos argumentos dan los mismos archivos, así que se compara la suma de verificación de cada CSV antes y después. Coincidió con 10 000 y con 50 000 filas, en los tres.
- **El índice de la bitácora no se crea** (tarea 5.7 solo si 1.2 lo pide). Con la máquina cargada por otros agentes, la bitácora de 100 000 filas tardó 5 s (6,5 s la mediana de tres corridas) frente a los 2,6 s de la medición de diseño: el orden de magnitud es el mismo, y sigue por debajo de lo que justificaría un índice. Cuántas filas tiene de verdad la bitácora de producción lo dirá la tarea 1.2 (orquestador, solo lectura).

**E-3b, el avatar**
- **SVGO 4.1.0**, versión exacta, con `frontend/svgo.config.mjs` y el script `optimizar-avatar` (`svgo --recursive --folder … --config …`). `floatPrecision` va como opción global de la configuración, que SVGO 4 pasa a los plugins (`lib/svgo.js`). El script es idempotente: una segunda pasada no cambia nada. Las 22 capas pasan de 2 747,9 a 886,6 KiB en bruto, y lo que pide Home, de 810,5 a 232,9 KiB con gzip, las cifras del diseño al decimal.
- **La prueba de peso lee las capas con Vite** (`import.meta.glob('…', { query: '?raw' })`) y comprime con `CompressionStream('gzip')`, que da lo mismo que `gzipSync` de nivel 6 (comprobado: 277 704 bytes con las dos formas en `pelo.svg`). Así no hace falta meter los tipos de Node en el `tsconfig` de la aplicación, como ya dice `tokens-de-color.test.ts`.
- **El guion de comparación pinta sobre el papel de la aplicación** (`#faf8f7`), no sobre transparente. Sobre transparente, los bordes casi transparentes de una capa cambian de color sin que se note (un píxel con 1/255 de opacidad no se ve), y la métrica los contaba como diferencias de 255: 0,013 % en lugar de 0,003 %. Compuesto sobre un fondo opaco, que es lo que ve el estudiante, da lo que midió el diseño (reposo 0,0021 a 0,0032 % a 190 px ×2 y 0,0028 % a 327 px ×3, con diferencia máxima 22 y 41).
- **La precarga** se condiciona a `hasWordSignal`, como decía D4, y el comentario del efecto dice el riesgo aceptado.
- **Mutaciones** M2 (también por peso), M3, M4 (tres formas, la bata igualada al lienzo común incluida) y M5 caen, y M1 y M5 se hicieron restaurando las originales de git y volviendo a pasar SVGO con 3 decimales (310,2 KiB, la cifra del diseño). Más tres propias: la condición al revés (M3b), la boca de escuchar que deja de ser `sonrisa.svg` (M3c) y un número de tres decimales en una capa (M5b).
- **Falta la aprobación a ojo del PO (tarea 2.5)**. Las capturas de antes, después y diferencias (`index.html`) las deja `comparar-capas-del-avatar.mjs --salida DIR`; en la que se miró (`listening`, 327 px), los píxeles distintos son puntos sueltos.

### Mediciones del 2026-10-17

**E-4.** PostgreSQL 18.1 local (Homebrew), base desechable con las tablas de los modelos, 1 000 estudiantes, máquina compartida con otros agentes (los tiempos varían de una corrida a otra; el número de consultas, no). Antes: una corrida por escenario sobre `545620e`. Después: mediana de tres.

| Escenario | Filas | Antes | Después |
|---|---|---|---|
| Bitácora | 10 000 | 0,37 s · 203 consultas | 0,21 s · 22 |
| | 50 000 | 9,8 s · 1 003 | 1,6 s · 102 |
| | 100 000 | 52 s · 2 003 | 6,5 s · 202 |
| Reportes | 10 000 | 0,76 s · 203 | 0,14 s · 2 |
| | 50 000 | 10,3 s · 1 003 | 1,3 s · 2 |
| | 100 000 | 51 s · 2 003 | 1,6 s · 2 |
| Cola de crisis | 10 000 | 1,8 s · 203 | 0,14 s · 2 |
| | 50 000 | 57 s · 1 003 | 0,8 s · 2 |
| | 100 000 | 229 s · 2 003 | 1,3 s · 2 |
| `/admin/users`, página de 20, sin filtro | | 43 consultas | 5 |
| página de 100, sin filtro | | 203 | 5 |
| página de 20, con filtro de consentimiento | | 1 043 | 4 |
| página de 100, con filtro de consentimiento | | 1 203 | 4 |

(«Consultas» son las sentencias `SELECT` de la exportación, con la lectura del usuario que exporta; las de la bitácora son una por lote y una vacía al final.)

Primera visita a `/home`, caché vacía, Chromium, el build de producción servido sin compresión y con la API simulada (los KiB con gzip son los de `gzipSync` de cada cuerpo; sin fuentes):

| | Antes | Después |
|---|---|---|
| Peticiones del avatar | 20 | 11 |
| Avatar | 2 524,6 KiB · 810,5 con gzip | 680,5 KiB · 232,9 con gzip |
| Peticiones totales | 25 | 16 |
| Total | 3 214,7 KiB · 1 032,7 con gzip | 1 370,6 KiB · 455,0 con gzip |

## Cómo quedó (2026-11-02, E-5 y PER2-05)

Hecho en una rama aparte, sobre `5cdb215` (la del rediseño `institucion-en-un-sitio`, que ya trae el repaso del panel y el reintento, `comprobandoSaludo` y `useConversacionEnPantalla` de `Chat`), con un commit por grupo. Lo que se releyó (tarea 1.1, parte pendiente), lo que se apartó del diseño y lo que se añadió:

**E-5, el chat**
- **Las líneas se movieron, el diseño no.** `Chat.tsx` no se reescribió (⑨ a ⑪ siguen pospuestos), pero la suscripción está ahora en `:124` y los cuatro suscriptores que encuentra el trinquete son los de siempre: `StudentSidebarV3.tsx:550`, `Chat.tsx:124`, `SessionDetail.tsx:117` y `SessionEnd.tsx:47`. `Voice` y `Home` ya tomaban un selector por campo.
- **Los once campos de `Chat` son los mismos que desestructuraba** (`messages`, `isStreaming`, `streamingText`, `isLoadingMessages`, `currentSession`, `loadSession`, `loadMessages`, `anadirSaludoEnMemoria`, `sendMessage`, `endSession` y `renameSession`). Lo que el encargo llamaba campos nuevos (el reintento, `turnoFallido`, y `comprobandoSaludo`) **no es del almacén**: son `useState` locales de `Chat`, y el reintento es una opción de `sendMessage` (`{ reintento: true }`). `riskDetected` ya tenía su selector aparte. Así que `useShallow` toma exactamente lo que se desestructuraba y nada se añadió.
- **Context7 pidió autenticación** y no se pudo consultar (como en la tarea 2.2). Se leyó el zustand instalado, 5.0.11: `zustand/react/shallow` exporta `useShallow(selector)`, que guarda el último objeto y devuelve el mismo si `shallow` lo da por igual.
- **`Chat` sigue repintándose con cada token**, y es correcto: `streamingText` es su burbuja en curso. Lo que cambia es que ya no se repinta con campos que no usa, y que `Markdown` no vuelve a analizar los mensajes terminados.
- **El trinquete detecta también `useChatStore((s) => s)`**, que es lo mismo que el almacén entero, y no cuenta los comentarios (varias cabeceras cuentan lo que se retiró, con su nombre). Tiene su control: una prueba que le da las formas que debe y no debe reconocer.
- **El instrumento de «análisis de Markdown»** anota cada `String.prototype.split(/\n{2,}/)`, el primer paso del tokenizador, con el texto sobre el que se hizo. Cuenta análisis, no tiempo. Su control es la burbuja en curso: tiene que sumar exactamente un análisis por token (50 de 50), o la cuenta de los mensajes terminados no mediría nada. Si alguien cambia el tokenizador, la prueba falla en el control y no en silencio.
- **Una prueba que el diseño no tenía**: `pantallas-del-chat-siguen-al-almacen.test.tsx` (8 casos). Cambia UN campo del almacén con la pantalla montada y comprueba que se ve: `isLoadingMessages` y `currentSession` (el título y que la conversación terminó) en `Chat`; `isLoadingMessages` y `messages` en el detalle; `messages` en la despedida; y las acciones `endSession` y `renameSession`, sustituidas después de montar. Con `sessions`, `isLoadingSessions`, `saveHistoryEnabled` y `renameSession` de la barra (`barra-lateral-sin-repintados.test.tsx`) y la burbuja en curso (`hilo-durante-el-streaming.test.tsx`), cada campo de los cuatro selectores tiene un caso que falla si deja de refrescarse.
- **Mutaciones.** M6 (la barra, dos pruebas la nombran: los 300 tokens y el trinquete), M7 (`SessionDetail` y `SessionEnd`; y `Chat`, M7c, que el diseño no nombraba), M8 y M9 caen. Propias: cada campo de los cuatro selectores **congelado** en su primer valor (`(globalThis as any).__x ??= s.campo`, lo que hace un selector al que se le cae un campo: la pantalla no da error, solo deja de actualizarse) y las cuatro acciones de `Chat` que no tienen un caso propio (`loadSession`, `loadMessages`, `anadirSaludoEnMemoria`, `sendMessage`) sustituidas por `undefined`. Todas caen.
- **Por qué no se tocó nada más**: el panel SOS y el aviso de turno (`AvisoDeTurno`) leen sus campos igual que antes; el desplazamiento automático y `formatTime` por token se quedan como estaban (D6).

**PER2-05, el sondeo del panel**
- **Lo que cambió desde el diseño.** `Dashboard.tsx` y `adminStore.ts` se rehicieron en el repaso del panel (`repaso-del-panel`): el almacén tiene ahora `estadoDeLosContadores`, se reinicia al cambiar de cuenta y descarta la respuesta que llega a otra cuenta, y `fetchOnce` se bifurca por rol (el revisor clínico pregunta por `/admin/safety-events/pending-count`). Nada de eso toca al sondeo: el hook llama a `fetchOnce` tal cual, y los contadores del revisor quedan cubiertos con el mismo hook (hay un caso). `AdminLayout` ya no pide `startPolling` y `stopPolling`: sale de ellos, y los dos, con `polling`, `intervalId` y `POLL_INTERVAL_MS`, se retiraron de `adminStore` (nadie más los usaba).
- **El hook es el de D11**, con tres precisiones: lee siempre la última `consulta` por una referencia (un callback que cambia de identidad en cada pintado ni reinicia el intervalo ni se pierde); un aviso de «visible» con la pestaña ya visible no hace nada, para que un aviso repetido no consulte de más; y no consulta al montarse. Un solo mecanismo —el evento `visibilitychange` y la lectura al montar—, sin la segunda guarda dentro del tic que tiene `useLlmPrewarm`: sería redundante y dejaría mutaciones equivalentes.
- **La carga inicial queda fuera del hook y no cambia**: el Resumen sigue llamando a `fetchDashboard()` en su efecto, y `AdminLayout` a `fetchOnce()` en el suyo, aunque la pestaña se abra oculta (hay un caso para cada uno).
- **PER3-03.** El sondeo del Resumen es solo `fetchDashboard(true)`: no pregunta por el modelo ni en cada tic ni al volver a la pestaña. La prueba que ya había (`resumen-no-despierta-al-modelo.test.tsx`) solo miraba la pestaña visible; se añaden dos casos que ocultan la pestaña, la devuelven y comprueban que `/llm/health` sigue en 1 (con el Resumen solo y con el panel entero). La mutación M22b mete `comprobarModelo()` en el sondeo y cae en esos dos y en tres de la prueba anterior.
- **Lo que no cubre, y se deja**: el seguimiento mientras el modelo despierta (un `setTimeout` de 30 s, ocho veces como máximo, solo mientras la respuesta es `cold`) no es el refresco que pide el requisito y sigue preguntando aunque la pestaña esté oculta. Son como mucho ocho preguntas en cuatro minutos tras una comprobación que ya vio el modelo frío. Si el PO quiere que también espere a la pestaña visible, es un cambio aparte en `Dashboard.tsx`.
- **Pruebas**: `hooks/__pruebas__/sondeo-visible.test.tsx` (10 casos, con temporizadores falsos), `pages/admin/__pruebas__/resumen-con-la-pestana-oculta.test.tsx` (12, con el Resumen y `AdminLayout` reales, solos y juntos, y con la revisora clínica) y la ayuda `src/test/pestana-visible.ts`. Antes del arreglo caían 7 de los 12 (los de pestaña oculta, la vuelta y la pantalla abierta oculta); los otros 5 son los controles de «como hoy» y de PER3-03.
- **Mutaciones.** M19 (el hilo sin la guarda: no detenerse al ocultar), M20 (no consultar al volver), M21 (`AdminLayout` vuelve a su `setInterval`) y M22 (el Resumen vuelve a su `setInterval`) caen. Propias: M19b (arrancar sin mirar la visibilidad), M20b (no reanudar), M20c (consultar ante un aviso repetido), M21b (el menú sin carga inicial), M21c (el menú cada 30 s), M22b (el sondeo pregunta por el modelo), M22c (el Resumen sin carga inicial) y las del gancho (no limpiar al desmontar, no quitar el oyente, no actualizar la última consulta). Todas caen.
- **`admin-ui` no se toca**, como decía D11: «Auto-refresh cada 30 s» sigue siendo cierto con la pestaña visible.

### Mediciones del 2026-11-02 (E-5 y PER2-05)

Con Vitest y jsdom, contando (no el tiempo). Un hilo de 20 mensajes de Mabel y 20 de la persona, y una respuesta de 50 tokens, cada uno su propio commit; para la barra, 300 tokens.

| | Antes | Después |
|---|---|---|
| Repintados de la barra lateral por 300 tokens | 302 (300 de los tokens y 2 del principio y el fin de la respuesta) | 0 |
| Análisis de `Markdown` de los mensajes terminados, en 51 commits | 1 020 (20 por commit) | 0 |
| Análisis de `Markdown` de la burbuja en curso | 50 (uno por token) | 50 (uno por token) |
| Análisis por token (20 mensajes terminados + la burbuja) | 21 | 1 |

**PER2-05.** Llamadas a `/admin/dashboard` en cinco minutos, con temporizadores falsos, contando también la de entrada:

| | Antes | Después |
|---|---|---|
| Resumen, pestaña visible | 11 | 11 |
| Menú, pestaña visible | 6 | 6 |
| Resumen y menú juntos, visible | 17 | 17 |
| Resumen, pestaña oculta tras la carga | 10 más | 0 más |
| Menú, pestaña oculta tras la carga | 5 más | 0 más |
| Resumen y menú juntos, oculta | 15 más | 0 más |
| Al volver a la pestaña | nada hasta el siguiente tic | 2 en el acto (una del Resumen y una del menú) |

**No medido: el tiempo de commit de `Chat` por token con la CPU ×4.** Pide Chromium y no se montó nada para eso (un `Profiler` en jsdom no se parece al navegador de un teléfono). Queda para quien lo haga con Playwright; si sale alto, el siguiente paso sigue siendo el de D6: memoizar cada burbuja y compartir un `Intl.DateTimeFormat`, con la guarda de `fechaDelEstudiante`.

## Risks / Trade-offs

- **[Revisión de código del 2026-11-02, E-5 y PER2-05]** Cuatro arreglos: el menú deja de dar por buena una medida tras más de un intervalo oculta (`alVolverTarde`, para que la cola no diga «Nada sin revisar» con una cifra de hace horas); solo la última medida escribe, en el almacén y en el Resumen; una vuelta a la pestaña antes de medio intervalo no consulta; y una consulta que falla no detiene el sondeo. El seguimiento en frío del Resumen ya no pregunta con la pestaña oculta ni gasta sus intentos. Quedan a sabiendas:
  - **El menú sigue pidiendo `/admin/dashboard` entero para leer dos cifras**, y con el Resumen abierto se suman las dos llamadas. Una ruta ligera de contadores, como la que ya tiene el revisor, es un cambio aparte; la pestaña oculta era lo que este cambio prometía.
  - **La barra lateral no se entera del cambio de día durante una conversación.** Antes el primer token del día nuevo la repintaba de paso, y ahora sigue diciendo «Hoy» hasta que cambie la lista. Es solo visual, y no justifica un temporizador hasta medianoche.
- **[El dibujo cambia con la optimización]** → Lo mitigan cuatro cosas:
  - la precisión elegida por medición (D2);
  - una prueba del lienzo de cada capa;
  - la comparación por píxeles de los ocho estados, con un umbral del 0,01 %;
  - la aprobación a ojo del PO con capturas de antes y después.

  La comparación automática es en Chromium. En Safari la hace el PO en su teléfono tras el despliegue.
- **[Una capa nueva llega en crudo]** → Las pruebas de precisión y de peso fallan en el CI, y el script `optimizar-avatar` la arregla.
- **[Un estudiante ya tiene en caché las capas viejas]** → `mabel-static-images` las sirve hasta 30 días. Se ven igual que las nuevas, así que no hace falta invalidar nada.
- **[La boca de escuchar tarda en Home]** → Son 7,5 KiB. Mientras llega se ve la boca anterior, sin hueco.
- **[Con `useShallow` o `memo`, algo deja de actualizarse]** → Tres protecciones:
  - TypeScript rechaza desestructurar un campo que el selector no toma;
  - dos controles positivos: el título nuevo llega a la barra lateral y la burbuja en curso muestra cada token;
  - las e2e del chat, el renombrado y la voz.
- **[El estado de consentimiento del listado cambia al pedirlo por lotes]** → Una sola regla, en Python. Una prueba contra PostgreSQL recorre los cuatro estados, un usuario con dos consentimientos, usuarios sin conversaciones y personal, con y sin filtro y en varias páginas. La ficha no cambia.
- **[Una exportación cambia su orden o su contenido]** → Pruebas byte a byte contra PostgreSQL, con empates de fecha y de claves de triaje. Además, la fila `export_data` sigue registrando las mismas filas.
- **[Una guarda de privacidad deja de estar vigilada al cambiar el método]** → Los dobles se adaptan antes del arreglo y se repiten las mutaciones de R-1 (M18). `exigir_clave()` sigue antes del flujo, y `test_exportaciones_sin_clave.py` sigue en verde.
- **[Las pruebas contra PostgreSQL no corren en el CI]** → Hasta ⑫ (Q-3) se saltan allí. Cada grupo y el cierre las ejecutan a mano con `PRUEBAS_POSTGRES_URL`, y el orden recomendado pone E-4 después de ⑫.
- **[El sondeo se queda viejo al volver a la pestaña]** → El hook consulta en el acto al volver. Si una pestaña se abre ya oculta, la carga inicial se hace igual.
- **[Conflictos con los cambios que tocan los mismos archivos]** → El orden de la propuesta es este: ⑧ grupo 7 antes de la tanda de frontend; ⑩ y ⑫ antes de la de backend; y ⑪ después de ella. La tarea 1.1 relee lo que hayan dejado antes de tocar nada.

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite afectada completa: `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest` (con `PRUEBAS_POSTGRES_URL` en las marcadas `postgres`) o `npx vitest run`. Después se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original (las capas SVG, con `git diff --quiet`).

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Devolver `pelo.svg` a su exportación original | `peso-del-avatar.test.tsx`: «lo que pide Home pesa como mucho 250 KiB con gzip» y «ninguna capa lleva coordenadas con más de dos decimales» |
| M2 | Precargar sin condición, como hoy | «en Home el avatar pide solo las capas que pinta» |
| M3 | No precargar nunca | «donde Mabel habla precarga las diez bocas» |
| M4 | Optimizar una capa con `removeViewBox`, o cambiarle el `viewBox` | «cada capa conserva su lienzo» |
| M5 | Optimizar con 3 decimales | «ninguna capa lleva coordenadas con más de dos decimales» y la de peso (310,2 KiB) |
| M6 | `StudentSidebarV3` vuelve a `useChatStore()` | «300 tokens no repintan la barra lateral» y el trinquete, que nombra el archivo |
| M7 | `SessionDetail` o `SessionEnd` vuelven a `useChatStore()` (dos mutaciones) | el trinquete, que nombra el archivo |
| M8 | Quitar `memo` de `Markdown` | «los mensajes terminados no se vuelven a analizar mientras llega la respuesta» |
| M9 | `memo` con una comparación que ignora `text` | «la burbuja en curso muestra cada token» |
| M10 | Volver a pedir consentimiento y conversaciones por usuario dentro del bucle | `test_el_listado_hace_las_mismas_consultas_con_3_que_con_30[sin-filtro]` |
| M11 | Lo mismo en el camino con filtro de consentimiento | `test_el_listado_hace_las_mismas_consultas_con_3_que_con_30[con-filtro]` |
| M12 | Ordenar el `DISTINCT ON` por `accepted_at` ascendente (el consentimiento más antiguo) | `test_el_listado_da_los_mismos_estados_y_totales` (Postgres) |
| M13 | Reportes o cola vuelven a `list_with_filters` por páginas (dos mutaciones) | `test_reportes_y_cola_leen_en_una_sola_consulta[…]` |
| M14 | La bitácora vuelve a OFFSET | `test_la_bitacora_se_exporta_por_clave` |
| M15 | El cursor de la bitácora sin `id`, solo `created_at` | `test_la_bitacora_se_exporta_por_clave` y `test_la_bitacora_se_exporta_entera_con_marcas_iguales` (Postgres) |
| M16 | Quitar el `commit()` entre lotes | `test_la_bitacora_suelta_la_conexion_entre_lotes` |
| M17 | La cola se exporta en orden cronológico | `test_las_exportaciones_salen_identicas_byte_a_byte[cola-de-crisis]` (Postgres) |
| M18 | Con los dobles ya adaptados: la cola firma en el espacio de investigación; la bitácora deja de ocultar el destino | `test_espacios_de_seudonimos.py::TestLoQueSaleEnElCsv::test_la_cola_de_crisis_firma_en_eventos`; `test_bitacora_para_el_administrador.py::TestElCsv::test_la_ficha_que_abre_el_revisor_sale_oculta` |
| M19 | El hook sin la guarda de visibilidad | `sondeo-visible.test.tsx`: «con la pestaña oculta no consulta» |
| M20 | El hook no consulta al volver a la pestaña | «al volver refresca en el acto y reanuda» |
| M21 | `AdminLayout` vuelve al intervalo propio del almacén | `resumen-con-la-pestana-oculta.test.tsx`: «los contadores del menú no consultan con la pestaña oculta» |
| M22 | El Resumen vuelve a su `setInterval` | «el Resumen no consulta con la pestaña oculta» |

**Mediciones, antes y después:**
- **E-3b.**
  - Tamaños y comparación por píxeles de los ocho estados, con las cinco bocas de `speaking`, a 190 px ×2 y 327 px ×3, con `frontend/scripts/comparar-capas-del-avatar.mjs`.
  - La primera visita a `/home` con la caché vacía en Chromium (Playwright): peticiones, `transferSize` del avatar y total.
- **E-5.**
  - Repintados de la barra lateral por 300 tokens (se espera de 300 a 0).
  - Veces que se analiza el Markdown por token en un hilo con 20 mensajes de Mabel (de 21 a 1).
  - Para dejar constancia, sin umbral, el tiempo de commit de `Chat` por token con la CPU ×4 en Chromium.
- **E-4.** `backend/scripts/medir_exportaciones.py`, contra una base local desechable (con «prueba» en el nombre, como las de `tests/postgres/`), con 10 000, 50 000 y 100 000 filas: el tiempo y las consultas de cada exportación, y del listado de usuarios con páginas de 20 y de 100.
- **PER2-05.** Llamadas en cinco minutos con la pestaña oculta y con la visible, con temporizadores falsos.

**En producción**, tras cada merge que pida el PO:
- **Tanda de frontend.** El PO hace varias comprobaciones:
  - abre `/home` en incógnito: 11 peticiones del avatar y del orden de 233 KiB con gzip (o menos, si Cloudflare sirve brotli);
  - comprueba que el avatar se ve igual en Chrome y en el Safari de un teléfono;
  - mantiene una conversación completa;
  - deja el Resumen oculto dos minutos y comprueba que no hay peticiones a `/admin/dashboard` en la pestaña de red.
- **Tanda de backend.**
  - Antes del merge, el PO descarga la bitácora, los reportes y la cola de crisis con un «hasta» fijo en el pasado, para que las filas nuevas no entren. Tras el despliegue las repite con los mismos filtros, y deben ser idénticas (`cmp`).
  - Abre `/admin/users` con y sin filtro de consentimiento.
  - Si hace falta, el orquestador cuenta filas con el usuario de solo lectura.

## Migration Plan

- Sin migraciones de datos ni cambios de API. El índice de la bitácora solo entra si la tarea 1.2 lo pide. En ese caso va en una migración propia, reversible con `DROP INDEX`, y Railway la aplica al arrancar con `alembic upgrade head`.
- Dos tandas, con un commit por grupo. Cada tanda se despliega sola, cuando el PO pida su merge.
- Las capas se sustituyen en su sitio y con la misma ruta. No hay que invalidar cachés.
- **Marcha atrás.** Se revierte el commit del grupo afectado. Las capas originales vuelven desde git y los CSV vuelven al camino por páginas, que da los mismos bytes. Ningún dato queda escrito en otra forma.

## Open Questions

- **Ninguna bloquea el diseño.** La única puerta del PO es la aprobación a ojo del avatar optimizado antes del merge de la tanda de frontend (tarea 2.5). Recomendación: aprobar 2 decimales, con el 0,0027 % de píxeles distintos. Si el PO ve alguna diferencia, subir a 3 (0,0022 %, 77 KiB más en Home).
- No bloquea, y ya está decidido: la tanda de frontend podría adelantarse a la ventana A, pero el PO decidió el 2026-09-27 que ⑨ a ⑯ van después del estudio. No se adelanta salvo que lo pida.
