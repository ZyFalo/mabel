## ADDED Requirements

### Requirement: Sin historial, Mabel saluda una sola vez por conversación
Cuando el estudiante tiene `save_history` apagado y la conversación tiene el check-in hecho, el cliente SHALL añadir al hilo en memoria el saludo que devuelve `POST /sessions/{id}/greeting` con `id` nulo, en el chat y en el modo voz. El cliente NO SHALL volver a pedirlo mientras ese hilo siga en memoria, y el servidor NO SHALL volver a generarlo después, tampoco tras recargar la página: solo anota la hora del saludo en `sessions.meta` (`saludo_generado_at`), nunca su contenido. El contenido del saludo NO SHALL guardarse en el servidor ni en el almacenamiento del navegador. Flujo aprobado por el PO el 2026-09-26.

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
- **THEN** el servidor no llama al modelo, responde que ya saludó, y el hilo empieza vacío con el aviso de conversación sin guardar
- **Verificado por**: `backend/tests/test_saludo_sin_historial.py::test_tras_recargar_no_se_vuelve_a_generar` y `saludo-sin-historial.spec.ts`, caso «tras recargar no hay segundo saludo»

#### Scenario: Guarda invertida
- **WHEN** el cliente vuelve a recargar el hilo sin añadir el saludo devuelto, o lo vuelve a pedir aunque el hilo ya lo tenga
- **THEN** fallan los casos correspondientes
- **Verificado por**: mutaciones M1, M2 y M17 del diseño

### Requirement: Sin historial, Mabel recuerda la conversación abierta sin guardarla
Con `save_history` apagado, cada mensaje SHALL llegar al modelo con los turnos anteriores de la conversación abierta (hasta `CONTEXT_WINDOW_SIZE`), igual que con el historial encendido, y el servidor NO SHALL guardarlos. Los turnos los envía el cliente desde su hilo en memoria, y cada uno SHALL llevar una firma HMAC que el servidor emitió al producirlo o recibirlo; el servidor SHALL descartar todo turno sin firma válida. Hallazgo del 2026-09-26: hasta ahora el servidor enviaba al modelo solo el último mensaje, y Mabel no recordaba nada de lo anterior.

#### Scenario: La conversación abierta tiene memoria
- **GIVEN** un estudiante con `save_history=false` que ya intercambió dos mensajes con Mabel
- **WHEN** envía el tercero
- **THEN** el modelo recibe los turnos anteriores más el nuevo, y en la base no se guarda ningún mensaje
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_el_modelo_recibe_los_turnos_anteriores` y `::test_no_se_guarda_ningun_mensaje`

#### Scenario: Un turno falsificado no entra
- **WHEN** el cliente envía un turno con la firma alterada, sin firma, o de otra conversación
- **THEN** ese turno no llega al modelo
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_un_turno_falsificado_se_descarta` (parametrizada: firma alterada, ausente y de otra sesión)

#### Scenario: Tope
- **WHEN** el cliente envía más turnos que la ventana, o un turno más largo que el máximo
- **THEN** la petición se rechaza con 422 o se recorta a la ventana, sin llegar al modelo con más contexto del permitido
- **Verificado por**: `backend/tests/test_memoria_sin_historial.py::test_el_contexto_tiene_tope`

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
- **Verificado por**: `frontend/src/pages/__pruebas__/aviso-sin-historial.test.tsx` (chat y voz, encendido y apagado)
