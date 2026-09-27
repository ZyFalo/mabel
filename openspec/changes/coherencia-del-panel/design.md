## Context

Verificado el 2026-09-27 sobre `eb92db2`, con React 19.2.4, TypeScript 5.9.3, Vite 7.3.1, Tailwind 4.2.1, vitest 3.2.7, Testing Library 16.3.3, Playwright 1.63.0 y axe-core 4.13.0. La tabla de hallazgos, con sus rutas y líneas, está en `proposal.md`. Aquí va lo que condiciona el diseño.

**La capa compartida y sus copias.**
- Las piezas comunes son `Chip`, `Severidad`, `PanelVacio`, `BannerDeError` y `RangoDeFechas`, en `components/admin/`, y `utils/formatoDeFechas.ts`. Nacieron el 2026-09-21, en las fases 1 y 3 de la reforma de la interfaz: `be02526` y `01d0707`.
- Cada cabecera declara qué copias siguen vivas, pero con líneas que ya no coinciden. La de `BannerDeError` cuenta además como copia el aviso de «Detección de riesgo apagada» (`Config.tsx:1167`), que no lo es.
- Medido hoy con `git grep`:
  - La severidad tiene 3 formas.
  - Las píldoras tienen 8 bases fuera de `Chip`. Criterio: un `<span>` redondeado con borde, fondo y color sacados de un mapa propio, sin contar los botones ni las fichas de palabras clave de Configuración, que son controles.
  - «Gráfica sin datos» tiene 4 formas.
  - El aviso de error tiene 5 copias o variantes.
  - Hay 6 copias de las funciones de fecha y 1 rango de fechas propio.
- `fechaCorta` sigue sin consumidores fuera de su prueba.

**Tres decisiones que las copias de hoy tomaron a propósito y deben sobrevivir a la unificación**, porque están escritas en el código y en `docs/FRONTEND_COMPONENTS.md`:
- **El 5 de Reportes va en rojo claro.** Esa severidad la elige el estudiante; no la calcula el detector.
- **El Resumen enseña la palabra junto al número**, «4 · Alta», porque no tiene la leyenda de la cola.
- **La píldora de estado de la línea de tiempo de la cola es más pequeña y cuadrada**: 10,5 px y radio 4.

**La severidad de un reporte es opcional.** La columna es anulable (`models/message_report.py:44`) y `ReportModal` solo la envía si el estudiante la eligió. `SeverityBadge` (`Reports.tsx:261`) no contempla el nulo: pinta un cuadro gris vacío con el nombre «Severidad null» (⑬-N1).

**axe-core 4.13 y los nombres prohibidos.**
- Un `aria-label` sobre un elemento sin rol, como un `<span>`, lo evalúa `aria-prohibited-attr`.
- Si el elemento **no** tiene texto, es una violación. Si **tiene** texto visible, la evaluación devuelve `undefined` y el resultado va a `incomplete` con «not well supported». Leído en `ariaProhibitedAttrEvaluate`, dentro de `axe.js`.
- Con `resultTypes: ['violations']` el resultado `incomplete` sigue existiendo, pero se recorta a un nodo, y el arnés (`e2e/apoyo-panel.ts:117`) no lo mira. Por eso la copia de Reportes, la del Resumen y el contador de la barra lateral pasan la red.

**Contrastes**, calculados con la fórmula de WCAG sobre los valores de `index.css`:
- Fichas de un solo día: P50 `#059669` sobre blanco da 3,77:1, P95 `#d97706` 3,19:1 y P99 `#dc2626` 4,83:1. Con los tonos 700 darían 5,48, 5,02 y 6,47.
- Contador de reportes: blanco sobre `--warn-600` da 3,19:1 (⑬-N3); sobre `--warn-700`, 5,02.
- La paleta de píldoras que se unifica queda por encima de 4,5:1 en todos los pares:
  - texto 700 sobre fondo 50: rojo 5,91, ámbar 4,84, verde 5,21 y marca 8,87;
  - `--info-600` sobre `--info-50`: 4,75;
  - `--ink-600` sobre `--ink-100`: 7,08;
  - `--ink-50` sobre `--danger-600`, la píldora rellena de `view_student_identity`: 4,56.

**Fechas.** Las seis copias usan las mismas opciones que `fechaYHora`, `soloFecha` y `fechaCorta`. Dos de ellas llaman a `toLocaleDateString` en vez de `toLocaleString`, pero con las mismas opciones de solo fecha. Comprobado en Node 24 (ICU 77.1), en `America/Bogota` y en UTC, con seis entradas, una fecha inválida incluida: salida idéntica carácter a carácter.

**Tamaños.**
- Hay 188 fraccionarios: 183 en estilos en línea y 5 en clases de Tailwind. 108 son del panel y 80 del resto.
- En el CSS construido, Tailwind declara sus `--text-*` dentro de `@layer theme`. `index.css` declara los del proyecto en un `:root` sin capa, que gana. Así, `text-xs` pinta 11 px y `text-sm` 13 px: los tokens del proyecto, no los de Tailwind.
- Esas utilidades fijan además `line-height: var(--tw-leading, var(--text-xs--line-height))`. Las clases arbitrarias de hoy (`text-[11.5px]`) solo fijan el tamaño.

**C-4.**
- `OverrideConfirmModal` y `DisableGuardrailsModal` viven dentro de `Config.tsx`: no se pueden importar ni meter en la prueba de contrato de los diálogos (`components/__pruebas__/modales-son-dialogos.test.tsx`).
- El diálogo de apagar la detección se abre desde «Aplicar» (`Config.tsx:1373`). Al cancelar, el interruptor vuelve a encendido y «Aplicar» se deshabilita (`:1142-1147`). Al confirmar pasa lo mismo cuando la configuración se recarga. En los dos casos, devolver el foco a quien abrió el diálogo lo deja en un botón deshabilitado: el foco cae al documento.

**C-1.** La ronda 1 rebajó C-1 de fuga a inconsistencia (`AUDITORIA_CODIGO_2026-09-20.md` §11): la barra lateral enmascara el correo del propio personal conectado. La regla del backend conserva las mayúsculas, oculta del todo una parte local de un carácter y devuelve `***@***` sin arroba. Tiene su batería en `backend/tests/test_email_masking.py`.

**Red de hoy**, según `CLAUDE.md` del 2026-09-26: 538 vitest y 138 e2e, 52 de ellas del panel. Las e2e solo corren en local (Q-4) y usan la base local. Varias ya simulan datos con `page.route`, como Métricas → Estudio con resultados. Configuración se monta en vitest con el API simulado (`editor-de-lineas-sos.test.tsx`), y Métricas también (`metricas-seguridad-sin-grupo.test.tsx`).

## Goals / Non-Goals

**Goals:**
- Que el panel pinte la severidad, las píldoras, el rol, el hueco sin datos, el aviso de error, las fechas y el rango de fechas de una sola forma, y que una prueba falle si vuelve una copia.
- Que un lector de pantalla oiga el nivel, con su palabra, en la cola, en Reportes y en el Resumen, y que la red de axe vea un nombre accesible prohibido aunque axe lo clasifique como incompleto.
- Cerrar las tres violaciones WCAG 2.2 AA conocidas: las dos de CAL2-03 y el contador de reportes. Que los dos diálogos de la detección de riesgo cumplan el contrato de diálogo.
- Una sola regla de enmascarado de correo, comprobada con la misma tabla en el frontend y en el backend.
- Ningún tamaño de letra fraccionario en el frontend, con una prueba que lo mantenga.
- Que `admin-ui` deje de describir una página retirada y unas píldoras que ya no existen.

**Non-Goals:**
- Cambiar qué dice cada estado, qué ve cada rol o qué se revela (D-29). El vocabulario de eventos es de ②.
- Convertir los tamaños enteros fuera de la escala, partir `Config.tsx`, compartir `ActionsForm`, tocar `DataTable` o `useListadoAdmin`, o generar tipos desde OpenAPI.
- Reescribir los requisitos de `admin-ui` que el cambio no altera.
- Tocar el backend fuera de dos pruebas.

## Decisions

1. **El arnés de axe falla con una lista cerrada de resultados incompletos, empezando por `aria-prohibited-attr`.** `violacionesAxe` pasa a pedir `resultTypes: ['violations', 'incomplete']` y devuelve las violaciones más los incompletos cuyo `id` esté en `INCOMPLETOS_QUE_FALLAN`. La lista vive dentro de la función que se evalúa en el navegador. Una metaprueba inyecta un `<span aria-label="4 — Alta">4</span>` en una pantalla del panel y exige que el arnés lo nombre. Otra inyecta un texto sobre una imagen de fondo, que axe deja en `incomplete` por `color-contrast`, y exige que **no** lo cuente.
   - *Descartado*: fallar con cualquier incompleto. `color-contrast` queda incompleto con fondos de imagen, degradados, pseudoelementos o elementos superpuestos, que son los casos en que axe no puede decidir. Llenaría la red de falsos fallos y enseñaría a ignorarla.
   - *Descartado*: convertir la regla en violación desde la configuración de axe. axe no lo permite.
   - *Descartado*: tocar el ayudante de jsdom (`src/test/render.tsx`), que usa el lado del estudiante; eso cambiaría su red sin haberla medido.

2. **Una sola severidad, `DistintivoDeSeveridad`, con dos variantes que conservan las decisiones de hoy.**
   - `origen: 'detector' | 'reporte'`, con `detector` por defecto. Con `reporte`, el 5 va en rojo claro y sin «⚠».
   - `conEtiqueta`: el texto visible es «4 · Alta», como en el Resumen.
   - Siempre `role="img"` y el nombre de `severityLong()`, que incluye lo que se ve.
   - Sin nivel, pinta «—» con `role="img"` y una explicación que depende del origen: «Sin nivel: este evento no analiza el contenido» o «Sin severidad: el estudiante no la indicó». Eso arregla ⑬-N1.
   - Reportes y el Resumen retiran `SeverityBadge`, `SEVERITY_BADGE_STYLES`, `SEVERITY_CHIP` y el `Chip` local.
   - *Descartado*: el mismo aspecto en las tres pantallas. Perdería dos decisiones documentadas.
   - *Descartado*: poner `role="img"` solo a las dos copias. Seguirían siendo tres formas, el próximo arreglo tampoco se propagaría, y el cuadro vacío de Reportes seguiría ahí.

3. **Una sola base de píldora: `Chip`, con `tono` para los estados y `color` para las categorías.**
   - Se conservan los tonos de hoy (`pendiente`, `enCurso`, `resuelto` y `neutro`), que dicen qué reclama un estado.
   - `color: ColorDeChip` (`rojo`, `ambar`, `verde`, `gris`, `azul`, `marca` y `alerta`) distingue categorías que no son estados: motivos de reporte, acciones de la bitácora, roles y tamaño del efecto.
   - Cada tono es un alias de un color: `pendiente` → `rojo`, `enCurso` → `ambar`, `resuelto` → `verde` y `neutro` → `gris`.
   - Texto 700 sobre fondo 50 y borde 200. El azul y el gris usan texto 600, y `alerta` es rellena: `--ink-50` sobre `--danger-600`.
   - `tamano: 'normal' | 'compacto'`: `compacto` es la píldora pequeña y cuadrada de la línea de tiempo de la cola, a `var(--text-xs)` y radio `--r-xs`.
   - `ChipDeRol` (componente nuevo) fija un solo mapa rol → color y lo usan Usuarios y la Bitácora: `admin` → `marca`, `student` → `azul`, `clinical_reviewer` → `ambar` y `system` → `gris`. Es la paleta que documenta `ADMIN_PANEL.md` §10.4, más el ámbar que la Bitácora ya da al revisor.
   - El tono de cada estado de un evento pasa a `constants/estadosDeEventos.ts` (`TONO_DEL_ESTADO`), junto a su nombre, y lo usan la cola y el Resumen.
   - Absorbe las ocho bases: `chipBaseStyle` de Reportes, `RoleChip` y `ConsentChip` de Usuarios, `chipStyle` de la Bitácora, el `Chip` local del Resumen, `ESTILO_DE_ESTADO` de la cola, la píldora del tamaño del efecto de Métricas y el distintivo de `MetricCard`.
   - *Descartado*: meter las categorías en los cuatro tonos. Los motivos usan cinco colores, incluidos el azul y el rojo de marca, y llamar «pendiente» a una acción destructiva confunde.
   - *Descartado*: un segundo componente para categorías. Serían otra vez dos bases.
   - *Descartado*: el gris de Usuarios para `admin`. Es la variante sin documentar, y cambiaría la Bitácora, que es donde el rol sirve para rendir cuentas.
   - *Descartado*: renombrar los tonos a colores. Es innecesario y rompería a sus consumidores.

4. **Cuando dos variantes difieren, gana la que usan más pantallas, salvo que la otra arregle un defecto.** La regla da un criterio que se puede comprobar y minimiza lo que cambia a la vista. De ella salen:
   - la base de `Chip`, usada en Reportes y en la cola, idéntica a la de `ConsentChip` y `chipBaseStyle`;
   - el aspecto de `PanelVacio`: 12 usos en Métricas frente a 5 de `EmptyChart`;
   - `BannerDeError`, en los cuatro listados;
   - la paleta de roles de la Bitácora, la documentada.

   Lo que cambia a la vista son ajustes pequeños, como 10,5 → 11 px, un punto de relleno o el `letter-spacing`. Se ve en las capturas.

5. **`PanelVacio` gana un `titulo` opcional y absorbe las otras tres formas.**
   - Con título, pinta el título (`var(--text-sm)`, 600, `--ink-600`) sobre la explicación, con la misma altura que la gráfica.
   - El Resumen pasa sus cinco `EmptyChart` con su título y su texto de hoy.
   - `Metrics.tsx:871` pasa a `PanelVacio`.
   - Los tres envoltorios de gráficas cambian su «Sin datos suficientes» por `PanelVacio` con un texto neutro, «No hay datos que dibujar en estas fechas.». Son una red de seguridad: quien los llama ya comprueba si hay datos.
   - *Descartado*: el marco discontinuo de `EmptyChart` para todos. Cambiaría 12 huecos de Métricas por 5 del Resumen.

6. **`BannerDeError` gana un `titulo` opcional y llega al Resumen, a Configuración, a Métricas y a las dos fichas laterales.**
   - El Resumen y Configuración ofrecen reintentar, como hoy, pero con el nombre de lo que reintentan: «el resumen» y «la configuración».
   - `TabState` de Métricas no ofrece reintentar, como hoy: la barra de la página ya tiene «Actualizar», y pasar la función a las cinco pestañas sería otro cambio.
   - Las fichas no reintentan: se cierran y se vuelven a abrir. `StudentFilePanel` conserva su título, «No se pudo abrir la ficha».
   - *Descartado*: sustituir también el aviso de «Detección de riesgo apagada». No es un error de carga: es un estado que dura, con su propia acción de reactivar.

7. **Métricas usa `RangoDeFechas` ligado a su borrador**, y «Aplicar» sigue aplicando. Gana los ids generados, `min` y `max`, y el aviso de rango invertido. Hoy un rango invertido acaba en un 422 que se lee como error de carga.
   - *Descartado*: dejarlo, como decía la cabecera de `RangoDeFechas`. El motivo que daba, que es un borrador que se aplica con un botón, no impide usar el componente controlado.

8. **Las seis copias de fechas pasan a ser alias.** Por ejemplo, `const formatDateTime = fechaYHora`, como ya hacen Reportes, Usuarios y la Bitácora: las llamadas no cambian y no se renombra nada por idioma.
   - El Resumen usa `fechaCorta`, que era su copia exacta.
   - Una prueba conserva las opciones de las copias retiradas y comprueba que la función compartida da lo mismo.
   - La guarda permanente es un escaneo del código del panel: ninguna llamada `toLocaleString('es-CO', {` ni `toLocaleDateString('es-CO', {` fuera de `utils/formatoDeFechas.ts`. La única excepción es `charts/chartTheme.ts`, cuyo `formatDateTick` formatea el eje de las gráficas y lee `YYYY-MM-DD` como fecha local; no es una copia.
   - *Descartado*: cambiar las llamadas a los nombres en español. Es renombrar solo por idioma.
   - *Descartado*: mover `formatDateTick` a `formatoDeFechas.ts`. Obligaría a renombrarlo o a mezclar idiomas en el módulo.

9. **CAL2-03.**
   - Las tres fichas pasan a `var(--success-700)`, `var(--warn-700)` y `var(--danger-700)`. P99 ya pasaba, pero se lleva al mismo nivel que los otros dos. Las líneas de la gráfica conservan `CHART_COLORS`.
   - El visor recibe `keyboardScrollable` y `ariaLabel={`Texto completo del consentimiento, versión ${version.version}`}`, el mismo arreglo que tuvo el consentimiento del estudiante el 2026-09-15.
   - Las dos e2e simulan los datos con `page.route`: un solo día de latencias, y un consentimiento más largo que la caja de 280 px. Así no dependen de la base local. Hoy la e2e «Configuración · el texto completo desplegado» pasa porque el consentimiento local cabe entero.
   - *Descartado*: oscurecer `CHART_COLORS`. Cambiaría todas las gráficas.
   - *Descartado*: agrandar el valor hasta «texto grande» (24 px o 18,66 px en negrita). Sería un truco que deja el color mal.

10. **C-4: los dos diálogos salen a `components/admin/` con su nombre y usan `useDialogoModal`.**
    - Salen a `OverrideConfirmModal.tsx` y `DisableGuardrailsModal.tsx`, con `export default function` como el resto de componentes.
    - `alCerrar` no hace nada mientras `pending`, así que la trampa sigue activa mientras se aplica el cambio.
    - El efecto que pone el foco en «Mantener la detección activa» se declara después del hook y gana: la opción segura sigue siendo la de partida.
    - El Escape propio sobre `window` se retira, porque el hook ya lo consume.
    - Al cerrarse el de apagar la detección, `Config.tsx` lleva el foco al interruptor «Detección de riesgo y filtro de respuestas»: «Aplicar» queda deshabilitado en los dos desenlaces.
    - Con el override, el foco vuelve a quien lo abrió si se cancela. Si se confirma, ese botón queda deshabilitado; se declara como hueco conocido en `ADMIN_PANEL.md` §13.5, igual que el de la acción masiva.
    - *Descartado*: dejarlos dentro de `Config.tsx` y probarlos montando la página. Cada caso del contrato exigiría simular más de treinta rutas.
    - *Descartado*: usar `ui/ConfirmModal`. Tiene otra semántica, es del lado del estudiante y ⑧ lo está recortando.

11. **C-1: `utils/enmascaradoDeCorreo.ts` (`enmascararCorreo`) con la regla exacta del backend**, incluidas las mayúsculas y los dos centinelas.
    - La tabla de casos es un JSON, `utils/__pruebas__/enmascarado-de-correo.casos.json`, que recorren vitest y una clase nueva de `backend/tests/test_email_masking.py`. Es el patrón de `lineas-marcables.casos.json`.
    - *Descartado*: una prueba solo del frontend. Los dos lados podrían volver a separarse en silencio, que es lo que registró C-1.
    - *Descartado*: dejar de enmascarar el correo propio. El requisito vigente de `admin-ui` exige la píldora enmascarada, y el panel se enseña en presentaciones.
    - *Descartado*: que `/users/me` envíe el correo enmascarado. Cambiaría un contrato de API por una píldora; es de ⑨.

12. **CON2-04: cada tamaño fraccionario pasa al token más cercano y, en empate, al mayor.** 10,5 y 11,5 → `--text-xs` (11 px), 12,5 → `--text-sm` (13), 13,5 → `--text-base` (14) y 14,5 → `--text-md` (15).
    - En línea se escribe `fontSize: 'var(--text-sm)'`, como ya hace el lado del estudiante (`SessionDetail.tsx`, por ejemplo). En el panel no hay hoy ningún uso de `var(--text-*)`.
    - En Tailwind, la utilidad con nombre (`text-xs`, `text-sm`), que aquí resuelve al token. Donde no hay `leading-*` se añade `leading-normal`, para no cambiar la altura de línea heredada: afecta a dos de las cinco clases.
    - Se hace en dos pasadas: el panel (108) y después el resto (80), cada una con capturas antes y después.
    - La guarda es `src/test/escala-tipografica.test.ts`, que recorre el código con `import.meta.glob` y `?raw`, como `tokens-de-color.test.ts`. Falla con cualquier tamaño fraccionario en línea, en una clase o en un `.css`, y su mensaje propone el token según la regla. Una función de la propia prueba calcula esa propuesta, con su caso.
    - *Descartado*: redondear siempre hacia arriba. Subiría 1,5 px a 43 etiquetas de 11,5 y rompería filas compactas.
    - *Descartado*: redondear siempre hacia abajo. Encogería 62 textos de cuerpo, de 13,5 y 14,5 px, en diálogos del estudiante.
    - *Descartado*: decidirlo contexto por contexto. No se puede reproducir ni revisar.
    - *Descartado*: escribir el valor numérico del token. El token dejaría de ser la fuente.
    - *Descartado*: la sintaxis `text-(length:--text-xs)`. El proyecto abandonó esa forma para los colores el 2026-09-22, en 96 usos.
    - *Descartado*: una regla de ESLint propia. Es más código para lo mismo.

13. **Las guardas de «una sola forma» combinan pruebas de comportamiento con un escaneo del código.**
    - Comportamiento, donde se puede observar: el nombre accesible de la severidad en las tres pantallas, el mismo color del rol en dos pantallas, el aviso común con su «Reintentar cargar…» y el rango invertido marcado.
    - `src/test/capa-compartida-del-panel.test.ts` enumera las marcas de las copias retiradas, como `EmptyChart`, «Sin datos suficientes», `chipStyle`, `chipBaseStyle`, `SeverityBadge` o `toLocaleString('es-CO', {`, y exige cero. También exige que las páginas tabulares importen las piezas comunes. Es el precedente de `test_admin_no_message_content.py::TestElCodigoNoTocaLaColumna` y de `test_espacios_de_seudonimos.py`.
    - *Descartado*: solo el escaneo. Un nombre nuevo lo esquivaría.
    - *Descartado*: solo comportamiento. No ve una píldora copiada que por casualidad pinte igual.

14. **`admin-ui`: se modifica solo «Tablas operativas (patrón canónico SafetyEvents)».** Es el único requisito vigente que describe algo que este cambio altera, las píldoras y la severidad de las tablas, y además nombra la página de empatía retirada.
    - Se reescribe con lo que hay hoy: las cuatro páginas y sus piezas comunes, `Chip` y `DistintivoDeSeveridad`, los seudónimos HMAC por espacio (T-4, R-1) y la bitácora de toda mutación de fila, como decía el requisito original.
    - Tres de esas filas de bitácora (`review_report`, `review_safety_event` y `enable_user`) no tenían ninguna prueba; las de deshabilitar, eliminar, grupo y rol sí, en `test_staff_account_protection.py`. Se escribe `backend/tests/test_mutaciones_del_panel_dejan_rastro.py`, con los dobles de `support.py`, para las tres que faltaban.
    - *Descartado*: reescribir también el layout, el Resumen, Métricas, Configuración, la Bitácora y `DisableUserModal`. Este cambio no altera lo que describen, y rehacerlos sería reconstruir un spec viejo. ⑮ cambiará el refresco del Resumen y debe ser quien toque ese requisito.

15. **Dos correcciones de paso, en los mismos archivos**:
    - ⑬-N4: `text-warning-700` → `text-warn-700`.
    - ⑬-N5: «Métricas → Técnicas» → «Métricas → Rendimiento».

    Se retiran también el comentario huérfano de `Metrics.tsx:89-93` y las líneas desfasadas de las cabeceras de `BannerDeError`, `RangoDeFechas` y `formatoDeFechas`, que pasan a decir que la adopción está completa.

## Risks / Trade-offs

- **[Cambios visuales no buscados: saltos de línea, recortes o filas más altas al pasar a tokens y a `Chip`]** → Capturas antes y después de las nueve pantallas del panel a 1440 y 768 px, y de las pantallas del estudiante con tamaños fraccionarios a 390 y 1440 px. Las toma un guion de Playwright de un solo uso, fuera del repositorio, y el PO las revisa. Con Tailwind, `leading-normal` donde faltaba. Además corren las e2e de maquetación del estudiante: `objetivos-tactiles`, `responsive` y `cabecera-comun`.
- **[El arnés endurecido descubre más incompletos de los conocidos]** → Se mide primero (tarea 1.4). Con el arnés nuevo sobre las 22 pantallas y los 20 estados, y datos simulados que pinten los contadores y la severidad, se listan todos los nodos. Cada uno se arregla en este cambio o se justifica antes de endurecer la red.
- **[Una prueba existente depende de lo que cambia]** → Buscado: ninguna e2e compara «Reintentar», «Sin datos suficientes», las severidades ni los roles por nombre. `banner-de-error.test.tsx` fija el nombre «Reintentar cargar…», que se conserva. La M9 de ② («En revisión» en el Resumen) debe seguir cayendo después de mover el Resumen a `Chip`; se repite en la tarea 5.4.
- **[D-29: tocar la ficha del revisor]** → `StudentFilePanel` solo cambia sus fechas (alias con salida idéntica) y su aviso de error. Qué se revela lo decide el backend y no se toca. Las pruebas de `privacidad-d29` siguen en la suite completa.
- **[El foco se pierde al cerrar un diálogo cuyo botón queda deshabilitado]** → Resuelto para apagar la detección, llevando el foco al interruptor, y probado. Para el override confirmado queda declarado como hueco conocido (decisión 10).
- **[Cambios en paralelo sobre los mismos archivos: ⑧ grupo 7, ⑪, ⑮ y ⑯]** → Orden fijado en la propuesta. La tarea 1.1 compara las líneas con las de este diseño y vuelve a medir los recuentos antes de empezar.
- **[Los e2e solo corren en local (Q-4)]** → Cada arreglo tiene también una prueba de vitest, que sí corre en el CI.
- **[CON2-04 cambia la interfaz del estudiante]** → Solo en la ventana C. Hecho durante la recogida, cambiaría a mitad del estudio la presentación del check-in y del consentimiento, que son instrumentos.

## Plan de validación

Cada mutación se aplica sobre el código y se corre la suite que la cubre: vitest, `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, o la e2e nombrada contra el backend local. Se comprueba que cae la prueba nombrada con el mensaje esperado, se restaura el archivo y se comprueba con `cmp` que es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Las fichas P50/P95 vuelven a `CHART_COLORS.success`/`.warning` | `metricas-rendimiento-un-dia.test.tsx`, y la e2e «Métricas · Rendimiento con un solo día» (`color-contrast`) |
| M2 | Quitar `keyboardScrollable` del visor del consentimiento, o su `ariaLabel` (M2b) | `consentimiento-en-configuracion.test.tsx`, y la e2e «Configuración · el texto completo desplegado» (`scrollable-region-focusable`) |
| M3 | Quitar `useDialogoModal` de `DisableGuardrailsModal` | sus casos en `modales-son-dialogos.test.tsx` (tabulador y Escape), y la e2e «Configuración · apagar la detección de riesgo, con el teclado» |
| M4 | Quitar `useDialogoModal` de `OverrideConfirmModal` | su caso en `modales-son-dialogos.test.tsx` |
| M5 | Quitar el foco inicial en «Mantener la detección activa» | `dialogos-de-configuracion.test.tsx`, caso del foco inicial |
| M6 | Dejar que Escape cierre mientras `pending` | `dialogos-de-configuracion.test.tsx`, «mientras se aplica, Escape no cierra» |
| M6b | Quitar el foco al interruptor al cerrar | `dialogos-de-configuracion.test.tsx`, caso de la devolución del foco |
| M7 | Quitar la guarda de una letra en `enmascaradoDeCorreo.ts`; M7b, la misma en `core/enmascarado.py` | el caso `a@…` de `enmascarado-de-correo.test.ts`; M7b, `TestLaMismaTablaQueElPanel` |
| M8 | La barra lateral vuelve a su `maskEmail` | `barra-lateral.test.tsx`, «el pie enmascara el correo con la regla común» |
| M9 | El arnés vuelve a `resultTypes: ['violations']` | la e2e «el arnés ve un aria-label que el lector no lee» |
| M10 | El arnés cuenta cualquier incompleto | la e2e «un contraste que axe no puede decidir no cuenta como fallo» |
| M11 | Quitar `role="img"` del contador de la barra lateral; M11b, su fondo vuelve a `--warn-600` | `barra-lateral.test.tsx`, y la e2e «Resumen · últimas conversaciones con eventos y contadores pendientes» (`aria-prohibited-attr`; M11b, `color-contrast`) |
| M12 | Reportes vuelve a su `SeverityBadge` | `severidad-en-el-panel.test.tsx` (los dos casos) y `capa-compartida-del-panel.test.ts` |
| M13 | El Resumen vuelve a su `Chip` local para la severidad | `severidad-en-el-panel.test.tsx` y `capa-compartida-del-panel.test.ts` |
| M14 | Quitar `role="img"` de `DistintivoDeSeveridad` | `panel-vacio-y-severidad.test.tsx`, «el número no es el único mensaje», y las e2e con severidad |
| M15 | Reintroducir una base de píldora propia, `chipStyle`, en la Bitácora | `capa-compartida-del-panel.test.ts`, «ninguna pantalla del panel conserva su propia píldora», con el archivo en el mensaje |
| M16 | Usuarios vuelve a su mapa de roles, con `admin` en gris | `rol-en-el-panel.test.tsx` |
| M17 | Un color de `Chip` con texto 600 sobre 50, por ejemplo el ámbar | `chip.test.tsx`, «cada color se lee sobre su fondo (≥ 4,5:1)» |
| M18 | Reintroducir `EmptyChart` en el Resumen; M18b, «Sin datos suficientes» en un envoltorio | `capa-compartida-del-panel.test.ts`, «ninguna pantalla del panel dibuja su propio hueco de gráfica» |
| M19 | El Resumen vuelve a su aviso en línea | `avisos-de-error-del-panel.test.tsx` |
| M20 | Métricas vuelve a sus dos `<input type="date">` | `rango-de-metricas.test.tsx` |
| M21 | Reintroducir en el Resumen un `formatDateTime` con `toLocaleString('es-CO', {`; M21b, cambiar las opciones de `fechaCorta` | `capa-compartida-del-panel.test.ts`, «las fechas del panel salen de un solo módulo»; M21b, `formato-de-fechas.test.ts`, «las copias retiradas decían lo mismo» |
| M22 | `fontSize: 12.5` en un archivo del panel; M22b, en uno del estudiante; M22c, `text-[11.5px]`; M22d, `font-size: 13.5px` en un `.css` | `escala-tipografica.test.ts`, con el archivo, la línea y el token propuesto en el mensaje |
| M23 | Quitar la fila de bitácora de la revisión de un reporte; M23b, de un evento | `test_revision_deja_rastro.py`, caso `[reporte]` o `[evento]` |
| M24 | La exportación de la cola escribe el `user_id` en claro | `test_espacios_de_seudonimos.py::TestLoQueSaleEnElCsv::test_la_cola_de_crisis_firma_en_eventos` |

**Mediciones:**
- **Antes de tocar nada** (tarea 1.4): los nodos que el arnés endurecido encuentra, con datos simulados, en las 22 pantallas y los 20 estados. Se espera `aria-prohibited-attr` en el contador de la barra lateral, en la severidad de Reportes y en la del Resumen, y `color-contrast` en el contador de reportes. Lo que salga de más se añade o se justifica.
- **Antes y después**: las capturas de la sección de riesgos; los recuentos de copias (severidad 3 → 1, bases de píldora 8 → 0, huecos 4 → 1, avisos 5 → 0, fechas 6 → 0, rangos 1 → 0); y los tamaños fraccionarios, 188 → 0.
- **Al cerrar**: las 22 pantallas y todos los estados sin ninguna violación ni ningún `aria-prohibited-attr` incompleto, que es lo que pasa a afirmar `ADMIN_PANEL.md` §13.

**En producción**, tras el despliegue que pida el PO, sin escribir nada:
- En Configuración, desplegar el texto completo del consentimiento vigente. Si no cabe en la caja, comprobar que el tabulador llega a ella y que las flechas la desplazan; la versión 3.0 tiene 7 075 caracteres, pero no he comprobado qué versión está publicada, porque no me conecto a la base de producción. Si cabe, esta comprobación no aplica y basta con la e2e.
- Abrir con el teclado el diálogo de apagar la detección **y cancelarlo**: el foco empieza en «Mantener la detección activa», el tabulador no sale y el foco vuelve al interruptor. Nunca confirmar.
- Recorrer el Resumen, Reportes y la cola: la severidad con su forma de siempre; los contadores de la barra lateral; el rol en Usuarios y en la Bitácora; el correo enmascarado del pie.

## Migration Plan

- Sin migraciones, cambios de API, variables de entorno ni escrituras en producción. Solo cambia el paquete del frontend y se suman dos pruebas del backend.
- Si el PO adelanta el bloque P2 (grupos 2 a 4), va en su propio commit y se despliega aparte, antes que el resto. El resto va en la ventana C, en uno o varios commits en `release/testing`, y llega a `master` cuando el PO pida el merge.
- **Marcha atrás**: revertir el commit del grupo afectado. Cada grupo es independiente salvo el 5, que endurece el arnés junto con los arreglos que lo dejan en verde: revertir solo los arreglos dejaría la red en rojo, así que se revierte el grupo entero. CON2-04 se revierte por pasadas: primero el panel, después el resto.

## Open Questions

- **¿Se adelantan CAL2-03, C-4 y C-1 a la ventana A (hasta el 2026-10-01) o a la B?** Recomendación: CAL2-03 y C-4 sí, si hay hueco. Son dos violaciones WCAG que el manual técnico declara como pendientes (`ADMIN_PANEL.md` §13.8), y un diálogo que ya casi cumple el contrato; no tocan la cola de crisis ni el lado del estudiante. C-1 puede esperar a la ventana C, porque no es una fuga. No bloquea el diseño: sin respuesta, todo va a la C.

Lo demás está decidido por reglas escritas en este diseño: la paleta de roles, la regla de los tamaños y la variante que gana cada unificación. El PO lo confirma al revisar las capturas (tareas marcadas **(PO)**), y un cambio suyo solo movería un valor de un mapa.
