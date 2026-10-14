## ADDED Requirements

### Requirement: Lo que el administrador recibe de un evento es una lista de permitidos
En toda salida del panel que entregue un evento de seguridad al administrador (la cola, la respuesta de su PATCH y el widget del Resumen), el `payload` SHALL contener únicamente las claves `severity`, `keywords`, `filter`, `trigger` y `lines_shown`. Cualquier otra clave que el evento tenga guardada, presente o futura, NO SHALL salir. El revisor clínico SHALL seguir recibiendo el `payload` como hasta ahora.

#### Scenario: El código del reporte no sale
- **GIVEN** un evento `user_report` con `payload = {"report_id": "<uuid>"}`
- **WHEN** el administrador lista la cola
- **THEN** el evento llega sin `report_id`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaDelAdministrador::test_el_codigo_del_reporte_no_sale`

#### Scenario: Una clave nueva no sale hasta que alguien la permita
- **GIVEN** un evento cuyo `payload` lleva una clave que nadie declaró, y `message_id`
- **WHEN** el administrador lista la cola
- **THEN** ninguna de las dos llega; `severity`, `keywords` y `filter` sí
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaDelAdministrador::test_solo_salen_las_claves_permitidas`

#### Scenario: El revisor clínico recibe lo de siempre
- **WHEN** el revisor clínico lista la misma cola
- **THEN** recibe el `payload` de hoy, la conversación, la hora y sus notas
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaVistaClinica`

#### Scenario: Guarda invertida
- **WHEN** la vista del administrador vuelve a construirse quitando claves de la vista clínica
- **THEN** cae `test_solo_salen_las_claves_permitidas`
- **Verificado por**: mutación (`tasks.md`, grupo 2)

### Requirement: Un evento que nace de un reporte no tiene conversación para el administrador
Para el administrador, un evento `user_report` SHALL llegar sin el prefijo de su conversación, en la cola, en la respuesta del PATCH y en el Resumen.

#### Scenario: El reporte y el evento no comparten ningún valor
- **GIVEN** un estudiante que reporta una respuesta, con lo que se crea el reporte y, en la misma transacción, su evento
- **WHEN** el administrador lee Reportes y, por otro lado, la cola, el Resumen, el CSV de la cola, el CSV de Métricas → Seguridad y la bitácora
- **THEN** ningún valor de lo que Reportes entrega de ese reporte (su código, quién lo hizo, su mensaje, su hora) aparece en las otras cinco salidas, y el evento no comparte conversación ni seudónimo con ningún otro
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaReproduccion::test_un_reporte_no_lleva_a_ningun_evento`

#### Scenario: Guarda invertida
- **WHEN** vuelve el prefijo de la conversación a los eventos `user_report` del administrador
- **THEN** cae `test_un_reporte_no_lleva_a_ningun_evento`
- **Verificado por**: mutación (`tasks.md`, grupo 2)

### Requirement: El administrador recibe la fecha de un evento, no su hora
En la cola, en la respuesta del PATCH y en el Resumen, el administrador SHALL recibir `created_on`, la fecha del evento en la hora de Bogotá, y `created_at` en `null`. El revisor clínico SHALL recibir las dos. Dentro de un mismo día, el orden en que el administrador recibe los eventos NO SHALL depender de su hora.

#### Scenario: La hora no sale por ningún campo
- **GIVEN** un evento de las 23:59:58 de un día, hora de Bogotá
- **WHEN** el administrador lo recibe
- **THEN** `created_at` es `null`, `created_on` es ese día, y ningún otro campo de la respuesta contiene la hora
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaHora::test_el_administrador_recibe_la_fecha`

#### Scenario: El orden dentro del día no sigue la hora
- **GIVEN** varios eventos del mismo día, estado y gravedad
- **WHEN** el administrador los lista, en una página o en varias
- **THEN** salen ordenados por su identificador, no por su hora, y ninguna página repite ni se salta un evento
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaHora::test_el_orden_dentro_del_dia_no_sigue_la_hora` (con PostgreSQL)

#### Scenario: Guarda invertida
- **WHEN** vuelve `created_at` a la vista del administrador, o el orden vuelve a ser por hora
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones (`tasks.md`, grupo 3)

### Requirement: El administrador sabe que hay una nota de revisión, no qué dice
En la cola y en la respuesta del PATCH, cada nota de revisión SHALL llegar al administrador con su estado, el rol de quien la escribió y cuándo, y con el texto en `null`. El revisor clínico SHALL recibir el texto.

#### Scenario: Una nota con un nombre dentro no llega al administrador
- **GIVEN** un evento con una nota del revisor que nombra al estudiante y su correo
- **WHEN** el administrador lista la cola, o marca el evento
- **THEN** recibe que hay una nota, de qué estado y cuándo, y ni el nombre ni el correo aparecen en ninguna parte de la respuesta
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLasNotas`

#### Scenario: Guarda invertida
- **WHEN** vuelve el texto de la nota a la vista del administrador
- **THEN** cae la prueba
- **Verificado por**: mutación (`tasks.md`, grupo 4)
