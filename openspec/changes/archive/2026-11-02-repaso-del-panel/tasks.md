> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

## 1. Partida

- [x] 1.1 (2026-10-17: pytest 2701 pasan, 28 saltadas, 15 xfail; vitest 719; eslint 18 avisos; fraccionarios: 123 en el panel y 80 fuera de él; contenedores propios: 8, uno por página) Medir las líneas base (pytest, vitest, eslint) y los recuentos de ⑬ sobre `d7f35b4`: severidades, bases de píldora, huecos, avisos, copias de fecha, rangos, contenedores propios y tamaños fraccionarios del panel y del resto.
- [x] 1.2 (2026-10-17: 59 pantallas, con su página entera) Capturas del estado de partida a 390×844, 768×1024 y 1440×900, como administración y como revisión clínica (`scratchpad/d1-panel/capturas/antes-*`).
- [x] 1.3 (2026-10-17: `openspec validate --strict` en verde) Escribir este cambio (`proposal`, `design`, `tasks`, specs) y validarlo con `openspec validate repaso-del-panel --strict`. Decir en el `proposal.md` de ⑬ que queda absorbido aquí.

## 2. La capa compartida (y ⑬)

- [x] 2.1 (2026-10-17) `PaginaDelPanel` y `CabeceraDePagina`, con `components/admin/panel.css` importado desde `AdminLayout`. Prueba: `pagina-del-panel.test.tsx`.
- [x] 2.2 (2026-10-17; D1P-M15 cae) `Chip` con `color` y `tamano`; `ChipDeRol`; `TONO_DEL_ESTADO` en `constants/estadosDeEventos.ts`. Pruebas: `chip.test.tsx` (contraste de cada color ≥ 4,5:1, calculado sobre `index.css`) y `rol-en-el-panel.test.tsx`.
- [x] 2.3 (2026-10-17; D1P-M12 cae) `DistintivoDeSeveridad` con `origen`, `conEtiqueta` y el guion explicado. Pruebas: `panel-vacio-y-severidad.test.tsx` y `severidad-en-el-panel.test.tsx`.
- [x] 2.4 (2026-10-17: `avisos-de-error-del-panel.test.tsx` cubre el Resumen, Métricas y las dos fichas) `PanelVacio` y `BannerDeError` con `titulo`. Pruebas: `panel-vacio-y-severidad.test.tsx`, `banner-de-error.test.tsx` y `avisos-de-error-del-panel.test.tsx`.
- [x] 2.5 (2026-10-17: cinco copias a alias, `fechaCorta` retirada) Las copias de fecha pasan a alias; se retira `fechaCorta`. Pruebas: `formato-de-fechas.test.ts` («las copias retiradas decían lo mismo»).
- [x] 2.6 (2026-10-17; D1P-M7 cae) `utils/enmascaradoDeCorreo.ts` con la tabla común. Prueba: `enmascarado-de-correo.test.ts`.
- [x] 2.7 (2026-10-17; D1P-M29, M30 y M32 caen) `MenuDeAcciones` (disclosure) y `Pestanas` (tabulación itinerante). Pruebas: `menu-de-acciones.test.tsx` y `pestanas.test.tsx`.
- [x] 2.8 (2026-10-17; D1P-M24 cae) `FilterBar` plegable bajo 768 px. Prueba: `filtros-plegables.test.tsx`.
- [x] 2.9 (2026-10-17; D1P-M22 y M23 caen) `DataTable` con el modo tarjetas y `position: relative` (DEF-13). Prueba: `tabla-de-datos.test.tsx` ampliada.
- [x] 2.10 (2026-10-17; D1P-M31 cae) `FranjaDeCifras`, `TarjetaDeAtencion` y `utils/ejesDeGraficas.ts`; los envoltorios de gráficas con `PanelVacio`, ejes enteros y la etiqueta apartada. Pruebas: `ejes-de-graficas.test.ts` y las de los componentes.
- [x] 2.11 (2026-10-18: D1P-M9 y M9b caen; la segunda metaprueba comprueba que axe sí lo deja en incompleto) El arnés de axe endurecido (`e2e/apoyo-panel.ts`) y sus dos metapruebas en `panel-accesibilidad.spec.ts`.
- [x] 2.12 (2026-10-17: 119 conversiones; panel 0, resto 80 con techo; D1P-M20 y M20b caen) Los tamaños fraccionarios del panel, al token; la guarda `src/test/escala-tipografica.test.ts` (el panel, cero; el resto, un trinquete).
- [x] 2.13 (2026-10-17: siete casos; también el distintivo de `MetricCard` pasa a `Chip`, y las cifras y la hora del Resumen, Reportes y la ficha, a `formatoDeNumeros` y `horaConSegundos`) El escaneo `src/test/capa-compartida-del-panel.test.ts`: ningún contenedor ni `h1` propio, ninguna base de píldora, ningún hueco, aviso o fecha copiados.
- [x] 2.14 (2026-10-17: M7, M11-M16, M19-M24, M29-M32 caen; repetidas tras los cambios de página) Mutaciones D1P-M7, M11-M16, M19-M24, M29, M30-M32 y su línea aquí.

## 3. El Resumen

- [x] 3.1 (2026-10-17: la cifra del tiempo de respuesta va en la cabecera de su gráfica, no en una tarjeta aparte que se estiraba; la leyenda de las gráficas, en tinta: el ámbar de «Reporte» quedaba a 3,2:1; axe sin violaciones a 320, 390, 768 y 1440) Las cuatro secciones, `TarjetaDeAtencion` con su enlace, la lista de últimos eventos, la línea de estado que se parte (DEF-09) y el eje de segundos (DEF-10). Prueba: `resumen-por-preguntas.test.tsx`; se ajustan `eventos-sueltos.test.tsx`, `checkin-fuera-del-panel.test.tsx` y `resumen-no-despierta-al-modelo.test.tsx` si dependían de la tabla.
- [x] 3.2 (2026-10-17: `avisos-de-error-del-panel.test.tsx` empieza con el Resumen y crece con cada página) `BannerDeError` («Reintentar cargar el resumen»), sin `EmptyChart` ni `Chip` locales.
- [x] 3.3 (2026-10-17: M16, M17 y M25 caen) Mutaciones D1P-M16, M17 y M25.

## 4. Eventos de seguridad

- [x] 4.1 (2026-10-17: el contador sale del menú y se vuelve a pedir al marcar un evento; la escala, dentro de los filtros) El contador de la cola, la línea del orden, los filtros y la escala plegables (P09).
- [x] 4.2 (2026-10-17: `Pagination` sin selector de tamaño cuando no se elige, con la unidad, y solo flechas bajo 480 px) La cabecera de cada conversación y la línea de tiempo en el móvil; la paginación de la vista por conversaciones.
- [x] 4.3 (2026-10-17: el registro técnico sobre `--ink-900`, en una región alcanzable con el tabulador) El detalle de la lista: resumen, acción, historial, datos y el registro técnico plegado.
- [x] 4.4 (2026-10-17: 7 casos; axe sin violaciones a 320, 390, 768 y 1440 con una conversación y un evento desplegados) Prueba: `cola-de-eventos-en-el-movil.test.tsx`; siguen en verde `estados-de-eventos-en-el-panel`, `cola-sin-llaves`, `eventos-sueltos` y `cola-de-crisis-al-fallar`.
- [x] 4.5 (2026-10-17: M26, M26b y M27 caen) Mutaciones D1P-M26 y M27.

## 5. Reportes

- [x] 5.1 (2026-10-17: el detalle no repite motivo, gravedad ni fecha, que están en la fila; coma decimal en el tiempo; la caja de las palabras del estudiante tenía dos clases de Tailwind que no existen) `FranjaDeCifras`, `DistintivoDeSeveridad origen="reporte"` (⑬-N1), motivos con `Chip color`, el enlace «Ver ficha», el detalle reordenado y las tarjetas.
- [x] 5.2 (2026-10-17: M11 cae) Mutación D1P-M11.

## 6. Usuarios y su ficha

- [x] 6.1 (2026-10-17: sin el recuadro «Total»; la línea de resultados no se pinta sin datos) El listado: cabecera común, el total en la línea de resultados, fechas sin partir (DEF-15), tarjetas, `ChipDeRol` y `Chip` para el consentimiento; la barra en lote con `MenuDeAcciones`.
- [x] 6.2 (2026-10-17: también la ficha del estudiante de revisión clínica pasa a `BannerDeError`; una cuenta de administración no ofrece desplegable) La ficha: cabecera con nombre, correo, rol y estado; secciones reordenadas; voz corregida y sin «Voz elegida» (DEF-03); el pie con «Cerrar» y «Acciones sobre la cuenta» (P10); `BannerDeError`. Prueba: `ficha-con-acciones-agrupadas.test.tsx`; se ajusta `cajon-de-usuario.test.tsx`.
- [x] 6.3 (2026-10-17: M28 y M35c caen) Mutaciones D1P-M28.

## 7. Métricas

- [x] 7.1 (2026-10-17: la barra es `FilterBar` con título y resumen propios; Uso y Estudio, con `FranjaDeCifras`) La barra con `RangoDeFechas`, plegable; «Actualizar» y «Exportar CSV» en la cabecera; `Pestanas`.
- [x] 7.2 (2026-10-17: también la coma decimal en toda la página, con `utils/formatoDeNumeros.ts`; el tamaño del efecto, con `Chip`) Ejes (DEF-10), fichas de un día (CAL2-03), `PanelVacio` y `BannerDeError` en vez de `TabState`; ⑬-N5.
- [x] 7.3 (2026-10-17: `checkin-fuera-del-panel.test.tsx` espera «4,50» y no «4.50»; nada más cambia en ella) Pruebas: `rango-de-metricas.test.tsx`, `metricas-rendimiento-un-dia.test.tsx`; siguen `metricas-seguridad-sin-grupo` y `checkin-fuera-del-panel`.
- [x] 7.4 (2026-10-17: M1 y M18 caen) Mutaciones D1P-M1 y M18.

## 8. Cargar datos del estudio (retirada después: grupo 15)

- [x] 8.1 (2026-10-17: axe sin `scrollable-region-focusable` a 320, 390, 768 y 1440) Contenedor y cabecera comunes (DEF-11); las dos regiones desplazables alcanzables con el teclado (DEF-24).

## 9. Configuración

- [x] 9.1 (2026-10-17: el índice es un `nav` con cinco anclas; cada sección se nombra por su título) Contenedor y cabecera comunes (DEF-11), el índice de secciones y `BannerDeError`.
- [x] 9.2 (2026-10-17: también el foco de vuelta al interruptor; el botón del override, `--warn-700`) C-4: `OverrideConfirmModal` y `DisableGuardrailsModal` en `components/admin/`, con `useDialogoModal`. Pruebas: `dialogos-de-configuracion.test.tsx` y `modales-son-dialogos.test.tsx`.
- [x] 9.3 CAL2-03: el visor del consentimiento con `keyboardScrollable` y nombre. Prueba: `consentimiento-en-configuracion.test.tsx`.
- [x] 9.4 (2026-10-17: `SeccionDelModelo`, de C1, solo dentro de su `SectionCard`; ⑬-N4 ya no existe tras su reescritura) «Modelo de lenguaje»: solo el contenedor, los tamaños y ⑬-N4.
- [x] 9.5 (2026-10-17: M2-M6 y M6b caen) Mutaciones D1P-M2 a M6.

## 10. Bitácora

- [x] 10.1 (2026-10-17: el JSON del detalle, región alcanzable con el teclado; «Log ID» y «Target» pasan a «Código» y «Destino»; Usuarios usa el rol entero, como pide el escenario) `ChipDeRol`, `Chip color` para las acciones, fechas sin partir y tarjetas.

## 11. Navegación y versión 1.0.0

- [x] 11.1 (2026-10-17: también se oculta el separador de la raíz en el móvil) La miga en el móvil; los contadores con `role="img"` y el de reportes en `--warn-700`; el correo del pie con `enmascararCorreo`; la versión en el pie para los dos roles. Prueba: `barra-lateral.test.tsx`.
- [x] 11.2 (2026-10-17: `vitest.config.ts` inyecta la misma versión; `hashDeLaCompilacion` aparte) `package.json` a `1.0.0`, `__APP_VERSION__` en Vite, `versionDeLaApp` («1.0.0 · hash»), Configuración → Estado del sistema. Pruebas: `version-de-la-app.test.ts` y `version-en-configuracion.test.tsx`.
- [x] 11.3 (2026-10-17: M8, M10, M10b y M33 caen) Mutaciones D1P-M8, M10 y M33.

## 12. Backend

- [x] 12.1 (2026-10-17: también en el guion de las cifras de la tesis; F1-F6 caen) El día de Bogotá en los filtros de Reportes, Usuarios y la Bitácora (`core/fechas.py`). Prueba: `test_filtros_de_fecha_en_bogota.py`.
- [x] 12.2 (2026-10-17: con su caso contra PostgreSQL; T1-T3 caen) La tasa sin saludos en la pestaña Seguridad y en el guion de la tesis. Prueba: `test_tasa_sin_saludos.py`.
- [x] 12.3 (2026-10-17: `_voz_del_estudiante`; V1 y V2 caen) DEF-03: la voz leída de `accessibility`; la ficha sin `voice`.
- [x] 12.4 (2026-10-17: `package.json` a 1.0.0; W1-W4 caen) `APP_VERSION`. Prueba: `test_version_de_la_app.py`.
- [x] 12.5 (2026-10-17: M23, M23b, M23c y M7b caen) `test_mutaciones_del_panel_dejan_rastro.py` y `TestLaMismaTablaQueElPanel`.
- [x] 12.6 (2026-10-17: las 20 caen, más las 2 contra PostgreSQL) Mutaciones D1P-M35 a M40.

## 13. Extremo a extremo

- [x] 13.1 (2026-10-18: con `medidas-de-pantalla.ts`; seis metapruebas y D1P-M34a-f, M34c2, M40 y M40b caen; encontró Configuración bajo 640 px; sin «Cargar datos» ni la pestaña Estudio, decisión 63) `panel-responsive.spec.ts`: las pantallas en los 17 tamaños, con sus metapruebas (D1P-M34).
- [x] 13.2 (2026-10-18: 50 casos contra mis servidores; el estado de la pestaña Estudio, retirado con ella) `panel-estados.spec.ts` al día: la ficha con su desplegable, la tarjeta del Resumen como enlace, y los estados nuevos con axe (el Resumen con pendientes, Reportes con y sin severidad, Rendimiento de un día, el consentimiento largo, apagar la detección con el teclado, la cola en el móvil).
- [x] 13.3 (2026-10-18, bajo el cerrojo en el 8000/5173: panel-accesibilidad, panel-estados, panel-responsive y motores-declarados, 97 pasan en 3,6 min; politica-de-contenido es del proyecto `build` y no se corrió) Correrlas con el protocolo del cerrojo.

## 14. Cierre

- [x] 14.1 (2026-10-18: 56 «después» —retomadas a 390 y 768 tras quitar la sombra del cajón cerrado, que delataron— y RESUMEN.md, en el scratchpad del agente) Capturas después, a 390×844, 768×1024 y 1440×900, con `RESUMEN.md`.
- [x] 14.2 (2026-10-18: ADMIN_PANEL §13.5 y §13.6.bis, FRONTEND_COMPONENTS «Capa compartida, completa», CLAUDE.md) `docs/ADMIN_PANEL.md`, `docs/FRONTEND_COMPONENTS.md` y `CLAUDE.md` al día.
- [x] 14.3 (2026-10-18, sobre `release/testing` 618a71d: pytest 3767 pasan, 79 saltadas, 27 xfail; ruff sin caché limpio; vitest 904 en 98 archivos; tsc limpio; eslint 18 avisos; build y su comprobación de la carga inicial; verify_docs 0; e2e del panel bajo el cerrojo, 98 pasan) Suites completas e informe.

## 15. La retirada del estudio (decisión 63, 2026-10-18)

- [x] 15.1 Fuera la página «Cargar datos del estudio», su ruta, su entrada del menú, su miga de pan y su trozo en `comprobar-carga-inicial.mjs`.
- [x] 15.2 Fuera la pestaña Estudio, su CSV, `tamanoDelEfecto` con su prueba y `hasNonZeroValues`; `tab=study` abre Uso (`metricas-sin-estudio.test.tsx`); en el móvil, cuatro pestañas de dos en dos.
- [x] 15.3 Fuera la tarjeta del SUS del Resumen: tres cifras en «Cómo se usa», aunque el servidor mande `sus_avg`.
- [x] 15.4 Las pruebas y e2e que los nombraban, ajustadas (`apoyo-panel`, `panel-accesibilidad`, `panel-estados`, `politica-de-contenido`, la carga diferida y el escaneo de la capa compartida); mutaciones D1P-M41 a M44.
- [x] 15.6 (2026-10-18, tras el retiro del servidor) La Bitácora sin `study_import` en su filtro, con sus filas viejas pintadas; sin `sus_avg` en los fixtures; `docs/ADMIN_PANEL.md` sin citar como vivos los archivos que borró la migración 016 (D1P-M54 cae).
- [x] 15.5 `docs/ADMIN_PANEL.md` (§2, §3, §6, §6.6, §7, §8.bis, §11), `docs/FRONTEND_COMPONENTS.md`, `docs/TESTING_STRATEGY.md`, `CLAUDE.md` y las dos excepciones del verificador.

## 16. Los nueve hallazgos de la revisión de código (2026-10-18)

- [x] 16.1 La barra de páginas, solo con datos y sin error, en la cola en lista y Reportes (D1P-M46 y M46b caen).
- [x] 16.2 La línea de 20 s del Resumen, con `ejeDeLatencia` compartido por el Resumen y Rendimiento, y su etiqueta dentro del dibujo, que la recaptura enseñó cortada (D1P-M47, M47b y M47c caen); capturas del Resumen y de Rendimiento, de nuevo.
- [x] 16.3 Los contadores con tres estados, reiniciados al cambiar de cuenta; la cola y el menú dicen que no se pudo comprobar (D1P-M48 a M48e caen).
- [x] 16.4 Las fechas del panel en Bogotá, y sus «hoy» también (D1P-M49, M49b y M49c caen).
- [x] 16.5 La voz de la ficha sin `accessibility`, con la regla de la app (D1P-M51 cae).
- [x] 16.6 `_to_dt` delega en `core/fechas.py` (D1P-M52 cae).
- [x] 16.7 El predicado del saludo, junto al modelo, para el servicio y el guion de la tesis (D1P-M53 cae; las pruebas de PostgreSQL de la tasa y la latencia, en verde bajo `pg.lock`).
- [x] 16.8 Las pestañas de Métricas sustituyen la entrada del historial (D1P-M50 cae).
- [x] 16.9 La cabecera de `Dashboard.tsx`, sin la usabilidad.
