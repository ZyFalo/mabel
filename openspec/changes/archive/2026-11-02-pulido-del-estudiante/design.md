## Context

`PROPUESTA_D1.md` (revisión del 2026-10-17 sobre `master` = `c8f7f43`) nombra cada defecto con su archivo y línea, y cada propuesta con su captura del antes y del después. El código de partida de este cambio es `release/testing` = `d7f35b4`, que ya trae A4 (sesiones, borrado de todas las conversaciones), B2 (saludo con latido) y B3 (resumen diario). Donde la propuesta y el código de hoy no coinciden, manda el código y se anota aquí.

Convivencia: `D1-panel` rediseña el panel a la vez. Este cambio no toca `pages/admin/`, `components/admin/` ni `AdminLayout`. En lo compartido (`components/ui/`, `index.css`, `LlmStatusChip`) el panel tiene que verse igual, salvo lo que el orquestador aprobó (DEF-18 y DEF-19 en todas partes, 2026-10-17).

## Goals / Non-Goals

**Goals**: los 17 defectos del estudiante; P01 a P07 y P08b; las decisiones 3, 24, 25 y 49; la matriz de tamaños de la decisión 51 medida en una e2e.

**Non-Goals**: el panel; renombrar el dato `session`; quitar la columna `tts_voice`; comprobar la voz en un aparato real (decisión 23); WebKit (no está instalado ni declarado).

## Decisions

### G1 · Los avisos empiezan bajo la cabecera real (DEF-01, DEF-18)

**D1.** `SessionHeader` publica su borde inferior en la variable `--borde-cabecera-de-pagina` del documento (con `ResizeObserver` y `resize`), y la quita al desmontarse. El contenedor de avisos (`ui/Toast.tsx`) arranca en `max(var(--header-height) + var(--safe-top), var(--borde-cabecera-de-pagina, 0px)) + 8px`, más el desplazamiento que ya publica Ajustes. Fuera del chat y del modo voz la variable no existe y la posición es la de siempre, también en el panel.

- *Descartado*: avisos abajo en el móvil (la propuesta lo ofrecía). Tapan el compositor y el aviso de conversación sin historial, y el estudiante mira arriba cuando falla un turno.
- *Descartado*: bajar el `z-index` de los avisos bajo el SOS. El aviso quedaría tapado, y su botón de cerrar con él.
- *Descartado*: sumar a mano los 105 px de la cabecera de dos filas. Con P04 mide otra cosa, y con un nombre largo, la muesca o el móvil girado otra distinta: se mide.

**D2.** Los iconos de los avisos son de `lucide-react` (`CircleCheck`, `CircleX`, `Info`, `TriangleAlert`), y la de cerrar, `X`. Antes eran glifos de texto y el de error (✗) quedaba al lado del de cerrar (×). Mismo componente en el panel: allí cambia el dibujo del icono y nada más (visto bueno del orquestador).

### G2 · Inicio en el móvil (DEF-02, P02)

**D3.** El contenido de Inicio va en un envoltorio con `margin: auto 0` dentro de la columna que se desplaza: centra cuando cabe y arranca arriba cuando no. Es el mismo recurso que `AuthShell` ya usa.

- *Descartado*: `justify-content: safe center`. Safari lo soporta desde hace poco y aquí no se puede comprobar (decisión 23); el margen automático funciona en todos.

El mismo defecto lo tenía `SessionEnd` (centrado con `justify-content: center` en una columna que desborda): a 375 px de alto, con el móvil girado, el título quedaba fuera. Se arregla igual. Añadido al implementar (decisión 51).

**D4.** Bajo 480 px el retrato mide 137 px (72 % de 190) y las cuatro sugerencias van en una fila que se desliza (`overflow-x: auto`, sin barra, con un fundido a la derecha que dice que hay más). Por encima de 480 px no cambia nada. La fila es una región desplazable con botones dentro, así que se alcanza con el tabulador.

### G3 · Check-in (P03)

**D5.** El pie del formulario es `position: sticky; bottom: 0`, sobre papel y con un filete arriba, y lleva el contador «N de 7 respondidas · todas son opcionales». El contador sale del estado que ya existe: cuenta una pregunta como respondida si tiene valor (el sueño cuenta con la calidad o con las horas; los focos, con uno; la nota, con texto). No es región viva: cada toque ya anuncia su opción, y repetir el recuento en cada uno sería ruido.

**D6.** La tarjeta de Inicio decía «Tres preguntas suaves…» y el formulario tiene siete. Se corrige el texto (y el del onboarding, que decía «3 preguntas rápidas (ánimo, sueño, foco)»). Añadido al implementar.

### G4 · La cabecera del chat en el móvil (P04, DEF-16)

**D7.** En compacto (bajo 768 px) la cabecera es una fila: el hueco del menú lateral, escudo con el punto de estado, título con puntos suspensivos, SOS y ⋮. El menú ⋮ reúne «Modo voz» (o «Volver al chat» en el modo voz), «Cómo llegaste», «Cambiar el nombre» y «Finalizar conversación». En escritorio no cambia nada.

- *Descartado*: dejar el modo voz fuera del menú (la alternativa barata de la propuesta). El PO aprobó P04 entera, y con el modo voz fuera la fila no cabe a 320 px.

«Cómo llegaste» sigue siendo el mismo `CheckinContextPopover`; en compacto lo abre el menú (`abierto` y `alCerrar` controlados desde fuera, y el disparador propio no se pinta). Cambiar el nombre abre el mismo campo de la cabecera.

**D8.** El punto de estado se aparta de las letras del escudo (DEF-16): se ancla **arriba** a la derecha, con su aro blanco, porque la mitad de abajo del escudo es la de «UMB». Sigue midiendo 24 px de zona pulsable. (Al implementar: la propuesta decía «abajo, más corrido»; corrido 12 px seguía rozando la «B».)

### G5 · «Conversación», no «sesión» (P05)

**D9.** Se cambia todo texto que el estudiante lee o le lee un lector de pantalla en el que «sesión» significa la conversación: la barra lateral («Nueva conversación», «Buscar conversaciones», «Mis conversaciones», «Conversación de las 07:44 p. m.»), la búsqueda, el detalle, el cierre, el menú de la cabecera («Finalizar conversación», «¿Finalizar la conversación?»), los avisos y `LlmStatusChip` (prop `paraElEstudiante`: el nombre accesible es el estado de Mabel, sin «Sesión activa»; sin la prop queda como estaba, que es como lo lee el personal en el Resumen del panel, y la variante «finalizada» dice «Conversación finalizada» porque el panel no la usa). Se queda «sesión» donde es la de la cuenta: «Iniciar sesión», «Cerrar sesión», «Sesión expirada» y «las demás sesiones» de cambiar la contraseña.

`LlmStatusChip` lo usa también el Resumen del panel, cuyo nombre accesible dice «Sesión activa». Para no cambiar el panel, el componente recibe `enConversacion` y solo con él dice «Conversación activa»; sin él (el panel) dice lo de siempre.

### G6 · Ocultar el historial (P06, DEF-05)

**D10.** Dos textos, uno por lo que hará el servidor (`HistoryService.apply_history_toggle_off`), cortos y comprobados contra el código:

- con «También para el estudio de la universidad» (`uso_mejora_anon`), se **ocultan**: las conversaciones salen de la barra lateral y la universidad las conserva para el estudio; las nuevas no se guardan mientras el historial esté apagado; al volver a encenderlo solo se ven las nuevas; para borrarlas de verdad, «Borrar conversaciones» en Mis datos, que borra también las ocultas (`hard_delete_all_user_messages`). La propuesta remitía a borrar «cada conversación desde su menú», que deja de existir en cuanto se ocultan: se cambia por la única vía que sigue funcionando después;
- con «Solo para acompañarte» (`solo_uso`), se **borran** para siempre, con las mismas palabras que el texto aprobado de «Borrar todas mis conversaciones» (decisión 39): qué se borra, qué se queda y que no se puede deshacer, porque el servidor hace lo mismo (`DELETE` de todas sus sesiones).

El alcance se nombra con el rótulo que el estudiante eligió en el consentimiento, de una constante compartida con `Consent.tsx` (`constants/alcanceDelConsentimiento.ts`), y no con el código (DEF-05).

**D11.** Con el alcance sin comprobar (`null`), el diálogo no deja confirmar: dice que está comprobando el consentimiento y Ajustes lo vuelve a pedir; si falla, lo dice. Antes trataba `null` como «se borra», y si la consulta del consentimiento había fallado a alguien con «También para el estudio…», le anunciaba un borrado que el servidor no iba a hacer.

- *Descartado*: seguir tratando `null` como el caso más restrictivo. Es lo más prudente con los datos, pero el texto dejaba de ser verdad (Ley 1581, art. 4, transparencia).

Los textos van en un commit propio y el informe los copia literalmente: el PO los lee antes de desplegar.

### G7 · Pestañas de Ajustes en el móvil (P07)

**D12.** Bajo 768 px la tira de pestañas es una rejilla de cuatro columnas iguales, con el icono sobre la etiqueta y sin desplazamiento. Las reglas de móvil de `index.css` se reescriben sin los `!important` que no hacen falta. En escritorio no cambia.

### G8 · La entrada (P08b, DEF-22, DEF-23)

**D13.** Mabel se compone con las capas de `LayeredMabelAvatar` (reposo, sin animación de parpadeo ni seguimiento) en un componente decorativo, `RetratoDeEntrada`, con `aria-hidden`:

- en escritorio, una lámina de papel (`--ink-50`) con Mabel a lápiz y su nombre, prendida al panel rojo con una cinta y girada 2,5°, encima del lema. Va en el flujo y no flotando (la captura de la propuesta la ponía en una esquina: flotando, nada impide que pise el lema cuando el panel es bajo). Solo se pinta si el panel tiene alto para ella (`@media (min-height: 760px)`; se pensó en 700, y con 760 se midió sin solapes ni páginas más altas en las 17 medidas de la decisión 51): en un portátil bajo no empuja el lema;
- en el móvil, la franja roja fija se queda y un retrato circular de 88 px asoma por su borde inferior a la derecha (`MabelPortrait`, que no usaba nadie). El formulario reserva su alto (el `padding-top` del `<main>` crece lo que asoma), así que no tapa ningún campo; y `body` reserva lo mismo al desplazar hacia un campo enfocado. Con el móvil girado (`max-height: 500px`) no se pinta: no hay alto que darle.

- *Descartado*: el papel cálido en lugar del rojo (P08 original). El PO lo descartó (decisión 48).
- *Descartado*: un PNG con el retrato. Las capas ya están en `public/avatar/capasAvatar` y el retrato del modo voz las usa; un PNG sería una segunda Mabel que se desincroniza.

**D14.** La franja móvil es un `<header>` (DEF-22, axe `region` ×18). El lema de la columna lateral pasa a `<p>` y el título del formulario es el `<h1>` en Consentimiento, Rechazado, Requerido y Onboarding (DEF-23), como ya hacía Login.

### G9 · Defectos sueltos

- **DEF-06**: la cifra de la espera lleva `white-space: nowrap` y la fila puede bajar entera (`flex-wrap`).
- **DEF-07**: el compositor dice «Mabel está escribiendo…» mientras llega el saludo.
- **DEF-08**: en el detalle, las migas dicen «Inicio › Esta conversación» y dejan sitio al SOS (relleno a la derecha, en todos los anchos: a 768 también lo tapaban), y los datos de la conversación pasan a una columna bajo 560 px. Añadido al implementar: la propuesta pedía `auto-fit` con `minmax(150px, 1fr)`, que a 390 deja dos tarjetas arriba y una suelta abajo; en el móvil la página dejaba 60 px a la izquierda para el botón del menú y ahora arranca bajo los botones flotantes con todo el ancho (266 → 358 px de contenido a 390); y sin alto para las tres zonas (móvil, o menos de 620 px de alto) el artículo entero se desplaza con el pie pegado abajo, porque con la ficha fija, a 667 × 375, la conversación quedaba en cero (decisión 51).
- **DEF-07, consecuencia**: el interceptor de axios buscaba el cuadro del chat por un `placeholder` con «mensaje» para guardar el borrador ante un 401, y solo lo tenía el texto que se acorta. Ahora lo busca por su nombre accesible, «Mensaje para Mabel», y de paso vale con el texto de siempre, con el que el borrador se perdía (lo anotaba como pendiente `FRONTEND_COMPONENTS.md`).
- **DEF-17, al medir**: con 12 px dentro del grupo la barra ocupaba 387 px y a 390 tocaba los dos bordes de la pantalla (las etiquetas, más anchas que los círculos, fijan su anchura). Bajo 440 px los grupos se acercan (18 px, 10 dentro) y bajo 380 más (10 px, 8 dentro): nunca menos de 8 entre las dos etiquetas.
- **DEF-14**: `utils/guardianDeConversacion.ts` decide qué hacer cuando una conversación no se puede abrir (404, 403 o 422): aviso «No encontramos esa conversación» y a Inicio. Lo usan el chat, el modo voz y el cierre. Un fallo de red avisa con otro texto y también lleva a Inicio. El detalle conserva su `/403`.
- **DEF-17**: `--vc-gap-in` sube a 12 px en el móvil.
- **DEF-19**: «Iniciar sesión»; un diálogo enfocado como contenedor (`tabindex="-1"`) no dibuja el anillo del navegador (`[role='dialog']:focus-visible { outline: none }`). Sus controles siguen dibujando el suyo.
- **DEF-20**: «Ir a Cuenta» lleva `aria-label` distinto en cada fila.
- **DEF-21**: el menú de una conversación de la barra lateral se abre **en el flujo**, bajo la fila, en vez de flotar encima de las vecinas. axe marcaba las filas vecinas tapadas a medias (18 × 54 px y 243 × 16,5 px libres). La propuesta pedía `minHeight: 32` en los elementos del menú, pero lo que fallaba no era el menú sino lo que tapaba.

### G10 · La voz de Mabel (decisión 24, DEF-12)

**D15.** `utils/vozDeMabel.ts` exporta `elegirVoz(voces)` y `crearEnunciado(texto)` (idioma `es-CO`, velocidad 0,95, tono 1, la voz elegida). La usan `useTts` y «Probar voz»: una regla, un sonido.

Orden: (1) voces en español cuyo nombre está en la lista de voces femeninas conocidas y no en la de masculinas, primero de Colombia, luego del resto de Latinoamérica, luego de España, y dentro de cada grupo las de calidad («natural», «neural», «online», «premium», «mejorada») antes que las robóticas (Flo, Sandy, Shelley); (2) si no hay ninguna conocida, la regla de antes sobre las que no son masculinas conocidas; (3) la regla de antes sobre todas. Los nombres se comparan sin tildes y por palabra («Helena» no casa con «Elena», y da igual porque las dos son femeninas).

- *Descartado*: elegir por `voice.gender`. No existe en la Web Speech API.
- *Descartado*: dejar elegir. La decisión 24 dice sin selector.

`playTts(texto, alHablar)` y `beginStream(alHablar)` pierden el parámetro de la voz. El cliente deja de leer y de escribir `tts_voice` (`Chat`, `Settings`, `Onboarding`) y Ajustes deja de reenviar `preferred_chat_mode`, que no tiene control. La columna se queda (Non-Goals).

Se aparta de la propuesta (§3.1) en una cosa: `PreferencesData.tts_voice` se queda en el tipo del store, con un comentario que dice que es inerte. Describe lo que el servidor devuelve, que sigue llevándolo, y quitarlo obligaba a tocar seis pruebas que construyen preferencias completas sin ganar nada. Añadido al implementar: la lista de voces femeninas y masculinas recoge las «Online (Natural)» de Edge por país (una de cada por país), las de Windows, las de macOS e iOS y las de Eloquence; y el trinquete de ortografía marcaba el literal «google espanol» (sin tilde), así que se compara contra `normalizar('Google español')`.

### G11 · Las preferencias retiradas (decisiones 25 y 49)

**D16.** Fuera de la interfaz: la sección latente de Accesibilidad de Ajustes, el interruptor «Resaltar palabras en el chat» (Ajustes y onboarding) y los campos latentes `contrast` y `font_size` del onboarding. Con ellos, `ui/Segmented.tsx` y `ui/NativeSelect.tsx` se quedan sin uso y se borran (el check-in tiene su copia local de `Segmented`).

**D17.** El resaltado de palabras queda siempre encendido en el chat (opción a, decisión 49): `Chat.tsx` deja de leer `subtitles`. Es lo que ya veía todo estudiante que no tocó el interruptor.

**D18.** `UpdatePreferencesRequest` quita `contrast`, `font_size` y `subtitles` de `accessibility` al validar. Las demás claves pasan como siempre (`test_voice_coercion.py`).

- *Descartado*: confiar solo en la migración. La app es una PWA y un cliente con el código anterior en caché las volvería a escribir (`persistirVoz` las copiaba de la fila al guardar). Sin esto, «Mis datos» enseñaría al estudiante una preferencia que ya no existe.

**D19.** La migración `017_preferencias_retiradas` (solo datos, sin esquema): `UPDATE preferences SET accessibility = accessibility - 'contrast' - 'font_size' - 'subtitles'` en las filas cuya `accessibility` es un objeto con alguna de las tres. Idempotente, y no toca las filas sin esas claves ni las de `accessibility` nulo. Al implementar: la presencia se mira con `->` (`IS NOT NULL`) y no con `?|`, para que la sentencia no lleve signos de interrogación, que algunos controladores toman por parámetros; y el identificador se acortó de `016_quitar_preferencias_retiradas` (33 caracteres) a `017_preferencias_retiradas`, porque `alembic_version.version_num` es `VARCHAR(32)`: el ensayo con Alembic en una base desechable falló al escribir la versión, y en producción habría tumbado el arranque. Una prueba nueva impide que vuelva a pasar con cualquier migración. La bajada no repone nada: los valores retirados no tenían efecto, y reponerlos con un valor inventado sería peor. Pasa por el skill `database-schema-designer` y se prueba contra PostgreSQL (`tests/postgres/`), con el cerrojo `pg.lock`. En producción corre sola al desplegar; el ensayo de antes y la comprobación de después son un recuento de solo lectura (§Validación).

### G12 · Fase 9 (decisión 3)

**D20.** `CLAUDE.md`, `docs/FASES_IMPLEMENTACION.md` y `docs/FASE_9_AVATAR_3D_SPEC.md` dicen que la fase 9 se cerró como decisión de diseño: el avatar 2D por capas es el definitivo, y el documento del 3D queda como histórico.

### G13 · La matriz de la decisión 51

**D21.** `e2e/responsive-del-estudiante.spec.ts` abre cada pantalla y estado una vez por modo y recorre los 17 tamaños cambiando el viewport; una prueba por pantalla y modo, con la fixture común (`./fixtures`). Cuatro modos: normal; instalada (`display-mode: standalone`); instalada con muesca (`--safe-top: 47px` y `--safe-bottom: 34px` en vertical, `--safe-left`/`--safe-right: 47px` y `--safe-bottom: 21px` en horizontal, forzadas en `:root`, que es como lo pidió el PO); y la misma muesca en el navegador, sin instalar, donde la banda de la muesca no se pinta (CR-C3) pero los botones flotantes sí bajan con `--safe-top`. Al implementar (2026-10-18): CDP `Emulation.setEmulatedMedia` con `display-mode` se acepta y no hace nada (con el Chromium de Playwright, 153, `matchMedia('(display-mode: standalone)')` seguía en falso); la prueba emula la aplicación instalada desde la página, reescribiendo las consultas de las hojas según llegan y la respuesta de `matchMedia`, y comprueba que surtió efecto antes de medir. Mide sin mirar:

- **sin desplazamiento horizontal**: ni el documento, ni `body`, ni ningún contenedor desplazable de la página es más ancho que la pantalla (las filas que se deslizan a propósito, como las sugerencias de Inicio, se declaran);
- **lo que se ve**: cada rectángulo se recorta por los contenedores que no dejan ver lo que se sale (un control más abajo en una lista que se desplaza tiene su rectángulo donde no se ve, encima del pie del diálogo); el texto solo para lectores de pantalla (1 × 1 px, recortado) no cuenta;
- **nada pisa a nada**: dos controles no comparten 24 px² o más, el criterio de `buscarSolapamientos`, salvo lo que pasa por debajo de una barra pegada o fija y sale de ella al llevarlo a la vista (el pie del check-in va encima de las preguntas a propósito); el SOS se comprueba con `elementFromPoint` en su centro y en el medio de cada borde (en las esquinas no: es una píldora, y el navegador respeta el radio);
- **nada inalcanzable**: con cada contenedor arriba del todo, nada empieza por encima de él; al fondo, el último control de ese contenedor queda dentro de la pantalla; un `overflow: hidden` no esconde controles; y ningún control, llevado a la vista como al enfocarlo con el tabulador (`scrollIntoView`, lo más cerca posible), queda bajo una barra pegada o fija ancha (WCAG 2.4.11; uno más alto que el sitio que deja la barra solo falla si queda tapado del todo);
- **sin texto cortado**: ningún elemento con texto recorta su contenido sin puntos suspensivos declarados;
- **zonas táctiles**: todo control visible mide al menos 24 × 24 px (o tiene su capa de 24 px, como mide `medirZonaPulsable`), salvo la excepción de espacio de WCAG 2.5.8 (el círculo de 24 px centrado en él no toca otro control) y los enlaces dentro de una frase.

**D22.** WebKit: el repositorio no lo declara ni está instalado (`~/Library/Caches/ms-playwright` solo tiene Chromium). No se instala; la e2e corre en Chromium.

### G14 · El turno fallido en la conversación (P01)

**D23.** Depende de B1 (texto común de los avisos de turno sin respuesta que recuerda el SOS, B4). Se diseña al traer B1: el aviso vive en el hilo bajo el mensaje del estudiante, con el texto común de B1, «Reintentar» y «Escribir otra cosa», y sin aviso flotante. «Reintentar» no puede duplicar un turno que el servidor ya guardó: con historial, el mensaje del estudiante ya está en la base y reintentar no lo vuelve a crear; sin historial, el turno firmado (`firma_usuario` del `error`) ya está en el contexto y reintentar no lo añade dos veces. Ver el grupo 14 de `tasks.md`.

Al implementar (2026-10-18), con B1 y C1 ya en la base: el cliente no puede saber por su cuenta si el servidor guardó el mensaje, así que el reintento lo decide el servidor. `SendMessageRequest.reintento`: si el último turno que el servidor conoce —el último mensaje guardado, con historial; el último turno firmado del contexto, sin él— es este mismo mensaje del estudiante sin respuesta, lo responde sin guardarlo ni repetirlo, y sin volver a pasarlo por el filtro previo (lo mira con `hay_riesgo`, que no registra, para que un turno siga dejando como mucho un evento). Con historial, si los dos últimos son el mensaje y su respuesta (la conexión se cortó justo después de guardarla), entrega esa respuesta sin llamar al modelo. Cualquier otro caso es un mensaje nuevo. Riesgo que queda: sin historial y con la conexión cortada antes del cierre, el mensaje no trae firma; el reintento va como mensaje nuevo (una sola vez en el contexto) y el filtro previo lo mira otra vez, y si casa con el vocabulario de riesgo, deja un segundo evento. (Cerrado el 2026-11-01, D25: la firma es lo primero del stream, y el filtro ya no se mira con `hay_riesgo`.)

**D25.** La revisión de código del lado del estudiante (2026-11-01) cerró lo que el reintento dejaba abierto, con las decisiones del orquestador:

- *El reintento vuelve a pedir el panel, sin escribir otra fila.* Si la conexión caía antes de que llegara el primer aviso de riesgo, el panel no se abría nunca en ese turno: se prefiere que se abra otra vez. La lectura es `GuardrailsService.leer_riesgo`, de la que `pre_filter` es la misma lectura más la fila y `hay_riesgo` la misma sin el umbral, para que no puedan divergir. Sustituye a mirar con `hay_riesgo`, que tampoco daba las claves y dejaba exenta de la segunda capa una pregunta informativa que sí las tenía.
- *La respuesta guardada pide el panel como lo pidió su cierre.* El cierre anota `meta.panel_sos: true`, un booleano sin texto, porque las líneas que un corte se llevó ya no están en lo guardado. Se comprobó que ninguna salida del administrador lee `messages.meta`: las únicas lecturas son `Message.meta["greeting"]`, en filtros. A una fila de antes de esta anotación se le sigue mirando la respuesta con los filtros, sin registrar, con las claves del mensaje.
- *Sin historial, la firma es lo primero del stream, justo después del prefiltro y antes del aviso de riesgo.* `done` y `error` también la traen, pero tras un corte no llega ninguno. Va detrás del prefiltro porque un reintento firmado ya no pasa por él: delante, un corte en ese instante dejaría un turno de riesgo firmado y sin ninguna fila. Un cliente en caché que no la conozca la ignora: su analizador solo mira `risk_detected`, `token`, `done` y `error`.
- *Un reintento que encuentra su respuesta entre las que el cliente ya tenía es un mensaje nuevo* (`ultima_respuesta_conocida`). Con B2, un «sí» que no llegó recibiría la respuesta al «sí» anterior. Es texto y no UUID: sin historial el cliente no tiene un id del servidor, y un 422 costaría el mensaje.
- *Un stream que termina sin su cierre también es un turno sin respuesta.* No estaba en la revisión: se encontró al arreglar B2 y B3. `reader.read()` termina sin error y sin `done` ni `error` si la conexión se cierra limpiamente, y el indicador y el cuadro se quedaban como estaban para siempre.

### G14.bis · Lo que anuncia apagar el historial lo dice el servidor

**D26.** El diálogo deducía lo que iba a pasar del alcance que le daba `GET /users/me/consent-status`, una vez por montaje de Ajustes, y fallaba de dos formas: quien reducía a «Solo para acompañarte» leía «No se borran», y el servidor hacía `DELETE`, un borrado irreversible anunciado como reversible; y con una versión nueva publicada ese alcance no llega, el diálogo decía «Se borran para siempre» y el servidor ocultaba, porque decide con el último consentimiento no revocado de cualquier versión. Ahora la decisión es una, `HistoryService.que_hara_apagar_el_historial`, que usan `apply_history_toggle_off` y esa ruta (`al_apagar_historial`, con los valores de `behavior`), y el diálogo se pinta con ella. Ajustes la pide cada vez que se abre y tras reducir el alcance; hasta que responde, no deja confirmar, y una respuesta vieja no pisa a una nueva. Una respuesta sin el campo cuenta como fallo, no se deduce del alcance. `scope` no cambia de significado, y solo sirve para nombrarlo. **Los textos no cambian** (decisión 71). Va en la ruta y no en `ConsentService.get_consent_status`, que corre en cada petición por `require_consent`.

- *Descartado*: que `scope` llegue en todos los estados. Lo leen otras pantallas, y seguiría habiendo dos sitios que deciden.

### G15 · La sorpresa del saludo (decisión 60), retirada

**D24.** La decisión 60 conectó al saludo el estado de sorpresa de `LayeredMabelAvatar`, que nada activaba: Mabel ponía cara de sorpresa 1,6 s al saludar, en el chat, en su panel lateral y en el modo voz (`hooks/useSorpresaDelSaludo.ts`). El mismo día, el 2026-10-18, el PO la retiró por completo («no me gustó la cara sorprendida, retírala por completo»): fuera la conexión al saludo, el hook, el estado del avatar con su boca `Sorpresa.svg` (no la usaba ningún otro estado), su CSS, su texto en la píldora de estado, sus pruebas y su documentación. Al saludar, Mabel se queda en su estado normal. La regla del malestar (`llegaConMalestar`), que vivía en el hook, se queda en `utils/malestarDelCheckin.ts`: la usa la calma del chat.

## Risks / Trade-offs

- **[La voz femenina por nombre]** → sin comprobar en aparato real (decisión 23). Si un navegador no expone ninguna voz conocida, se queda la regla de antes: no hay silencio ni error.
- **[El menú de la cabecera en el móvil]** → el modo voz deja de estar a un toque (era el riesgo de P04). Se acepta con P04; la e2e `cabecera-comun` lo cubre en el menú.
- **[La variable de la cabecera]** → si `SessionHeader` no la quitara al desmontarse, los avisos de Inicio quedarían bajos para siempre. La prueba lo fija (D1E-M2).
- **[La 017 en producción]** → un `UPDATE` sobre decenas de filas; sin bloqueo largo. Si se revierte el código, las claves no vuelven, y no hacía falta: no tenían efecto.
- **[El retrato de la entrada]** → diez capas SVG más en la primera pantalla. Las mismas que ya precarga Inicio; en el móvil son 88 px.
- **[Un reintento sin historial cuyo primer intento terminó]** → riesgo aceptado (decisión del orquestador, 2026-11-01). Si el primer intento terminó y solo se perdió su cierre, el servidor no sabe que ya respondió: al reintentar genera otra respuesta y, si el mensaje no tenía clave, el posfiltro o la derivación pueden sumar un evento. Sin historial no hay nada guardado con qué compararlo.
- **[La firma después del prefiltro]** → si el evento ya está escrito y la conexión se corta antes de que la firma llegue, el reintento cuenta como mensaje nuevo y deja una segunda fila. Se acepta: una fila de más es mejor que un turno de riesgo sin ninguna, que es lo que pasaría con la firma por delante.
- **[Un `fetch` colgado en el envío]** → `sendMessage` no tiene tope: el servidor late cada 15 s y corta a los 225 s, pero una red que se traga los paquetes deja el indicador encendido hasta que el navegador se rinda. La revisión solo pedía las lecturas, y un tope ahí necesitaría `AbortController`.
- **[P05 en las e2e]** → las que buscan «Nueva sesión» o «¿Finalizar sesión?» se actualizan en el mismo commit.

## Migration Plan

1. Antes de desplegar, de solo lectura: `SELECT count(*) FROM preferences WHERE accessibility ?| array['contrast','font_size','subtitles'];` (cuántas filas tocará).
2. Despliegue: `alembic upgrade head` la aplica sola.
3. Después: el mismo recuento da 0, `alembic_version` dice `017_preferencias_retiradas`, y una cuenta conserva sus tres interruptores de voz.
4. Vuelta atrás: revertir el código no obliga a bajar la 016; bajarla no repone nada.

## Validación

Mutaciones (`MUTAR_REPO`, `mutar.py`), cada una con la prueba que la caza:

| Id | Qué rompe | Prueba que cae |
|---|---|---|
| D1E-M1 | los avisos vuelven a ignorar la cabecera | `aviso-bajo-la-cabecera.test.tsx` |
| D1E-M2 | la cabecera no quita su variable al desmontarse | `aviso-bajo-la-cabecera.test.tsx` |
| D1E-M3 | vuelve el glifo «✗» en el aviso de error | `aviso-bajo-la-cabecera.test.tsx` |
| D1E-M4 | Inicio vuelve a centrar con `justify-content` | `inicio-en-el-movil.test.tsx` |
| D1E-M5 | el contador del check-in deja de contar el sueño por horas | `checkin-barra-fija.test.tsx` |
| D1E-M6 | la cabecera compacta vuelve a pintar el botón del modo voz fuera del menú | `cabecera-en-una-fila.test.tsx` |
| D1E-M7 | «Finalizar sesión» vuelve al menú | `vocabulario-del-estudiante.test.ts` |
| D1E-M8 | el diálogo de ocultar vuelve a imprimir `uso_mejora_anon` | `ocultar-historial.test.tsx` |
| D1E-M9 | con el alcance sin comprobar vuelve a dejar confirmar | `ocultar-historial.test.tsx` |
| D1E-M10 | «Ver mis datos» vuelve a enseñar las claves | `mis-datos-legibles.test.tsx` |
| D1E-M11 | el guardián deja de avisar ante un 404 | `guardian-de-conversacion.test.ts` |
| D1E-M12 | `elegirVoz` deja de preferir la femenina | `voz-de-mabel.test.ts` |
| D1E-M13 | «Probar voz» vuelve a elegir con su propia regla | `voz-de-mabel.test.ts` |
| D1E-M14 | el chat vuelve a leer `subtitles` | `resaltado-siempre.test.tsx` |
| D1E-M15 | `PUT /preferences` vuelve a guardar `subtitles` | `test_preferencias_retiradas.py` |
| D1E-M16 | la migración deja de quitar `font_size` | `test_preferencias_retiradas.py` |
| D1E-M17 | la franja móvil de la entrada vuelve a ser un `div` | `entrada-con-mabel.test.tsx` |
| D1E-M18 | el retrato de la entrada deja de ser decorativo | `entrada-con-mabel.test.tsx` |
| D1E-M19 | el menú de una conversación vuelve a flotar | `menu-de-conversacion.test.tsx` |

Se añaden las que pida cada guarda nueva al implementar. Las e2e nuevas (DEF-01, DEF-02 y la matriz) se corren con el protocolo del cerrojo; el orquestador corre la serie entera al integrar.
