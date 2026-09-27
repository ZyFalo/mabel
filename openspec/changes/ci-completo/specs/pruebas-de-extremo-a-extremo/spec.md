## ADDED Requirements

### Requirement: La siembra de las e2e solo trabaja contra una base local y desechable
`backend/scripts/sembrar_e2e.py` SHALL negarse sin escribir nada en cualquiera de estos casos:
- `DATABASE_URL` no apunta a esta máquina;
- `CANONICAL_HOST` tiene valor;
- el nombre de la base no contiene «prueba» ni «test».

NO SHALL viajar en la imagen de producción. Las cuentas de personal que crea NO SHALL tener una contraseña conocida: el personal entra en las e2e con `backend/scripts/token_de_prueba.py`, como hoy.

#### Scenario: Entorno con dominio público
- **GIVEN** `CANONICAL_HOST` con un dominio
- **WHEN** se ejecuta la siembra
- **THEN** termina sin escribir nada y dice por qué
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_main_se_niega_con_dominio_publico`

#### Scenario: Base remota
- **GIVEN** `DATABASE_URL` apuntando a un host que no es esta máquina
- **WHEN** se ejecuta la siembra
- **THEN** termina sin escribir nada y dice por qué
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_main_se_niega_con_base_remota`

#### Scenario: La base de desarrollo
- **GIVEN** `DATABASE_URL` apuntando a una base local llamada `mabel_ia`
- **WHEN** se ejecuta la siembra
- **THEN** termina sin escribir nada y pide una base desechable
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_main_se_niega_con_una_base_que_no_es_desechable`

#### Scenario: Fuera de la imagen
- **WHEN** se evalúa el `.dockerignore` sobre los archivos reales de `backend/scripts/`
- **THEN** la siembra queda fuera, como cualquier guion que producción no ejecuta
- **Verificado por**: `backend/tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` (existente)

#### Scenario: Personal sin contraseña conocida
- **WHEN** se siembra dos veces
- **THEN** las cuentas de personal tienen un hash distinto cada vez, y ninguna acepta la contraseña de la cuenta de pruebas
- **Verificado por**: `backend/tests/postgres/test_sembrar_e2e_en_postgres.py::test_el_personal_sembrado_no_tiene_contrasena_conocida`

#### Scenario: Guarda invertida
- **WHEN** se quita cualquiera de las tres guardas de `main()`, o el personal recibe una contraseña fija
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones ME1 a ME3 y ME6 del diseño

### Requirement: La siembra deja siempre el mismo estado conocido
La siembra SHALL primero migrar la base hasta `head`. Después SHALL borrar y volver a crear sus cuentas, y SHALL borrar las cuentas que registra la propia suite. Así, dos siembras seguidas dejan el mismo estado, pase lo que pase entre ellas.

#### Scenario: Dos siembras seguidas
- **WHEN** se siembra, se cambia algo de la cuenta de pruebas y se vuelve a sembrar
- **THEN** las cuentas, los roles, el consentimiento, las preferencias, las conversaciones, el evento y el reporte sembrados son los mismos que tras la primera siembra
- **Verificado por**: `backend/tests/postgres/test_sembrar_e2e_en_postgres.py::test_la_siembra_es_idempotente`

#### Scenario: Lo que deja la suite
- **GIVEN** una cuenta `e2e.tactil.*` y una conversación nueva de la cuenta de pruebas, como las que crea la suite
- **WHEN** se vuelve a sembrar
- **THEN** ninguna de las dos sigue en la base
- **Verificado por**: `backend/tests/postgres/test_sembrar_e2e_en_postgres.py::test_la_siembra_borra_lo_que_deja_la_suite`

#### Scenario: Una base recién creada
- **GIVEN** una base desechable vacía
- **WHEN** se siembra
- **THEN** queda migrada hasta `head` y sembrada, y la suite completa puede correr contra ella
- **Verificado por**: el job `e2e` del CI, que parte de una base nueva (tarea 11.4), y la corrida local de la tarea 8.3

#### Scenario: Guarda invertida
- **WHEN** la siembra actualiza en vez de recrear, o no borra lo que deja la suite
- **THEN** falla una de las dos primeras pruebas
- **Verificado por**: mutación ME7 del diseño

### Requirement: Las e2e entran con una sola cuenta de pruebas, que cumple la política vigente
La cuenta de estudiante de las e2e SHALL definirse en un solo archivo, `frontend/e2e/cuenta-de-pruebas.json`, que leen la siembra y `frontend/e2e/apoyo.ts`. Ningún otro archivo de `frontend/e2e/` SHALL declarar un correo o una contraseña por defecto. Esa cuenta SHALL pasar las mismas validaciones que el registro: el dominio institucional y la política de contraseña. Antes de la primera prueba, la suite SHALL comprobar que el backend acepta esa cuenta; si no la acepta, SHALL detenerse con un mensaje que diga qué hacer.

#### Scenario: La política vigente
- **WHEN** se valida la cuenta del archivo con `RegisterRequest`, el esquema del registro
- **THEN** la acepta
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_la_cuenta_de_pruebas_cumple_la_politica_vigente`

#### Scenario: Una sola fuente
- **WHEN** se recorren los archivos de `frontend/e2e/`
- **THEN** ninguno, salvo `apoyo.ts`, lee `E2E_EMAIL` o `E2E_PASSWORD` con un valor por defecto, y ninguno menciona el dominio `est.umb.edu.co`
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_ningun_e2e_declara_su_propia_cuenta`

#### Scenario: El backend usa otra base
- **GIVEN** un backend en `:8000` conectado a una base que no es la sembrada
- **WHEN** se lanza la suite
- **THEN** se detiene antes de la primera prueba y dice que el backend no usa la base sembrada
- **Verificado por**: `frontend/e2e/preparar-la-base.ts`, comprobado en la tarea 8.3 con el backend de desarrollo

#### Scenario: Guarda invertida
- **WHEN** la cuenta del archivo deja de cumplir la política, o un archivo de prueba vuelve a declarar su propia cuenta
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones ME4 y ME5 del diseño

### Requirement: En una base sembrada ninguna e2e se salta por falta de datos
Ninguna prueba de `frontend/e2e/` SHALL saltarse según los datos que haya en la base. Si le falta un dato que la siembra debería haber creado, SHALL fallar diciendo cuál.

#### Scenario: Sin saltos que dependan de los datos
- **WHEN** se recorren los archivos de `frontend/e2e/`
- **THEN** no hay ningún `test.skip` que dependa de lo que devuelve la página o la API
- **Verificado por**: `backend/tests/test_sembrar_e2e.py::test_ningun_e2e_se_salta_por_falta_de_datos`

#### Scenario: Falta el evento del estudiante
- **GIVEN** una siembra sin el evento de seguridad del segundo estudiante
- **WHEN** corre el caso de la ficha del estudiante vista por revisión clínica
- **THEN** falla y dice que no hay ningún evento con estudiante; antes se saltaba sin medir nada
- **Verificado por**: `frontend/e2e/panel-estados.spec.ts`, caso «la ficha del estudiante, vista por revisión clínica», con la mutación ME8 del diseño

#### Scenario: Guarda invertida
- **WHEN** vuelve un `test.skip` que depende de los datos
- **THEN** falla `test_ningun_e2e_se_salta_por_falta_de_datos`
- **Verificado por**: mutación ME8 del diseño

### Requirement: El veredicto de las e2e no depende del orden ni del volumen de las filas
La suite completa SHALL dar el mismo resultado sobre la siembra que sobre la siembra con `--relleno`, que añade cuentas, conversaciones, eventos y reportes con fechas anteriores y posteriores a las sembradas. Las pruebas SHALL elegir las filas por lo que fija la siembra, como el correo o el texto, y no por su posición. La prueba del anillo de foco del chat SHALL recorrer el tabulador hasta el campo del mensaje, y SHALL fallar si no llega.

#### Scenario: Siembra y relleno
- **WHEN** la suite completa corre sobre la siembra y sobre la siembra con relleno
- **THEN** pasan las mismas pruebas, todas, sin ninguna saltada
- **Verificado por**: las corridas completas de la tarea 10.3

#### Scenario: El tabulador llega al campo del mensaje
- **GIVEN** la cuenta de pruebas con las conversaciones del relleno en la barra lateral
- **WHEN** corre la prueba del anillo de foco en el chat
- **THEN** recorre el tabulador hasta el campo del mensaje y comprueba que cada parada, esa incluida, lleva su marca de foco
- **Verificado por**: `frontend/e2e/anillo-de-foco.spec.ts`, caso «en el chat, cada parada del tabulador se ve»

#### Scenario: Guarda invertida
- **WHEN** una prueba de la ficha vuelve a abrir la primera fila, o el anillo de foco vuelve a un número fijo de paradas, las dos cosas con relleno
- **THEN** fallan los casos afectados, el del anillo con «no llegó al campo del mensaje»
- **Verificado por**: mutaciones ME9 y ME10 del diseño

### Requirement: Una e2e que cambia las preferencias de la cuenta compartida las devuelve aunque falle
Las pruebas que cambian las preferencias de la cuenta de pruebas SHALL devolverlas en `afterEach` al valor que tenían antes de empezar, pase o falle la prueba.

#### Scenario: Un fallo provocado
- **GIVEN** un fallo provocado justo después de cambiar una preferencia, en cualquiera de los cinco sitios que hoy devuelven el cambio al final del cuerpo
- **WHEN** termina esa prueba
- **THEN** las preferencias de la cuenta, leídas por la API, son las de antes de empezar, y la prueba siguiente pasa
- **Verificado por**: las corridas con el fallo provocado de la tarea 9.2

#### Scenario: Guarda invertida
- **WHEN** se quita el `afterEach` de uno de los tres archivos y se repite el fallo provocado
- **THEN** las preferencias no vuelven, y lo detecta la comparación de la tarea 9.2
- **Verificado por**: mutación MQ6 del diseño
