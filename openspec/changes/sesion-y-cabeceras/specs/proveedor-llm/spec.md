## ADDED Requirements

### Requirement: El servidor del modelo no exige clave, y el repositorio no publica su dirección
El servidor de inferencia de Mabel-Gemma4 en Modal SHALL seguir sin exigir clave, y la aplicación SHALL funcionar así. El PO decidió el 2026-10-13 (decisión 9 de `docs/PLAN_DE_CIERRE_2026-10-13.md`, §2 y §3) dejarlo así y aceptar el riesgo de que un tercero que conozca su dirección gaste GPU u ocupe sus ranuras. Lo acota el tope de dos contenedores (`max_containers=2`): unos 28 US$ al día en el peor caso.

El backend SHALL seguir enviando `Authorization: Bearer <LLM_API_KEY>` en el chat y en `/llm/health`: un servidor que no la exige la ignora, y si algún día la exige no hace falta cambiar el código. `LLM_API_KEY` SHALL llevar un texto que no sea un secreto ni esté vacío (el runbook propone `sin-clave`): vacía, `effective_llm_api_key` cae en `GEMINI_API_KEY` y esa clave de Google viajaría al servidor del modelo en cada petición.

`.env.example` SHALL usar marcadores para `LLM_BASE_URL` y `LLM_API_KEY`: no la URL real del servidor ni el valor `not-used`. `docs/DEPLOY_RUNBOOK.md` SHALL describir la misma configuración que la plantilla: que el servidor no exige clave, que es un riesgo aceptado y cuál es su cota, y qué valor poner en `LLM_API_KEY`. Nada de lo que pida el runbook SHALL contradecirlo; en particular, no SHALL mandar pegar en `LLM_API_KEY` el token de la cuenta de Modal.

#### Scenario: La plantilla
- **WHEN** se lee `.env.example`
- **THEN** no contiene ninguna URL de `modal.run` con un espacio de trabajo real ni el valor `not-used`, `LLM_BASE_URL` es el marcador `https://<workspace>--<app>-serve.modal.run/v1` y `LLM_API_KEY` es un marcador entre `<` y `>`
- **Verificado por**: `backend/tests/test_configuracion.py::test_la_plantilla_no_publica_el_servidor_del_modelo`

#### Scenario: El adaptador envía la clave configurada
- **GIVEN** `LLM_API_KEY` con un valor
- **WHEN** se construye el cliente de `OpenAICompatAdapter`
- **THEN** su cabecera de autorización es `Bearer` con ese valor, aunque `GEMINI_API_KEY` también tenga uno
- **Verificado por**: `backend/tests/test_configuracion.py::test_el_adaptador_envia_la_clave_configurada`

#### Scenario: Sin clave propia se usa la de Gemini
- **GIVEN** `LLM_API_KEY` vacía y `GEMINI_API_KEY` con un valor
- **WHEN** se construye el cliente de `OpenAICompatAdapter`
- **THEN** envía la de Gemini, que es lo que el runbook avisa que no hay que provocar; y con las dos vacías no envía ninguna cabecera de autorización
- **Verificado por**: `backend/tests/test_configuracion.py::test_sin_clave_propia_se_usa_la_de_gemini` y `::test_con_las_dos_vacias_no_se_envia_ninguna_cabecera_de_autorizacion`

#### Scenario: En producción
- **WHEN** el PO envía un mensaje de prueba desde la aplicación tras un despliegue
- **THEN** recibe respuesta de Mabel. No hay prueba de rechazo sin clave: el servidor se queda sin ella por decisión del PO
- **Verificado por**: tarea 12.8. Las tareas 11.2 y 11.3 (poner y exigir una clave) no aplican

#### Scenario: Guarda invertida
- **WHEN** la plantilla vuelve a publicar la URL real o `not-used`
- **THEN** falla la prueba de la plantilla
- **Verificado por**: mutación M48 del diseño
