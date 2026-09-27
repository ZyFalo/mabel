## ADDED Requirements

### Requirement: La regla de elegibilidad vive en un repositorio y se consulta una vez por petición
La lista de estudiantes que entran en la tesis SHALL obtenerse solo de `ResearchEligibilityRepository` (`backend/app/repositories/research_eligibility_repository.py`), con la consulta de hoy: el último consentimiento no revocado de cada persona, con alcance `uso_mejora_anon` y rol `student`. El repositorio SHALL ofrecer la lista (`eligible_user_ids()`) y el filtro sobre una columna de persona (`research_user_id_filter(col)`, con ese nombre, que el detector de `tests/test_datos_de_investigacion.py` reconoce). Una instancia SHALL consultar la base una sola vez aunque se le pidan la lista y el filtro varias veces. `AdminMetricsService` y `AdminStudyImportService` SHALL recibirlo por el constructor, y ningún otro módulo de `backend/app/` SHALL repetir la consulta. Es una garantía de privacidad: decide qué datos llegan a la tesis (Ley 1581, principio de finalidad).

#### Scenario: La misma regla
- **WHEN** corren las pruebas de la regla de elegibilidad contra el repositorio nuevo
- **THEN** pasan sin cambiar ninguna aserción, solo la importación y la forma de llamar
- **Verificado por**: `backend/tests/test_research_eligibility.py` (existente)

#### Scenario: Una consulta por petición
- **GIVEN** un `AdminMetricsService` sobre una sesión que anota sus sentencias
- **WHEN** calcula el Resumen, que pide la lista y el filtro en varias superficies
- **THEN** la base recibe una sola consulta de elegibilidad
- **Verificado por**: `backend/tests/test_superficies_de_investigacion.py::test_la_elegibilidad_se_consulta_una_vez_por_peticion`

#### Scenario: Nadie más la repite
- **WHEN** se recorre `backend/app/`
- **THEN** solo `research_eligibility_repository.py` construye una consulta que compara `Consent.scope` con `RESEARCH_SCOPE`, y ya no existe `backend/app/services/consent_eligibility.py`
- **Verificado por**: `backend/tests/test_superficies_de_investigacion.py::test_solo_el_repositorio_consulta_la_elegibilidad`

#### Scenario: Guarda invertida
- **WHEN** `eligible_user_ids()` consulta la base en cada llamada, o la regla vuelve a excluir solo `role != 'admin'`
- **THEN** falla `test_la_elegibilidad_se_consulta_una_vez_por_peticion`, o `test_research_eligibility.py::TestEstructuraDeLaConsulta::test_exige_el_rol_estudiante_y_no_una_exclusion_de_administradores`
- **Verificado por**: mutaciones M26 y M27 del diseño

### Requirement: Cada superficie de investigación deja fuera a quien no consintió, comprobado al ejecutar sus consultas
Estas superficies SHALL dar el mismo resultado con y sin los datos de quien no es elegible:
- Uso, Bienestar, Técnicas y Estudio;
- las series de investigación del Resumen: el SUS medio, la valoración media de 30 días, las sesiones por día, la distribución del ánimo y la latencia por día;
- la tasa de infracciones y las palabras clave de Seguridad;
- cada pestaña del CSV de Métricas.

No es elegible un estudiante con `solo_uso`, ni uno que bajó de investigación a `solo_uso`, ni el personal aunque tenga consentimiento. En esas superficies, salvo Seguridad (cuyo numerador cuenta a propósito los eventos anónimos, D-14), cada sentencia que lee `sessions`, `messages`, `session_ratings`, `survey_responses` o `empathy_ratings` SHALL llevar en su `WHERE` el filtro de elegibilidad sobre la columna de la persona. Ese filtro SHALL alcanzarse solo por conjunciones, nunca bajo `or_`, `|`, `not_` ni `~`. Es una garantía de privacidad: sin ella, los datos de quien no consintió llegan a la tesis.

#### Scenario: Sentencia por sentencia, sin base
- **GIVEN** la elegibilidad fijada a un id centinela y una sesión que anota cada sentencia y devuelve resultados neutros
- **WHEN** se calcula cada superficie
- **THEN** cada sentencia que lee una de esas tablas lleva, por conjunciones, un `IN` sobre la columna de la persona (`sessions.user_id`, `session_ratings.user_id` o `survey_responses.user_id`, con la unión a `sessions` en mensajes y empatía) con el centinela
- **Verificado por**: `backend/tests/test_superficies_de_investigacion.py::test_cada_consulta_de_investigacion_lleva_el_filtro` (parametrizada: `uso`, `bienestar`, `tecnicas`, `estudio`, `resumen`, `csv-uso`, `csv-bienestar`, `csv-tecnicas` y `csv-estudio`)

#### Scenario: Contra PostgreSQL
- **GIVEN** una base desechable con un estudiante elegible y tres personas no elegibles (con `solo_uso`, que bajó a `solo_uso`, y un revisor clínico con consentimiento), todos con sesiones, mensajes, check-ins, valoraciones, encuestas, valoraciones de empatía y eventos de seguridad
- **WHEN** se calcula cada superficie de investigación con todos, y otra vez tras borrar a los tres no elegibles
- **THEN** los dos resultados son idénticos
- **Verificado por**: `backend/tests/postgres/test_superficies_de_investigacion_en_postgres.py::test_quien_no_consintio_no_cambia_ninguna_superficie` (parametrizada por superficie; marca `postgres`)

#### Scenario: Mover la regla no cambia ningún número
- **GIVEN** la misma base local sembrada, con reloj y clave de seudónimos fijos
- **WHEN** se vuelcan todas las superficies de Métricas y las cinco pestañas del CSV antes del cambio y después de cada tarea que toca consultas
- **THEN** los volcados son idénticos byte a byte
- **Verificado por**: `backend/scripts/volcar_superficies_de_investigacion.py` y `cmp`, antes (tarea 6.1) y después de cada movimiento (tareas 6.3 y 6.4), con los `sha256` citados en la tarea 6.6

#### Scenario: Guarda invertida
- **WHEN** alguien quita el filtro de una sentencia de Uso, de Bienestar (la valoración media) o de Técnicas, o lo mete bajo un `or_`
- **THEN** falla el caso de esa superficie en la prueba sin base y, donde aplica, en la de PostgreSQL
- **Verificado por**: mutaciones M22, M23, M24 y M24b del diseño; y las M9a y M9c de `limpieza-previa`, repetidas contra el detector de ⑧

### Requirement: Las cifras operativas y de seguridad siguen contando a todos
Las cifras del Resumen que dicen lo que pasa ahora SHALL contar a todas las personas, consientan o no la investigación: usuarios, altas de la semana, sesiones de hoy, eventos de seguridad de las últimas 24 h y activos, reportes pendientes y latencia media. También los eventos de seguridad por día y por tipo, y los últimos eventos del Resumen, porque la revisión de la cola de crisis no depende del consentimiento (protocolo SOS, D-14). Filtrar de más es tan grave como filtrar de menos: una crisis de quien eligió `solo_uso` no puede desaparecer del panel.

#### Scenario: Las cifras operativas cambian al borrar a los no elegibles
- **GIVEN** la base de la prueba anterior, sin grupo
- **WHEN** se calcula el Resumen y la pestaña Seguridad con todos, y otra vez tras borrar a los tres no elegibles
- **THEN** cada una de esas cifras baja en lo que aportaban ellos
- **Verificado por**: `backend/tests/postgres/test_superficies_de_investigacion_en_postgres.py::test_las_cifras_operativas_cuentan_a_todos`

#### Scenario: Guarda invertida
- **WHEN** se aplica la elegibilidad a las sesiones de hoy del Resumen, o a los eventos por tipo de Seguridad
- **THEN** la prueba anterior falla nombrando la cifra
- **Verificado por**: mutación M25 del diseño
