# capa-compartida-del-panel Specification

## Purpose
TBD - created by archiving change repaso-del-panel. Update Purpose after archive.
## Requirements
### Requirement: Cada página del panel usa el contenedor y la cabecera comunes
Las siete páginas del panel SHALL pintarse dentro de `PaginaDelPanel` y empezar por `CabeceraDePagina`, con su antetítulo, su único `h1`, su descripción y sus acciones. Ninguna página SHALL declarar su propio ancho máximo, su propio margen centrado ni su propio `h1`. El contenedor SHALL medir como mucho 1440 px y quedar centrado en el área principal, y las acciones de la cabecera SHALL bajar de línea antes que solaparse con el título.

#### Scenario: El mismo sitio en todas las páginas
- **WHEN** se abren las siete páginas del panel a 1440 px
- **THEN** su `h1` empieza en la misma coordenada horizontal en todas
- **Verificado por**: `frontend/e2e/panel-responsive.spec.ts`, caso «los títulos caen en el mismo sitio en las siete páginas»

#### Scenario: Ninguna página con su propio contenedor
- **WHEN** se recorre el código de `frontend/src/pages/admin/`
- **THEN** ninguna página declara `maxWidth` con un margen `auto` ni pinta un `<h1>` fuera de `CabeceraDePagina`, y todas importan `PaginaDelPanel` y `CabeceraDePagina`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «las páginas usan el contenedor y la cabecera comunes»

#### Scenario: La cabecera
- **WHEN** se pinta `CabeceraDePagina` con antetítulo, título, descripción y una acción
- **THEN** hay un solo `h1` con el título, el antetítulo y la descripción como texto, y la acción dentro de la cabecera
- **Verificado por**: `frontend/src/components/admin/__pruebas__/pagina-del-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** una página vuelve a declarar su `maxWidth` centrado
- **THEN** falla el escaneo, con el archivo en el mensaje
- **Verificado por**: mutación D1P-M21 del diseño

### Requirement: La severidad se pinta de una sola forma en todo el panel
La cola de crisis, Reportes y el Resumen SHALL pintar la severidad con `DistintivoDeSeveridad`, y NO SHALL definir su propio distintivo. El distintivo SHALL llevar `role="img"` y un nombre accesible que dice el nivel con su palabra («4 — Alta. …»). SHALL conservar lo que cada pantalla decidió:
- en la cola, el número;
- en Reportes (`origen="reporte"`), el 5 en rojo claro y sin aviso, porque esa severidad la elige el estudiante;
- en el Resumen (`conEtiqueta`), el número con su palabra a la vista.

Sin nivel, SHALL pintar «—» con `role="img"` y una explicación de por qué falta.

#### Scenario: El mismo nivel en las tres pantallas
- **GIVEN** un evento de severidad 4 en la cola, un reporte de severidad 4 y un evento de severidad 4 en el Resumen
- **WHEN** se pintan las tres pantallas
- **THEN** en cada una hay un elemento con `role="img"` cuyo nombre empieza por «4 — Alta»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx`, caso «la cola, Reportes y el Resumen nombran el nivel con su palabra»

#### Scenario: Cada pantalla conserva su forma
- **WHEN** se pinta un 5 con `origen="reporte"`, un 4 con `conEtiqueta` y un 5 del detector
- **THEN** el 5 del reporte va en rojo claro y sin «⚠», el 4 se lee «4 · Alta» y el 5 del detector sigue en rojo sólido
- **Verificado por**: `frontend/src/components/admin/__pruebas__/panel-vacio-y-severidad.test.tsx`

#### Scenario: Un reporte sin severidad
- **GIVEN** un reporte que el estudiante envió sin indicar la severidad
- **WHEN** se pinta en Reportes
- **THEN** se ve «—» y su nombre accesible es «Sin severidad: el estudiante no la indicó»; no un cuadro vacío ni «Severidad null»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx`, caso «un reporte sin severidad pinta un guion con su explicación»

#### Scenario: Guarda invertida
- **WHEN** Reportes vuelve a su propio distintivo, o `DistintivoDeSeveridad` pierde `role="img"`
- **THEN** falla la prueba de la pantalla afectada y el escaneo de la capa compartida
- **Verificado por**: mutaciones D1P-M11 y D1P-M12 del diseño

### Requirement: Las píldoras del panel tienen una sola base
Toda píldora del panel que nombra un estado, un motivo, una acción, un rol, un consentimiento o un tamaño del efecto SHALL pintarse con `Chip`: con `tono` cuando es un estado y con `color` cuando es una categoría. Ninguna pantalla SHALL definir su propia base de píldora, y cada combinación de texto y fondo de `Chip` SHALL alcanzar 4,5:1. El rol SHALL pintarse con `ChipDeRol`, del mismo color en todas las pantallas: `admin` en el rojo de marca, `student` en azul, `clinical_reviewer` en ámbar y `system` en gris.

#### Scenario: Ninguna base propia
- **WHEN** se recorre el código de `frontend/src/pages/admin/` y `frontend/src/components/admin/`
- **THEN** no queda ninguna base de píldora propia (`chipBaseStyle`, `chipStyle`, un `Chip` local, `ESTILO_DE_ESTADO`, `RoleChip`, `ConsentChip`, ni los mapas de estilo de motivo, acción o rol)
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «ninguna pantalla del panel conserva su propia píldora»

#### Scenario: El rol se pinta igual en Usuarios y en la Bitácora
- **GIVEN** una cuenta `admin` en Usuarios y una fila de la Bitácora escrita por un `admin`
- **WHEN** se pintan las dos pantallas
- **THEN** las dos píldoras dicen «Administración», con el mismo color de texto, de fondo y de borde
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/rol-en-el-panel.test.tsx`

#### Scenario: Cada color se lee
- **WHEN** se calcula el contraste de cada tono y de cada color de `Chip` sobre su fondo, con los valores de `frontend/src/index.css`
- **THEN** todos alcanzan 4,5:1
- **Verificado por**: `frontend/src/components/admin/__pruebas__/chip.test.tsx`, caso «cada color se lee sobre su fondo (≥ 4,5:1)»

#### Scenario: Guarda invertida
- **WHEN** una pantalla vuelve a su propia base de píldora, Usuarios vuelve a pintar `admin` en gris, o un color baja de 4,5:1
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones D1P-M13, D1P-M14 y D1P-M15 del diseño

### Requirement: Una gráfica sin datos deja un solo tipo de hueco
Cuando una gráfica del panel no tiene datos, el Resumen, Métricas y los envoltorios de `components/admin/charts/` SHALL pintar `PanelVacio`, con la altura de la gráfica que sustituye, un texto que explica por qué está vacía y un título cuando la pantalla lo necesita. Ninguna pantalla SHALL dibujar su propio hueco.

#### Scenario: Un solo hueco en todo el panel
- **WHEN** se recorre el código del panel
- **THEN** no queda `EmptyChart` ni «Sin datos suficientes», y Métricas y el Resumen importan `PanelVacio`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «ninguna pantalla del panel dibuja su propio hueco de gráfica»

#### Scenario: El hueco con título
- **WHEN** se pinta `PanelVacio` con `altura` 240, un título y una explicación
- **THEN** ocupa 240 px y se leen el título y, debajo, la explicación
- **Verificado por**: `frontend/src/components/admin/__pruebas__/panel-vacio-y-severidad.test.tsx`, caso «con título, explica qué falta y por qué»

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a su `EmptyChart`
- **THEN** falla el escaneo, nombrando el archivo
- **Verificado por**: mutación D1P-M16 del diseño

### Requirement: Un error de carga se avisa con un solo aviso
Cuando no se puede cargar el Resumen, Configuración, una pestaña de Métricas o una de las dos fichas laterales, el panel SHALL avisar con `BannerDeError`, con `role="alert"` y con título cuando lo necesita. Donde se ofrece reintentar, el nombre accesible del botón SHALL decir qué se reintenta. El aviso de «Detección de riesgo apagada» de Configuración no es un error de carga y NO SHALL pasar a `BannerDeError`.

#### Scenario: El Resumen y Configuración, caídos
- **GIVEN** el servidor responde 500 al Resumen, o a Configuración
- **WHEN** se abre la página
- **THEN** hay un aviso con `role="alert"` y un botón «Reintentar cargar el resumen», o «Reintentar cargar la configuración»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/avisos-de-error-del-panel.test.tsx`

#### Scenario: Una ficha lateral que no abre
- **GIVEN** el servidor responde 500 a la ficha de una cuenta
- **WHEN** el administrador abre la ficha de usuario, o el revisor clínico la del estudiante
- **THEN** la ficha muestra el aviso común, sin reintentar; la del revisor, con el título «No se pudo abrir la ficha»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/avisos-de-error-del-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a su aviso en línea
- **THEN** su botón vuelve a llamarse solo «Reintentar» y la prueba cae
- **Verificado por**: mutación D1P-M17 del diseño

### Requirement: Las fechas del panel salen de un solo módulo
Toda fecha que pinta el panel SHALL formatearse con `frontend/src/utils/formatoDeFechas.ts`, y ninguna pantalla SHALL tener su propia copia. La salida SHALL ser la misma que daban las copias retiradas. El formateador del eje de las gráficas (`components/admin/charts/chartTheme.ts`) queda fuera: formatea otra cosa.

#### Scenario: Las mismas fechas que antes
- **GIVEN** las opciones de las copias retiradas, conservadas en la prueba
- **WHEN** se formatean las mismas fechas, una inválida incluida, con la copia y con la función compartida
- **THEN** las dos dan exactamente lo mismo
- **Verificado por**: `frontend/src/utils/__pruebas__/formato-de-fechas.test.ts`, caso «las copias retiradas decían lo mismo»

#### Scenario: Ninguna copia
- **WHEN** se recorre el código del panel
- **THEN** no hay ninguna llamada `toLocaleString('es-CO', {` ni `toLocaleDateString('es-CO', {` fuera de `utils/formatoDeFechas.ts` y de `charts/chartTheme.ts`
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, caso «las fechas del panel salen de un solo módulo»

#### Scenario: Guarda invertida
- **WHEN** una pantalla vuelve a escribir su `formatDateTime` con `toLocaleString`
- **THEN** falla el escaneo
- **Verificado por**: mutación D1P-M19 del diseño

### Requirement: Métricas elige sus fechas con el rango común
El rango de fechas de Métricas SHALL usar `RangoDeFechas`, ligado al borrador que aplica «Aplicar», con sus identificadores generados, su `min` y `max` y el aviso de rango invertido.

#### Scenario: Un rango invertido
- **WHEN** el administrador pone en Métricas un «Desde» posterior al «Hasta»
- **THEN** el campo queda marcado con `aria-invalid` y un aviso explica que el rango está invertido
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/rango-de-metricas.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** Métricas vuelve a sus dos campos de fecha propios
- **THEN** la prueba anterior falla
- **Verificado por**: mutación D1P-M18 del diseño

### Requirement: Las tablas del panel se leen en una pantalla estrecha
`DataTable` SHALL pintarse como una lista de tarjetas cuando su contenedor mide menos que el `anchoMinimoDeTabla` que declara la página, y como tabla en otro caso o mientras no se haya podido medir. Cada tarjeta SHALL llevar todos los datos de su fila, cada uno con su encabezado, y los mismos controles que la fila: la casilla de selección, el botón de desplegar y lo que abre la fila. El contenedor que desplaza la tabla SHALL ser el ancestro posicionado de lo que pinta dentro.

#### Scenario: Un contenedor estrecho
- **GIVEN** una tabla con `anchoMinimoDeTabla` 720 en un contenedor que mide 360 px
- **WHEN** se pinta
- **THEN** no hay `<table>`: hay una lista con el nombre de la tabla, una tarjeta por fila y, en cada una, los encabezados como términos y los valores como definiciones
- **Verificado por**: `frontend/src/components/admin/__pruebas__/tabla-de-datos.test.tsx`, caso «con el contenedor estrecho, cada fila es una tarjeta»

#### Scenario: Sin poder medir
- **WHEN** no hay `ResizeObserver`
- **THEN** se pinta la tabla
- **Verificado por**: `frontend/src/components/admin/__pruebas__/tabla-de-datos.test.tsx`, caso «sin poder medir, se pinta la tabla»

#### Scenario: Lo que se pinta dentro no ensancha la página
- **WHEN** se pinta la tabla
- **THEN** su contenedor con desplazamiento es `position: relative`
- **Verificado por**: `frontend/src/components/admin/__pruebas__/tabla-de-datos.test.tsx`, caso «el texto oculto de una celda no ensancha la página»

#### Scenario: Guarda invertida
- **WHEN** la tabla deja de pasar a tarjetas, o pierde `position: relative`
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones D1P-M22 y D1P-M23 del diseño

### Requirement: Los filtros se pliegan en una pantalla estrecha
Bajo 768 px de ancho, `FilterBar` SHALL empezar plegada: un botón con `aria-expanded` que dice cuántos filtros hay aplicados («Filtros · ninguno aplicado», «Filtros · 2 aplicados») y abre la región de los campos. Con algún filtro aplicado, «Limpiar filtros» SHALL estar a la vista aunque la barra esté plegada. Desde 768 px los campos SHALL estar siempre a la vista.

#### Scenario: Plegada en el móvil
- **GIVEN** una pantalla de 390 px y dos filtros aplicados
- **WHEN** se pinta la barra
- **THEN** los campos no están a la vista, el botón dice «Filtros · 2 aplicados» con `aria-expanded="false"` y «Limpiar filtros» se ve; al pulsar el botón, los campos aparecen
- **Verificado por**: `frontend/src/components/admin/__pruebas__/filtros-plegables.test.tsx`

#### Scenario: Abierta en el escritorio
- **GIVEN** una pantalla de 1440 px
- **WHEN** se pinta la barra
- **THEN** no hay botón de plegar y los campos están a la vista
- **Verificado por**: `frontend/src/components/admin/__pruebas__/filtros-plegables.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** la barra deja de plegarse
- **THEN** cae el primer caso
- **Verificado por**: mutación D1P-M24 del diseño

### Requirement: Los desplegables de acciones del panel son disclosure, no menús
Los desplegables de acciones del panel («Acciones sobre la cuenta» de la ficha, «Asignar grupo» y «Acciones» de la barra en lote) SHALL usar `MenuDeAcciones`: un botón con `aria-expanded` y `aria-controls` que muestra botones normales, que se recorren con el tabulador. Escape SHALL cerrarlo y devolver el foco al botón; pulsar fuera SHALL cerrarlo. NO SHALL declarar `role="menu"` ni `menuitem`.

#### Scenario: Teclado
- **WHEN** se abre con Enter, se recorre con el tabulador y se pulsa Escape
- **THEN** el foco llega a la primera opción, el desplegable se cierra y el foco vuelve al botón
- **Verificado por**: `frontend/src/components/admin/__pruebas__/menu-de-acciones.test.tsx`

#### Scenario: Sin prometer un menú
- **WHEN** está abierto
- **THEN** no hay ningún `role="menu"` ni `role="menuitem"`
- **Verificado por**: `frontend/src/components/admin/__pruebas__/menu-de-acciones.test.tsx` y `frontend/e2e/panel-estados.spec.ts` («“Acciones” se recorre con Tab y se cierra con Escape, sin prometer un menú»)

#### Scenario: Guarda invertida
- **WHEN** declara `role="menu"`, o no devuelve el foco al cerrarse con Escape
- **THEN** cae el caso correspondiente
- **Verificado por**: mutaciones D1P-M29 y D1P-M30 del diseño

### Requirement: Las pestañas del panel se recorren con las flechas
Las pestañas del panel (las de Métricas y el conmutador de vista de la cola) SHALL usar `Pestanas`: solo la pestaña activa está en el orden del tabulador; las flechas, Inicio y Fin mueven la selección; y cada pestaña apunta a su panel con `aria-controls`.

#### Scenario: Las flechas
- **GIVEN** las cuatro pestañas de Métricas con «Uso» activa
- **WHEN** se pulsa la flecha derecha y luego Fin
- **THEN** se activa «Bienestar» y después «Seguridad», y el foco las sigue
- **Verificado por**: `frontend/src/components/admin/__pruebas__/pestanas.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se quita el manejo de las flechas
- **THEN** cae la prueba
- **Verificado por**: mutación D1P-M32 del diseño

