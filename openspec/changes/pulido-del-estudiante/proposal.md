## Why

D1 (`pulido-de-la-interfaz`, decisiones 22 y 43) revisó todas las pantallas del estudiante y propuso un lote con capturas del antes y la propuesta (`PROPUESTA_D1.md`, 2026-10-17). El PO lo aprobó el mismo día (decisión 48) y añadió dos cosas: el resaltado de palabras queda siempre encendido en el chat (decisión 49) y toda pantalla del estudiante tiene que verse bien en cualquier tamaño, también instalada como app y con muesca (decisión 51). Este cambio es la mitad del estudiante de D1; la del panel la hace otro equipo (decisión 50).

Lo que sale de la revisión, del lado del estudiante:

- **Lo que afecta a quien llega con malestar** (prioridad A):
  - DEF-01: en el chat del móvil, el aviso rojo de un turno fallido tapa el botón SOS mientras dura (1 177 px² medidos a 390 y a 320 px). Los avisos arrancan a 64 px y la cabecera mide 105.
  - DEF-02: Inicio en el móvil queda 84 px por encima del borde y no se puede desplazar hasta allí (242 px a 320 × 568): la cabeza de Mabel se corta.
  - DEF-04 y DEF-05: «Ver mis datos» enseña las claves internas (`display_name`, `uso_mejora_anon`), fechas ISO y JSON; el diálogo de ocultar el historial imprime `uso_mejora_anon` en una pastilla de código. Es lo que lee un estudiante que ejerce su derecho de acceso (Ley 1581).
- **Lo que estorba** (M) y **el pulido** (B): DEF-06, 07, 08, 12, 14, 16, 17, 18, 19, 20, 21, 22 y 23. Los del panel (DEF-03, 09, 10, 11, 13, 15 y 24) son de `D1-panel`; DEF-25 va a otro cambio.
- **Las siete propuestas aprobadas**: P01 a P07, y P08 en la variante del PO (P08b).
- **Lo ya decidido**: la voz femenina por defecto y sin selector (24), retirar las tres preferencias a medias (25) con el resaltado siempre encendido (49), y cerrar la fase 9 en la documentación (3).

Decisiones del PO que aplica (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §2): 3 (2026-10-13), 22, 23, 24 y 25 (2026-10-13), 43 (2026-10-17), 48 y 49 (2026-10-17) y 51 (2026-10-17, transmitida por el orquestador durante el trabajo).

Bloque D del plan de cierre (§4): `D1 pulido-de-la-interfaz`, mitad del estudiante. Va después de A4 (sesiones), B2 (saludo con latido) y B3 (resumen diario), que ya están en `release/testing`, y **P01 va después de B1** (`deteccion-en-dos-capas`, con el texto común de los avisos de turno sin respuesta, B4): se construye sobre ese texto.

## What Changes

- **El SOS nunca queda tapado (DEF-01).** La cabecera de la conversación publica su borde inferior y los avisos empiezan debajo. En el panel los avisos no se mueven.
- **El turno fallido vive en la conversación (P01).** El aviso deja de ser un rojo que se va a los cuatro segundos: queda bajo el mensaje del estudiante, dice si su mensaje se guardó, recuerda el SOS y ofrece «Reintentar» y «Escribir otra cosa». Reintentar no duplica un turno que el servidor ya guardó, con historial y sin él.
- **Inicio en el móvil (DEF-02, P02).** El contenido arranca arriba cuando no cabe; el retrato baja al 72 % y las cuatro sugerencias van en una fila que se desliza.
- **Check-in (P03).** La barra de acciones se queda a la vista con «N de 7 respondidas · todas son opcionales». La tarjeta de Inicio deja de decir «Tres preguntas»: son siete.
- **Cabecera del chat en el móvil, en una fila (P04, DEF-16).** Menú, escudo, título, SOS y ⋮. El modo voz, «Cómo llegaste» y cambiar el nombre pasan al menú ⋮. El punto de estado deja de tapar la «B» del escudo.
- **«Conversación», no «sesión» (P05).** En todo lo que ve el estudiante, menos donde «sesión» es la de la cuenta («Iniciar sesión», «Cerrar sesión», «Sesión expirada»). El panel y el código no cambian.
- **Ocultar el historial (P06, DEF-05).** Dos textos cortos y exactos frente a lo que hace el servidor, uno por variante: «También para el estudio de la universidad» oculta y «Solo para acompañarte» borra de verdad. Con el consentimiento sin comprobar, el diálogo no deja confirmar. Los textos van en un commit propio para que el PO los lea antes de desplegar.
- **Pestañas de Ajustes en el móvil (P07).** Cuatro columnas de icono sobre etiqueta, sin deslizar.
- **La entrada (P08b).** Las diez pantallas de `AuthShell` conservan el rojo UMB y ganan a Mabel: en escritorio, una lámina de papel con Mabel a lápiz prendida al panel rojo; en el móvil, un retrato circular que asoma por el borde de la franja roja. Decorativo y sin tapar nada a 320 px.
- **Defectos sueltos.** La cuenta atrás y «suele tardar…» no se parten (DEF-06); el compositor dice «Mabel está escribiendo…» (DEF-07); el detalle de una conversación en el móvil (DEF-08); un enlace a una conversación ajena o inexistente avisa y lleva a Inicio en el chat, la voz y el cierre (DEF-14); los controles del modo voz respiran (DEF-17); los avisos con iconos y no con glifos (DEF-18); «Iniciar sesión» y sin anillo azul en «Sesión expirada» (DEF-19); dos botones con nombres distintos en Mis datos (DEF-20); el menú de una conversación sin tapar a medias las filas vecinas (DEF-21); la franja móvil de la entrada es un `<header>` y cada pantalla tiene su `h1` (DEF-22 y DEF-23).
- **La voz (decisión 24, DEF-12).** Una sola función, `elegirVoz`, elige la voz para la reproducción y para «Probar voz»: femenina conocida en español primero (Colombia, luego Latinoamérica, luego España), la regla de antes después. El cliente deja de leer y de escribir `tts_voice`.
- **Accesibilidad a medias, fuera (decisiones 25 y 49).** Desaparecen alto contraste, tamaño de letra y el interruptor de subtítulos, en Ajustes y en el onboarding. El resaltado de la palabra que dice Mabel queda siempre encendido en el chat, como en el modo voz. Una migración de solo datos (`016`) quita `contrast`, `font_size` y `subtitles` de `preferences.accessibility`, y `PUT /preferences` deja de guardarlas aunque un cliente viejo las mande.
- **Fase 9 cerrada (decisión 3).** El avatar 2D por capas es el definitivo; la documentación lo dice como decisión de diseño.
- **Toda pantalla del estudiante, en cualquier tamaño (decisión 51).** Una e2e recorre las pantallas y sus estados en 17 tamaños (móvil vertical y horizontal, tableta, portátil y escritorio), instalada como app y con muesca, y mide: sin desplazamiento horizontal, sin solapes (nada encima del SOS), sin texto cortado ni contenido inalcanzable, y zonas táctiles de 24 px. Lo que encuentre se arregla aquí.

## Capabilities

### New Capabilities

- `interfaz-del-estudiante`: cómo se ve y se usa cada pantalla del estudiante en cualquier tamaño; el SOS a la vista; el turno fallido; Inicio, check-in, cabecera, Ajustes y la entrada.
- `voz-de-mabel`: una sola regla de voz, femenina por defecto, y el resaltado siempre encendido en el chat.
- `preferencias-del-estudiante`: las preferencias retiradas no se muestran, no se guardan y se borran de las filas que las tenían.

### Modified Capabilities

Solo requisitos añadidos (ADDED), sin reescribir los existentes:

- `textos-para-el-usuario`: «conversación» en lo que ve el estudiante; «Mis datos» rotulado en español.
- `historial-opcional`: el diálogo de ocultar el historial dice lo que hará el servidor.
- `accesibilidad-estudiante`: la entrada con su `header` y su `h1`; el menú de una conversación sin zonas tapadas a medias; nombres distintos para botones distintos; sin anillo del navegador en un diálogo enfocado.

## Impact

- **Frontend** (solo el lado del estudiante y los componentes compartidos que se dicen):
  - páginas: `Home`, `CheckIn`, `Chat`, `Voice`, `SessionEnd`, `SessionDetail`, `Settings`, `Onboarding`, `Consent`, `ConsentRejected`, `ConsentRequired`, `Landing`, `Login`, `Register`, `ForgotPassword`, `ResetPassword` y `AccessDenied`;
  - componentes: `auth/AuthShell`, `chat/SessionHeader` (y su CSS), `chat/StreamingIndicator`, `chat/LlmStatusChip`, `chat/CheckinContextPopover`, `chat/SessionSearchModal`, `layout/StudentSidebarV3`, `settings/ConfirmHideHistoryModal`, `settings/ArcoExportModal` y `settings/primitives/SettingsNavItem`;
  - compartidos con el panel, que se ven igual allí salvo lo que dice: `ui/Toast` (iconos, DEF-18, en todas partes con el visto bueno del orquestador) y `ui/SessionExpiredModal` (DEF-19, en todas partes); `index.css` (reglas del estudiante: voz, Ajustes, foco de los diálogos);
  - se borran `ui/Segmented.tsx` y `ui/NativeSelect.tsx`, que nadie usa tras las decisiones 24 y 25;
  - nuevos: `utils/vozDeMabel.ts` (la regla de voz), `utils/guardianDeConversacion.ts` (DEF-14), `constants/alcanceDelConsentimiento.ts` (los rótulos del alcance para el estudiante) y el retrato decorativo de la entrada.
- **Backend**: `schemas/preferences.py` (`PUT /preferences` deja de guardar las claves retiradas) y la migración de solo datos `016_quitar_preferencias_retiradas.py`. Ninguna ruta nueva, ningún cambio de esquema.
- **Pruebas**: vitest de cada arreglo; pytest del esquema y de la migración (y contra PostgreSQL); e2e nuevas para DEF-01, DEF-02 y la matriz de la decisión 51; las e2e que buscan textos que cambian («Nueva sesión», «¿Finalizar sesión?», el interruptor de resaltar) se actualizan.
- **Documentación**: `docs/FRONTEND_COMPONENTS.md`, `docs/INTERFACES_MVP.md`, `docs/API_REFERENCE.md`, `docs/DB_SCHEMA.md`, `docs/FASES_IMPLEMENTACION.md`, `docs/FASE_9_AVATAR_3D_SPEC.md`, `docs/DEPLOY_RUNBOOK.md` (la 016) y `CLAUDE.md` (voz, accesibilidad, fase 9).
- **Producción**: la 016 corre sola al desplegar (`alembic upgrade head` en el arranque del servicio web). Es un `UPDATE` idempotente sobre `preferences`, sin bloqueo largo (decenas de filas).

## Qué NO se hace

- **El panel.** Nada de `pages/admin/`, `components/admin/` ni `AdminLayout` (es de `D1-panel`). En lo compartido, el panel cambia solo en lo que el orquestador aprobó: los iconos de los avisos (DEF-18) y el texto y el foco de «Sesión expirada» (DEF-19).
- **El nombre del dato.** `session`, `sessions`, `/session/:id/…` y los identificadores siguen como están: P05 cambia lo que lee el estudiante, no el código.
- **La columna `tts_voice`.** Se deja inerte, sin migración de esquema (§3.1 de la propuesta): quitarla rompe exportaciones antiguas y no la pide nadie. «Mis datos» la sigue enseñando solo si una cuenta guardó algún valor.
- **Un selector de voz o un avatar 3D.** Las decisiones 24 y 3 los descartan.
- **Comprobaciones en aparato real** (decisión 23): la voz femenina se elige por nombre y queda sin comprobar en un teléfono; WebKit no está instalado en esta máquina y el repositorio solo declara Chromium, así que la matriz corre en Chromium.
- **DEF-25**, que va a otro cambio.
