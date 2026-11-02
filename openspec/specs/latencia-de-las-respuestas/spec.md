# latencia-de-las-respuestas Specification

## Purpose
TBD - created by archiving change saludo-con-latido. Update Purpose after archive.
## Requirements
### Requirement: El saludo guardado lleva su marca
Todo saludo que se guarda (con `save_history` encendido) SHALL llevar `meta.greeting = true`. Es la marca con la que el índice único `uq_messages_session_greeting` evita los saludos duplicados y con la que las cifras de latencia lo dejan fuera. Ninguna respuesta a un mensaje del estudiante SHALL llevarla.

#### Scenario: El saludo y una respuesta
- **GIVEN** un estudiante con `save_history=true`
- **WHEN** recibe el saludo y después la respuesta a su primer mensaje
- **THEN** el mensaje guardado del saludo lleva `meta.greeting = true` y el de la respuesta no lleva la clave
- **Verificado por**: `backend/tests/test_latencia_sin_saludos.py::TestLaMarca::test_el_saludo_lleva_la_marca_y_la_respuesta_no`

### Requirement: Ninguna cifra de latencia cuenta el saludo
La latencia de Mabel SHALL medirse sobre sus respuestas a un mensaje del estudiante. El saludo no responde a nada, y su espera es sobre todo la del arranque del modelo. Toda cifra de latencia del panel SHALL excluir las filas con `meta.greeting = true`, con un predicado que cuenta toda fila sin la marca, también la que no tiene `meta` (`(meta ->> 'greeting') IS DISTINCT FROM 'true'`): ninguna respuesta lleva la clave `greeting`, así que en todas `meta ->> 'greeting'` es `NULL`. Son cifras de latencia:
- en el Resumen, `latency_avg_ms` y `latency_per_day_30d`;
- en la pestaña Técnica, `latency_percentiles_per_day` y `pct_turns_under_20s`, en el numerador y en el denominador;
- el CSV técnico (`export.csv?tab=technical`), que SHALL dejar fuera las filas de los saludos.

El consumo de fichas por día SHALL seguir contando los saludos: son uso del modelo. La latencia de cada saludo SHALL seguir guardándose: es la medida de cuánto tarda un saludo en frío.

#### Scenario: Todas las consultas del panel que leen la latencia
- **WHEN** se compilan las consultas del Resumen, de la pestaña Técnica y de su CSV, con grupo y sin él
- **THEN** cada consulta que lee `messages.latency_ms` lleva el predicado del saludo, y la del consumo de fichas no
- **Verificado por**: `backend/tests/test_latencia_sin_saludos.py::TestLasConsultasDeLatencia::test_toda_consulta_del_panel_que_lee_la_latencia_deja_fuera_el_saludo` y `::test_el_consumo_de_fichas_sigue_contando_el_saludo`

#### Scenario: Las respuestas no llevan la marca y cuentan
- **WHEN** se compila el predicado del saludo
- **THEN** es un `IS DISTINCT FROM`, que con `meta ->> 'greeting'` nulo da verdadero; no un `<>` ni un `NOT (… = …)`, que darían `NULL` en toda respuesta y las dejarían fuera a todas
- **Verificado por**: `backend/tests/test_latencia_sin_saludos.py::TestLasConsultasDeLatencia::test_el_predicado_cuenta_las_respuestas_sin_la_marca`

#### Scenario: Con filas de verdad
- **GIVEN** en PostgreSQL, un saludo de 180 s con su marca y sus fichas, una respuesta de 4 s con `meta` y otra de 25 s sin `meta`
- **WHEN** se piden el Resumen, la pestaña Técnica y su CSV
- **THEN** la media es 14,5 s, la mediana del día 14,5 s, los turnos bajo 20 s son el 50 %, el CSV tiene las dos respuestas y no el saludo, y el consumo de fichas incluye el del saludo
- **Verificado por**: `backend/tests/postgres/test_latencia_sin_saludos_en_postgres.py::test_las_cifras_del_panel_no_cuentan_el_saludo`

#### Scenario: Guarda invertida
- **WHEN** una de las cifras pierde el predicado, o se escribe con `!=`
- **THEN** falla la prueba que compila las consultas, nombrando la sentencia, o la de PostgreSQL
- **Verificado por**: mutaciones B2-M10 a B2-M15 del diseño

### Requirement: El guion de latencias del estudio deja fuera el saludo y lo cuenta como actividad
`backend/scripts/medir_latencias_del_estudio.py` SHALL dejar los saludos fuera de todas sus cifras: caliente, frío probable y el criterio de la mediana de 20 s. SHALL decir cuántos dejó fuera. Para clasificar una respuesta como caliente o fría, SHALL seguir contando el saludo como actividad del modelo: un saludo que lo despertó hace caliente a la respuesta siguiente.

#### Scenario: El saludo no entra en las cifras
- **GIVEN** un saludo de 180 s y una respuesta de 5 s
- **WHEN** el guion las clasifica
- **THEN** los 180 s no aparecen ni en caliente ni en frío, y el guion cuenta un saludo fuera
- **Verificado por**: `backend/tests/test_latencia_sin_saludos.py::TestElGuionDeLatencias::test_el_saludo_no_entra_en_ninguna_cifra`

#### Scenario: El saludo despierta al modelo
- **GIVEN** un saludo que termina un minuto antes de que empiece una respuesta, sin ninguna otra actividad en los cinco minutos anteriores
- **WHEN** el guion clasifica la respuesta
- **THEN** la cuenta como caliente; sin el saludo en la línea de actividad sería fría
- **Verificado por**: `backend/tests/test_latencia_sin_saludos.py::TestElGuionDeLatencias::test_el_saludo_cuenta_como_actividad_para_el_siguiente`

#### Scenario: La consulta del guion trae la marca
- **GIVEN** en PostgreSQL, un saludo, una respuesta con `meta` y otra sin `meta`
- **WHEN** se ejecuta la consulta del guion
- **THEN** trae las tres filas, y solo la del saludo con la marca
- **Verificado por**: `backend/tests/postgres/test_latencia_sin_saludos_en_postgres.py::test_la_consulta_del_guion_marca_el_saludo`

#### Scenario: Guarda invertida
- **WHEN** el guion vuelve a contar el saludo en sus cifras, o lo saca de la línea de actividad
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones B2-M16 y B2-M17 del diseño

