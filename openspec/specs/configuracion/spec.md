# configuracion Specification

## Purpose
Que la configuración declare solo lo que el código usa: toda variable de `Settings` se lee, la plantilla de entorno no declara variables que no existen, y una variable retirada que siga en el entorno del proceso no impide arrancar. Nació en el cambio `limpieza-previa` (retirada de `LLM_FLAVOR`).
## Requirements
### Requirement: Toda variable declarada en la configuración se lee
`Settings` (`backend/app/core/config.py`) NO SHALL declarar un campo que ningún código lea fuera de `config.py`, ya sea directamente, a través de una propiedad de `Settings` que sí se lea fuera, o porque una ficha de motor lo nombra (`DelEntorno("X")` en `services/llm/motores.py`, que lo lee al usarse). Una variable que nada lee es peor que código muerto: quien opera producción la ajusta creyendo que hace algo.

#### Scenario: Recorrido de los campos declarados
- **GIVEN** los campos de `Settings.model_fields`
- **WHEN** se busca cada uno en `backend/app/`, `backend/scripts/` y `backend/alembic/`, fuera de `config.py`, en una propiedad de `Settings` que se lea fuera, o en un `DelEntorno` de una ficha
- **THEN** todos aparecen al menos una vez
- **Verificado por**: `backend/tests/test_configuracion.py::test_cada_variable_declarada_se_lee`

#### Scenario: Guarda invertida
- **WHEN** alguien vuelve a declarar `LLM_FLAVOR: str = "generic"` en `Settings`, o la ficha de Gemini escribe su tiempo de espera en vez de leer `GEMINI_TIMEOUT_MS`
- **THEN** la prueba anterior falla nombrando la variable
- **Verificado por**: mutación M1 del cambio `limpieza-previa` y C1-M17 del cambio `motores-declarados`

### Requirement: La plantilla de entorno solo declara variables que existen
Cada clave activa (no comentada) de `.env.example` SHALL ser un campo de `Settings`. `pydantic-settings` rechaza una clave del archivo `.env` que `Settings` no declara, así que una plantilla con una variable retirada deja sin arrancar a quien la copie.

#### Scenario: Claves activas de la plantilla
- **WHEN** se leen las claves no comentadas de `.env.example`
- **THEN** todas son campos de `Settings`
- **Verificado por**: `backend/tests/test_configuracion.py::test_la_plantilla_de_entorno_solo_declara_variables_existentes`

#### Scenario: Guarda invertida
- **WHEN** `.env.example` conserva `LLM_FLAVOR=mabel_gemma4` activa después de retirarla de `Settings`
- **THEN** la prueba anterior falla nombrando la clave
- **Verificado por**: mutación M2 del diseño

#### Scenario: Una clave desconocida en el archivo `.env` impide arrancar nombrándola
- **GIVEN** un archivo `.env` con una clave que `Settings` no declara, como la errata `LLM_TIMOUT_MS`
- **WHEN** se construye `Settings` con ese archivo
- **THEN** falla con `extra_forbidden` nombrando la clave, en vez de ignorarla y dejar el valor por defecto en su lugar (decisión 1 del diseño: `Settings` no pasa a `extra="ignore"`)
- **Verificado por**: `backend/tests/test_configuracion.py::test_una_clave_desconocida_en_el_archivo_env_impide_arrancar_nombrandola`; su guarda invertida es la mutación M2b (`"extra": "ignore"` en `model_config`), añadida en la implementación

### Requirement: Una variable retirada que siga en el entorno del proceso no impide arrancar
`Settings` SHALL cargarse aunque el entorno del proceso defina una variable que ya no declara, como `LLM_FLAVOR` en las variables de Railway. Solo las claves del archivo `.env` se rechazan.

#### Scenario: Railway conserva la variable retirada
- **GIVEN** el entorno del proceso con `LLM_FLAVOR=mabel_gemma4` y sin archivo `.env`
- **WHEN** se construye `Settings`
- **THEN** se carga sin error
- **Verificado por**: `backend/tests/test_configuracion.py::test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque`

### Requirement: El dominio de correo por defecto sale del archivo de la institución
`Settings.INSTITUTIONAL_EMAIL_DOMAINS` SHALL tener por valor por defecto los dominios de `INSTITUCION.dominios_de_correo` (`backend/app/core/institucion.py`), unidos por comas, y NO SHALL escribirlos. La variable de entorno del mismo nombre SHALL seguir mandando sobre el valor por defecto.

#### Scenario: El valor por defecto
- **GIVEN** un entorno sin `INSTITUTIONAL_EMAIL_DOMAINS`
- **WHEN** se lee `Settings().INSTITUTIONAL_EMAIL_DOMAINS` y `institutional_email_domains_list`
- **THEN** son los dominios de la institución
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_el_valor_por_defecto_sale_de_la_institucion`

#### Scenario: La variable manda
- **GIVEN** `INSTITUTIONAL_EMAIL_DOMAINS=otra.edu.co`
- **WHEN** se lee `institutional_email_domains_list`
- **THEN** es `["otra.edu.co"]`
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_la_variable_de_entorno_manda`

#### Scenario: Guarda invertida
- **WHEN** `Settings` vuelve a escribir el dominio (C2-M14)
- **THEN** caen el guardián del servidor (el dominio queda escrito en una cadena de `backend/app`) y la prueba de «otra institución» (con otra institución, el valor por defecto seguiría siendo el de la UMB)
- **Verificado por**: mutación C2-M14 de `design.md`

