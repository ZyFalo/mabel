## ADDED Requirements

### Requirement: Cada motor es una ficha declarada en un solo sitio
Todo lo propio de un motor SHALL declararse en su ficha, en `backend/app/services/llm/motores.py`: id, alias, nombre y descripción, adaptador, dirección, modelo, las variables de su clave (nunca el valor), prompt y si es fijo, tope de respuesta y del título, ventana de contexto y margen, lo que apaga su razonamiento oculto, tiempo de espera por petición, plazo total del arranque en frío, dirección del sondeo, los nombres que el filtro de identidad no le deja decir y el aviso que ve el administrador al elegirlo. Un valor MAY salir de una variable de `Settings`, que se lee al usarse. Una ficha mal declarada SHALL impedir arrancar con un error que la nombra: ids repetidos, un alias que choca con otro id, un adaptador compatible con OpenAI sin dirección o sin plazo, una ventana sin tope o sin presupuesto, una variable que `Settings` no declara, o un nombre vetado que no está en minúsculas y sin espacios.

#### Scenario: Las fichas de hoy pasan la comprobación
- **WHEN** se importa el registro
- **THEN** sus dos fichas, Mabel-Gemma4 v1 y Gemini, pasan la comprobación, y el motor por defecto es una de ellas
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaComprobacion::test_el_registro_de_hoy_pasa_la_comprobacion`

#### Scenario: Una ficha mal declarada no arranca
- **WHEN** se comprueba un registro con una ficha que incumple cualquiera de las reglas
- **THEN** la comprobación lanza un error que nombra la ficha y la regla
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaComprobacion::test_una_ficha_mal_declarada_no_arranca` (parametrizada por regla)

#### Scenario: Guarda invertida
- **WHEN** la comprobación deja pasar una ficha compatible sin dirección
- **THEN** falla la prueba anterior
- **Verificado por**: mutación C1-M16 del diseño

### Requirement: Lo que guardan la base y el entorno sigue valiendo
Los ids de las fichas de hoy SHALL ser los valores que ya guardan `system_config.llm_provider_active` y `messages.meta.provider`: `mabel_gemma4` y `gemini`. Al leer la base o `LLM_PROVIDER`, SHALL aceptarse además los alias de siempre (`openai_compat`, de Mabel v1; `gemini_native`, de Gemini), sin distinguir mayúsculas ni espacios. `LLM_PROVIDER` vacía SHALL dar el motor por defecto del registro. Un valor que no es id ni alias de ninguna ficha SHALL caer al motor por defecto con un aviso en el log. Las variables de entorno de hoy SHALL seguir configurando lo mismo, ahora desde la ficha que las declara.

#### Scenario: Valores guardados y alias
- **WHEN** la base o el entorno traen `mabel_gemma4`, `gemini`, `openai_compat`, `gemini_native`, con mayúsculas o espacios
- **THEN** cada uno resuelve a su ficha, y `LLM_PROVIDER` vacía resuelve al motor por defecto
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLoGuardadoSigueValiendo::test_los_valores_guardados_y_los_alias_siguen_valiendo` y `::test_sin_LLM_PROVIDER_responde_el_motor_por_defecto`

#### Scenario: Guarda invertida
- **WHEN** Mabel v1 pierde el alias `openai_compat`
- **THEN** falla la prueba de los alias
- **Verificado por**: mutación C1-M14 del diseño

### Requirement: La fábrica y los adaptadores leen la ficha del motor activo
`get_llm_provider` SHALL construir el adaptador que declara la ficha del motor activo y devolverlo con el id de esa ficha. `OpenAICompatAdapter` SHALL tomar de su ficha la dirección, el modelo, la clave, el tiempo de espera, el plazo del arranque en frío y sus ajustes; `GeminiAdapter`, el modelo, la clave y el tiempo. `GeminiAdapter` y el sondeo de `/llm/health` SHALL usar la misma clave, la que resuelve la ficha.

#### Scenario: Cada ficha recibe su adaptador
- **WHEN** el motor activo es cada una de las fichas declaradas
- **THEN** la fábrica devuelve el adaptador de su ficha, con el modelo de su ficha, y su id
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLaFabrica::test_cada_ficha_recibe_su_adaptador`

#### Scenario: Una sola clave para el adaptador y el sondeo
- **GIVEN** `GEMINI_API_KEY` vacía y `LLM_API_KEY` con valor
- **WHEN** se construye el adaptador de Gemini y se calcula su sondeo
- **THEN** los dos usan `LLM_API_KEY`
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestLaClave::test_el_adaptador_y_el_sondeo_usan_la_misma_clave`

#### Scenario: Cada ficha sondea su dirección
- **WHEN** `/llm/health` calcula a dónde sondear con cada ficha activa
- **THEN** va a la dirección del sondeo de esa ficha, o a su `direccion/models`, con la clave de esa ficha
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElSondeo::test_cada_ficha_sondea_su_direccion_con_su_clave`

#### Scenario: Guardas invertidas
- **WHEN** la fábrica construye siempre el adaptador compatible, `GeminiAdapter` vuelve a leer solo `GEMINI_API_KEY`, o el sondeo de Gemini va a la dirección de la ficha compatible
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M13, C1-M18 y C1-M15 del diseño

### Requirement: Una respuesta bloqueada por el proveedor no se toma por un límite
El chat SHALL reconocer un límite del proveedor por `429`, `resource_exhausted`, «too many requests» o la frase «rate limit» (con espacio, guion bajo o junta), y NO SHALL hacerlo por las letras «rate» dentro de otra palabra. Una respuesta que Gemini bloquea, cuyo error del SDK enlaza a `generate-content`, NO SHALL llegar al estudiante como «límite del proveedor alcanzado».

#### Scenario: Una respuesta bloqueada, con el error del SDK real
- **GIVEN** el error que lanza el SDK de Gemini al leer una respuesta bloqueada por seguridad
- **WHEN** el chat lo recibe del adaptador
- **THEN** el estudiante no recibe el aviso del límite del proveedor ni el del tope de gasto
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_01::test_una_respuesta_bloqueada_no_es_un_limite_del_proveedor`

#### Scenario: Los límites de verdad se siguen reconociendo
- **WHEN** el error dice «429», «RESOURCE_EXHAUSTED», «Rate limit reached», «rate_limit_exceeded» o «Too Many Requests»
- **THEN** el estudiante recibe el aviso del límite del proveedor
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_01::test_un_limite_de_verdad_se_sigue_reconociendo` (parametrizada)

#### Scenario: Guarda invertida
- **WHEN** vuelve `"rate" in err_lower`
- **THEN** falla la prueba de la respuesta bloqueada
- **Verificado por**: mutación C1-M7 del diseño

### Requirement: El panel muestra las fichas declaradas y el administrador elige una
`GET /admin/llm-info` SHALL devolver, además de la ficha del motor activo, todas las fichas declaradas (`engines`): lo que declara cada una, cuál está activa y, para cada valor que sale de una variable de entorno, el nombre de la variable. La clave SHALL salir enmascarada. `PATCH /admin/config/llm_provider_active` SHALL aceptar solo el id de una ficha declarada. `POST /admin/config/llm/test` SHALL probar el motor activo; `/admin/config/gemini/test` SHALL seguir respondiendo igual, fuera del esquema.

#### Scenario: Las fichas, con sus variables
- **WHEN** el administrador pide la información del modelo
- **THEN** recibe una entrada por ficha declarada, con su id, su nombre, si está activa y, en los valores que salen del entorno, la variable; ninguna clave en claro
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElPanel::test_el_panel_recibe_todas_las_fichas`

#### Scenario: Solo un motor declarado
- **WHEN** el administrador intenta activar un id que ninguna ficha declara, o un alias
- **THEN** recibe un 400, y la configuración no cambia
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElPanel::test_solo_se_elige_un_motor_declarado`

#### Scenario: Guarda invertida
- **WHEN** el validador acepta un id que nadie declaró
- **THEN** falla la prueba anterior
- **Verificado por**: mutación C1-M8 del diseño

### Requirement: El filtro de identidad suma los nombres que declaran las fichas
Las listas del filtro de identidad (familias de modelos, empresas y los nombres de «Soy X») SHALL sumar, a las de siempre, los nombres que declara cada ficha y no estaban ya. Con las fichas de hoy, los patrones SHALL ser idénticos a los de antes de este cambio.

#### Scenario: Las fichas de hoy no cambian el filtro
- **WHEN** se construyen los patrones con el registro de hoy
- **THEN** las tres listas son las de antes, carácter a carácter, y cada nombre de cada ficha se corta en una frase en la que Mabel lo dice de sí misma
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElFiltroDeIdentidad::test_las_fichas_de_hoy_no_cambian_los_patrones` y `::test_cada_nombre_de_cada_ficha_se_corta`

#### Scenario: Una ficha nueva añade sus nombres
- **GIVEN** un registro con una ficha más, que veta una familia y una empresa inventadas
- **WHEN** se importa el filtro en un proceso aparte
- **THEN** corta «soy <familia>» y «me entrenaron en <empresa>», y deja intacta una frase que no los dice de sí misma
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElFiltroDeIdentidad::test_los_nombres_de_una_ficha_nueva_entran_en_el_filtro`

#### Scenario: Guarda invertida
- **WHEN** el filtro deja de sumar los nombres de las fichas
- **THEN** falla la prueba de la ficha nueva
- **Verificado por**: mutación C1-M10 del diseño

### Requirement: Ningún nombre de motor se escribe fuera del registro
Fuera de `backend/app/services/llm/motores.py`, ninguna cadena del código de `backend/app` SHALL ser, ni llevar entre comillas, el id, un alias, el id con guiones o el nombre de una ficha; docstrings y comentarios no cuentan. En `frontend/src`, sin las pruebas y sin los comentarios, ninguna de esas formas SHALL aparecer como palabra entera, sin distinguir mayúsculas. El cliente SHALL recibir de la API todo lo que muestra de un motor.

#### Scenario: El servidor
- **WHEN** se recorre el código de `backend/app`
- **THEN** ninguna cadena nombra un motor fuera del registro
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElGuardian::test_ningun_nombre_de_motor_fuera_del_registro_en_el_servidor`

#### Scenario: El cliente
- **WHEN** se recorre `frontend/src`
- **THEN** ningún archivo nombra un motor
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestElGuardian::test_ningun_nombre_de_motor_en_el_cliente`

#### Scenario: Guardas invertidas
- **WHEN** se escribe un id en `chat_service.py` o en un componente del cliente
- **THEN** falla la prueba de ese lado, nombrando el archivo y la línea
- **Verificado por**: mutaciones C1-M11 y C1-M12 del diseño

### Requirement: Los valores por defecto son coherentes y un motor sin configurar no responde
Los valores por defecto de `Settings` NO SHALL apuntar la ficha de Mabel-Gemma4 v1 al endpoint de Gemini: `LLM_BASE_URL` SHALL ir vacía por defecto y `LLM_MODEL` SHALL ser el alias del fine-tune. Una ficha compatible con la API de OpenAI cuya dirección esté vacía o no sea una URL http(s) de verdad (como el marcador de `.env.example`) SHALL contar como sin configurar (`FichaDeMotor.lo_que_falta`). Un motor sin configurar NO SHALL llamar a ningún servidor ni sondearse, NO SHALL poder elegirse desde el panel, y el arranque SHALL avisar de él. Si la base tiene activo un motor sin configurar, SHALL responder el de `LLM_PROVIDER`; nunca se cambia en silencio a un motor que nadie eligió. Con `.env.example` copiada y solo `GEMINI_API_KEY`, SHALL responder Gemini.

#### Scenario: Un clon nuevo
- **GIVEN** los valores por defecto de `Settings`
- **WHEN** se mira a dónde apunta la ficha de Mabel
- **THEN** no apunta al endpoint de Gemini ni le pide un modelo de Gemini
- **Verificado por**: `backend/tests/test_motores_declarados.py::TestLosValoresPorDefecto::test_por_defecto_la_ficha_de_mabel_no_apunta_al_endpoint_de_gemini`

#### Scenario: Con solo una clave de Gemini
- **GIVEN** la base con la ficha de Mabel activa (migración 013), `.env.example` copiada y `GEMINI_API_KEY`
- **WHEN** llega un mensaje
- **THEN** responde Gemini
- **Verificado por**: `::TestLosValoresPorDefecto::test_la_plantilla_con_solo_la_clave_de_gemini_responde_gemini` y `::test_con_solo_la_clave_de_gemini_responde_gemini`

#### Scenario: Producción
- **GIVEN** la base con la ficha de Mabel activa y `LLM_BASE_URL` apuntando a Modal
- **WHEN** `LLM_PROVIDER` nombra otro motor
- **THEN** responde la ficha de Mabel
- **Verificado por**: `::TestLosValoresPorDefecto::test_una_ficha_guardada_y_configurada_sigue_mandando`

#### Scenario: Un motor sin configurar
- **GIVEN** la ficha de Mabel sin dirección
- **WHEN** la fábrica la construye, el panel la elige, la ruta de salud la sondea o arranca el backend
- **THEN** no sale ninguna petición, el panel responde con lo que falta, la salud dice `sin_configurar`, el chat pide avisar al administrador y el arranque la nombra
- **Verificado por**: `::TestLosValoresPorDefecto` (`test_un_motor_sin_configurar_no_llama_a_nadie`, `test_no_se_elige_desde_el_panel_un_motor_sin_configurar`, `test_el_panel_dice_lo_que_le_falta_a_cada_ficha`, `test_el_sondeo_de_un_motor_sin_configurar_no_sale_a_la_red`, `test_el_chat_le_pide_al_estudiante_que_avise`, `test_el_arranque_dice_que_motor_esta_sin_configurar`)

#### Scenario: Guardas invertidas
- **WHEN** `LLM_BASE_URL` vuelve a apuntar por defecto a Gemini, la resolución deja de saltar la ficha sin configurar, la fábrica la construye igual, el panel la acepta, la salud la sondea, el arranque deja de avisar, el chat pierde su aviso o el marcador de la plantilla cuenta como dirección
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M24 a C1-M31 del diseño

## MODIFIED Requirements

### Requirement: El nombre del motor solo lo ve quien pasa la guarda de administrador
`GET /api/v1/llm/health` SHALL seguir abierta a todo usuario autenticado, porque los estudiantes la usan para despertar el modelo, y SHALL quitar el nombre del motor de la respuesta a quien no sea administrador: tanto el id (`provider`) como el nombre que declara su ficha (`provider_label`). La decisión de quién es administrador SHALL tomarse con la misma definición que usa `require_admin` (`is_admin` en `middleware/auth.py`), no con una copia del literal `"admin"`, para que un cambio en la guarda cambie también este filtro (A-9, decisión del PO del 2026-09-26: «usar las guardas igualmente»).

#### Scenario: Cada rol del esquema
- **WHEN** se comprueba cada rol que admite `users.role` (leídos del CHECK `chk_users_role`, así que un rol nuevo entra solo)
- **THEN** ese rol ve el motor si y solo si pasa `require_admin`
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_ve_el_motor_quien_pasa_la_guarda_de_administrador`

#### Scenario: El nombre de la ficha tampoco llega al estudiante
- **WHEN** la respuesta de la salud lleva `provider` y `provider_label`
- **THEN** quien no es administrador no recibe ninguno de los dos, ni el nombre por otra clave
- **Verificado por**: `backend/tests/test_llm_provider_hidden.py::test_non_admins_never_see_the_engine_name`

#### Scenario: Guarda invertida
- **WHEN** el filtro vuelve a decidir con su propia condición y deja ver el motor a un rol que `require_admin` no admite, o deja de quitar `provider_label`
- **THEN** falla la prueba de ese rol, o la del nombre de la ficha
- **Verificado por**: mutaciones M13 (del cambio `privacidad-y-auditoria`) y C1-M9 del diseño

### Requirement: Cada respuesta registra el modelo del adaptador que la dio
El contrato `LLMProvider` SHALL exponer `model_name`, que SHALL ser el modelo de la ficha con la que se construyó el adaptador: con las fichas de hoy, `LLM_MODEL` para Mabel v1 (`OpenAICompatAdapter`) y `GEMINI_MODEL` para Gemini (`GeminiAdapter`). Al guardar una respuesta de Mabel, en el envío o en el saludo, el chat SHALL escribir en `messages.meta` el `model_name` del adaptador que respondió y el id del motor activo, y NO SHALL leer el modelo de `settings`. La clave `greeting` del saludo SHALL conservarse, porque la usa el índice `uq_messages_session_greeting`.

#### Scenario: Respuesta del fine-tune
- **GIVEN** el motor activo `mabel_gemma4`, servido por `OpenAICompatAdapter`
- **WHEN** Mabel responde a un mensaje con el historial activado
- **THEN** el mensaje guardado lleva `meta.model` igual a `LLM_MODEL` y `meta.provider` igual a `mabel_gemma4`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_envio_registra_el_modelo_del_adaptador` (parametrizada por adaptador)

#### Scenario: Respuesta de Gemini
- **GIVEN** el motor activo `gemini`, servido por `GeminiAdapter`, con `GEMINI_MODEL` distinto de `LLM_MODEL`
- **WHEN** Mabel responde a un mensaje
- **THEN** `meta.model` es `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_envio_registra_el_modelo_del_adaptador`

#### Scenario: Saludo con historial
- **WHEN** se guarda el saludo inicial
- **THEN** `meta` lleva `model` del adaptador, `provider` y `greeting: true`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElModeloQueResponde::test_el_saludo_registra_el_modelo_del_adaptador`

#### Scenario: Guarda invertida
- **WHEN** `GeminiAdapter.model_name` devuelve `LLM_MODEL`, o el envío o el saludo vuelven a grabar `settings.LLM_MODEL`
- **THEN** falla el caso de Gemini o el del saludo
- **Verificado por**: mutaciones M1, M2 y M3 del cambio `costura-del-proveedor`

### Requirement: El panel informa del modelo del adaptador activo
La información del modelo en el panel de configuración y el resultado de la prueba de conexión SHALL salir enteros de la ficha del motor activo (`system_config.llm_provider_active`, con el entorno solo como respaldo): el modelo, la dirección, la clave enmascarada y el tiempo de espera, de la misma ficha. NO SHALL deducirse ninguno de ellos de la variable de entorno `LLM_PROVIDER` (ARQ3-02). Con el SDK de Gemini, que no tiene dirección, `base_url` SHALL ir vacío.

#### Scenario: La base y el entorno discrepan
- **GIVEN** `llm_provider_active = "gemini"` en `system_config`, `LLM_PROVIDER = "openai_compat"` en el entorno y una dirección y un tiempo de Modal en `LLM_BASE_URL` y `LLM_TIMEOUT_MS`
- **WHEN** el administrador consulta la información del modelo
- **THEN** el panel muestra `GEMINI_MODEL`, sin dirección, con `GEMINI_TIMEOUT_MS` y la clave de la ficha de Gemini; y la prueba de conexión se atribuye a `GEMINI_MODEL`
- **Verificado por**: `backend/tests/test_gemini_de_respaldo.py::TestARQ3_02::test_la_ficha_del_panel_sale_entera_del_motor_activo`, y `backend/tests/test_admin_config.py::TestElModeloDelProveedorActivo::test_el_panel_informa_del_modelo_del_adaptador_activo` y `::test_la_prueba_de_conexion_informa_del_modelo_del_adaptador_activo`

#### Scenario: Guarda invertida
- **WHEN** `get_llm_info` vuelve a sacar la dirección o el tiempo de `LLM_PROVIDER`
- **THEN** falla la prueba de ARQ3-02
- **Verificado por**: mutación C1-M6 del diseño
