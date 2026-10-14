# eventos-de-seguridad Specification

## Purpose
Que la bandeja de eventos de seguridad hable un solo idioma y guarde solo lo necesario: un vocabulario único para los estados de un evento y un tope de longitud para las notas de revisión. Nació en el cambio `privacidad-y-auditoria`.
## Requirements
### Requirement: Un solo vocabulario para los estados de un evento de seguridad
Los estados `active`, `reviewed` y `resolved` de un evento de seguridad SHALL mostrarse como «Sin revisar», «Revisado» y «Resuelto» en toda pantalla del panel que muestre eventos: la cola de crisis y el Resumen. El mapa SHALL declararse en un único módulo del frontend. NO SHALL incluir estados de otros dominios, como los de Reportes (`open`, `triaged`, `dismissed`), que conservan su propio vocabulario.

#### Scenario: El mismo evento en las dos pantallas
- **GIVEN** un evento en estado `reviewed` y otro en estado `active`
- **WHEN** se muestran en la cola de crisis y en el widget de últimas conversaciones con eventos del Resumen
- **THEN** las dos pantallas dicen «Revisado» y «Sin revisar»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: El mapa no mezcla dominios
- **WHEN** se lee el módulo del vocabulario de estados de eventos
- **THEN** solo contiene `active`, `reviewed` y `resolved`
- **Verificado por**: `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts`

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a usar un mapa propio que dice «En revisión» para `reviewed`
- **THEN** falla la prueba de las dos pantallas
- **Verificado por**: mutación M9 del diseño

### Requirement: Las notas de revisión tienen un tope de longitud
`SafetyEventStatusUpdate.notes` y `ReportStatusUpdate.notes` SHALL aceptar como máximo 2 000 caracteres y responder 422 por encima, sin llegar al servicio (decisión del PO del 2026-09-26: el mismo tope para eventos y reportes). Los campos de notas de la cola de crisis y de Reportes SHALL impedir escribir más allá de ese tope. Las notas se acumulan en la fila del evento (`payload.admin_notes`) o del reporte y no tenían límite alguno.

#### Scenario: Nota en el límite
- **WHEN** el revisor o el administrador cambian el estado de un evento con una nota de 2 000 caracteres
- **THEN** el cambio se acepta
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_2000_caracteres_se_acepta`

#### Scenario: Nota por encima del límite
- **WHEN** la nota de un evento o de un reporte tiene 2 001 caracteres
- **THEN** la petición recibe 422 y el servicio no llega a ejecutarse, así que el evento o el reporte no cambian
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_mas_de_2000_caracteres_se_rechaza` y `::test_la_ruta_rechaza_la_nota_de_mas_sin_tocar_el_evento`, parametrizadas por evento y reporte

#### Scenario: El formulario respeta el tope
- **WHEN** se escribe en el campo de notas de la cola o de Reportes
- **THEN** el campo no admite más de 2 000 caracteres
- **Verificado por**: los casos «el campo de notas de la cola no admite más de 2 000 caracteres» y «el de Reportes, tampoco» en `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se quita `max_length` de uno de los dos schemas, o `maxLength` de uno de los dos campos
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M10 y M12 del diseño

### Requirement: Un evento sin conversación es su propio grupo en la cola
En la vista por conversaciones de la cola, que solo tiene revisión clínica, un evento que llega sin conversación SHALL pintarse como un grupo propio. NO SHALL agruparse con los demás eventos sin conversación.

#### Scenario: Dos eventos sin conversación no caen en la misma tarjeta
- **GIVEN** dos eventos sin conversación, vistos por el revisor clínico
- **WHEN** se pinta la cola por conversaciones
- **THEN** hay dos grupos, no uno, y ninguno se llama «(sin sesión)»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` («dos eventos sin conversación son dos tarjetas, no una»)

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

### Requirement: La cola del administrador es una lista, y el Resumen muestra eventos sueltos
Para el administrador, la cola de eventos SHALL pintarse como una lista de eventos, sin la vista por conversaciones ni su conmutador. El conmutador SHALL pintarse para revisión clínica, y decidirse por el rol de quien mira, no por los datos recibidos. El widget del Resumen SHALL llamarse «Últimos eventos de seguridad» y pintar una fila por evento, con su fecha, su tipo, su gravedad y su estado, sin columna de conversación.

#### Scenario: El administrador ve la lista
- **WHEN** el administrador abre la cola de eventos
- **THEN** ve la lista de eventos y no hay conmutador «Por sesión / Lista de eventos»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx` y el caso «sueltos: el administrador ve la lista, sin conmutador» de `frontend/e2e/panel-estados.spec.ts`, con axe

#### Scenario: Revisión clínica conserva la vista por conversaciones
- **WHEN** el revisor clínico abre la cola
- **THEN** ve el conmutador, y por defecto la vista por conversaciones
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: El Resumen
- **GIVEN** cinco eventos recientes
- **WHEN** el administrador abre el Resumen
- **THEN** el widget se llama «Últimos eventos de seguridad», tiene una fila por evento y ninguna columna de conversación
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el conmutador vuelve a pintarse para el administrador, o el widget vuelve a agrupar por conversación
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 4

