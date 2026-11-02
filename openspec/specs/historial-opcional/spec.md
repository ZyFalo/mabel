# historial-opcional Specification

## Purpose
Lo que Mabel genera y guarda cuando el estudiante apaga el historial (`save_history=false`). Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: Sin historial no se genera título de la conversación
Cuando el estudiante tiene `save_history` apagado, el sistema NO SHALL llamar al modelo para titular la conversación ni enviar `topic_hint` en el evento de cierre: un título es un resumen de un contenido que el estudiante pidió no guardar.

#### Scenario: Primer intercambio sin historial
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** termina el primer intercambio de una conversación
- **THEN** no hay llamada de titulado y el evento `done` no trae `topic_hint`
- **Verificado por**: `backend/tests/test_titulo_sin_historial.py::test_sin_historial_no_se_genera_titulo`

#### Scenario: Guarda invertida
- **WHEN** se quita la condición `not save_history` de `_maybe_title_session`
- **THEN** la prueba anterior falla
- **Verificado por**: mutación M10 del diseño

### Requirement: Sin historial, Mabel saluda una sola vez por conversación
Cuando el estudiante tiene `save_history` apagado y la conversación tiene el check-in hecho, el cliente SHALL añadir al hilo en memoria el saludo que devuelve `POST /sessions/{id}/greeting` con `id` nulo, en el chat y en el modo voz, también si la pantalla que lo pidió ya se cerró mientras llegaba; y si para entonces el estudiante ya mira otra conversación, el saludo SHALL esperar en la memoria del cliente —nunca en su almacenamiento— sin tocar el hilo que se ve, y SHALL añadirse al de su conversación cuando se cargue vacío. El cliente NO SHALL volver a pedirlo mientras ese hilo siga en memoria, y el servidor NO SHALL volver a generar un saludo que llegó a quien lo pidió, tampoco tras recargar la página: al entregarlo, solo anota la hora del saludo en `sessions.meta` (`saludo_generado_at`), nunca su contenido. Un saludo que no llegó a quien lo pidió —el modelo falló, o el cliente se desconectó antes de recibirlo, porque cerró la pestaña, recargó o perdió la red mientras Mabel lo generaba— NO SHALL contar como dado: el servidor deja de generarlo, no lo anota y SHALL generarlo cuando se vuelva a pedir. El contenido del saludo NO SHALL guardarse en el servidor ni en el almacenamiento del navegador. Flujo aprobado por el PO el 2026-09-26; la excepción del saludo que no llegó la precisó el orquestador en la validación del mismo día, coherente con el sentido de la decisión del PO: no repetir un saludo que el estudiante vio. Desde el cambio `saludo-con-latido` el saludo lleva latido, así que el proxy ya no corta la espera de un arranque en frío.

#### Scenario: Primera entrada con el historial apagado
- **GIVEN** un estudiante con `save_history=false` y una conversación con el check-in hecho y sin mensajes
- **WHEN** entra en el chat
- **THEN** el saludo aparece en el hilo, el servidor no guardó ningún mensaje y no hay nada del saludo en `localStorage` ni en `sessionStorage`
- **Verificado por**: `frontend/src/pages/__pruebas__/saludo-sin-historial.test.tsx`, caso «muestra el saludo cuando no se guardó», y `frontend/e2e/saludo-sin-historial.spec.ts`, caso «el saludo aparece sin interceptar /greeting»

#### Scenario: Volver a entrar sin recargar la página
- **GIVEN** que el saludo ya está en el hilo en memoria de esa conversación
- **WHEN** el estudiante sale a otra pantalla y vuelve a entrar en la conversación
- **THEN** no hay una segunda petición a `/greeting` y el saludo sigue en el hilo
- **Verificado por**: `saludo-sin-historial.test.tsx`, caso «no vuelve a pedir el saludo al volver a entrar», y `saludo-sin-historial.spec.ts`, que cuenta las peticiones a `/greeting`

#### Scenario: Entrada directa al modo voz
- **GIVEN** las mismas condiciones
- **WHEN** el estudiante entra por `/voice`
- **THEN** el saludo aparece en el hilo en memoria igual que en el chat
- **Verificado por**: `saludo-sin-historial.test.tsx`, caso «en modo voz también se muestra»

#### Scenario: Recargar la página
- **GIVEN** una conversación sin historial en la que Mabel ya saludó
- **WHEN** el estudiante recarga la página y vuelve a entrar
- **THEN** el servidor no llama al modelo, responde que ya saludó (el evento `{"greeting": null}`), y el hilo empieza vacío con el aviso de conversación sin guardar
- **Verificado por**: `backend/tests/test_saludo_sin_historial.py::test_tras_recargar_no_se_vuelve_a_generar` y `saludo-sin-historial.spec.ts`, caso «tras recargar no hay segundo saludo»

#### Scenario: El saludo no llegó a quien lo pidió
- **GIVEN** una conversación sin historial cuyo saludo todavía se está generando
- **WHEN** quien lo pidió se desconecta antes de recibirlo
- **THEN** el servidor deja de generarlo y no anota `saludo_generado_at`, y la próxima entrada vuelve a pedir el saludo: el estudiante no lo vio. Si el servidor no se enterara a tiempo y terminara de generarlo, tampoco lo anota: antes de anotar pregunta si el cliente sigue ahí. La app lo ve porque ningún middleware es un `BaseHTTPMiddleware`: con el `@app.middleware("http")` de antes, `request.is_disconnected()` devolvía siempre `False` y el saludo se anotaba igual (validación de `flujo-del-estudiante`, C1/P1)
- **Verificado por**: `backend/tests/test_saludo_con_la_pila_real.py`, con `app.main.app` y un cliente que se va, a nivel ASGI y con uvicorn (`httptools` y `h11`), y `backend/tests/test_saludo_sin_historial.py::test_si_quien_lo_pidio_ya_no_esta_no_se_marca`, en el servicio

#### Scenario: El modelo falla al saludar
- **WHEN** el modelo no da el saludo (un error del proveedor, o un arranque en frío que pasa del plazo del adaptador)
- **THEN** el servidor no anota `saludo_generado_at`, y el siguiente intento lo genera. La marca se escribe después del modelo, nunca antes
- **Verificado por**: `backend/tests/test_saludo_sin_historial.py::test_si_el_modelo_falla_no_se_marca_y_el_siguiente_intento_lo_genera` y `::test_la_marca_se_escribe_despues_del_modelo`

#### Scenario: El modo voz se cierra mientras llega el saludo
- **GIVEN** un estudiante sin historial que entra por `/voice` y sale a otra pantalla mientras Mabel genera el saludo
- **WHEN** el saludo llega con la pantalla ya cerrada, y el estudiante vuelve a la conversación
- **THEN** el saludo está en el hilo en memoria, como en el chat: el servidor ya lo dio por dado y no lo vuelve a generar
- **Verificado por**: `saludo-sin-historial.test.tsx`, caso «en modo voz, si se sale con el saludo en vuelo, está en el hilo al volver»

#### Scenario: El estudiante abre otra conversación mientras llega el saludo
- **GIVEN** un estudiante sin historial que, mientras Mabel genera el saludo de la conversación A, abre otra conversación B desde la barra lateral
- **WHEN** el saludo de A llega con B a la vista, y el estudiante vuelve después a A
- **THEN** el hilo de B no se toca; el saludo espera en la memoria del cliente (`saludosPendientes`, nunca en `localStorage` ni `sessionStorage`) y aparece en el hilo de A al cargarlo, sin pedirlo otra vez. Añadido en la segunda validación (C3): el cliente lo tiraba, y el servidor ya lo había dado por dado
- **Verificado por**: `chatStore.test.ts`, caso «el saludo que llega con otra conversación abierta espera en memoria a la suya», y `saludo-sin-historial.test.tsx`, caso «si se abre otra conversación mientras llega el saludo, está en el hilo al volver»

#### Scenario: Guarda invertida
- **WHEN** el cliente vuelve a recargar el hilo sin añadir el saludo devuelto, o lo vuelve a pedir aunque el hilo ya lo tenga; el servidor marca antes de generar o aunque el cliente se haya ido; el router deja de pasarle `request.is_disconnected`; o la redirección vuelve a ser un `BaseHTTPMiddleware`
- **THEN** fallan los casos correspondientes
- **Verificado por**: mutaciones M1, M2 y M17 del diseño de `flujo-del-estudiante`, MV1, MMW, MC1-antes y MP2 de su validación, y B2-M9 del diseño de `saludo-con-latido`

### Requirement: Sin historial, Mabel recuerda la conversación abierta sin guardarla
Con `save_history` apagado, cada mensaje SHALL llegar al modelo con los turnos anteriores de la conversación abierta (hasta `CONTEXT_WINDOW_SIZE`), igual que con el historial encendido, y el servidor NO SHALL guardarlos. Los turnos los envía el cliente desde su hilo en memoria, y cada uno SHALL llevar una firma HMAC que el servidor emitió al producirlo o recibirlo —también el mensaje de un turno en el que el modelo no respondió—; el servidor SHALL descartar en silencio todo turno sin firma válida, sin cortar el mensaje. La firma garantiza que cada turno es exactamente lo que el servidor produjo o recibió, en esa conversación y con ese rol; NO garantiza el orden, la repetición ni la omisión de turnos, y el saludo firmado no pasó por el filtro de riesgo: riesgo residual aceptado en la validación (design, «Risks»). Hallazgo del 2026-09-26: hasta ahora el servidor enviaba al modelo solo el último mensaje, y Mabel no recordaba nada de lo anterior.

#### Scenario: La conversación abierta tiene memoria
- **GIVEN** un estudiante con `save_history=false` que ya intercambió dos mensajes con Mabel
- **WHEN** envía el tercero
- **THEN** el modelo recibe los turnos anteriores más el nuevo, y en la base no se guarda ningún mensaje
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_el_modelo_recibe_los_turnos_anteriores` y `::test_no_se_guarda_ningun_mensaje`

#### Scenario: Un turno falsificado no entra
- **WHEN** el cliente envía un turno con el contenido o la firma alterados, sin firma, con la firma truncada o reducida al prefijo `v1.`, o de otra conversación
- **THEN** ese turno no llega al modelo
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_un_turno_falsificado_se_descarta` (parametrizada en esas seis formas; las de firma truncada y prefijo, añadidas en la validación, P5)

#### Scenario: Una firma con caracteres que no son ASCII
- **WHEN** el cliente envía un turno cuya firma no es texto ASCII
- **THEN** ese turno se descarta en silencio y el mensaje termina como siempre. Añadido en la validación (C6): `hmac.compare_digest` lanzaba `TypeError` y cortaba el stream a medias
- **Verificado por**: `test_memoria_sin_historial.py::test_una_firma_con_caracteres_raros_se_descarta_sin_cortar_el_mensaje`

#### Scenario: Un turno sin respuesta
- **GIVEN** un estudiante sin historial cuyo mensaje se quedó sin respuesta porque el modelo falló
- **WHEN** envía el siguiente
- **THEN** el mensaje sin respuesta llega al modelo como contexto, igual que con historial, donde ya estaba guardado: el evento de error trae su firma y el cliente se la pone a ese mensaje y a ningún otro, así que los turnos anteriores conservan las suyas y viajan todos. Añadido en la validación (C5); los turnos previos, en la segunda (P3)
- **Verificado por**: `test_memoria_sin_historial.py::test_el_mensaje_de_un_turno_sin_respuesta_trae_su_firma` y `chatStore.test.ts`, caso «un mensaje sin respuesta guarda la firma del error y vuelve como contexto», que parte de un saludo, un mensaje y una respuesta firmados; la mutación MN-C5rol (la firma a todo mensaje del estudiante) cae

#### Scenario: Tope
- **WHEN** el cliente envía más turnos que la ventana, o un turno más largo que el máximo
- **THEN** la petición se rechaza con 422 o se recorta a la ventana, sin llegar al modelo con más contexto del permitido
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_el_contexto_tiene_tope`

#### Scenario: De extremo a extremo
- **GIVEN** un estudiante con `save_history=false` que abre una conversación y recibe el saludo
- **WHEN** envía tres mensajes
- **THEN** el tercero llega al modelo con los dos anteriores, la respuesta anterior y el saludo, y la base sigue sin mensajes
- **Verificado por**: `frontend/e2e/saludo-sin-historial.spec.ts`, caso «el tercer mensaje llega con contexto», contra el modelo falso

#### Scenario: Un evento partido entre dos lecturas del stream
- **WHEN** el cierre con las firmas llega cortado en dos lecturas
- **THEN** el cliente lo recompone: el texto de la respuesta y su firma quedan enteros. Añadido al implementar: el lector partía cada lectura por su cuenta, y una firma cortada invalidaba el turno
- **Verificado por**: `frontend/src/stores/__pruebas__/chatStore.test.ts`, caso «un evento partido entre dos lecturas no se pierde»

#### Scenario: Guarda invertida
- **WHEN** el servidor vuelve a enviar solo el último mensaje, deja de verificar la firma, o guarda los turnos
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones M14, M15 y M16 del diseño

### Requirement: Una conversación sin historial avisa de que no se guarda
En el chat y en el modo voz, una conversación con `save_history` apagado SHALL mostrar un aviso permanente y discreto: la conversación no se guarda y empezará de cero si se recarga o se sale. Así, al volver a una conversación vacía, el estudiante sabe por qué lo está.

#### Scenario: Aviso visible
- **GIVEN** un estudiante con `save_history=false`
- **WHEN** abre una conversación, nueva o después de recargar
- **THEN** ve el aviso, y con el historial encendido no aparece
- **Verificado por**: `frontend/src/pages/__pruebas__/aviso-sin-historial.test.tsx` (chat y voz, encendido y apagado) y `saludo-sin-historial.spec.ts`, caso «tras recargar no hay segundo saludo y se ve el aviso»

#### Scenario: Cabe en el móvil más estrecho, en el chat
- **GIVEN** una pantalla de 320 × 568
- **WHEN** se abre la conversación en el chat
- **THEN** el aviso se ve entero sobre la caja de texto, sin que nada pulsable se pise ni se salga
- **Verificado por**: `saludo-sin-historial.spec.ts`, caso «en el chat, el aviso cabe sobre la caja de texto a 320 px»

#### Scenario: En el modo voz, el aviso no le quita sitio a Mabel
- **GIVEN** una conversación con dos turnos a la vista, en 320 × 568, 360 × 640, 375 × 667, 390 × 844 y en escritorio
- **WHEN** se abre en el modo voz
- **THEN** el aviso va al pie de la conversación, dentro de su franja; la cara de Mabel no pasa bajo la cabecera, su nombre y su píldora de estado se ven sin que nada los tape, y el aviso se ve entero sin pisar la barra ni a Mabel. Precisado en la validación (I1): bajo la barra, su altura se la comía la zona de Mabel
- **Verificado por**: `saludo-sin-historial.spec.ts`, caso «en Voz, con dos turnos, el aviso no le quita sitio a Mabel», que entra desde el chat sin recargar y mide lo pintado (`elementFromPoint`)

#### Scenario: Guarda invertida
- **WHEN** el aviso desaparece con el historial apagado, aparece con el historial encendido, se anuncia como región viva o cambia de texto
- **THEN** fallan los casos correspondientes
- **Verificado por**: mutaciones MA1-MA6 (tarea 8.4 de `tasks.md`)

### Requirement: La firma de turnos tiene sus tres guardas verificadas
La clave con la que se firman los turnos de una conversación sin historial SHALL derivarse de `JWT_SECRET` con la etiqueta propia de los turnos, y NO SHALL ser el secreto tal cual. La verificación de una firma SHALL compararla en tiempo constante. Solo los roles `user` y `assistant` SHALL poder firmarse o verificarse.

#### Scenario: La clave es derivada
- **WHEN** se firma un turno
- **THEN** la firma es la que sale del HMAC del secreto con la etiqueta de los turnos, y no la que saldría firmando con el secreto
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestLaClaveSeDerivaConSuEtiqueta`

#### Scenario: La comparación no delata nada por tiempo
- **WHEN** se lee el código de `turno_es_valido`
- **THEN** compara con `hmac.compare_digest` y no con una igualdad
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestLaComparacionEsEnTiempoConstante`

#### Scenario: Ningún otro rol se firma
- **WHEN** se pide firmar o verificar un turno con el rol `system`, `tool` u otro
- **THEN** no se firma, y no verifica aunque la firma esté bien construida
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestSoloSeFirmanLosRolesDeUnaConversacion`

#### Scenario: Guardas invertidas
- **WHEN** se firma con el secreto sin derivar, se cambia la etiqueta, se compara con `==` o se añade `system` a los roles
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A1-M9 a A1-M12 (`tasks.md`, grupo 7)

### Requirement: El diálogo de apagar el historial dice lo que hará el servidor
Al apagar «Guardar historial», el diálogo SHALL decir, en pocas líneas, lo que hará `HistoryService.apply_history_toggle_off` con el alcance del estudiante: con «También para el estudio de la universidad», que las conversaciones salen de la barra lateral, que la universidad las conserva para el estudio, que las nuevas no se guardan y cómo borrarlas de verdad; con «Solo para acompañarte», que se borran para siempre, qué se queda y que no se puede deshacer. SHALL nombrar el alcance con el rótulo que el estudiante eligió, nunca con el código. Con el alcance sin comprobar, NO SHALL dejar confirmar.

#### Scenario: Lo anuncia el servidor, en cada estado de consentimiento
- **GIVEN** un estudiante sin consentimiento, con `solo_uso`, `uso_mejora_anon` o `uso_investigacion`, con el suyo revocado, con una versión nueva publicada o con la v2 revocada y la v1 vigente
- **WHEN** Ajustes pregunta qué hará apagar el historial y el estudiante lo apaga
- **THEN** lo que anunció `al_apagar_historial` en `GET /users/me/consent-status` es lo que `POST /users/me/history/toggle-off` hace de verdad con sus sesiones: las oculta y conserva, o las borra
- **Verificado por**: `backend/tests/test_lo_que_anuncia_apagar_el_historial.py` y `backend/tests/postgres/test_apagar_el_historial_en_postgres.py`

#### Scenario: El diálogo pregunta cada vez que se abre
- **GIVEN** que el estudiante redujo su consentimiento, o que el servidor dijo otra cosa la última vez
- **WHEN** vuelve a abrir el diálogo de apagar el historial
- **THEN** dice que está comprobando y no deja confirmar hasta que el servidor responda, y una respuesta vieja que llegue después no cambia lo que anuncia
- **Verificado por**: `frontend/src/components/settings/__pruebas__/ocultar-historial.test.tsx`

#### Scenario: Las dos variantes
- **WHEN** se abre el diálogo con `uso_mejora_anon` y con `solo_uso`
- **THEN** el primero dice que oculta y nombra «También para el estudio de la universidad»; el segundo dice que borra para siempre y que no se puede deshacer
- **Verificado por**: `frontend/src/components/settings/__pruebas__/ocultar-historial.test.tsx`

#### Scenario: El consentimiento sin comprobar
- **GIVEN** que Ajustes todavía no sabe el alcance (`null`)
- **WHEN** se abre el diálogo
- **THEN** dice que está comprobando el consentimiento y el botón de confirmar está deshabilitado aunque se escriba CONFIRMAR
- **Verificado por**: `ocultar-historial.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el diálogo vuelve a imprimir `uso_mejora_anon`, o a dejar confirmar sin el alcance
- **THEN** cae `ocultar-historial.test.tsx`
- **Verificado por**: mutaciones D1E-M8 y D1E-M9

