## Why

El PO pidió el 2026-10-17 (decisión 50) «revisar en gran detalle la forma de mejorar considerablemente la vista del dashboard y la de los eventos de seguridad para hacerlas más útiles, fáciles de entender y que la información se muestre jerarquizada, estructurada y organizada», y «hacer un repaso a todas las visuales y acciones del admin para poder definir una UX/UI más cómoda de utilizar, intuitiva y fácil», sin descuidar el responsive. El mismo día añadió (decisión 51) que, al ser una PWA, cada pantalla tiene que verse bien en todo tamaño: móviles en vertical y en horizontal, tabletas, portátiles y pantallas de 2560 px.

La revisión de pantallas del 2026-10-17 (`PROPUESTA_D1.md`, 171 capturas con axe en Chromium) y las capturas de este cambio a 390, 768 y 1440 px encuentran en el panel tres clases de problema:

- **Nada está jerarquizado.** El Resumen pinta siete tarjetas del mismo peso: «Eventos sin revisar» (247) y «Reportes sin atender» (2), que son el trabajo del día, pesan igual que «Usuarios registrados». La cola de eventos no dice cuántos quedan sin revisar; en un teléfono lo primero que se ve son cinco filtros y la escala de severidad, casi una pantalla, antes del primer evento. La ficha del estudiante pone «Deshabilitar cuenta», la acción más cara, al lado de «Cambiar correo» y con el mismo peso.
- **En una pantalla estrecha el panel se rompe.** Las cuatro tablas se desplazan de lado y esconden casi todas sus columnas (en Usuarios, a 390 px, solo se ven el código y el correo; en Reportes, la severidad y el estado). La insignia «+19 esta semana» tapa la etiqueta de su tarjeta y el estado del modelo tapa «Actualizado» (DEF-09). A 320 px la página de Usuarios se desplaza 19 px de lado (DEF-13). Cada página centra su propio ancho, así que los títulos no caen en el mismo sitio: 252 px en seis páginas, 262 en Configuración y 272 en Cargar datos (DEF-11), y en una pantalla de 2560 px el contenido no tiene un ancho fijado de forma común.
- **Hay errores que se leen como datos.** La ficha dice que una persona no escucha a Mabel en voz alta cuando sí lo hace (DEF-03). El eje del tiempo de respuesta marca «1 s, 1 s, 0 s, 0 s» (DEF-10). El eje de usuarios activos marca «2,25 usuarios». «p. m.» queda sola en otra línea (DEF-15). Dos regiones de Cargar datos no se alcanzan con el teclado (DEF-24). La tasa de respuestas con señal de riesgo cuenta los saludos en el denominador, y un saludo no responde a nada (hallado en B2). Los filtros por fecha de Reportes, Usuarios y la Bitácora cortan el día en UTC, a las 19:00 de Bogotá; la cola de eventos ya lo corta en Bogotá desde A2.

Además, el cambio ⑬ `coherencia-del-panel` (escrito el 2026-09-27 para después del estudio) dejó pendiente la capa compartida del panel: la severidad pintada de tres formas, ocho bases de píldora, el rol de dos colores, cuatro formas de «gráfica sin datos», cinco avisos de error, seis copias de las funciones de fecha, 108 tamaños de letra fraccionarios en el panel, dos violaciones WCAG 2.2 AA conocidas (CAL2-03), dos diálogos sin trampa de foco (C-4), un enmascarado de correo con otra regla (C-1) y un spec `admin-ui` que describe pantallas que ya no existen. **⑬ queda absorbido por este cambio** (plan de cierre, decisión 50): todo lo que proponía se hace aquí, salvo lo que se dice abajo.

Y la decisión 26 del PO: versión **1.0.0** con el código corto del despliegue al lado, en un solo sitio por lado y con una prueba que los ate.

## What Changes

- **Una sola página del panel.** Un contenedor común (`PaginaDelPanel`: ancho máximo de 1440 px, centrado, márgenes de 16, 24 o 32 px según el ancho) y una cabecera común (`CabeceraDePagina`: antetítulo, título, descripción y acciones que bajan de línea sin solaparse) en las ocho páginas. Los títulos caen en el mismo sitio en todas (DEF-11).
- **El Resumen, por preguntas** (P11 ampliada). Primero «Lo que pide atención»: los eventos sin revisar y los reportes sin atender, grandes, con su enlace, y los últimos eventos al lado. Debajo, «Cómo responde Mabel», «Cómo se usa» y «Señales de riesgo», cada una con sus cifras y su gráfica. Las cifras no cambian (DEF-09, DEF-10).
- **La cola de eventos, para trabajar en el teléfono** (P09 ampliada). Arriba, cuántos eventos quedan sin revisar y en qué orden salen. En una pantalla estrecha los filtros y la escala de severidad se pliegan. Las tarjetas de conversación del revisor clínico se reordenan para el móvil, y la vista por conversaciones llega a todos los eventos con su paginación (hoy se quedaba en los 100 primeros). El detalle de un evento empieza por lo que se lee y lo que se hace; el registro técnico, plegado.
- **Las tablas se leen en una pantalla estrecha.** `DataTable` pasa a tarjetas cuando su contenedor es más estrecho que el ancho mínimo que declara cada página: en Usuarios, Reportes, la cola y la Bitácora, cada fila es una tarjeta con todos sus datos, sin desplazamiento lateral (DEF-13, DEF-15).
- **Los filtros se pliegan en una pantalla estrecha** en las cuatro listas y en Métricas, con el número de filtros aplicados a la vista.
- **La ficha del estudiante agrupa las acciones sobre la cuenta** (P10): «Cerrar» y un desplegable «Acciones sobre la cuenta» con «Deshabilitar…» en rojo y aparte. Dice bien la voz (DEF-03) y deja de enseñar «Voz elegida» (decisión 24). Arriba, lo que se mira primero: nombre, correo enmascarado, rol y estado.
- **Métricas**: el rango de fechas común con su aviso de rango invertido, los filtros plegables, las pestañas en una rejilla que no se parte y navegables con flechas, ejes con números enteros cuando cuentan personas o eventos y con segundos decimales cuando hace falta (DEF-10), y las fichas de un solo día legibles (CAL2-03).
- **Configuración**: un índice de sus cinco secciones al principio, el contenedor común (DEF-11), los dos diálogos de la detección de riesgo como diálogos de verdad (C-4), el visor del consentimiento accesible con el teclado (CAL2-03) y la versión «1.0.0 · d0beb8f». La sección «Modelo de lenguaje» solo cambia de contenedor y estilo: su contenido lo reescribe a la vez el cambio de C1.
- **Cargar datos del estudio**: el contenedor común (DEF-11) y sus dos regiones desplazables alcanzables con el teclado (DEF-24). Después, el 2026-10-18, se retira del cliente con la pestaña Estudio de Métricas y la tarjeta del SUS del Resumen (decisión 63 del PO): los cuestionarios del estudio se pasan y se analizan fuera de la aplicación, con Google Forms. El servidor lo retira en otro cambio; los grupos de cuentas y la Satisfacción se quedan.
- **Bitácora**: el rol con `ChipDeRol`, las acciones con `Chip`, fechas sin partir y tarjetas en una pantalla estrecha.
- **Navegación**: en el móvil la miga de pan dice solo la sección, sin cortarse; los contadores del menú se anuncian con su frase y el de reportes se lee (⑬-N2, ⑬-N3); el pie del menú dice la versión a los dos roles.
- **La capa compartida de ⑬**: `Chip` con `color` y `tamano`, `ChipDeRol`, `DistintivoDeSeveridad` con `origen` y `conEtiqueta` y un guion explicado cuando no hay nivel (⑬-N1), `PanelVacio` y `BannerDeError` con título, las fechas desde un solo módulo, `enmascararCorreo` con la regla del backend y una tabla de casos común, el arnés de axe que ve los nombres prohibidos, y ningún tamaño de letra fraccionario en el panel.
- **Versión 1.0.0** (decisión 26): `package.json` y una constante del backend, atadas por una prueba; el panel dice «1.0.0 · d0beb8f».
- **Backend**: los filtros por fecha de Reportes, Usuarios y la Bitácora cortan el día en Bogotá; la tasa de respuestas con señal de riesgo y la de la tesis dejan fuera los saludos; la ficha lee la voz de donde se guarda.
- **Una prueba de extremo a extremo recorre todas las pantallas del panel en 17 tamaños** (decisión 51), midiendo desplazamiento lateral, solapes, texto cortado, contenido inalcanzable, zonas táctiles de al menos 24 px y el ancho del contenido a 2560 px.

## Capabilities

### New Capabilities

- `capa-compartida-del-panel`: una sola forma de pintar la página, su cabecera, la severidad, las píldoras y el rol, el hueco de una gráfica sin datos, el aviso de error de carga, las fechas, el rango de fechas, los filtros y las tablas del panel.
- `accesibilidad-del-panel`: lo que el panel garantiza a quien usa teclado o lector de pantalla y lo que mide su red de axe, y la matriz de tamaños de pantalla de la decisión 51.
- `escala-tipografica`: ningún tamaño de letra fraccionario en el panel, y que no aparezcan nuevos en el resto del frontend.
- `enmascarado-de-correo`: el frontend enmascara el correo con la misma regla que el backend, comprobada con una tabla común.

### Modified Capabilities

- `admin-ui`: el layout, el Resumen, las tablas, la ficha de usuario, Métricas, Configuración y la Bitácora, tal como quedan; los filtros por fecha que cortan el día en Bogotá.
- `eventos-de-seguridad`: la cola dice cuánto queda sin revisar, se pliega en el móvil y la vista por conversaciones llega a todos los eventos; el Resumen pinta sus últimos eventos como una lista.
- `privacidad-d29`: la tasa de la pestaña Seguridad no cuenta los saludos.
- `despliegue`: el panel dice la versión 1.0.0 y el commit del despliegue.

## Impact

- **Frontend, panel**: las páginas de `pages/admin/` (siete, desde que «Cargar datos del estudio» se retiró), casi todos los componentes de `components/admin/` y los envoltorios de `components/admin/charts/`. Componentes nuevos: `PaginaDelPanel`, `CabeceraDePagina`, `ChipDeRol`, `MenuDeAcciones`, `TarjetaDeAtencion`, `FranjaDeCifras` y los dos diálogos extraídos de `Config.tsx`. Utilidades nuevas: `utils/enmascaradoDeCorreo.ts` y `utils/ejesDeGraficas.ts`.
- **Frontend, compartido**: `index.css` (reglas del panel, todas bajo clases del panel: el lado del estudiante no cambia), `package.json` (`1.0.0`), `vite.config.*` (la versión), `utils/versionDeLaApp.ts`. No se tocan páginas ni componentes del estudiante, ni `components/ui/Toast.tsx` ni `components/ui/SessionExpiredModal.tsx`.
- **Backend**: `core/fechas.py`, `repositories/message_report_repository.py`, `services/admin/users_service.py`, `routers/admin/audit_logs_router.py`, `repositories/safety_event_repository.py`, `services/admin/metrics_service.py`, `scripts/cifras_de_seguridad_de_la_tesis.py`, `core/config.py`, `main.py` y `schemas/admin.py` (la ficha deja de llevar `voice`).
- **API**: `GET /admin/users/{id}` deja de llevar `voice`, y `tts_enabled`/`asr_enabled` dicen lo que el estudiante tiene. Los filtros `from`/`to` y `created_from`/`created_to` de Reportes, Usuarios y la Bitácora cortan en Bogotá. `/api/v1/health` dice `1.0.0`. Ningún campo nuevo en lo que recibe el administrador.
- **Pruebas**: vitest nuevas y ampliadas en `components/admin/__pruebas__/`, `pages/admin/__pruebas__/`, `utils/__pruebas__/` y `src/test/`; e2e: `panel-estados.spec.ts`, `panel-accesibilidad.spec.ts` y una nueva, `panel-responsive.spec.ts`; backend: `test_filtros_de_fecha_en_bogota.py`, `test_tasa_sin_saludos.py`, `test_version_de_la_app.py`, `test_mutaciones_del_panel_dejan_rastro.py` y casos nuevos en `test_email_masking.py` y en las de la ficha.
- **Documentación**: `docs/ADMIN_PANEL.md` (contrato de cada pantalla), `docs/FRONTEND_COMPONENTS.md`, `CLAUDE.md` (sistema de diseño, versión, estados de la línea de WCAG) y el `proposal.md` de ⑬.
- **Sin** migraciones, variables de entorno nuevas ni escrituras en producción.

## Decisiones del PO que aplica

- **Decisión 50** (2026-10-17): el repaso del panel, empezando por el Resumen y los Eventos de seguridad, y ⑬ absorbido.
- **Decisión 51** (2026-10-17): la matriz de tamaños, medida en una e2e, y capturas como mínimo a 390×844, 768×1024 y 1440×900.
- **Decisión 48** (2026-10-17): P09, P10 y P11 aprobadas, como punto de partida.
- **Decisión 26**: versión 1.0.0 con el código corto del despliegue al lado.
- **Decisión 24**: voz femenina por defecto, sin selector; la ficha deja de enseñar «Voz elegida».
- **Decisiones anteriores que se conservan sin re-discutir**: 768 px como frontera del responsive y el personal de Bienestar y el jurado como audiencia (2026-09-21); los estados «Sin revisar / Revisado / Resuelto» (2026-09-25); la regla de idioma de los identificadores (2026-09-22); el administrador no recibe la identidad, la hora, la conversación, las notas clínicas ni el check-in (D-29, A2, A3).

## Qué NO se hace

- **Ningún dato nuevo para el administrador.** Se reorganiza lo que ya llega. El contador de la cola sale del mismo número que el menú lateral, que el administrador recibe del Resumen y el revisor de `pending-count`. Lo que una mejora habría necesitado y no llega se describe en `design.md` («Lo que no se hizo»).
- **La segunda pasada de CON2-04**, los 80 tamaños fraccionarios del lado del estudiante: es del lado del estudiante, que tiene su propio agente. La guarda nueva impide que aparezcan más.
- **WebKit**: el repositorio no lo usa (`playwright.config.ts` solo declara Chromium y no está instalado). La matriz corre en Chromium.
- **El contenido de «Modelo de lenguaje»** en Configuración: lo reescribe el cambio de C1 a la vez. Aquí solo cambian su contenedor y sus tamaños de letra.
- **`components/ui/Toast.tsx` y `components/ui/SessionExpiredModal.tsx`**: los cambia el agente del estudiante en esta misma ola.
- **No fundir** los vocabularios de estado de Reportes, Eventos y Usuarios, ni compartir `ActionsForm` entre Reportes y la cola (MUE2-06), ni partir `Config.tsx` (A-7): lo dejaba fuera ⑬ y sigue fuera.
- **Ordenar en la vista de tarjetas.** Las tablas ordenan la página que se ve; en tarjetas, una pantalla estrecha, no se ofrece. La paginación y los filtros siguen.
- **El vocabulario «sesión / conversación» del panel.** P05 lo decidió para el estudiante y dejó fuera el panel.
