## ADDED Requirements

### Requirement: La severidad se pinta de una sola forma en todo el panel
La cola de crisis, Reportes y el Resumen SHALL pintar la severidad con `DistintivoDeSeveridad`, y NO SHALL definir su propio distintivo. El distintivo SHALL llevar `role="img"` y un nombre accesible que dice el nivel con su palabra («4 — Alta. …»). SHALL conservar lo que cada pantalla decidió:
- en la cola, el número;
- en Reportes (`origen="reporte"`), el 5 en rojo claro y sin aviso, porque esa severidad la elige el estudiante;
- en el Resumen (`conEtiqueta`), el número con su palabra a la vista.

Sin nivel, SHALL pintar «—» con una explicación de por qué falta.

#### Scenario: El mismo nivel en las tres pantallas
- **GIVEN** un evento de severidad 4 en la cola, un reporte de severidad 4 y una conversación del Resumen cuya severidad máxima es 4
- **WHEN** se pintan las tres pantallas
- **THEN** en cada una hay un elemento con `role="img"` cuyo nombre empieza por «4 — Alta»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx`, caso «la cola, Reportes y el Resumen nombran el nivel con su palabra» (por crear)

#### Scenario: Cada pantalla conserva su forma
- **WHEN** se pinta un 5 con `origen="reporte"`, un 4 con `conEtiqueta` y un 5 del detector
- **THEN** el 5 del reporte va en rojo claro y sin «⚠», el 4 se lee «4 · Alta» y el 5 del detector sigue en rojo sólido
- **Verificado por**: `frontend/src/components/admin/__pruebas__/panel-vacio-y-severidad.test.tsx`, casos «el 5 de un reporte va en rojo claro y sin aviso» y «con etiqueta se lee "4 · Alta"» (por crear) y «el 5 va en rojo SÓLIDO, no en el rojo claro de los demás» (existente)

#### Scenario: Un reporte sin severidad
- **GIVEN** un reporte que el estudiante envió sin indicar la severidad
- **WHEN** se pinta en Reportes
- **THEN** se ve «—» y su nombre accesible es «Sin severidad: el estudiante no la indicó»; no un cuadro vacío ni «Severidad null»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx`, caso «un reporte sin severidad pinta un guion con su explicación» (por crear)

#### Scenario: Guarda invertida
- **WHEN** Reportes o el Resumen vuelven a su propio distintivo, o `DistintivoDeSeveridad` pierde `role="img"`
- **THEN** falla la prueba de la pantalla afectada y el escaneo de la capa compartida
- **Verificado por**: mutaciones M12, M13 y M14 del diseño

### Requirement: Las píldoras del panel tienen una sola base
Toda píldora del panel que nombra un estado, un motivo, una acción, un rol o un tamaño del efecto SHALL pintarse con `Chip`: con `tono` cuando es un estado (qué reclama de quien mira) y con `color` cuando es una categoría. Ninguna pantalla SHALL definir su propia base de píldora, y cada combinación de texto y fondo de `Chip` SHALL alcanzar 4,5:1.

El rol SHALL pintarse con `ChipDeRol`, del mismo color en todas las pantallas: `admin` en el rojo de marca, `student` en azul, `clinical_reviewer` en ámbar y `system` en gris.

#### Scenario: Ninguna base propia
- **WHEN** se recorre el código de `frontend/src/pages/admin/` y `frontend/src/components/admin/`
- **THEN** no queda ninguna base de píldora propia: ni `chipBaseStyle`, ni `chipStyle`, ni un `Chip` local, ni `ESTILO_DE_ESTADO`, ni los mapas de estilo de consentimiento, motivo, acción o rol
- **AND** Usuarios, Reportes, la cola, la Bitácora, el Resumen y Métricas importan `Chip` o `ChipDeRol`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «ninguna pantalla del panel conserva su propia píldora» (por crear)

#### Scenario: El rol se pinta igual en Usuarios y en la Bitácora
- **GIVEN** una cuenta `admin` en Usuarios y una fila de la Bitácora escrita por un `admin`
- **WHEN** se pintan las dos pantallas
- **THEN** las dos píldoras dicen «Administración», con el mismo color de texto, de fondo y de borde
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/rol-en-el-panel.test.tsx`, caso «Administración se pinta igual en Usuarios y en la Bitácora» (por crear)

#### Scenario: Cada color se lee
- **WHEN** se calcula el contraste de cada tono y de cada color de `Chip` sobre su fondo, con los valores de `frontend/src/index.css`
- **THEN** todos alcanzan 4,5:1
- **Verificado por**: `frontend/src/components/admin/__pruebas__/chip.test.tsx`, caso «cada color se lee sobre su fondo (≥ 4,5:1)» (por crear)

#### Scenario: Guarda invertida
- **WHEN** una pantalla vuelve a su propia base de píldora, Usuarios vuelve a pintar `admin` en gris, o un color de `Chip` baja de 4,5:1
- **THEN** falla la prueba del caso afectado; cuando es el escaneo, con el archivo en el mensaje
- **Verificado por**: mutaciones M15, M16 y M17 del diseño

### Requirement: Una gráfica sin datos deja un solo tipo de hueco
Cuando una gráfica del panel no tiene datos, el Resumen, Métricas y los envoltorios de `components/admin/charts/` SHALL pintar `PanelVacio`: con la altura exacta de la gráfica que sustituye y un texto que explica por qué está vacía, más un título cuando la pantalla lo necesita. Ninguna pantalla SHALL dibujar su propio hueco.

#### Scenario: Un solo hueco en todo el panel
- **WHEN** se recorre el código de `frontend/src/pages/admin/` y `frontend/src/components/admin/`
- **THEN** no queda ninguna de las marcas de los huecos retirados: ni `EmptyChart` ni «Sin datos suficientes»; y Métricas y el Resumen importan `PanelVacio`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «ninguna pantalla del panel dibuja su propio hueco de gráfica» (por crear)

#### Scenario: El hueco con título
- **WHEN** se pinta `PanelVacio` con `altura` 240, un título y una explicación
- **THEN** ocupa 240 px y se leen el título y, debajo, la explicación
- **Verificado por**: `frontend/src/components/admin/__pruebas__/panel-vacio-y-severidad.test.tsx`, caso «con título, explica qué falta y por qué» (por crear), y «ocupa exactamente la altura de la gráfica que sustituye» (existente)

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a su `EmptyChart`, o un envoltorio vuelve a «Sin datos suficientes»
- **THEN** falla el escaneo, nombrando el archivo
- **Verificado por**: mutaciones M18 y M18b del diseño

### Requirement: Un error de carga se avisa con un solo aviso
Cuando no se puede cargar el Resumen, Configuración, una pestaña de Métricas o una de las dos fichas laterales, el panel SHALL avisar con `BannerDeError`, con `role="alert"` y con título cuando lo necesita. Donde se ofrece reintentar, el nombre accesible del botón SHALL decir qué se reintenta.

El aviso de «Detección de riesgo apagada» de Configuración no es un error de carga y NO SHALL pasar a `BannerDeError`.

#### Scenario: El Resumen y Configuración, caídos
- **GIVEN** el servidor responde 500 al Resumen, o a Configuración
- **WHEN** se abre la página
- **THEN** hay un aviso con `role="alert"` y un botón cuyo nombre es «Reintentar cargar el resumen», o «Reintentar cargar la configuración»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/avisos-de-error-del-panel.test.tsx`, caso «el Resumen, Configuración y Métricas avisan con el aviso común» (por crear)

#### Scenario: Una ficha lateral que no abre
- **GIVEN** el servidor responde 500 a la ficha de una cuenta
- **WHEN** el administrador abre la ficha de usuario, o el revisor clínico la del estudiante
- **THEN** la ficha muestra el aviso común, sin botón de reintentar; la del revisor, con el título «No se pudo abrir la ficha»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/avisos-de-error-del-panel.test.tsx`, caso «las dos fichas laterales, también» (por crear)

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a su aviso en línea
- **THEN** falla la prueba del Resumen: su botón vuelve a llamarse solo «Reintentar»
- **Verificado por**: mutación M19 del diseño

### Requirement: Las fechas del panel salen de un solo módulo
Toda fecha que pinta el panel SHALL formatearse con `frontend/src/utils/formatoDeFechas.ts`, y ninguna pantalla SHALL tener su propia copia. La salida SHALL ser la misma que daban las copias retiradas:
- el Resumen, sin año (`fechaCorta`);
- Configuración, la ficha de usuario y la ficha del estudiante, con año y hora (`fechaYHora`) o solo el día (`soloFecha`).

El formateador del eje de las gráficas (`components/admin/charts/chartTheme.ts`) queda fuera: formatea otra cosa y lee `YYYY-MM-DD` como fecha local.

#### Scenario: Las mismas fechas que antes
- **GIVEN** las opciones de las seis copias retiradas, conservadas en la prueba
- **WHEN** se formatean las mismas fechas, una inválida incluida, con la copia y con la función compartida
- **THEN** las dos dan exactamente lo mismo
- **Verificado por**: `frontend/src/utils/__pruebas__/formato-de-fechas.test.ts`, caso «las copias retiradas decían lo mismo» (por crear)

#### Scenario: Ninguna copia
- **WHEN** se recorre el código del panel
- **THEN** no hay ninguna llamada `toLocaleString('es-CO', {` ni `toLocaleDateString('es-CO', {` fuera de `utils/formatoDeFechas.ts` y de `charts/chartTheme.ts`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «las fechas del panel salen de un solo módulo» (por crear)

#### Scenario: Guarda invertida
- **WHEN** una pantalla vuelve a escribir su `formatDateTime` con `toLocaleString`, o cambian las opciones de `fechaCorta`
- **THEN** falla el escaneo, o la prueba de las copias retiradas
- **Verificado por**: mutaciones M21 y M21b del diseño

### Requirement: Métricas elige sus fechas con el rango común
El rango de fechas de Métricas SHALL usar `RangoDeFechas`, ligado al borrador que aplica el botón «Aplicar». Así gana los identificadores generados, el `min` y el `max` entre los dos extremos y el aviso de rango invertido.

#### Scenario: Un rango invertido
- **WHEN** el administrador pone en Métricas un «Desde» posterior al «Hasta»
- **THEN** el campo queda marcado con `aria-invalid` y un aviso explica que el rango está invertido
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/rango-de-metricas.test.tsx`, caso «un rango invertido en Métricas se marca y se explica» (por crear)

#### Scenario: Guarda invertida
- **WHEN** Métricas vuelve a sus dos campos de fecha propios
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M20 del diseño
