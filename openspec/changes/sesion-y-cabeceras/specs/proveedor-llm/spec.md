## ADDED Requirements

### Requirement: El servidor del modelo exige una clave y el repositorio no publica su dirección
El servidor de inferencia de Mabel-Gemma4 en Modal SHALL rechazar toda petición que no traiga `Authorization: Bearer <clave>` con la clave del despliegue. Esa clave vive en un secreto de Modal y en `LLM_API_KEY` del servicio web de Railway, y el backend ya la envía en el chat y en `/llm/health`.

`.env.example` SHALL usar marcadores para `LLM_BASE_URL` y `LLM_API_KEY`: no la URL real del servidor ni el valor `not-used`. `docs/DEPLOY_RUNBOOK.md` SHALL describir la misma configuración que la plantilla.

#### Scenario: La plantilla
- **WHEN** se lee `.env.example`
- **THEN** no contiene ninguna URL de `modal.run` con un espacio de trabajo real ni el valor `not-used`, y `LLM_BASE_URL` es un marcador con la forma `https://<workspace>--<app>-serve.modal.run/v1`
- **Verificado por**: `backend/tests/test_configuracion.py::test_la_plantilla_no_publica_el_servidor_del_modelo`

#### Scenario: El adaptador envía la clave configurada
- **GIVEN** `LLM_API_KEY` con un valor
- **WHEN** se construye el cliente de `OpenAICompatAdapter`
- **THEN** su clave es ese valor, que el cliente envía como `Authorization: Bearer`
- **Verificado por**: `backend/tests/test_configuracion.py::test_el_adaptador_envia_la_clave_configurada`

#### Scenario: En producción
- **GIVEN** la clave puesta primero en Railway y después exigida en Modal
- **WHEN** el PO envía un mensaje de prueba desde la aplicación y hace una petición a `/v1/models` sin cabecera
- **THEN** el mensaje recibe respuesta de Mabel, y la petición sin clave es rechazada (401 o 403)
- **Verificado por**: tareas 11.3 y 12.8

#### Scenario: Guarda invertida
- **WHEN** la plantilla vuelve a publicar la URL real o `not-used`
- **THEN** falla la prueba de la plantilla
- **Verificado por**: mutación M48 del diseño
