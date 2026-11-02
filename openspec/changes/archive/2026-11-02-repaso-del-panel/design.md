## Context

Verificado el 2026-10-17 sobre `release/testing` (`d7f35b4`), con React 19.2, TypeScript 5.9, Vite 7.3, Tailwind 4.2, vitest 3.2, Playwright 1.63 y axe-core 4.13. Las rutas son relativas a `frontend/src/` salvo las que dicen `backend/`.

**Las capturas** del estado de partida están fuera del repositorio, en `scratchpad/d1-panel/capturas/` (`antes-<pantalla>-<rol>-<ancho>.png`, con su variante `-completa`, 59 pantallas a 390×844, 768×1024 y 1440×900, como administración y como revisión clínica) y en `scratchpad/d1/capturas/` (las de la revisión del 2026-10-17: `adm-*`, `rev-*` y las propuestas `prop-09…11`). Las del resultado, en la misma carpeta con el prefijo `despues-`, y un `RESUMEN.md` que dice qué cambió en cada una.

**El panel tiene dos públicos y tres frecuencias de uso**, y el diseño parte de ahí:

| Quién | Qué viene a hacer | Con qué frecuencia | Dónde |
|---|---|---|---|
| Administración (técnica) | Ver si hay trabajo pendiente y si el servicio responde; atender reportes; supervisar que la detección funciona | A diario, unos minutos | Resumen, Eventos de seguridad, Reportes |
| Administración | Buscar una cuenta, cambiar su grupo, darle o quitarle un rol, deshabilitarla | Semanal, cuando hace falta | Usuarios y su ficha |
| Administración | Mirar cifras del piloto y de la tesis; cargar las encuestas | Semanal; la carga, dos o tres veces en el estudio | Métricas, Cargar datos |
| Administración | Ajustar líneas de crisis, palabras vigiladas, consentimiento; auditar | Rara vez | Configuración, Bitácora |
| Revisión clínica (Bienestar) | Ver cuántos eventos quedan, abrir el más urgente, saber quién es, contactarle y marcarlo | Cada día, **en el teléfono** (P09) | Eventos de seguridad y la ficha del estudiante |

**Lo que el administrador no puede recibir** (D-29, A2, A3, A3b) fija los límites del rediseño: ni la identidad detrás de un evento, ni su hora (solo el día, `created_on`), ni su conversación, ni el texto de las notas clínicas, ni el check-in; ninguna salida suya cuenta personas con eventos. Ninguna decisión de abajo añade un campo a lo que recibe: todas reorganizan lo que ya llega. Las pruebas de propiedad (`test_eventos_sin_llaves.py`, `test_eventos_sueltos.py`, `test_checkin_fuera_del_panel.py`, `test_bitacora_para_el_administrador.py`, `test_admin_no_message_content.py`, y las de `estados-de-eventos-en-el-panel`, `cola-sin-llaves`, `eventos-sueltos` en vitest) siguen en verde sin tocarlas.

**El estado de ⑬.** Su `proposal.md` (2026-09-27) sigue siendo cierto en lo esencial; las líneas han cambiado y se vuelven a medir en la tarea 1.1. Cambios desde entonces: el Resumen ya no tiene `formatDateTime` propio (usa `diaSinHora` desde `eventos-sueltos`), así que `fechaCorta` no gana el consumidor que ⑬ le daba; ⑬-N4 (`text-warning-700`) vive dentro de «Modelo de lenguaje», que reescribe el cambio de C1. Su `tasks.md` es un borrador que nunca se completó: sus tareas se escriben aquí.

## Goals / Non-Goals

**Goals:**
- Que cada pantalla diga primero lo que su público viene a buscar, y que el resto se ordene por preguntas, no por tipo de componente.
- Que el panel se vea completo y sin solapes en los 17 tamaños de la decisión 51, medido en una e2e y no a ojo.
- Que el panel pinte la página, la cabecera, la severidad, las píldoras, el rol, los huecos sin datos, los avisos de error, las fechas, los rangos, los filtros y las tablas de una sola forma, con una prueba que falle si vuelve una copia (⑬).
- Cerrar los defectos DEF-03, DEF-09, DEF-10, DEF-11, DEF-13, DEF-15 y DEF-24, las violaciones WCAG conocidas (CAL2-03 y ⑬-N3), C-1, C-4 y los tamaños fraccionarios del panel.
- Versión 1.0.0 con el commit al lado (decisión 26), y los dos arreglos del backend: el día de Bogotá en los filtros y la tasa sin saludos.

**Non-Goals:**
- Dar al administrador un dato que hoy no recibe, o cambiar qué ve cada rol.
- Tocar el lado del estudiante (salvo que una regla compartida lo obligue, y entonces sin cambiar cómo se ve allí), `Toast.tsx`, `SessionExpiredModal.tsx` o el contenido de «Modelo de lenguaje».
- Partir archivos grandes (⑪), generar tipos desde OpenAPI (⑨) o fundir `ActionsForm` (MUE2-06).

## La auditoría, página por página

Cada página: quién la usa y para qué, qué le estorba hoy (con la captura), y qué se decide. Las decisiones numeradas (D1…) se desarrollan en la sección siguiente.

### Navegación: barra lateral, cabecera y menú del personal

- **Quién**: los dos roles, en cada pantalla.
- **Qué estorba**:
  - En el móvil la miga de pan se corta por los dos lados: «Panel administr… › Eventos de segu…» (`antes-eventos-admin-390.png`, `rev-sesion-abierta-m.png`). El título de la página dice lo mismo debajo, completo.
  - El contador de reportes es blanco sobre `--warn-600`, a 3,19:1 (⑬-N3), y los dos contadores llevan `aria-label` sin rol, que los lectores descartan (⑬-N2).
  - El pie dice «ADMIN · V1.0», escrito a mano; al revisor no le dice la versión.
  - El correo del pie se enmascara con otra regla que el backend (C-1).
- **Se decide**: en una pantalla estrecha la miga dice solo la sección, y puede partirse en dos líneas en vez de cortarse (D2). Los contadores con `role="img"` y el de reportes sobre `--warn-700`. El pie dice el rol y, en una línea propia para los dos roles, «Mabel IA 1.0.0 · d0beb8f» (D16). `enmascararCorreo` con la tabla común (D15).

### Resumen

- **Quién**: administración, a diario. La primera pregunta es «¿hay algo que atender?»; la segunda, «¿responde Mabel?»; la tercera, «¿se está usando?».
- **Qué estorba** (`antes-resumen-admin-1440-completa.png`, `antes-resumen-admin-390-completa.png`, `adm-resumen-m-recorte.png`, `prop-11-resumen-antes-d.png`):
  - Siete tarjetas iguales; las dos que son trabajo (247 eventos, 2 reportes) quedan en la tercera y cuarta posición, al mismo tamaño que «Usuarios registrados» (P11).
  - En el móvil la insignia «+19 esta semana» tapa la etiqueta, y el estado del modelo tapa «Actualizado» (DEF-09); a 768 px la insignia pisa la «i» de ayuda.
  - El eje del tiempo de respuesta marca «1 s, 1 s, 0 s, 0 s» (DEF-10).
  - La tabla «Últimos eventos» se desplaza de lado en el móvil y esconde el estado, que es lo que se mira.
  - Cuatro gráficas y el donut sin agrupar, en el orden en que se programaron.
  - «Indicadores en tiempo real»: se refrescan cada 30 s.
  - El subtítulo del donut habla de «Se ofreció ayuda», y la leyenda dice «Líneas de ayuda».
- **Se decide** (D6): cuatro secciones con su `h2`:
  1. **Lo que pide atención**: «Eventos sin revisar» y «Reportes sin atender» en `TarjetaDeAtencion` (cifra grande, explicación, enlace «Abrir la cola de eventos» / «Abrir los reportes»), y a su lado «Últimos eventos de seguridad». Con cero, la tarjeta se calma: «Nada pendiente».
  2. **Cómo responde Mabel**: una sola tarjeta, con la media del tiempo de respuesta en su cabecera y la gráfica por día debajo.
  3. **Cómo se usa**: usuarios registrados (la insignia «+19 esta semana» baja a su propia línea cuando no cabe junto a la etiqueta), conversaciones de hoy, satisfacción y usabilidad, y la gráfica de conversaciones por día.
  4. **Señales de riesgo**: la gráfica de 14 días y el reparto por tipo.

  Arriba, una línea de estado que se parte sin solaparse: el modelo, «Actualizado hh:mm:ss» y «Actualizar». Las cifras y lo que se recibe no cambian.

### Eventos de seguridad (administración)

- **Quién**: administración, para supervisar que la detección funciona, revisar y exportar. Solo recibe la lista, sin hora, sin conversación y sin identidad (`eventos-sueltos`).
- **Qué estorba** (`antes-eventos-admin-1440-completa.png`, `antes-eventos-admin-390-completa.png`, `antes-eventos-detalle-admin-1440.png`):
  - La página no dice cuántos eventos quedan sin revisar; solo el menú lateral, cortado a «99+».
  - En el móvil, filtros y escala ocupan la primera pantalla; la tabla se desplaza de lado.
  - El detalle de un evento empieza por un bloque de JSON en verde azulado (`#0F303A`, fuera del sistema de diseño) y deja la acción para el final.
- **Se decide** (D7): arriba, la línea de estado de la cola («247 sin revisar · lo pendiente y lo más grave primero»), con el mismo número del menú lateral; filtros y escala plegables en una pantalla estrecha (D5); tarjetas en vez de tabla cuando no cabe (D4); el detalle empieza por el resumen en palabras (lo que ya pinta la línea de tiempo del revisor), sigue con la acción y el historial, y deja el registro técnico plegado.

### Eventos de seguridad (revisión clínica)

- **Quién**: la persona de Bienestar, cada día y en su teléfono. Viene a saber cuántos quedan, abrir el más urgente, ver quién es, escribirle y marcarlo.
- **Qué estorba** (`antes-eventos-revisor-390-completa.png`, `antes-eventos-abierto-revisor-390-completa.png`, `rev-sesion-abierta-m.png`, `prop-09-cola-movil-antes-m.png`):
  - Una pantalla entera de filtros y escala antes del primer evento (P09).
  - La cabecera de cada conversación aprieta en una columna estrecha el nombre, el código, la fecha y los recuentos: la fecha se parte en tres líneas.
  - La línea de tiempo usa una rejilla de 140 px + resto: en el móvil el contenido queda en 180 px.
  - La vista por conversaciones pide 100 eventos y no tiene paginación: con 249 eventos, 149 no se alcanzan desde ella.
- **Se decide** (D7): el contador arriba; filtros y escala plegados; la cabecera de la conversación en tres líneas legibles (gravedad y nombre; código y último evento; recuentos y estado); la línea de tiempo apilada bajo 640 px; paginación también en la vista por conversaciones, de 100 en 100, con su aviso. La identidad sigue arriba de todo al desplegar.

### Reportes

- **Quién**: administración, a diario cuando hay reportes.
- **Qué estorba** (`antes-reportes-admin-390-completa.png`, `antes-reportes-detalle-admin-1440.png`):
  - Tres tarjetas de cifras que en el móvil ocupan 540 px.
  - La tabla esconde la severidad y el estado en el móvil.
  - La severidad es otra copia (`SeverityBadge`), sin rol, y un reporte sin severidad se pinta como un cuadro vacío «Severidad null» (⑬-N1).
  - La columna «Estudiante» es un código hexadecimal.
  - El detalle empieza por los códigos y deja lo que escribió el estudiante en medio.
- **Se decide** (D8): `FranjaDeCifras` (tres cifras en una franja compacta en el móvil); `DistintivoDeSeveridad origen="reporte"`; motivos con `Chip color`; el enlace «Ver ficha» con el código como dato secundario; el detalle empieza por el motivo y las palabras del estudiante, sigue con la acción y el historial; tarjetas cuando no cabe.

### Usuarios y su ficha

- **Quién**: administración, cuando hace falta.
- **Qué estorba** (`antes-usuarios-admin-390-completa.png`, `antes-ficha-admin-390.png`, `adm-usuarios-320.png`, `adm-usuarios-d.png`, `prop-10-ficha-acciones-antes-d.png`):
  - En el móvil solo se ven el código y el correo; el resto, a la derecha.
  - A 320 px la página entera se desplaza 19 px (DEF-13).
  - «p. m.» sola en otra línea (DEF-15).
  - Un recuadro «Total» que repite la paginación.
  - La ficha: cuatro botones del mismo peso, «Deshabilitar cuenta» entre ellos (P10); dice «No» a quien sí escucha a Mabel (DEF-03); «Voz elegida» de un selector que ya no existe (decisión 24); el estado de la cuenta y el rol, a media ficha.
- **Se decide** (D9): tarjetas cuando no cabe la tabla; fechas sin partir; el total en la línea de resultados; la ficha abre con nombre, correo enmascarado, rol y estado, y luego Consentimiento, Actividad, Grupo, Preferencias y los datos técnicos; el pie con «Cerrar» y el desplegable «Acciones sobre la cuenta»; la voz leída de donde se guarda.

### Métricas

- **Quién**: administración, semanal; el jurado de la tesis.
- **Qué estorba** (`antes-metricas-uso-admin-390-completa.png`, `antes-metricas-rendimiento-admin-1440-completa.png`):
  - En el móvil la barra de fechas y grupo ocupa 300 px y repite el rango.
  - Las cinco pestañas se parten en dos filas desiguales.
  - Los ejes cuentan «2,25 usuarios», «1 s, 1 s, 0 s»; en el consumo del modelo la etiqueta del eje pisa los números («24000»), sin separador de miles.
  - Las fichas de un solo día pintan P50 y P95 a 3,77:1 y 3,19:1 (CAL2-03).
  - El rango de fechas es una copia propia, sin aviso de rango invertido (⑬).
- **Se decide** (D10): la barra con `RangoDeFechas`, plegable en el móvil con el resumen del rango; «Actualizar» y «Exportar CSV» en la cabecera; las pestañas en una rejilla que no se parte, con flechas (D17); ejes enteros para lo que se cuenta, segundos con un decimal cuando el máximo es pequeño, y miles con separador; el eje con su etiqueta apartada; los tonos 700 en las fichas de un día; `PanelVacio` y `BannerDeError` en vez de `TabState`.

### Cargar datos del estudio

- **Quién**: administración, dos o tres veces en todo el estudio.
- **Qué estorba** (`antes-cargar-datos-admin-1440-completa.png`, `antes-cargar-datos-admin-390-completa.png`, `adm-importaciones-m.png`): el título cae 20 px a la derecha del de las demás páginas (DEF-11); el ejemplo del CSV y la tabla de líneas rechazadas se desplazan sin poder alcanzarse con el teclado (DEF-24).
- **Se decide**: el contenedor y la cabecera comunes; las dos regiones con `tabIndex`, `role="region"` y nombre. El flujo de dos pasos funciona y no se toca.

### Configuración

- **Quién**: administración, rara vez, y con cuidado: lo que se guarda aquí lo dice Mabel en voz alta (las líneas de crisis) o apaga la detección.
- **Qué estorba** (`antes-configuracion-admin-1440-completa.png`, `adm-configuracion-completa-m.png`):
  - Una página de 3 400 px sin índice: para llegar a «Líneas de crisis» hay que bajar por el consentimiento y la detección.
  - Su propio ancho (1200 px centrado, DEF-11).
  - Los dos diálogos de la detección sin trampa de foco (C-4).
  - El visor del consentimiento no se desplaza con el teclado (CAL2-03).
  - El aviso de error de carga es una copia.
  - «Versión de la app» dice solo el hash.
- **Se decide** (D12): un índice de las cinco secciones al principio (enlaces a sus anclas); el contenedor común; los dos diálogos extraídos con `useDialogoModal` (⑬, decisión 10); el visor con `keyboardScrollable`; `BannerDeError`; «1.0.0 · d0beb8f». «Modelo de lenguaje» solo cambia de contenedor y de tamaños de letra.

### Bitácora

- **Quién**: administración, cuando hay que reconstruir qué pasó.
- **Qué estorba** (`antes-bitacora-admin-1440.png`, `antes-bitacora-admin-390-completa.png`):
  - La fecha se parte («09:40:33 p. / m.»).
  - El rol de administración es rojo aquí y gris en Usuarios (⑬).
  - Las píldoras de acción largas se parten en dos líneas.
  - La tabla se desplaza de lado en el móvil.
  - El filtro de fechas corta el día en UTC.
- **Se decide** (D13): `ChipDeRol` y `Chip color`; fechas sin partir; tarjetas cuando no cabe; el día de Bogotá en el filtro (D18).

### La ficha del estudiante (revisión clínica)

- **Quién**: revisión clínica, al atender un evento.
- **Qué estorba** (`antes-ficha-estudiante-revisor-390.png`, `antes-ficha-estudiante-revisor-768.png`): poco. Copias de las funciones de fecha y su aviso de error propio (⑬).
- **Se decide**: las fechas del módulo común y `BannerDeError` con el título «No se pudo abrir la ficha». La forma no cambia: funciona.

## Decisions

1. **Un contenedor y una cabecera para todas las páginas (DEF-11).** Eran ocho; son siete desde la decisión 20.
   - `PaginaDelPanel`: un `div` con la clase `pagina-del-panel`, con un ancho máximo de `--container-2xl` (1440 px), centrado en `<main>`, y un margen interior de 16 px bajo 640 px, 24 px hasta 1024 px y 32 px por encima.
   - A 2560 px el contenido mide 1440 px y queda centrado en los 2340 del área principal: no se pierde en una línea de 2560 px.
   - `CabeceraDePagina`: antetítulo (`--text-xs`, 700, mayúsculas, `--mabel-700`), `h1` (`--text-3xl` bajo 640 px, `--text-4xl` encima), descripción (`--text-base`, `--ink-500`, 72 caracteres de ancho máximo) y una ranura de acciones que baja bajo el título cuando no cabe, con `flex-wrap` y sin solaparse.
   - Ninguna página declara su propio `maxWidth` ni su propio `h1`: lo vigila el escaneo de la capa compartida.
   - *Descartado*: ponerlo en `AdminLayout`. El Resumen y Configuración necesitan su ranura de acciones, y una cabecera dentro de cada página se lee mejor en el código y en las pruebas.
   - *Descartado*: 1600 px de ancho máximo. Las tarjetas y las gráficas del Resumen se estiran demasiado, y 1440 es el token del sistema de diseño.

2. **La cabecera y el menú en una pantalla estrecha.**
   - Bajo 640 px, la miga de pan no pinta «Panel administrativo ›»: dice solo la sección, y puede partirse en dos líneas. El enlace al Resumen sigue en el menú.
   - Los contadores del menú: `role="img"` y la frase como nombre («3 eventos sin revisar»); el de reportes sobre `--warn-700` (5,02:1).
   - *Descartado*: quitar la miga en el móvil. Es el `nav` de «Ubicación» que usa quien navega con lector de pantalla.

3. **La capa compartida de ⑬.** Se adoptan sus decisiones 1 a 15 tal como están escritas en `openspec/changes/coherencia-del-panel/design.md`, con estos ajustes:
   - **⑬-1, el arnés de axe**: `violacionesAxe` pide `['violations', 'incomplete']` y falla además con los incompletos de `INCOMPLETOS_QUE_FALLAN` (`aria-prohibited-attr`). Dos metapruebas: una inyecta `<span aria-label="4 — Alta">4</span>` y exige que el arnés lo nombre; otra inyecta un texto sobre una imagen de fondo y exige que no lo cuente.
   - **⑬-2, la severidad**: `DistintivoDeSeveridad` con `origen` (`detector` | `reporte`) y `conEtiqueta`, siempre `role="img"`. Sin nivel, «—» con rol y una explicación según el origen.
   - **⑬-3, las píldoras**: `Chip` con `tono` o `color` y `tamano: 'compacto'`; `ChipDeRol` (`admin` → marca, `student` → azul, `clinical_reviewer` → ámbar, `system` → gris); `TONO_DEL_ESTADO` en `constants/estadosDeEventos.ts`.
   - **⑬-5 y ⑬-6**: `PanelVacio` con `titulo` absorbe `EmptyChart`, «Sin datos suficientes» de los envoltorios y el hueco en línea de Métricas; `BannerDeError` con `titulo` llega al Resumen, Configuración, Métricas y las dos fichas.
   - **⑬-8, las fechas**: las copias de `Config.tsx`, `StudentFilePanel.tsx` y `UserDetailDrawer.tsx` pasan a alias. El Resumen ya no tiene la suya (usa `diaSinHora`), así que `fechaCorta` sigue sin consumidor: se retira, con su prueba, en vez de inventarle uno.
   - **⑬-12, los tamaños**: solo la pasada del panel (108). La guarda falla con cualquier fraccionario en `pages/admin/`, `components/admin/` y el CSS del panel, y en el resto del frontend con un trinquete: el número de hoy no puede crecer.
   - **⑬-15**: ⑬-N5 («Métricas → Técnicas» → «Rendimiento») sí; ⑬-N4 (`text-warning-700`) vive en «Modelo de lenguaje»: se cambia solo esa utilidad, sin tocar el texto, y se avisa a C1.
   - **⑬-14, el spec `admin-ui`**: este cambio sí altera el layout, el Resumen, Métricas, Configuración y la Bitácora, así que reescribe esos requisitos, no solo el de las tablas.

4. **`DataTable` pasa a tarjetas según el ancho de su contenedor, no del navegador.**
   - Cada página declara `anchoMinimoDeTabla`: el ancho en el que su tabla se lee sin desplazarse (Usuarios 960, la Bitácora 900, Reportes 720, la cola 640). Un `ResizeObserver` mide el contenedor; por debajo, la tabla se pinta como una lista de tarjetas.
   - Es el ancho del contenedor porque la barra lateral cambia lo que queda: a 820 px, con la barra visible, quedan 552 px; a 768, sin ella, 720.
   - Sin `ResizeObserver` (jsdom), o mientras no se ha medido, se pinta la tabla: las pruebas de hoy no cambian.
   - La tarjeta: una lista (`<ul aria-label={titulo}>`); en cada elemento, una cabecera con la casilla de selección si la hay, la columna marcada `enTarjeta: 'titulo'` y el botón de desplegar; debajo, el resto de columnas como `<dl>` (encabezado y valor). El encabezado de la columna de selección («seleccionar todos») va encima de la lista. Pulsar la tarjeta hace lo que pulsar la fila.
   - Sin ordenar en tarjetas (ver «Qué NO se hace»), y sin el aviso de columnas ocultas, que ya no hace falta.
   - `position: relative` en el contenedor que desplaza (DEF-13): el texto `sr-only` de dentro se posicionaba contra un ancestro de fuera y ensanchaba la página 19 px a 320.
   - *Descartado*: decidirlo por CSS (`@container`) pintando las dos estructuras. El DOM doble rompería las pruebas de jsdom, que no evalúan las consultas de contenedor, y duplicaría cada control para el lector.
   - *Descartado*: un ancho fijo de navegador (768). A 820 y a 1024 px, con la barra visible, Usuarios seguiría desplazándose.

5. **Los filtros se pliegan en una pantalla estrecha (P09, extendida a las cuatro listas y a Métricas).**
   - Bajo 768 px, `FilterBar` (y la barra de Métricas) pinta un botón «Filtros · ninguno aplicado» / «Filtros · 2 aplicados» con `aria-expanded` y `aria-controls`; los campos van en una región que se abre y se cierra. Empieza plegada. «Limpiar filtros» sigue visible junto al botón cuando hay alguno.
   - Encima de 768 px no cambia.
   - *Descartado*: un diálogo de filtros. Para cinco campos, una región que se despliega en su sitio es más corta y no saca a nadie de la lista.

6. **El Resumen, por preguntas (P11).** Ver la auditoría. Además:
   - `TarjetaDeAtencion`: el número en `--text-5xl` (36 px), la explicación y un enlace de verdad (`<Link>`) cuyo nombre dice adónde lleva; la tarjeta entera responde al ratón con el mismo recurso de `.tarjeta-metrica`. Con pendientes, fondo `--mabel-50` y filete `--mabel-600`; sin pendientes, fondo blanco y «Nada pendiente» en verde 700.
   - En el escritorio, las dos tarjetas a la izquierda (5/12) y los últimos eventos a la derecha (7/12); en el móvil, apilados.
   - Los últimos eventos, en `DataTable` con un ancho mínimo de 420 px: tabla donde cabe y, en el móvil, una tarjeta por evento (el tipo de título; el día, la gravedad y el estado en una línea que se parte). Los mismos cuatro datos. Se queda en tabla en el escritorio porque `eventos-sueltos.test.tsx`, que este cambio no toca, lee sus cuatro encabezados.
   - El tiempo de respuesta, en la cabecera de su gráfica: en dos tarjetas lado a lado, la de la cifra se estiraba a la altura de la gráfica con un hueco blanco debajo. Con dos decimales por debajo de un segundo («0,05 s»), uno encima.
   - La leyenda de las gráficas, en tinta: Recharts pinta el texto del color de la serie, y el ámbar de «Reporte» queda a 3,2:1 (`panel.css`).
   - El donut con la leyenda y el subtítulo diciendo lo mismo: «Líneas de ayuda».
   - «Se actualiza solo cada 30 s» en vez de «en tiempo real».
   - *Descartado*: quitar «Usuarios registrados» o «Usabilidad (SUS)» del Resumen. Son contexto, y el jurado los busca; bajan de peso, no desaparecen. La usabilidad salió después por otra razón: la decisión 20.

7. **La cola de eventos (P09).**
   - **El contador** sale de `useAdminStore.activeSafetyEvents`, el número que ya alimenta el menú lateral: el administrador lo recibe de `GET /admin/dashboard` (`safety_events_active`) y el revisor de `GET /admin/safety-events/pending-count`. Con cero, «Nada sin revisar»; sin dato todavía, la línea no dice un cero.
   - **La línea** dice el orden real: «lo pendiente y lo más grave primero». P09 decía «más recientes primero», y no es el orden de la cola.
   - **La vista por conversaciones** pide 100 eventos por página, como hoy, y gana la paginación. Una conversación cuyos eventos caigan en dos páginas aparece en las dos con los suyos: se dice en la nota de debajo.
   - **El detalle de la lista**: resumen en palabras (`SanitizedPayloadInline`), acción, historial, códigos y fecha, y el registro técnico en un `<details>` sobre `--ink-900`.
   - **La escala de severidad** va dentro de la caja de filtros (`FilterBar`, `extra`), y se pliega con ellos; en una pantalla estrecha su `summary` dice «Escala de severidad · Qué significa cada nivel» sin la fila de cinco distintivos.
   - **Al marcar un evento**, el contador y la píldora del menú se vuelven a pedir (`fetchOnce`): sin ello decían el número de antes durante un minuto.
   - **La paginación** (`Pagination`) pierde el selector de tamaño cuando no se le pasa `onPageSizeChange`, dice la unidad («de 249 eventos») y, bajo 480 px, enseña solo las flechas de sus botones: con «Anterior» y «Siguiente» medía 330 px.
   - *Descartado*: el contador de la propia respuesta (`total` con `status=active`). Sería una petición más, y ya hay un número oficial que el menú pinta.

8. **Reportes.** `FranjaDeCifras`: las cifras en tarjetas desde 640 px; debajo, una sola caja con una fila por cifra (etiqueta a la izquierda, valor a la derecha). El resto, en la auditoría.

9. **La ficha de usuario (P10).**
   - **`MenuDeAcciones`** es el patrón *disclosure* que ya usa el panel para «Asignar grupo» y «Acciones»: un botón con `aria-expanded` que muestra botones normales, que se recorren con el tabulador; Escape cierra y devuelve el foco; pulsar fuera cierra. Lo usan la ficha y la barra de acciones en lote, que dejan de tener cada una su desplegable.
   - *Descartado*: `role="menu"`, que proponía P10. El panel lo retiró el 2026-09-22 porque prometía una navegación con flechas que no había, y `panel-estados.spec.ts` exige que no vuelva («sin prometer un menú»). Un menú de verdad con flechas sería otro patrón para cuatro opciones.
   - **En el desplegable**: «Cambiar correo», «Conceder revisión clínica» o «Retirar revisión clínica»; un separador; y en rojo, «Deshabilitar…» (activa) o «Reactivar cuenta» (verde) y «Eliminar permanentemente…» (deshabilitada). Las notas que explican por qué falta una opción («Para eliminar una cuenta hay que deshabilitarla primero») van dentro del desplegable, debajo de las opciones.
   - **El foco**: al elegir una opción, el foco vuelve al botón «Acciones sobre la cuenta» antes de que el desplegable desaparezca, y el diálogo se lo devuelve al cerrarse.
   - **DEF-03**: el backend lee `accessibility` como lo lee el chat (`Chat.tsx:147-159`): con la voz general encendida (por defecto), `tts_enabled` es la lectura en voz alta y `asr_enabled` el micrófono. Sin preferencias, `null` y la fila dice «Sin datos».

10. **Métricas.** Ver la auditoría. Los ejes: `utils/ejesDeGraficas.ts` con `formatoDeSegundos(maximoMs)` (un decimal por debajo de 10 s, entero encima, nunca dos marcas iguales), `formatoDeMiles` (`es-CO`) y `allowDecimals={false}` en los envoltorios cuando la serie cuenta (prop `entero`). `BarChartWrapper` aparta su etiqueta del eje según el ancho de los números.

11. **Cargar datos.** Ver la auditoría. Se retiró después: decisión 20.

12. **Configuración.** El índice es una lista de enlaces a las anclas de las secciones (`#seccion-consentimiento`…), con `scroll-margin-top` para que el título no quede bajo la cabecera. C-4 como en ⑬ (decisión 10): los diálogos salen a `components/admin/`, el foco empieza en «Mantener la detección activa», Escape no cierra mientras se aplica y el foco vuelve al interruptor.

13. **Bitácora.** Ver la auditoría.

14. **La matriz de tamaños (decisión 51)** es una e2e nueva, `panel-responsive.spec.ts`:
    - **Las pantallas**: las siete páginas como administración, con las cuatro pestañas de Métricas, la ficha abierta con su desplegable, un evento y un reporte desplegados, y el menú del móvil; y como revisión clínica, la cola, una conversación desplegada, la lista y la ficha del estudiante.
    - **Los 17 tamaños**: 320×568, 360×640, 375×667, 390×844, 412×915, 430×932, 667×375, 844×390, 768×1024, 820×1180, 1024×1366, 1180×820, 1280×800, 1366×768, 1440×900, 1920×1080 y 2560×1440.
    - **Cómo recorre**: cada pantalla se carga una vez y se recorre la matriz cambiando el tamaño de la ventana, esperando a que la página deje de moverse en cada uno (el panel responde a los cambios de tamaño: `useMediaQuery` y `ResizeObserver`). Así cabe en el tiempo del cerrojo de las e2e.
    - **Las mediciones**, con funciones que corren en la página y devuelven texto legible:
      - desplazamiento lateral del documento y de `<main>`;
      - solapes entre controles (la lógica de `buscarSolapamientos`, con su manejo de capas);
      - texto cortado: un texto recortado por su caja o por un ancestro que recorta, salvo una elipsis con `title`;
      - contenido inalcanzable: un control fuera del área que su contenedor deja desplazar, o recortado por un ancestro;
      - zonas táctiles: todo control visible mide al menos 24×24, o su cuadrado de 24 px centrado no toca otro control (la excepción de espaciado de WCAG 2.5.8); los enlaces dentro de una frase quedan fuera, como dice la norma;
      - a 1920 y 2560 px, el contenedor de la página mide como mucho 1440 px y está centrado.
    - **Metapruebas**: cada medición tiene una prueba que inyecta el defecto en una pantalla real y exige que se detecte.
    - **WebKit**: no está instalado ni declarado en `playwright.config.ts`; la matriz corre en Chromium.

15. **C-1, el enmascarado.** `utils/enmascaradoDeCorreo.ts` con la regla de `core/enmascarado.py`, contando por puntos de código como Python (`[...local]`): un emoji es un carácter. La tabla `utils/__pruebas__/enmascarado-de-correo.casos.json` la recorren vitest y `backend/tests/test_email_masking.py::TestLaMismaTablaQueElPanel`.

16. **Versión 1.0.0 (decisión 26).**
    - **En el cliente**: `package.json` dice `1.0.0`; `vite.config.js` la inyecta como `__APP_VERSION__`; `utils/versionDeLaApp.ts` devuelve «1.0.0 · d0beb8f», o «1.0.0 · compilación local» sin hash.
    - **En el servidor**: `APP_VERSION = "1.0.0"` en `core/config.py`, que usan `FastAPI(version=…)` y `/api/v1/health`.
    - **Dónde se ve**: Configuración → Estado del sistema, y el pie del menú para los dos roles.
    - **La prueba que los ata**: `backend/tests/test_version_de_la_app.py` lee `frontend/package.json` y la compara con `APP_VERSION`.
    - El requisito de `despliegue` que prohibía «un número de versión inventado» se reescribe: ahora el número es el de la versión publicada, y el hash sigue al lado.

17. **Las pestañas, con el teclado.** Métricas y el conmutador de la cola declaran `role="tablist"` sin navegación con flechas. Un componente común, `Pestanas`, con tabulación itinerante (`tabIndex` 0 en la activa y -1 en las demás), flechas, Inicio y Fin, y `aria-controls` hacia su `tabpanel`.

18. **El día de Bogotá en los filtros (backend).** `core/fechas.py` gana `inicio_del_dia_en_bogota` y `fin_del_dia_en_bogota`, y los usan Reportes (listado y CSV), Usuarios, la Bitácora (listado y CSV) y la cola, que lo escribía a mano.

19. **La tasa sin saludos (backend).** El denominador de la pestaña Seguridad y el del guion de la tesis llevan el predicado del saludo (`_sin_el_saludo()`, que desde la decisión 21 es `no_es_un_saludo()`, junto al modelo). En el guion, la condición «la conversación guarda respuestas» no cambia: un saludo guardado lo prueba igual.

20. **La retirada del estudio (decisión 63 del PO, 2026-10-18).** Los cuestionarios del estudio se pasan y se analizan fuera de la aplicación, con Google Forms, así que lo que los subía y los miraba sale del cliente:
    - la página «Cargar datos del estudio» (`StudyImports.tsx`), su ruta, su entrada del menú, su miga de pan y su trozo en la comprobación del build;
    - la pestaña «Estudio» de Métricas, su CSV, la etiqueta del tamaño del efecto (`tamanoDelEfecto`, con su prueba) y `hasNonZeroValues`, que solo usaban sus repartos;
    - la tarjeta «Usabilidad (SUS)» del Resumen: «Cómo se usa» enseña tres cifras (`cifras-de-uso`); el servidor ya no manda `sus_avg`.
    - Métricas queda con cuatro pestañas, y en el móvil van de dos en dos: `Pestanas` le dice a la rejilla cuántas columnas usar (`--pestanas-columnas`), porque con columnas de ancho mínimo cabían tres a 390 px y la cuarta quedaba sola.
    - Una dirección con `tab=study` abre «Uso»: el cliente no pide `/admin/metrics/study` (404) ni su CSV (422).
    - La Bitácora ya no ofrece `study_import` en su filtro (salió de `ALLOWED_ACTIONS`), pero pinta con su nombre las filas viejas, que siguen hasta la limpieza de los datos de prueba.
    - Se quedan los grupos de cuentas (asignar desde Usuarios; filtrar Uso y Satisfacción; Seguridad los sigue rechazando) y la valoración al terminar una sesión, con su «Satisfacción». El servidor (rutas, servicio, tablas y la migración 016) lo retiró otro cambio; este no toca el backend del estudio.
    - `low_empathy`, el motivo de reporte «Poca empatía», no es del estudio: es lo que un estudiante marca al reportar un mensaje, y se queda.

21. **La revisión de código de la rama (2026-10-18): nueve hallazgos, ninguno de privacidad.**
    - Tras un fallo, la cola en lista y Reportes ya no pintan la barra de páginas («Mostrando 0 – 0 de 0» bajo el aviso rojo), como Usuarios y la Bitácora.
    - El eje del tiempo de respuesta llega siempre a 20 s (`ejeDeLatencia`, compartido por el Resumen y Rendimiento): Recharts descarta la línea de referencia que cae fuera.
    - Los contadores tienen tres estados (`sin-medir`, `medidos`, `fallo`) y se reinician al cambiar de cuenta. Con el último sondeo fallido, la cola dice que no se pudo comprobar y **el menú enseña un «?» gris con su frase**: callar se lee como «nada pendiente», y repetir el número viejo afirmaría una medida que no se hizo. Una respuesta sin la cifra cuenta como fallo, y una que llega para otra cuenta se descarta.
    - Las fechas del panel se pintan en Bogotá (`ZONA_DEL_PANEL`), y sus «hoy» (revisados hoy, el rango por defecto de Métricas) son días de Bogotá (`diaEnBogota`). La ficha de una conversación del estudiante sigue la zona de su navegador.
    - La ficha lee la voz con la regla de la app también sin `accessibility`; «Sin datos» queda para quien no tiene fila de preferencias.
    - `metrics_service._to_dt` delega en `core/fechas.py`.
    - El predicado «no es un saludo» vive junto al modelo (`no_es_un_saludo`, `app/models/message.py`), y lo usan el servicio y el guion de la tesis. `scripts/medir_latencias_del_estudio.py` no: no importa nada de `app/` a propósito.
    - Cambiar de pestaña en Métricas sustituye la entrada del historial.
    - La cabecera de `Dashboard.tsx` ya no lista la usabilidad entre las cifras.

## Lo que no se hizo, y por qué

- **Ordenar las tarjetas** de una pantalla estrecha: la tabla ordena solo la página que se ve, y en un móvil la paginación y los filtros sirven mejor.
- **Un contador «reportes sin atender» en Reportes que se actualice solo**: el de la página se pide al abrirla, como hoy; el del menú sí se refresca cada minuto.
- **Mejoras que habrían necesitado un dato nuevo para el administrador**, y no se hicieron:
  - un evento del Resumen que abra ese evento en la cola, que necesitaría su identificador en el filtro de la cola;
  - la hora del último evento en el Resumen;
  - cuántas personas hay detrás de los eventos sin revisar.

  Las tres chocan con D-29 o con `eventos-sueltos`, y se quedan como están.

## Risks / Trade-offs

- **[Las e2e de hoy buscan los botones de la ficha por nombre y la tarjeta del Resumen como botón]** → Se actualizan en el mismo commit: la ficha abre «Acciones sobre la cuenta» antes de elegir; la tarjeta del Resumen es un enlace. El caso «al cerrar un diálogo abierto desde la ficha, el foco vuelve a su botón» pasa a exigir el foco en «Acciones sobre la cuenta».
- **[El modo tarjetas cambia la estructura que lee un lector de pantalla]** → La lista lleva el nombre de la tabla (`aria-label`), cada dato su encabezado (`<dt>`), y los controles son los mismos. axe corre sobre las tarjetas en la matriz.
- **[La matriz tarda]** → Una carga por pantalla y cambio de tamaño en vez de recarga. Si aun así pasa de los 15 minutos del cerrojo, se parte en dos ejecuciones (`--grep`) y se suelta el cerrojo entre ellas.
- **[Cambios en archivos que también tocan otros agentes]** → `Config.tsx`: solo el contenedor, el índice y los tamaños dentro de «Modelo de lenguaje» (C1 reescribe su contenido). `index.css`: lo nuevo del panel va en `components/admin/panel.css`, que importa `AdminLayout`; en `index.css` solo cambian reglas que ya son del panel. Se dice en el informe con las líneas.
- **[D-29]** → Ningún componente nuevo lee un campo que el administrador no reciba. La ficha del revisor solo cambia sus fechas (alias con salida idéntica) y su aviso de error.
- **[Los tamaños de letra cambian ligeramente]** (10,5 → 11 px, 12,5 → 13…) → capturas antes y después de cada pantalla, en la carpeta del PO.

## Plan de validación

Cada mutación se aplica sobre el código, se corre la suite que la cubre y se comprueba que cae la prueba nombrada con su mensaje; se restaura y se compara con `cmp`. Las heredadas de ⑬ conservan su número entre paréntesis.

| # | Mutación | Debe fallar |
|---|---|---|
| D1P-M1 (⑬-M1) | Las fichas de un día vuelven a `CHART_COLORS.success`/`.warning` | `metricas-rendimiento-un-dia.test.tsx` |
| D1P-M2 (⑬-M2) | Quitar `keyboardScrollable` del visor del consentimiento | `consentimiento-en-configuracion.test.tsx` |
| D1P-M3 (⑬-M3) | Quitar `useDialogoModal` de `DisableGuardrailsModal` | `modales-son-dialogos.test.tsx` |
| D1P-M4 (⑬-M4) | Quitar `useDialogoModal` de `OverrideConfirmModal` | `modales-son-dialogos.test.tsx` |
| D1P-M5 (⑬-M5) | El foco inicial deja «Mantener la detección activa» | `dialogos-de-configuracion.test.tsx` |
| D1P-M6 (⑬-M6) | Escape cierra mientras se aplica; M6b: el foco no vuelve al interruptor | `dialogos-de-configuracion.test.tsx` |
| D1P-M7 (⑬-M7) | Quitar la guarda de una letra en `enmascaradoDeCorreo.ts` | `enmascarado-de-correo.test.ts` |
| D1P-M8 (⑬-M8) | La barra lateral vuelve a su `maskEmail` | `barra-lateral.test.tsx` |
| D1P-M9 (⑬-M9) | El arnés vuelve a leer solo las violaciones (con `resultTypes` no basta: axe devuelve los incompletos igual, con un nodo); M9b: cuenta todos los incompletos | `panel-accesibilidad.spec.ts`, «ve un aria-label que el lector no lee» y «no cuenta un contraste que axe no sabe medir» |
| D1P-M10 (⑬-M11) | Quitar `role="img"` del contador del menú; M10b: su fondo vuelve a `--warn-600` | `barra-lateral.test.tsx` |
| D1P-M11 (⑬-M12) | Reportes vuelve a su `SeverityBadge` | `severidad-en-el-panel.test.tsx` y el escaneo |
| D1P-M12 (⑬-M14) | Quitar `role="img"` de `DistintivoDeSeveridad` | `panel-vacio-y-severidad.test.tsx` |
| D1P-M13 (⑬-M15) | Una base de píldora propia en la Bitácora | `capa-compartida-del-panel.test.ts` |
| D1P-M14 (⑬-M16) | Usuarios vuelve a pintar `admin` en gris | `rol-en-el-panel.test.tsx` |
| D1P-M15 (⑬-M17) | Un color de `Chip` con texto 600 sobre 50 | `chip.test.tsx` |
| D1P-M16 (⑬-M18) | Reintroducir `EmptyChart` en el Resumen | `capa-compartida-del-panel.test.ts` |
| D1P-M17 (⑬-M19) | El Resumen vuelve a su aviso de error en línea | `avisos-de-error-del-panel.test.tsx` |
| D1P-M18 (⑬-M20) | Métricas vuelve a sus dos campos de fecha | `rango-de-metricas.test.tsx` |
| D1P-M19 (⑬-M21) | Una copia de `formatDateTime` con `toLocaleString('es-CO', {` en una página | `capa-compartida-del-panel.test.ts` |
| D1P-M20 (⑬-M22) | `fontSize: 12.5` en un archivo del panel; M20b: un fraccionario nuevo fuera del panel | `escala-tipografica.test.ts` |
| D1P-M21 | Una página con su propio `maxWidth` y `margin: 0 auto` | `capa-compartida-del-panel.test.ts` |
| D1P-M22 | `DataTable` sin el modo tarjetas | `tabla-de-datos.test.tsx` |
| D1P-M23 | `DataTable` sin `position: relative` en el contenedor que desplaza | `tabla-de-datos.test.tsx` |
| D1P-M24 | `FilterBar` no se pliega en una pantalla estrecha | `filtros-plegables.test.tsx` |
| D1P-M25 | El Resumen pinta las cifras de uso antes que las de atención | `resumen-por-preguntas.test.tsx` |
| D1P-M26 | La cola deja de pintar el contador; M26b: deja de pedirlo al marcar un evento | `cola-de-eventos-en-el-movil.test.tsx` |
| D1P-M27 | La vista por conversaciones pierde la paginación | `cola-de-eventos-en-el-movil.test.tsx` |
| D1P-M28 | «Deshabilitar…» vuelve al pie de la ficha | `ficha-con-acciones-agrupadas.test.tsx` |
| D1P-M29 | `MenuDeAcciones` declara `role="menu"` | `menu-de-acciones.test.tsx` |
| D1P-M30 | `MenuDeAcciones` no devuelve el foco al cerrarse con Escape | `menu-de-acciones.test.tsx` |
| D1P-M31 | `formatoDeSegundos` vuelve a `toFixed(0)` | `ejes-de-graficas.test.ts` |
| D1P-M32 | Las pestañas pierden las flechas | `pestanas.test.tsx` |
| D1P-M33 | `versionDeLaApp` deja de anteponer la versión | `version-de-la-app.test.ts` |
| D1P-M34 | Cada medición de la matriz, desactivada (solapes, lateral, texto, inalcanzable, táctil, ancho a 2560) | su metaprueba en `panel-responsive.spec.ts` |
| D1P-M35 | La ficha vuelve a deducir la voz de `tts_voice`; M35b: ignora el interruptor general | `backend/tests/` (la de la ficha) |
| D1P-M36 | Un filtro de fecha vuelve a `UTC` (uno por salida) | `test_filtros_de_fecha_en_bogota.py` |
| D1P-M37 | Quitar el predicado del saludo (`no_es_un_saludo()`, antes `_sin_el_saludo()`) del denominador de la pestaña; M37b: del guion | `test_tasa_sin_saludos.py` |
| D1P-M38 | `APP_VERSION` distinta de `package.json` | `test_version_de_la_app.py` |
| D1P-M39 (⑬-M23) | Quitar la fila de bitácora de una revisión o de una reactivación | `test_mutaciones_del_panel_dejan_rastro.py` |
| D1P-M34c2 | La elipsis sin `title` se da por buena | su metaprueba en `panel-responsive.spec.ts` |
| D1P-M40 | Las líneas de crisis vuelven a tres columnas bajo 640 px; M40b: «Estado del sistema», a su columna fija | `panel-responsive.spec.ts`, caso «Configuración» |
| D1P-M41 | Métricas vuelve a aceptar `tab=study` | `metricas-sin-estudio.test.tsx` |
| D1P-M42 | El Resumen vuelve a pintar el SUS | `resumen-por-preguntas.test.tsx` |
| D1P-M43 | El menú vuelve a ofrecer «Cargar datos del estudio» | `barra-lateral.test.tsx` |
| D1P-M44 | `Pestanas` deja de decir cuántas columnas usar en el móvil | `pestanas.test.tsx` |
| D1P-M54 | La Bitácora vuelve a ofrecer `study_import` en su filtro | `bitacora-sin-el-estudio.test.tsx` |
| D1P-M45 | El cajón cerrado del menú vuelve a llevar su sombra (asomaba 24 px por el borde) | `panel-responsive.spec.ts`, «en el móvil, el menú cerrado no asoma por el borde» |
| D1P-M46 | La cola en lista vuelve a pintar la barra de páginas sin condición; M46b: Reportes | `paginacion-tras-un-fallo.test.tsx` |
| D1P-M47 | El Resumen vuelve a calcular su eje solo con los datos; M47b: `ejeDeLatencia` sin la referencia; M47c: la etiqueta «20 s» vuelve a la derecha de la línea, fuera del dibujo | `panel-estados.spec.ts` («la línea de 20 s…») y `ejes-de-graficas.test.ts` |
| D1P-M48 | Un sondeo fallido no cambia el estado; M48b: sin reinicio al cambiar de cuenta; M48c: sin descartar la respuesta tardía; M48d: la cola dice «Nada sin revisar» con un fallo; M48e: el menú calla con un fallo | `contadores-del-panel.test.ts`, `cola-de-eventos-en-el-movil.test.tsx` y `barra-lateral.test.tsx` |
| D1P-M49 | Las fechas del panel sin zona; M49b: «revisados hoy» con el día del navegador; M49c: el rango por defecto de Métricas, también | `formato-de-fechas.test.ts` y `hoy-en-bogota.test.tsx` |
| D1P-M50 | Cambiar de pestaña vuelve a añadir una entrada al historial | `pestanas-sin-historial.test.tsx` |
| D1P-M51 | La ficha vuelve a decir «Sin datos» de la voz sin `accessibility` | `test_ficha_del_estudiante.py::TestLaVoz` |
| D1P-M52 | `_to_dt` vuelve a construir sus cotas con `datetime.combine` | `test_un_solo_corte_del_dia.py` |
| D1P-M53 | El servicio vuelve a tener su copia privada del predicado del saludo | `test_tasa_sin_saludos.py::TestUnSoloPredicado` |
| D1P-M40 (⑬-M7b) | Quitar la guarda de una letra en `core/enmascarado.py` | `test_email_masking.py::TestLaMismaTablaQueElPanel` |

**Mediciones**:
- antes de tocar nada, los nodos que el arnés endurecido encuentra;
- antes y después, los recuentos de copias de ⑬ (severidad 3 → 1, píldoras 8 → 0, huecos 4 → 1, avisos 5 → 0, fechas 5 → 0, rangos 1 → 0, contenedores 8 → 1) y los fraccionarios del panel (108 → 0);
- al cerrar, las 22 pantallas y todos los estados de `panel-estados.spec.ts` sin ninguna violación, y la matriz entera en verde.

## Migration Plan

- Sin migraciones, variables de entorno ni escrituras en producción.
- Commits en la rama del agente: el OpenSpec; la capa compartida y ⑬; el Resumen; los Eventos de seguridad; Reportes; Usuarios y su ficha; Métricas; Cargar datos; Configuración; la Bitácora; la navegación y la versión 1.0.0; el backend (fechas, tasa, ficha, versión).
- **Marcha atrás**: revertir el commit de la pantalla afectada; la capa compartida va primero y las pantallas dependen de ella.
- **Después del despliegue**: la etiqueta `v1.0.0` en el commit desplegado (la pone el orquestador).

## Open Questions

Ninguna que bloquee. El PO revisa las capturas antes del despliegue; un cambio suyo de gusto (colores de las tarjetas de atención, el orden de las secciones del Resumen) cambia una clase o el orden de cuatro bloques.
