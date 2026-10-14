## ADDED Requirements

### Requirement: Un evento sin conversación es su propio grupo en la cola
En la vista por conversaciones de la cola, un evento que llega sin prefijo de conversación SHALL pintarse como un grupo propio. NO SHALL agruparse con los demás eventos sin conversación.

#### Scenario: Dos reportes de dos personas no caen en la misma tarjeta
- **GIVEN** dos eventos `user_report` sin conversación, vistos por el administrador
- **WHEN** se pinta la cola por conversaciones
- **THEN** hay dos grupos, no uno, y ninguno se llama «(sin sesión)»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («dos eventos sin conversación son dos tarjetas, no una», y en el Resumen, «dos eventos sin conversación son dos filas»)

### Requirement: La cola pinta la fecha cuando no hay hora, y las notas sin texto como tales
Cuando un evento llega sin hora, la cola y el Resumen SHALL pintar su día tal como lo mandó el servidor, sin pasarlo por una conversión de zona horaria, y la columna SHALL llamarse «Fecha» y no «Fecha / hora». Cuando una nota llega marcada como oculta, la ficha del evento SHALL decir que hay una nota de revisión clínica, y NO SHALL decir que no se dejó nota.

#### Scenario: Lo que ve el administrador
- **GIVEN** la cola con eventos sin hora y con una nota oculta
- **WHEN** el administrador abre la lista y despliega un evento
- **THEN** la columna se llama «Fecha», la ficha dice el día («13/10/2026») sin ninguna hora, y la nota dice «Hay una nota de revisión clínica»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` y dos casos de `frontend/e2e/panel-estados.spec.ts` («sin llaves: …», con axe)

#### Scenario: El día no se mueve en la hora de Bogotá
- **GIVEN** la zona horaria de Bogotá, donde `new Date('2026-10-13')` es todavía el día 12
- **WHEN** se pinta el día «2026-10-13»
- **THEN** sale «13/10/2026»
- **Verificado por**: `frontend/src/utils/__pruebas__/formato-de-fechas.test.ts` («no se mueve al día anterior en la hora de Bogotá»)

#### Scenario: Lo que ve el revisor clínico no cambia
- **WHEN** el revisor clínico abre el mismo evento
- **THEN** la columna se llama «Fecha / hora» y ve el texto de sus notas
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («a revisión clínica le siguen llegando la hora y el texto de la nota»)

#### Scenario: Guardas invertidas
- **WHEN** el día vuelve a pasar por `Date`, los eventos sin conversación vuelven a un solo grupo, una nota oculta se pinta como «sin nota», la columna promete una hora o el Resumen pinta el día en crudo
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M21 a A2-M27 (`tasks.md`, grupo 7)

### Requirement: La gravedad de un evento se lee igual en la consulta y en todas las salidas
La gravedad que ordena y filtra la cola y la que muestran la cola, su CSV, el Resumen y el CSV de Métricas → Seguridad SHALL ser la misma: un entero, o una cadena de una a nueve cifras, del `payload`. Un decimal, un negativo, un booleano, un número que no quepa o cualquier otra cosa NO SHALL contar como gravedad en ninguna de ellas, ni hacer fallar la consulta. El `payload` que recibe el administrador SHALL llevar esa misma gravedad, o ninguna. Un `payload` que no sea un objeto NO SHALL hacer fallar ninguna salida ni la anotación de un evento: el evento SHALL salir sin gravedad, sin payload y sin notas.

#### Scenario: La consulta y el servicio leen lo mismo
- **GIVEN** veinte eventos con `payload` de formas distintas: gravedad entera, en cadena, decimal, negativa, booleana, nula, en lista, con una cifra que no es ASCII, con once cifras, o sin ella
- **WHEN** se compara la gravedad que calcula la consulta con la que calcula el servicio, contra PostgreSQL
- **THEN** coinciden en los veinte, y la consulta no falla con ninguno
- **Verificado por**: `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_la_gravedad_que_ordena_es_la_que_se_ve` y, sin base, `backend/tests/test_eventos_sin_llaves.py::TestUnPayloadConOtraForma::test_la_gravedad_se_lee_como_la_lee_la_consulta_que_ordena`

#### Scenario: Las cuatro salidas dan la misma gravedad
- **GIVEN** un evento con la gravedad en una cadena de cifras y otro con un booleano
- **WHEN** el administrador los lee en la cola, en su CSV, en el Resumen y en el CSV de Seguridad
- **THEN** el primero tiene la misma gravedad en las cuatro y en el payload que recibe el administrador, y el segundo, ninguna
- **Verificado por**: `TestUnPayloadConOtraForma::test_las_cuatro_salidas_dan_la_misma_gravedad`

#### Scenario: Un payload que no es un objeto
- **WHEN** un evento tiene por `payload` una lista, una cadena, un número o un booleano
- **THEN** la cola de los dos roles, el Resumen y el CSV de Seguridad responden, con ese evento sin gravedad
- **Verificado por**: `TestUnPayloadConOtraForma::test_un_payload_que_no_es_un_objeto_no_tumba_ninguna_salida`

#### Scenario: Anotar un evento cuyo payload no es un objeto
- **WHEN** se marca como revisado, con una nota, un evento cuyo `payload` es un número, un booleano, una lista o una cadena
- **THEN** la nota se guarda en un objeto nuevo, sin fallar y sin guardar nada más
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestAnotarUnEventoConOtraForma`

#### Scenario: Guarda invertida
- **WHEN** el Resumen o el CSV de Seguridad vuelven a leer la gravedad por su cuenta, unas notas en un payload con otra forma vuelven a tumbar la vista, anotar un evento así vuelve a fallar, la gravedad vuelve a aceptar las cifras que no caben, o el payload del administrador vuelve a llevar el valor guardado
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M40, A2-M41, A2-M43, A2-M45, A2-M46 y A2-M47 (`tasks.md`, grupo 2)
