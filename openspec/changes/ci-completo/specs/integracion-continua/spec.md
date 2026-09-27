## ADDED Requirements

### Requirement: Cada push comprueba las migraciones contra PostgreSQL
El CI SHALL tener un job `postgres` que corre en cada push, con un servicio PostgreSQL de la versión mayor de producción (18), Python 3.11 y una base desechable. Antes de las pruebas SHALL ejecutar, en este orden, `alembic upgrade head`, `alembic check`, `alembic downgrade base`, `alembic upgrade head` y `alembic check`; cualquiera de ellos que falle SHALL hacer fallar el job. Sus variables SHALL ser ficticias, y ningún paso SHALL usar un secreto. El job SHALL instalar el backend desde `requirements-dev.lock` con `--require-hashes`, como el resto del CI.

#### Scenario: Migraciones sanas
- **GIVEN** las migraciones de `backend/alembic/versions/` y unos modelos que coinciden con ellas
- **WHEN** corre el job `postgres`
- **THEN** los cinco pasos terminan con código 0 y el job continúa con las pruebas
- **Verificado por**: `backend/tests/test_integracion_continua.py::test_el_job_postgres_migra_revierte_y_compara`, la reproducción del job contra una base desechable local (tarea 3.3) y el job en verde en GitHub Actions (tarea 12.5, la confirma el PO)

#### Scenario: Un modelo sin su migración
- **GIVEN** una columna añadida a un modelo sin su migración
- **WHEN** corre el paso `alembic check`
- **THEN** falla con «New upgrade operations detected», y el job falla
- **Verificado por**: mutación MQ1 del diseño

#### Scenario: Una migración que no se deshace
- **GIVEN** una migración cuyo `downgrade()` falla
- **WHEN** corre el paso `alembic downgrade base`
- **THEN** el job falla
- **Verificado por**: mutación MQ2 del diseño

#### Scenario: Guarda invertida
- **WHEN** se quita o se reordena cualquiera de los cinco pasos, o el servicio pasa a otra versión mayor de PostgreSQL
- **THEN** falla `test_el_job_postgres_migra_revierte_y_compara`, que dice qué paso falta o qué imagen encontró
- **Verificado por**: mutación MQ3 del diseño

### Requirement: En el job de PostgreSQL ninguna prueba marcada `postgres` se salta
Con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, una prueba marcada `postgres` que se saltaría SHALL hacer fallar la recolección y decir por qué. Se saltaría si falta `PRUEBAS_POSTGRES_URL` o si el nombre de la base no dice que es desechable. El job `postgres` SHALL definir esa variable y `PRUEBAS_POSTGRES_URL`, y SHALL ejecutar `pytest tests/postgres`. Sin la variable, en local, esas pruebas SHALL seguir saltándose como hoy.

#### Scenario: Obligatorias y sin base
- **GIVEN** `PRUEBAS_POSTGRES_OBLIGATORIAS=1` y sin `PRUEBAS_POSTGRES_URL`
- **WHEN** se ejecuta `pytest tests/postgres`
- **THEN** pytest sale con un código distinto de 0, y el mensaje dice que no había una base PostgreSQL contra la que probar
- **Verificado por**: `backend/tests/test_pruebas_postgres_obligatorias.py::test_obligatorias_y_sin_base_falla_la_recoleccion`

#### Scenario: En local, sin la variable
- **GIVEN** que no están definidas ni `PRUEBAS_POSTGRES_OBLIGATORIAS` ni `PRUEBAS_POSTGRES_URL`
- **WHEN** se ejecuta `pytest tests/postgres`
- **THEN** las pruebas se saltan y pytest sale con 0, como hoy
- **Verificado por**: `backend/tests/test_pruebas_postgres_obligatorias.py::test_sin_la_variable_se_saltan_como_hoy`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación de `backend/tests/postgres/conftest.py`, o se quita del job la variable obligatoria o la URL
- **THEN** falla `test_obligatorias_y_sin_base_falla_la_recoleccion` o `backend/tests/test_integracion_continua.py::test_el_job_postgres_exige_sus_pruebas`
- **Verificado por**: mutaciones MQ4 y MQ5 del diseño

### Requirement: Las e2e corren en el CI a demanda, sin secretos y contra un modelo falso
El CI SHALL tener un job `e2e` que solo corre cuando se lanza a mano (`workflow_dispatch`). SHALL ejecutar la suite completa de Playwright contra:
- un backend y un frontend que se levantan en el propio job;
- una base PostgreSQL desechable, preparada por la siembra;
- el modelo falso de `frontend/e2e/modelo-falso.mjs`.

El job NO SHALL usar ningún secreto ni ninguna URL de un modelo real. Un push a la misma rama NO SHALL cancelar una corrida lanzada a mano. Si la suite falla, el job SHALL subir el informe y las trazas como artefacto.

#### Scenario: Lanzado a mano sobre release/testing
- **GIVEN** el workflow `CI` lanzado a mano sobre `release/testing`
- **WHEN** corre el job `e2e`
- **THEN** ejecuta la suite completa y termina en verde, sin ninguna prueba saltada
- **Verificado por**: la corrida en GitHub Actions (tarea 11.4, la confirma el PO)

#### Scenario: Un push no la lanza ni la cancela
- **WHEN** se hace push a una rama
- **THEN** el job `e2e` no corre, y una corrida manual en curso en esa rama no se cancela
- **Verificado por**: `backend/tests/test_integracion_continua.py::test_el_job_e2e_solo_corre_a_demanda` y `::test_un_push_no_cancela_una_corrida_manual`

#### Scenario: Sin secretos ni modelo real
- **WHEN** se lee la definición del job `e2e`
- **THEN** no hay ninguna referencia a `secrets.`, `LLM_BASE_URL` apunta al modelo falso en `127.0.0.1` y `LLM_API_KEY` es ficticia
- **Verificado por**: `backend/tests/test_integracion_continua.py::test_el_job_e2e_no_usa_secretos_ni_un_modelo_real`

#### Scenario: Guarda invertida
- **WHEN** el job pasa a correr en cada push, usa un secreto, apunta a un modelo real o el grupo de concurrencia deja de incluir el evento
- **THEN** falla la prueba estructural correspondiente y dice el motivo
- **Verificado por**: mutaciones MCI1 a MCI3 del diseño

### Requirement: El job de documentación bloquea con una referencia muerta
El job `documentacion` SHALL fallar si `scripts/verify_docs.py` encuentra una violación. NO SHALL llevar `continue-on-error`. SHALL instalar PyYAML desde `backend/requirements-dev.lock` con `--require-hashes`.

El verificador:
- NO SHALL contar como violación una ruta relativa que existe en el repositorio;
- NO SHALL contar como violación un identificador de revisión de Alembic;
- NO SHALL contar como violación una cita declarada, con su motivo, en `scripts/verify_docs_excepciones.txt`;
- SHALL contar como violación una excepción que ya no hace falta;
- sin PyYAML, SHALL salir con código 2, como error del entorno.

#### Scenario: Una ruta muerta nueva
- **GIVEN** un documento de `docs/` que cita entre comillas invertidas un archivo que no existe, en una línea sin marca de intención
- **WHEN** se ejecuta el verificador
- **THEN** cuenta la cita como violación y sale con 1, y el job `documentacion` falla
- **Verificado por**: `backend/tests/test_verificador_de_documentacion.py::test_una_ruta_muerta_es_una_violacion` y `backend/tests/test_integracion_continua.py::test_el_job_de_documentacion_bloquea`

#### Scenario: Los falsos positivos de hoy
- **GIVEN** una ruta relativa que existe (`admin/metrics_router.py`) y un identificador de revisión de Alembic (`08b6189ffc35`)
- **WHEN** se ejecuta el verificador
- **THEN** ninguno de los dos es una violación
- **Verificado por**: `backend/tests/test_verificador_de_documentacion.py::test_una_ruta_relativa_que_existe_no_es_violacion` y `::test_un_id_de_revision_de_alembic_no_es_un_commit`

#### Scenario: Una cita deliberada
- **GIVEN** una cita a un archivo retirado, declarada en el archivo de excepciones con su motivo
- **WHEN** se ejecuta el verificador
- **THEN** no es una violación; pero si el archivo vuelve a existir o la cita desaparece del documento, la excepción pasa a serlo
- **Verificado por**: `backend/tests/test_verificador_de_documentacion.py::test_una_cita_declarada_no_es_violacion` y `::test_una_excepcion_que_ya_no_aplica_es_violacion`

#### Scenario: Sin PyYAML
- **GIVEN** un entorno sin PyYAML
- **WHEN** se ejecuta el verificador
- **THEN** sale con 2 y lo dice, en vez de sumar una violación por cada agente
- **Verificado por**: `backend/tests/test_verificador_de_documentacion.py::test_sin_pyyaml_sale_con_2`

#### Scenario: La documentación de hoy
- **GIVEN** las cinco rutas muertas de verdad corregidas y las citas deliberadas y los archivos planeados declarados
- **WHEN** se ejecuta el verificador sobre el repositorio
- **THEN** sale con 0
- **Verificado por**: la ejecución local (tarea 2.4) y el job `documentacion` en verde (tarea 12.5, la confirma el PO)

#### Scenario: Guarda invertida
- **WHEN** vuelve `continue-on-error` al job, o se deshace cualquiera de estos cambios del verificador: la resolución por sufijo, el salto de los ids de Alembic, las excepciones, su caducidad o el código 2 sin PyYAML
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones MV1 a MV6 del diseño
