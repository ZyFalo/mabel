> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

## 1. Verificar contra el código de hoy (`release/testing` = `d7f35b4`)

- [x] 1.1 DEF-01: `components/ui/Toast.tsx:48-49` arranca en `--header-height + --safe-top + 8px`; `components/chat/SessionHeader.tsx:141` pone la cabecera compacta en columna (dos filas). Sigue igual
- [x] 1.2 DEF-02: `pages/Home.tsx:246-252`, `justifyContent: 'center'` en la columna que se desplaza. `pages/SessionEnd.tsx:108-115` tiene lo mismo (añadido)
- [x] 1.3 DEF-04: `components/settings/ArcoExportModal.tsx:101-117` pinta `Object.entries` con las claves crudas y `JSON.stringify`. DEF-05: `components/settings/ConfirmHideHistoryModal.tsx:163` imprime el alcance crudo
- [x] 1.4 DEF-06: `components/chat/StreamingIndicator.tsx:79-92`, la cifra sin `nowrap`. DEF-07: `pages/Chat.tsx:1233`. DEF-08: `pages/SessionDetail.tsx:221-253` (migas) y `:300-331` (tres columnas fijas)
- [x] 1.5 DEF-12: `pages/Settings.tsx:509-514` frente a `hooks/useTts.ts:74-94`. DEF-14: `pages/Chat.tsx:367-374` vuelve a Inicio sin aviso; `pages/Voice.tsx:291-294` se queda con «No se pudo cargar la sesión»; `pages/SessionEnd.tsx:50-56` no mira el error
- [x] 1.6 DEF-16: `SessionHeader.tsx:171`. DEF-17: `index.css:1296`. DEF-18: `Toast.tsx:4-9` y `:63-76`. DEF-19: `ui/SessionExpiredModal.tsx:123` y `index.css:511-523`. DEF-20: `Settings.tsx:1307` y `:1311`
- [x] 1.7 DEF-21: `layout/StudentSidebarV3.tsx:429-494`, el menú absoluto sobre las filas vecinas. DEF-22: `auth/AuthShell.tsx:155-184`. DEF-23: `pages/Consent.tsx:178`, `Onboarding.tsx:197`, `ConsentRejected.tsx:20`, `ConsentRequired.tsx:79`
- [x] 1.8 Las decisiones 24 y 25: `tts_voice` en `Chat.tsx:154`, `Settings.tsx:145`, `Onboarding.tsx:51`, `stores/preferencesStore.ts:8`; `subtitles` en `Chat.tsx:153`, `Settings.tsx:144`, `Onboarding.tsx:45`; `AccesibilidadSection` latente en `Settings.tsx:931-976`
- [x] 1.9 Líneas base, ya sobre B1 (`release/testing` = `114b404`, 2026-10-17): pytest 2875 (33 saltadas, 25 xfail); vitest 727 en 71 archivos; eslint 18 avisos; tsc sin errores. Sobre `d7f35b4` eran 2701 y 719

## 2. Avisos y SOS (G1: DEF-01, DEF-18)

- [x] 2.1 Prueba: el contenedor de avisos usa el borde de la cabecera; la cabecera lo publica y lo quita; el aviso de error lleva un icono SVG y no «✗» (`components/ui/__pruebas__/aviso-bajo-la-cabecera.test.tsx`, 4). Caían las cuatro con el código de antes (2026-10-17)
- [x] 2.2 `SessionHeader` publica `--borde-cabecera-de-pagina`; `Toast` arranca bajo él y usa iconos de lucide (2026-10-17)
- [x] 2.3 e2e `aviso-sobre-sos.spec.ts`: con un aviso abierto en el chat del móvil (390 y 320), el SOS no queda tapado. Con el cerrojo, 2 de 2, después de mirar el centro del SOS y el medio de cada borde en vez de las esquinas: es una píldora, y en una esquina el navegador encuentra lo de detrás (2026-10-18)
- [x] 2.4 Mutaciones D1E-M1, D1E-M2 y D1E-M3: caen las tres (2026-10-17)

## 3. Defectos de maquetación (DEF-02, 06, 07, 08, 16, 17)

- [x] 3.1 Inicio y el cierre con `margin: auto 0`; la cifra de la espera sin partir; «Mabel está escribiendo…» (y el borrador ante un 401, que se buscaba por ese texto: ahora por la etiqueta del cuadro); el detalle en el móvil (migas, datos en una columna bajo 560 px, la página sin el apartado de 60 px y, sin alto, desplazándose entera); los controles de voz por tramos de ancho. El punto de estado (DEF-16) va con P04, que rehace esa cabecera (2026-10-17)
- [x] 3.2 Pruebas `pages/__pruebas__/maquetacion-del-movil.test.tsx` (9, caían las siete primeras) y `errores-de-sesion.test.ts` al día; e2e `inicio-sin-recorte.spec.ts` (390 × 844 y 320 × 568), escrita
- [x] 3.3 Mutaciones D1E-M4, M4b (el cierre), M4c (la cifra), M4d (el detalle sin alto) y M4e (los controles de voz): caen las cinco (2026-10-17)

## 4. Accesibilidad (DEF-19, 20, 21, 22, 23)

- [x] 4.1 «Iniciar sesión» y sin anillo del navegador en el diálogo enfocado (clase `dialogo-sin-anillo` en los diálogos del estudiante y en «Sesión expirada»; no en el panel); `aria-label` distintos en los dos «Ir a Cuenta»; menú de conversación en el flujo; `<header>` en la franja móvil; `h1` en el formulario de las cuatro pantallas, con lo que colgaba de él un nivel más arriba (2026-10-17)
- [x] 4.2 Pruebas: `pages/__pruebas__/entrada-en-el-movil.test.tsx` (13: el `header` y, por pantalla, un `h1` en `<main>`, sin saltos y axe; caían cinco), `components/layout/__pruebas__/menu-de-conversacion.test.tsx` (1), `components/ui/__pruebas__/sesion-expirada.test.tsx` (2) y `components/settings/__pruebas__/mis-datos-legibles.test.tsx` (DEF-20)
- [x] 4.3 Mutaciones D1E-M17 (la franja vuelve a `div`), M19 (el menú vuelve a flotar), M20 («Ir al login»), M21 (vuelve el anillo), M22 (un «Ir a Cuenta» sin nombre propio) y M23 (dos `h1`): caen las seis (2026-10-17)

## 5. «Mis datos» legible y el alcance con su nombre (DEF-04, DEF-05)

- [x] 5.1 `constants/alcanceDelConsentimiento.ts` con los rótulos de `Consent.tsx`, que pasa a leerlos de ahí (2026-10-17)
- [x] 5.2 `ArcoExportModal`: cada campo rotulado, fecha larga, «Sí/No/—», el alcance con su nombre, los tres interruptores de voz; un dato sin nombre se pinta con su clave; el archivo descargado conserva las claves (2026-10-17)
- [x] 5.3 `ConfirmHideHistoryModal` nombra el alcance con su rótulo (DEF-05; el texto completo es P06) (2026-10-17)
- [x] 5.4 Pruebas `mis-datos-legibles.test.tsx` (6; caían las cuatro de DEF-04 y DEF-05); mutaciones D1E-M10, M10b y M10c: caen las tres (2026-10-17)

## 6. Enlace a una conversación que no existe (DEF-14)

- [x] 6.1 Prueba `utils/__pruebas__/guardian-de-conversacion.test.tsx` (9: 404, 403, 422, red, 401 y el 403 del consentimiento, y en las tres pantallas; caían las tres pantallas) (2026-10-17)
- [x] 6.2 `utils/guardianDeConversacion.ts`, usado por Chat, Voz y el cierre (que antes ni atendía el fallo) (2026-10-17)
- [x] 6.3 Mutaciones D1E-M11 (deja de avisar ante un 404) y M11b (el cierre deja de usarlo): caen (2026-10-17)

## 7. La voz (decisión 24, DEF-12)

- [x] 7.1 Prueba `utils/__pruebas__/voz-de-mabel.test.tsx` (10) con las listas de voces de Chrome en Mac, Edge en Windows, Safari en Mac y Chrome en Android, más la reproducción y «Probar voz» (2026-10-17)
- [x] 7.2 `utils/vozDeMabel.ts`; `useTts` y «Probar voz» la usan; fuera `tts_voice` del cliente (salvo el tipo, ver `design.md`) y `NativeSelect` (2026-10-17)
- [x] 7.3 Mutaciones D1E-M12 (`elegirVoz` sin preferir la femenina: caen cinco) y D1E-M13 («Probar voz» con su regla): caen (2026-10-17)

## 8. Las preferencias retiradas (decisiones 25 y 49)

- [x] 8.1 Cliente: fuera Accesibilidad de Ajustes (con la pestaña del tipo `TabId`), «Resaltar palabras» (Ajustes y onboarding), los campos latentes, `ui/Segmented` y los tres primitivos que solo usaba esa sección (`SaveBar`, `SettingsField` y el `Toggle` de Ajustes); el chat resalta siempre; el onboarding guarda solo los tres de la voz. Prueba `pages/__pruebas__/resaltado-siempre.test.tsx` (3, caían las tres) (2026-10-17)
- [x] 8.2 e2e `autoguardado` y `voz-y-silencio` sin `subtitles`; `autoguardado` comprueba además que el servidor ya no guarda la clave (2026-10-17)
- [x] 8.3 Mutaciones D1E-M14 (el chat vuelve a leer `subtitles`) y M14b (el onboarding vuelve a guardarla): caen (2026-10-17)

## 9. La migración 017 y el servidor (decisión 25)

- [x] 9.1 Skill `database-schema-designer` (2026-10-17)
- [x] 9.2 `UpdatePreferencesRequest` quita las tres claves; `test_voice_coercion.py` con claves vivas (caían cinco con el esquema nuevo); `test_preferencias_retiradas.py` (10, caía entera: no existía `CLAVES_RETIRADAS`) (2026-10-17)
- [x] 9.3 `017_preferencias_retiradas.py`; prueba contra PostgreSQL con el cerrojo `pg.lock` (`tests/postgres/test_preferencias_retiradas_en_postgres.py`, 34 de PostgreSQL en verde) y ensayo de la cadena con Alembic en una base desechable (sube, siembra, sube a la 016, 0 filas con claves retiradas, baja sin reponer, vuelve a subir). El ensayo encontró que el primer identificador (33 caracteres) no cabía en `alembic_version` (2026-10-17)
- [x] 9.4 Mutaciones D1E-M15 (el esquema deja pasar `subtitles`), M16 (la migración deja de quitar `font_size`) y M16b (un identificador de 33 caracteres): caen (2026-10-17)
- [x] 9.5 `docs/DB_SCHEMA.md` (estado, la fila de `accessibility`, Evo 016), `docs/API_REFERENCE.md`, `docs/DEPLOY_RUNBOOK.md` y `docs/BACKEND_SERVICES.md` (2026-10-17)

## 10. Propuestas P02, P03, P04, P05, P07 y P08b

- [x] 10.1 P02 Inicio en el móvil (retrato al 72 %, sugerencias en una fila que llega al borde, con el fundido solo mientras queda alguna por ver). Prueba `pages/__pruebas__/inicio-en-el-movil.test.tsx` (3, caían las tres); mutaciones D1E-M24 (el fundido siempre) y M24b (el retrato sin reducir): caen (2026-10-17)
- [x] 10.2 P03 check-in con la barra fija y el contador (el `<main>` reserva su alto para que el tabulador no deje una pregunta debajo); «Siete preguntas» en Inicio, el onboarding y Ajustes (que decía «Una pregunta breve»). Y, encontrado al medir a 320 (decisión 51): «Muy acompañada/o» salía 36 px de la pantalla y «Excelente» empujaba las caritas fuera de la tarjeta; cada pregunta es contenedor y las opciones se reparten por su ancho. Prueba `pages/__pruebas__/checkin-barra-fija.test.tsx` (9; caían siete). Mutaciones D1E-M5 (el sueño por horas deja de contar), M5b (el pie deja de ser fijo) y M5c (Ajustes vuelve a «Una pregunta breve»): caen (2026-10-17)
- [x] 10.3 P04 la cabecera en una fila, con el ⋮ que reúne el modo, «Cómo llegaste» (el panel se abre sin disparador propio, `desdeFuera`) y «Cambiar el nombre» (el campo, en su propia fila); el foco vuelve al ⋮. DEF-16: el punto, en la esquina de arriba del escudo. El panel «Cómo llegaste» ya no se sale a 320. Prueba `components/chat/__pruebas__/cabecera-en-una-fila.test.tsx` (11; caían nueve, las de escritorio ya pasaban); e2e `cabecera-comun` al día (las otras tres se corren con el lote de e2e). Mutaciones D1E-M6 (dos filas otra vez), M6b (el botón de modo vuelve a la barra), M6c (el foco no vuelve al ⋮) y M6d (el punto, abajo): caen (2026-10-17)
- [x] 10.4 P05 el vocabulario: barra lateral, búsqueda, detalle, cierre, menú y confirmación de la cabecera, avisos, «Cómo llegaste» y el chip del estado (`paraElEstudiante`). `src/test/vocabulario-del-estudiante.test.ts` (16: el detector y el recorrido de todo el código del estudiante; el recorrido caía con el código de antes) y un caso en `cabecera-en-una-fila.test.tsx` para el chip, que la otra no puede ver; e2e `cabecera-comun` y `confirmacion-finalizar` y vitest `ConfirmModal`, `vistas-de-sesion` al día. Mutaciones D1E-M7 («Nueva sesión» vuelve), M7b (el chip sin `paraElEstudiante`) y M7c («Resumen de la sesión»): caen (2026-10-17)
- [x] 10.5 P07 las pestañas de Ajustes: cuatro columnas iguales con el icono encima del nombre, sin deslizar (medido: 73 px por pestaña a 320, 91 a 390, 185 a 768; ninguna cortada). `settings/__pruebas__/pestanas-en-el-movil.test.tsx` (2, caían las dos); `ajustes-navegables` al día (320, 375 y 768); `ajustes-estructura` no cambia: busca las pestañas por su texto. Los comentarios de `index.css` que hablaban del `SaveBar` retirado, al día. Mutación D1E-M25 (la fila vuelve a deslizarse) (2026-10-17)
- [x] 10.6 P08b la entrada: la lámina en el flujo, encima del lema (flotando, nada impedía que lo pisara en un portátil bajo), solo con 760 px de alto; el círculo con `MabelPortrait`, fuera con el móvil girado; el `<main>` del móvil arranca a 136 px y `body` lleva el mismo `scroll-padding-top` (sin él, al subir con el tabulador por el registro el campo enfocado quedaba detrás de la franja: ya pasaba antes, con la franja sola). Medido sin solapes ni desbordes en las 17 medidas de la decisión 51 en `/`, `/login`, `/register` y `/forgot-password`. `components/auth/__pruebas__/entrada-con-mabel.test.tsx` (4, caían las cuatro). Mutaciones D1E-M18 (sin `aria-hidden`), M18b (el formulario sin reservar lo que asoma) y M18c (la lámina debajo del lema): caen (2026-10-18)

## 11. P06, los textos de ocultar el historial (commit propio; **los lee el PO antes de desplegar**)

- [x] 11.1 Las dos variantes y el estado sin comprobar (que Ajustes vuelve a preguntar al apagar el historial si la primera consulta falló); la variante de borrar, con las frases aprobadas de «Borrar todas mis conversaciones», ahora en `constants/textosDelHistorial.ts` y compartidas con `DeleteHistoryModal`. Además, dos textos sobre el mismo interruptor que no decían la verdad: el del onboarding («de forma cifrada», «nada se persiste», «empathy ratings») y la ayuda de Ajustes («y aportan al estudio», falso con «Solo para acompañarte»). Y `docs/DATA_RETENTION_POLICY.md` decía que las conversaciones nuevas nacen ocultas con el historial apagado: el código nunca lo hizo, y el texto nuevo no lo promete. `ocultar-historial.test.tsx` (8; no compilaba sin `textosDelHistorial`) (2026-10-17)
- [x] 11.2 Mutaciones D1E-M8 (el código del alcance en vez de su nombre), M9 (confirmar sin saber el consentimiento) y M9b (Ajustes no vuelve a preguntar): caen (2026-10-17)

## 12. La matriz de la decisión 51

- [x] 12.1 `e2e/responsive-del-estudiante.spec.ts`: 23 pantallas y estados (la portada, entrar, el registro, recuperar la contraseña, el consentimiento, el onboarding, Inicio, el check-in, el chat, esperando y con un turno sin respuesta, confirmar el fin, el panel SOS, Ajustes y sus seis diálogos, el modo voz, el detalle y el cierre) × 17 tamaños × cuatro modos, una prueba por pantalla y modo (92), con las medidas de D21. La emulación de la aplicación instalada por CDP no hacía nada; se emula desde la página y se comprueba (2026-10-18)
- [x] 12.2 Arreglar lo que encuentre (`938f4d5` y el commit de «Ver mis datos»): el pie del check-in no seguía la zona segura al girar (13 px de pregunta bajo el pie); el detalle no reservaba el alto de su pie (los corazones, enteros debajo al tabular, a 320 con muesca); en el navegador con muesca el botón del menú tapaba la miga «Inicio»; y en «Ver mis datos», a 320 px, «Descargar CSV» se salía por la derecha y el diálogo se desplazaba de lado. Dos hallazgos eran de la medida y se corrigieron en ella, sin aflojarla: un control más abajo en una lista que se desplaza contaba con el rectángulo que no se ve (ahora cada rectángulo se recorta por los contenedores que no dejan ver lo que se sale), y el texto solo para lectores de pantalla (`Cargando`) contaba como texto cortado. Mutaciones M51a, M51b, M51c y M51e (la matriz, con cada arreglo revertido) y M51d (el pie del check-in desbordando por los lados): caen (2026-10-18)
- [x] 12.3 Capturas para el PO (390 × 844, 768 × 1024 y 1440 × 900) con su `RESUMEN.md`: 82 de las propuestas y los defectos y 69 de la matriz, que las hace la propia e2e con `CAPTURAS_DIR` (2026-10-18)

## 13. Fase 9 y documentación (decisión 3)

- [x] 13.1 `CLAUDE.md`, `docs/FASES_IMPLEMENTACION.md`, `docs/FASE_9_AVATAR_3D_SPEC.md`; y, para que ningún índice la siga dando por pendiente, `docs/README.md`, `docs/AVATAR_3D_DECISION_TECNICA.md`, `docs/TECH_STACK.md` y `docs/AGENTES.md` (2026-10-17)
- [x] 13.2 `docs/FRONTEND_COMPONENTS.md` y `docs/INTERFACES_MVP.md` en cada commit que toque lo que describen; y `docs/TESTING_STRATEGY.md` §4.4 con las e2e nuevas y las cambiadas (2026-10-18)

## 14. P01, el turno fallido en la conversación (**depende de B1** en `release/testing`)

- [x] 14.1 Traer B1, C1 y los arreglos de la revisión (`git rebase release/testing`, sin conflictos; se conserva `vaciarHistorial()`) y leer su texto común (B4): `RECORDATORIO_DEL_SOS`, `TurnoSinRespuesta`, `AVISO_DE_CONEXION_CORTADA` (2026-10-18)
- [x] 14.2 El servidor reconoce el reintento (`reintento` en `SendMessageRequest`): con historial no guarda otra vez el mensaje ni lo repite en el contexto, y si la respuesta ya estaba guardada la entrega sin llamar al modelo; sin historial quita del contexto el turno firmado que se reintenta; y no abre un segundo evento de riesgo. `backend/tests/test_reintento_del_turno.py` (8; caían siete, y la del esquema). El almacén no añade otra burbuja (`stores/__pruebas__/reintento-del-turno.test.ts`, 3; caían dos) (2026-10-18)
- [x] 14.3 `chat/AvisoDeTurno.tsx`, en el hilo del chat y en la conversación del modo voz («Decir otra cosa» abre el micrófono); un `MensajeNoEnviado` sigue siendo aviso flotante. `chat/__pruebas__/aviso-de-turno.test.tsx` (6) y la de B1 en voz, al día (2026-10-18)
- [x] 14.4 e2e `turno-sin-respuesta.spec.ts` (390 y 320: el aviso en el hilo, el SOS pulsable, «Reintentar» con `reintento: true` y una sola burbuja) y el estado en la matriz. Mutaciones D1E-M27, M27b, M27c, M27d, M28 y M28b: caen (2026-10-18)

- [x] 14.5 Al rebasar sobre `618a71d` se juntaron dos arreglos del primer mensaje que llega desde Inicio: el de la revisión de lo integrado (aviso flotante) y el de P01 (en el hilo). Queda el de P01, y `primer-mensaje-sin-respuesta.test.tsx` lo pide; mutaciones D1E-M30 y M30b: caen (2026-10-18)

## 15. La sorpresa del saludo (decisión 60, 2026-10-18)

- [x] 15.1 `hooks/useSorpresaDelSaludo.ts` (`saludar`, 1,6 s, nada con `prefers-reduced-motion`; `llegaConMalestar`, la regla del check-in que vivía en el chat); el chat y el modo voz la encienden al recibir un saludo recién dado, por debajo de la escucha y por encima de hablar, y nunca con riesgo ni malestar. La tabla de estados, en el comentario de `AvatarState` (2026-10-18)
- [x] 15.2 `pages/__pruebas__/sorpresa-del-saludo.test.tsx` (8: el gesto, el movimiento reducido, la regla del malestar, el modo voz, el panel del chat, ánimo bajo, estrés alto y volver a una conversación que ya saludó; no compilaba sin el hook) y `e2e/sorpresa-del-saludo.spec.ts` (chat y voz en escritorio, ánimo bajo y movimiento reducido) (2026-10-18)
- [x] 15.3 Mutaciones D1E-M26 (el modo voz no saluda sorprendida), M26b (la sorpresa pisa la calma) y M26c (sorpresa con movimiento reducido) (2026-10-18)
- [x] 15.4 `docs/FRONTEND_COMPONENTS.md` (el avatar y el hook) y `CLAUDE.md` (la lista de hooks) (2026-10-18)
- [x] 15.5 **Retirada por el PO el mismo día** («no me gustó la cara sorprendida, retírala por completo»): fuera la conexión al saludo (chat y modo voz), `hooks/useSorpresaDelSaludo.ts`, el estado `surprised` de `LayeredMabelAvatar` (tipo, etiqueta, boca, precarga y CSS), su texto en `utils/mabelStatus.ts`, la capa `Boca/Sorpresa.svg` (no la usaba ningún otro estado; al día `peso-del-avatar.test.tsx`, `scripts/comparar-capas-del-avatar.mjs` y la nota de `svgo.config.mjs`), `sorpresa-del-saludo.test.tsx`, `e2e/sorpresa-del-saludo.spec.ts` y su documentación; `llegaConMalestar` pasa a `utils/malestarDelCheckin.ts`. Nueva `pages/__pruebas__/saludo-sin-sorpresa.test.tsx` (4: al saludar, el reposo en el chat y en el modo voz; la calma con malestar; la regla). Buscadas `surprised` y «sorprendid» en `frontend/src`, `docs` y `CLAUDE.md`: solo quedan las notas de la retirada, y un comentario en inglés del panel («it surprised the admin») que no tiene que ver (2026-10-18)

## 16. Las e2e de siempre, al día con lo que cambió (2026-10-18)

Corridas con el cerrojo, la primera vez cayeron diez que esperaban lo de antes:

- [x] 16.a `ajustes-estructura.spec.ts` pedía la fila «Resaltar palabras en el chat», que se fue con la decisión 49 (y las siete siguientes, en serie, no corrían)
- [x] 16.b `responsive.spec.ts` contaba como desborde la última sugerencia de Inicio, que asoma por la derecha a propósito (P02): la fila lo declara con `data-deslizable` y `buscarDesbordes` y la matriz no la cuentan
- [x] 16.c `sorpresa-del-saludo.spec.ts` esperaba al texto del saludo y no a la sorpresa: con la voz de Mabel encendida, la prueba llegaba cuando ya había pasado (la prueba se retiró después con la sorpresa, 15.5)
- [x] 16.d `motores-declarados.spec.ts` (de C1) no encontraba Python en el árbol de trabajo: se corre con `E2E_PYTHON`, sin tocarla
- [x] 16.e Con todo eso, 105 de 105 con el cerrojo (las de arriba y las dos del panel), y antes 93 de las demás del estudiante

## 17. El anillo de foco del chat (encargo del orquestador, 2026-10-18)

- [x] 17.1 Averiguado por qué `anillo-de-foco.spec.ts` fallaba a ratos con «sin marca de foco: Mensaje para Mabel»: el anillo sí se ve, pero no lo dibuja el cuadro (lleva `outline: none` en línea) sino la caja que lo envuelve (`Composer`, el anillo `--ring-mabel` y el borde `--mabel-300`, con una transición de 220 ms), y la prueba miraba solo el elemento enfocado. Y el recorrido llegaba al cuadro solo si ya estaba habilitado: mientras Mabel saluda, y con su voz encendida mientras lee el saludo, está deshabilitado y el tabulador lo salta; contra el build, más rápido, llegaba más a menudo
- [x] 17.2 La prueba cuenta como marca que el foco cambie el contorno o la sombra de la parada, de sus capas `::before`/`::after` o de su contenedor más cercano (hasta tres niveles), con las transiciones terminadas; y una tercera prueba llega al cuadro siempre. No se afloja: medir el cambio es más estricto que medir lo que hay (una sombra permanente ya no pasa por marca), y el color del borde no cuenta
- [x] 17.3 Con el cerrojo: 3 de 3; y con la caja del cuadro sin su anillo al enfocarse (mutación D1E-M31, `Composer.tsx`), la tercera cae (2026-10-18). El anillo es suave (3 px de `--mabel-600` al 18 %, 1,4:1 contra el blanco, y el borde pasa a `--mabel-300`, 1,6:1 contra el de reposo), igual que el de las píldoras del compositor: se deja como pregunta al PO, no se cambia aquí

## 18. El cuadro del chat hasta saber si habrá saludo (encargo del orquestador, 2026-10-18)

- [x] 18.1 Averiguado: al abrir el chat, el cuadro estaba habilitado mientras la pantalla cargaba la conversación y su hilo para saber si habría saludo; contra el build eso son unos 350 ms desde el `goto`. Lo enviado en ese hueco se cruzaba con el saludo, que llegaba encima, o se quedaba sin salir. Y una vez dado el saludo, el cuadro seguía deshabilitado mientras la voz de Mabel lo leía, y para siempre si el navegador no avisaba de que la voz había terminado (en una de las sondas contra el build, con la voz encendida, el botón de enviar siguió deshabilitado 30 s después del saludo; en jsdom, con una voz que no termina, no se libera nunca)
- [x] 18.2 `comprobandoSaludo` en `Chat.tsx`, como el modo voz: el cuadro espera, con «Un momento…», hasta saber si habrá saludo, y vuelve a esperar al pasar a otra conversación; `awaitingFirstResponse` se apaga con el saludo o la primera respuesta ya en el hilo, antes de leerlos en voz alta. `pages/__pruebas__/cuadro-hasta-saber-del-saludo.test.tsx` (4; las tres primeras en rojo antes del arreglo). Mutaciones D1E-M32, M32b y M32d: caen; M32c (empezar en `false`) sobrevive porque el efecto la pone en `true` antes de pintar: equivalente salvo un fotograma, y se deja en `true`
- [x] 18.3 `sos-por-derivacion.spec.ts` espera, antes de escribir, a que el saludo esté en el hilo

## 19. Dos defectos del chat que encontró el agente de la tesis (2026-10-18)

- [x] 19.1 La cara de preocupación se quedaba puesta: el temporizador que la devolvía a la de siempre se cancelaba al cerrarse el panel SOS, y cerrado antes de 12 s la preocupación seguía el resto de la conversación. Ahora la sostiene `hooks/usePreocupacionTrasElPanel.ts` mientras el panel está abierto y 12 s después de cerrarlo. `pages/__pruebas__/preocupacion-del-avatar.test.tsx` (3; caían las tres). Mutaciones D1E-M33 (sin el rato tras cerrar), M33b (el rato no se acaba nunca) y M33c (sin preocupación con el panel abierto): caen
- [x] 19.2 «Reportar mensaje» sin historial: aparecía en respuestas que el servidor no guardó (`done-<marca>`, `saludo-<id>`) y el reporte fallaba. Ahora solo se ofrece en lo guardado (`estaGuardado`, id UUID, la misma regla con que el chat ya evitaba preguntar si estaban reportadas). `pages/__pruebas__/reportar-sin-historial.test.tsx` (2; caía la primera). Mutación D1E-M34: cae. Sin cambios en el servidor; si el PO quiere poder reportar sin historial, el servidor tendría que aceptar el texto de la respuesta (pregunta al PO)

## 20. La entrada, centrada y con Mabel encima del título (dos peticiones del PO, 2026-10-18)

- [x] 20.a La lámina, centrada en el panel rojo (antes, a la derecha); el círculo del móvil, centrado en la franja (antes, a la derecha). A 320 px le deja 10 px de holgura al «Mabel IA» de la franja (medido)
- [x] 20.b `RetratoDeBienvenida` (`auth/RetratoDeEntrada.tsx`): su cara en un círculo de 96 px encima del título, con el título y la entradilla centrados (`.entrada-encabezado`), en escritorio y con el alto de la lámina (`min-height: 760px`), en la portada, «Iniciar sesión» y «Recuperar contraseña». Medido a 1366 × 768: la portada ocupa de 82 a 686 px y «Iniciar sesión» acaba en 618, sin desplazar. No va en el registro («Crear mi cuenta» bajaría de 732 a unos 840 px), el consentimiento, el onboarding ni las páginas de aviso, que ya llevan su icono encima del título
- [x] 20.c `auth/__pruebas__/entrada-con-mabel.test.tsx` (de 4 a 10). Mutaciones D1E-M35 (la lámina a la derecha), M35b (el círculo a la derecha) y M35c («Iniciar sesión» sin el retrato): caen. Capturas nuevas `p08b-entrada{,-login,-register,-forgot-password}-{d,l,m,se,t}.png`

## 22. La revisión de código del lado del estudiante (encargo del orquestador, 2026-11-01)

- [x] 22.1 A1 y A2: `GuardrailsService.leer_riesgo`, la lectura de `pre_filter` sin la fila; el reintento y la entrega de una respuesta guardada vuelven a pedir el panel sin escribir otra; `meta.panel_sos` anota lo que pidió el cierre. `tests/test_reintento_del_turno.py`. Mutaciones D1E-M40, M41, M42 y M43: caen
- [x] 22.2 A3: sin historial, el primer evento es `{"firma_usuario": …}`, justo después del prefiltro y antes de su aviso, y el cliente la guarda. Mutaciones D1E-M44 y M45: caen
- [x] 22.3 A4: `ultima_respuesta_conocida`; si la respuesta guardada es esa, el reintento es un mensaje nuevo. `tests/test_reintento_del_turno.py` y `stores/__pruebas__/reintento-del-turno.test.ts`
- [x] 22.4 B1: `HistoryService.que_hara_apagar_el_historial`, `al_apagar_historial` en `consent-status`; el diálogo decide por él y Ajustes lo pide cada vez que se abre y tras reducir el alcance. `tests/test_lo_que_anuncia_apagar_el_historial.py`, `tests/postgres/test_apagar_el_historial_en_postgres.py` y `components/settings/__pruebas__/ocultar-historial.test.tsx`. Mutaciones D1E-M46 y M47: caen
- [x] 22.5 B2: un `fetch` rechazado y un stream sin cierre son `TurnoSinRespuesta`; un `AbortError` no avisa; el aviso vuelve si el reintento falla por otra cosa, con el toast en español
- [x] 22.6 B3: sin la pantalla montada avisa un toast global (`useConversacionEnPantalla`); en el modo voz, «Hablar» vuelve cuando el turno termina sin respuesta
- [x] 22.7 C1: tope de 20 s en las lecturas de la conversación y su hilo, y de 300 s en el saludo (`constants/llmWait.ts`, `test_la_interfaz_espera_mas_que_el_servidor`)
- [x] 22.8 C2 y C3: `aria-describedby` y región viva en el diálogo; el foco tras «Reintentar», en un sitio estable
- [x] 22.9 C4: «migración 017» donde decía 016, y `docs/INTERFACES_MVP.md` dice lo que hace `persistirVoz`

## 21. Cierre

- [x] 21.1 (2026-11-02) Suites completas: pytest, ruff, vitest, tsc, eslint (sin subir de 18 avisos), build; e2e nuevas y tocadas con el cerrojo
- [x] 21.2 (2026-11-02) `openspec validate pulido-del-estudiante --strict`
- [x] 21.3 (2026-11-02) Informe al orquestador con los textos de P06 literales; el despliegue lo hace el orquestador
