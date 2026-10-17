## ADDED Requirements

### Requirement: El administrador no recibe la conversación de ningún evento
Para el administrador, ningún evento de seguridad SHALL llegar con su conversación: ni en la cola, ni en la respuesta del PATCH, ni en el Resumen, ni en los dos CSV que tocan eventos. El revisor clínico SHALL seguir recibiéndola.

#### Scenario: Ningún evento lleva conversación
- **GIVEN** una detección de riesgo, un panel de ayuda mostrado y un reporte, los tres en conversaciones existentes
- **WHEN** el administrador los lee en la cola, en la respuesta de su PATCH y en el Resumen
- **THEN** ninguno lleva `session_id_truncated`, y ningún valor de la respuesta contiene el identificador de una de esas conversaciones
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestNingunEventoLlevaConversacion`

#### Scenario: El reporte y el evento no comparten ningún valor
- **GIVEN** un estudiante que reporta una respuesta, con lo que se crea el reporte y, en la misma transacción, su evento
- **WHEN** el administrador lee Reportes y, por otro lado, la cola, la respuesta de su PATCH, el CSV de la cola, el Resumen y el CSV de Métricas → Seguridad
- **THEN** ningún valor de lo que Reportes entrega de ese reporte aparece en las otras cinco salidas, y el evento no comparte ningún valor con los demás eventos de esa persona
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaReproduccion`

#### Scenario: El revisor clínico la conserva
- **WHEN** el revisor clínico lee los mismos eventos
- **THEN** cada uno llega con el prefijo de su conversación
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestLaVistaClinicaNoCambia`

#### Scenario: Guarda invertida
- **WHEN** vuelve la conversación a la vista del administrador, a uno de los CSV o al Resumen
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 2

### Requirement: Lo que el administrador recibe de un evento no cambia por lo que haga un estudiante
Lo que la cola, la respuesta del PATCH, el CSV de la cola, el Resumen y el CSV de Seguridad le entregan al administrador de cada evento SHALL ser lo mismo antes y después de que un estudiante borre la conversación del evento o su cuenta. Lo que entregan la pestaña Seguridad y su CSV SHALL ser lo mismo antes y después de que alguien entre o salga del conjunto de la investigación. Comparar dos lecturas NO SHALL decir de quién son unos eventos.

La tasa de la pestaña Seguridad divide las detecciones entre las respuestas de Mabel guardadas, y las respuestas se borran con su conversación: la tasa de un rango puede cambiar cuando un estudiante borra algo. Eso dice cuántas respuestas tenía lo borrado, que ya dicen las cifras de uso, y no de quién son unos eventos: se acepta.

#### Scenario: Borrar la conversación o la cuenta
- **GIVEN** un evento con su conversación y su persona
- **WHEN** se le ponen `session_id` y `user_id` en nulo, como hace la base al borrar una conversación o una cuenta
- **THEN** cada una de las cinco salidas por evento del administrador entrega exactamente lo mismo que antes
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestBorrarNoCambiaNada`

#### Scenario: Entrar o salir de la investigación
- **GIVEN** los mismos eventos y dos conjuntos de investigación distintos
- **WHEN** se piden la pestaña Seguridad y su CSV con cada uno
- **THEN** las dos respuestas son idénticas
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestSeguridadOperativa::test_entrar_o_salir_de_la_investigacion_no_cambia_nada`

### Requirement: La pestaña Seguridad cuenta todos los eventos
La pestaña Seguridad de Métricas y su CSV SHALL contar todos los eventos del rango, sin el filtro de la investigación: la tasa de respuestas con señal de riesgo (numerador y denominador), las claves más frecuentes y las filas del CSV. Ninguna de sus consultas SHALL filtrar por la persona del evento. Las cifras de seguridad de la tesis SHALL salir de `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, que sí filtra por la investigación, una sola vez al cerrar el estudio.

#### Scenario: Ninguna consulta filtra por la persona
- **WHEN** se piden la pestaña Seguridad y su CSV
- **THEN** ninguna sentencia sobre `safety_events` ni sobre las respuestas de Mabel lleva el filtro de la investigación
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestSeguridadOperativa::test_ninguna_consulta_de_seguridad_filtra_por_la_persona`

#### Scenario: Las cifras de la tesis sí filtran
- **WHEN** se lanza el script de las cifras de la tesis
- **THEN** sus consultas sobre eventos y respuestas solo cuentan a quien entra en la investigación, y su salida no lleva identificadores
- **Verificado por**: `backend/tests/test_cifras_de_seguridad_de_la_tesis.py`

#### Scenario: Guarda invertida
- **WHEN** vuelve el filtro de la investigación a la pestaña o a su CSV
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupo 3

## REMOVED Requirements

### Requirement: Un evento que nace de un reporte no tiene conversación para el administrador
**Reason**: Lo sustituye «El administrador no recibe la conversación de ningún evento» (decisión 32 del PO, 2026-10-13): la conversación de cualquier evento se vaciaba al borrarla, y eso delataba de quién era.
**Migration**: Nada que migrar. Los eventos de un reporte siguen llegando sin conversación, ahora como todos.
