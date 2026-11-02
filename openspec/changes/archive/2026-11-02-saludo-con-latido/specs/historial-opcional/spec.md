## MODIFIED Requirements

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
