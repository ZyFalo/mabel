# interfaz-del-estudiante Specification

## Purpose
TBD - created by archiving change pulido-del-estudiante. Update Purpose after archive.
## Requirements
### Requirement: El botón SOS nunca queda tapado por un aviso
En toda pantalla del estudiante, un aviso flotante (`ui/Toast`) NO SHALL pintarse encima del botón SOS. Los avisos SHALL empezar bajo la cabecera real de la página: la cabecera de una conversación publica su borde inferior y el contenedor de avisos arranca bajo el mayor de ese borde y de la altura de cabecera de siempre. En el panel los avisos SHALL quedar donde estaban.

#### Scenario: Un turno falla en el chat del móvil
- **GIVEN** el chat abierto a 390 × 844 y a 320 × 568
- **WHEN** aparece un aviso de error
- **THEN** el rectángulo del aviso no corta el del botón SOS, y el punto central del SOS sigue siendo el SOS
- **Verificado por**: `frontend/e2e/aviso-sobre-sos.spec.ts`

#### Scenario: La cabecera publica su borde y lo retira
- **WHEN** se monta la cabecera de una conversación, y después se desmonta
- **THEN** `--borde-cabecera-de-pagina` vale su borde inferior mientras está montada y desaparece al desmontarse
- **Verificado por**: `frontend/src/components/ui/__pruebas__/aviso-bajo-la-cabecera.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el contenedor de avisos deja de usar la variable, o la cabecera deja de retirarla
- **THEN** cae la prueba de arriba
- **Verificado por**: mutaciones D1E-M1 y D1E-M2

### Requirement: Toda pantalla del estudiante se ve entera en cualquier tamaño
Cada pantalla del estudiante y sus estados (la entrada, el consentimiento, el onboarding, Inicio, el check-in, el chat esperando y con error, el modo voz, el cierre, el detalle, Ajustes, sus diálogos y el panel SOS) SHALL verse sin desplazamiento horizontal de la página, sin controles que se pisen, sin nada encima del botón SOS, sin texto cortado ni contenido inalcanzable, y con zonas táctiles de al menos 24 × 24 px, en esta matriz: móviles en vertical 320 × 568, 360 × 640, 375 × 667, 390 × 844, 412 × 915 y 430 × 932; móviles en horizontal 667 × 375 y 844 × 390; tabletas 768 × 1024, 820 × 1180, 1024 × 1366 y 1180 × 820; portátiles y escritorio 1280 × 800, 1366 × 768, 1440 × 900, 1920 × 1080 y 2560 × 1440. También instalada como app (`display-mode: standalone`) y con muesca (`--safe-top` de 47 px y `--safe-bottom` de 34 px).

#### Scenario: La matriz, medida
- **GIVEN** cada pantalla y estado, abierta una vez
- **WHEN** se recorren los 17 tamaños en los cuatro modos (normal, instalada, instalada con muesca y la muesca en el navegador)
- **THEN** ninguna de las cinco medidas falla
- **Verificado por**: `frontend/e2e/responsive-del-estudiante.spec.ts`, en Chromium (WebKit no está instalado ni declarado en el repositorio)

#### Scenario: Guarda invertida
- **WHEN** una pantalla vuelve a desbordar por un lado, a centrar contenido que no cabe o a tapar el SOS
- **THEN** la e2e lo nombra con la pantalla, el tamaño y el modo
- **Verificado por**: la propia e2e, sobre el código anterior al arreglo de cada hallazgo (`tasks.md`, grupo 12)

### Requirement: Inicio arranca arriba cuando no cabe
Inicio SHALL centrar su contenido cuando cabe y arrancar arriba cuando no, de modo que la cara de Mabel nunca quede por encima del borde. Bajo 480 px de ancho, el retrato SHALL medir el 72 % (137 px) y las sugerencias SHALL ir en una sola fila que se desliza.

#### Scenario: iPhone 14 y el más pequeño
- **GIVEN** Inicio a 390 × 844 y a 320 × 568
- **WHEN** el contenedor está arriba del todo
- **THEN** el retrato empieza dentro del contenedor y se puede llegar al pie desplazando
- **Verificado por**: `frontend/e2e/inicio-sin-recorte.spec.ts` y `frontend/src/pages/__pruebas__/inicio-en-el-movil.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** Inicio vuelve a `justify-content: center` sin el margen automático
- **THEN** cae `inicio-en-el-movil.test.tsx`
- **Verificado por**: mutación D1E-M4

### Requirement: El check-in deja la acción a la vista
El pie del check-in SHALL quedarse fijo al pie de la pantalla mientras se responde, con «Continuar» (o «Guardar cambios») y el contador «N de 7 respondidas · todas son opcionales», derivado de lo que el estudiante ya marcó.

#### Scenario: Se responden dos preguntas
- **GIVEN** el check-in nuevo
- **WHEN** el estudiante marca el ánimo y la energía
- **THEN** el pie dice «2 de 7 respondidas · todas son opcionales»
- **Verificado por**: `frontend/src/pages/__pruebas__/checkin-barra-fija.test.tsx`

#### Scenario: El sueño cuenta con las horas
- **WHEN** el estudiante solo escribe las horas que durmió
- **THEN** el sueño cuenta como respondido
- **Verificado por**: `checkin-barra-fija.test.tsx` y la mutación D1E-M5

### Requirement: La cabecera de la conversación cabe en una fila en el móvil
Bajo 768 px, la cabecera del chat y del modo voz SHALL ser una sola fila con el escudo, el título (con puntos suspensivos), el SOS y el menú ⋮. El menú SHALL reunir el cambio de modo, «Cómo llegaste», «Cambiar el nombre» y «Finalizar conversación». El punto de estado del modelo NO SHALL tapar las letras del escudo. En escritorio la cabecera SHALL quedar como estaba.

#### Scenario: El chat en el móvil
- **GIVEN** el chat a 390 × 844 con el modo voz permitido
- **WHEN** se pinta la cabecera
- **THEN** hay una fila; el botón del modo voz no está en ella y sí en el menú ⋮
- **Verificado por**: `frontend/src/components/chat/__pruebas__/cabecera-en-una-fila.test.tsx` y `frontend/e2e/cabecera-comun.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** la cabecera compacta vuelve a pintar el modo voz fuera del menú
- **THEN** cae `cabecera-en-una-fila.test.tsx`
- **Verificado por**: mutación D1E-M6

### Requirement: Las pestañas de Ajustes se ven todas en el móvil
Bajo 768 px, las cuatro pestañas de Ajustes SHALL caber a la vista sin desplazarse, en cuatro columnas de icono sobre etiqueta, desde 320 px.

#### Scenario: A 320 px
- **GIVEN** Ajustes abierto a 320 × 568
- **WHEN** se mide la tira de pestañas
- **THEN** las cuatro están enteras dentro de la pantalla y la tira no se desplaza
- **Verificado por**: `frontend/e2e/ajustes-navegables.spec.ts` (320, 375 y 768), `frontend/src/components/settings/__pruebas__/pestanas-en-el-movil.test.tsx` y la matriz de la decisión 51

### Requirement: La entrada conserva el rojo UMB y enseña a Mabel
Las pantallas de `AuthShell` SHALL conservar el panel y la franja en rojo UMB y SHALL mostrar a Mabel: en escritorio, una lámina de papel con su retrato a lápiz, centrada en el panel rojo; en el móvil, un retrato circular centrado que asoma por el borde inferior de la franja. En escritorio, la portada, «Iniciar sesión» y «Recuperar contraseña» SHALL llevar además su cara en un círculo centrado encima del título, con el título centrado, siempre que quepa sin desplazar la acción principal a 1366 × 768 (peticiones del PO del 2026-10-18). El retrato SHALL ser decorativo (`aria-hidden`) y NO SHALL tapar ningún campo ni botón, también a 320 px.

#### Scenario: Escritorio y móvil
- **WHEN** se abre la portada a 1440 × 900 y a 390 × 844
- **THEN** se ve a Mabel en la lámina y en el círculo, y el lector de pantalla no la anuncia
- **Verificado por**: `frontend/src/components/auth/__pruebas__/entrada-con-mabel.test.tsx` y la matriz de la decisión 51

#### Scenario: Guarda invertida
- **WHEN** el retrato deja de llevar `aria-hidden`
- **THEN** cae `entrada-con-mabel.test.tsx`
- **Verificado por**: mutación D1E-M18

### Requirement: Al saludar, Mabel se queda en su estado normal
Cuando Mabel saluda al estudiante al entrar a una conversación —en el chat, en su panel lateral y en el modo voz—, el avatar SHALL quedarse en su estado normal: en reposo, o sereno (`calm`) si el check-in dice ánimo bajo o mucho estrés. El avatar NO SHALL tener un estado de sorpresa (decisión del PO del 2026-10-18, que retiró la cara sorprendida que la decisión 60 había conectado al saludo).

#### Scenario: Un saludo con buen ánimo
- **GIVEN** una conversación nueva con un check-in de ánimo 8
- **WHEN** llega el saludo de Mabel
- **THEN** el avatar está en reposo, sin ningún gesto encima
- **Verificado por**: `frontend/src/pages/__pruebas__/saludo-sin-sorpresa.test.tsx` (chat y modo voz)

#### Scenario: Con malestar, serena
- **GIVEN** un check-in de estrés 4
- **WHEN** llega el saludo en el chat
- **THEN** el avatar está sereno (`calm`)
- **Verificado por**: `saludo-sin-sorpresa.test.tsx`

### Requirement: Un enlace a una conversación que no se puede abrir avisa y lleva a Inicio
El chat, el modo voz y el cierre de una conversación SHALL, cuando la conversación no existe, no es del estudiante o su identificador está mal formado (404, 403 o 422), avisar «No encontramos esa conversación» y llevar a Inicio. Un fallo de red SHALL avisar que no se pudo abrir y llevar también a Inicio. Ninguna de las tres SHALL quedarse en su pantalla con una conversación ajena o vacía detrás.

#### Scenario: Un identificador ajeno
- **WHEN** se abre `/session/<id ajeno>/end`
- **THEN** sale el aviso y la ruta pasa a `/home`; «Gracias por conversar conmigo» no se pinta
- **Verificado por**: `frontend/src/utils/__pruebas__/guardian-de-conversacion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el guardián deja de avisar ante un 404
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M11

### Requirement: El turno sin respuesta vive en la conversación
Cuando un turno se cierra sin respuesta de Mabel, el chat SHALL mostrar el aviso dentro del hilo, bajo el mensaje del estudiante, con el texto común de los turnos sin respuesta (B4, que recuerda el SOS), «Reintentar» y «Escribir otra cosa», en lugar de un aviso flotante. «Reintentar» NO SHALL duplicar un turno que el servidor ya guardó, con historial ni sin él.

#### Scenario: Reintentar con historial
- **GIVEN** un turno cuyo mensaje del estudiante el servidor ya guardó y que terminó sin respuesta
- **WHEN** el estudiante pulsa «Reintentar»
- **THEN** la conversación tiene un solo mensaje suyo con ese texto y una respuesta de Mabel
- **Verificado por**: `backend/tests/test_reintento_del_turno.py`, `frontend/src/stores/__pruebas__/reintento-del-turno.test.ts` y `frontend/e2e/turno-sin-respuesta.spec.ts`

#### Scenario: Reintentar sin historial
- **GIVEN** una conversación sin historial cuyo turno terminó sin respuesta, con su `firma_usuario`
- **WHEN** el estudiante pulsa «Reintentar»
- **THEN** el modelo recibe ese turno una sola vez
- **Verificado por**: `backend/tests/test_reintento_del_turno.py` (`TestSinHistorial`)

#### Scenario: El reintento vuelve a pedir el panel SOS, sin otra fila
- **GIVEN** un mensaje de riesgo cuyo primer intento dejó su evento, y un aviso de riesgo que quizá no llegó
- **WHEN** el estudiante pulsa «Reintentar», y sea que Mabel responda o que se entregue una respuesta guardada
- **THEN** el stream vuelve a pedir el panel y no hay otra fila en `safety_events`; con la clave en el mensaje, tampoco queda exento como pregunta informativa
- **Verificado por**: `backend/tests/test_reintento_del_turno.py` (`TestElReintentoVuelveAPedirElPanel`, `TestLaExencionInformativaAlReintentar`)

#### Scenario: La respuesta guardada pide el panel como su cierre
- **GIVEN** una respuesta guardada cuyo cierre pidió el panel porque un corte se llevó la línea que nombraba
- **WHEN** se entrega en un reintento
- **THEN** el cierre pide el panel, leyéndolo de `messages.meta.panel_sos`, un booleano sin texto
- **Verificado por**: `backend/tests/test_reintento_del_turno.py` (`TestLaRespuestaGuardadaPideElPanelComoSuCierre`)

#### Scenario: Sin historial, un corte deja el turno firmado
- **GIVEN** una conversación sin historial
- **WHEN** la conexión se corta tras llegar el primer evento, `{"firma_usuario": …}`, y el estudiante pulsa «Reintentar»
- **THEN** el turno vuelve firmado al final del contexto y no hay un segundo evento en la bandeja clínica
- **Verificado por**: `backend/tests/test_reintento_del_turno.py` (`TestSinHistorialLaFirmaEsLoPrimero`) y `frontend/src/stores/__pruebas__/reintento-del-turno.test.ts`

#### Scenario: Un «sí» que no llegó no recibe la respuesta al «sí» anterior
- **GIVEN** que la última pareja guardada es «sí» y su respuesta, y un segundo «sí» no llegó al servidor
- **WHEN** el estudiante pulsa «Reintentar» diciendo cuál es la última respuesta que ya tiene
- **THEN** el servidor lo trata como un mensaje nuevo
- **Verificado por**: `backend/tests/test_reintento_del_turno.py` (`TestUnaRespuestaQueElClienteYaTeniaNoEsLaDeEsteMensaje`)

#### Scenario: Un reintento que falla por otra cosa no deja sin salida
- **GIVEN** un aviso de turno sin respuesta
- **WHEN** «Reintentar» falla con la red caída, un 429 o un 409
- **THEN** con la red caída sigue siendo un turno sin respuesta, con su aviso; con lo demás, el aviso vuelve con su «Reintentar» y un toast en español dice qué pasó
- **Verificado por**: `frontend/src/stores/__pruebas__/turno-sin-respuesta.test.ts`, `frontend/src/components/chat/__pruebas__/aviso-de-turno.test.tsx` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`

#### Scenario: El estudiante ya no está en esa pantalla
- **WHEN** un turno falla con el chat o el modo voz desmontados, o mirando otra conversación
- **THEN** avisa un toast global con el recordatorio del SOS, y el aviso no aterriza en otra conversación
- **Verificado por**: `frontend/src/components/chat/__pruebas__/aviso-de-turno.test.tsx` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`

#### Scenario: Una petición colgada no deja el cuadro sin salida
- **WHEN** la conversación, su hilo o el saludo no responden
- **THEN** la lectura vence a los 20 s y el saludo a los 300 s, por encima de lo que espera el servidor y la interfaz; el cuadro o «Hablar» se liberan y se avisa
- **Verificado por**: `frontend/src/pages/__pruebas__/cuadro-hasta-saber-del-saludo.test.tsx`, `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx` y `backend/tests/test_comportamiento_del_modelo.py`

#### Scenario: El aviso en el hilo, en el chat y en el modo voz
- **WHEN** un turno termina sin respuesta
- **THEN** el aviso común (con el recordatorio del SOS) está dentro de la conversación, debajo del mensaje, con «Reintentar» y «Escribir otra cosa» («Decir otra cosa» en el modo voz), y no hay aviso flotante
- **Verificado por**: `frontend/src/components/chat/__pruebas__/aviso-de-turno.test.tsx` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el reintento vuelve a guardar el mensaje, a repetirlo en el contexto, a abrir un segundo evento o a añadir otra burbuja, o el chat vuelve al aviso flotante
- **THEN** cae la prueba que lo vigila
- **Verificado por**: mutaciones D1E-M27, M27b, M27c, M27d, M28 y M28b

