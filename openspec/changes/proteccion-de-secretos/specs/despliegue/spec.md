## ADDED Requirements

### Requirement: Ningún secreto entra en la imagen de producción
El `.dockerignore` SHALL excluir del contexto de construcción, a cualquier profundidad, los archivos `.env`, los `.env.*` (salvo `.env.example`), los `*.pem` y los `*.key`. El `Dockerfile` copia `backend/` y `frontend/` enteros, así que una clave o un archivo de entorno olvidado en esas carpetas viajaría a Railway con la imagen. La plantilla `.env.example`, que solo lleva marcadores, SHALL poder entrar: la última regla que casa gana, y la negación va después de `.env.*`.

#### Scenario: Qué queda fuera
- **WHEN** se evalúa con la semántica de Docker (la última regla que casa gana, `*` no cruza directorios, `**` sí) cada una de estas rutas: `.env`, `backend/.env`, `frontend/.env`, `backend/app/.env`, `.env.local`, `.env.production`, `.env.staging`, `.env.prod`, `backend/.env.production`, `backend/app/core/.env.local`, `frontend/.env.development.local`, `clave.pem`, `backend/certificados/servidor.pem`, `backend/certificados/privada/servidor.key` y `frontend/clave.key`
- **THEN** todas quedan excluidas
- **Verificado por**: `backend/tests/test_despliegue.py::test_ningun_secreto_viaja_en_la_imagen`

#### Scenario: Lo que de verdad hay en el disco
- **GIVEN** un `.env`, un `.env.*` o un `.pem`/`.key` en cualquier carpeta del repositorio (el `.env` de quien construye la imagen en su máquina, por ejemplo)
- **WHEN** se evalúa con la misma semántica
- **THEN** queda excluido
- **Verificado por**: `backend/tests/test_despliegue.py::test_ningun_archivo_de_secretos_real_viaja_en_la_imagen`

#### Scenario: La plantilla no se pierde
- **WHEN** se evalúan `.env.example` y `backend/.env.example`
- **THEN** no quedan excluidos
- **Verificado por**: `backend/tests/test_despliegue.py::test_la_plantilla_de_entorno_no_se_excluye_por_error`

#### Scenario: Guarda invertida
- **WHEN** se quita del `.dockerignore` `**/.env`, `!**/.env.example`, `**/*.pem` o `**/*.key`
- **THEN** falla la prueba que nombra la ruta que viajaría (o la plantilla que se perdería)
- **Verificado por**: mutaciones MS30 a MS33 del diseño

### Requirement: Los archivos de secretos y las copias de entorno no se versionan
El `.gitignore` SHALL ignorar `.env.*` (con la negación `!.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `credentials*.json`, `service-account*.json`, `*.rar`, `*.7z`, `*.dump`, `*.sql.gz`, `.mabel/`, `prod-readonly.env`, `.claude/settings.local.json` y `.claude/worktrees/`, además de lo que ya ignoraba. Ninguna regla SHALL dejar ignorado un archivo que ya está rastreado.

#### Scenario: Qué se ignora
- **WHEN** se consulta `git check-ignore` por cada una de 26 rutas de secretos y copias (`.env.production`, `.env.staging`, `backend/.env.prod`, `clave.pem`, `servidor.key`, `id_rsa`, `credentials.json`, `service-account-mabel.json`, `mabel-main-F.rar`, `volcado.dump`, `volcado.sql.gz`, `.mabel/prod-readonly.env`, `prod-readonly.env`, `.claude/settings.local.json`, `.claude/worktrees/…`, entre otras)
- **THEN** todas están ignoradas
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_gitignore_cubre_los_secretos`

#### Scenario: Lo que se versiona no se ignora
- **WHEN** se consulta `.env.example`, `backend/.env.example`, `.dockerignore`, `.gitignore`, `.claude/agents/AGENT_01_PROJECT_MANAGER.md` y `docs/README.md`
- **THEN** ninguno está ignorado, y `git ls-files -ci --exclude-standard` no lista nada
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_gitignore_no_ignora_lo_que_se_versiona` y `::test_ningun_archivo_rastreado_esta_ignorado`

#### Scenario: Guarda invertida
- **WHEN** se quita de `.gitignore` `.env.*`, la negación `!.env.example`, `*.pem`, `.mabel/` con `prod-readonly.env`, o las dos rutas de `.claude/`
- **THEN** falla la prueba de esa ruta
- **Verificado por**: mutaciones MS34 a MS38 del diseño

### Requirement: La plantilla de entorno solo lleva marcadores
Todo lo que en `.env.example` se llama contraseña, clave, secreto o token (`*SECRET*`, `*KEY*`, `*PASSWORD*`, `*TOKEN*`), incluido lo que está en un comentario, SHALL ir vacío o ser un marcador (`<…>`, `change-me…`, `your-…`). Un ejemplo que cumple la política de contraseñas es una contraseña real para quien lo copie.

#### Scenario: Marcadores
- **WHEN** se leen las asignaciones sensibles de `.env.example` (`JWT_SECRET`, `EXPORT_PSEUDONYM_KEY`, `GEMINI_API_KEY`, `LLM_API_KEY` y el `ADMIN_PASSWORD` del comentario de la siembra)
- **THEN** cada valor va vacío o es un marcador de la lista de permitidos de `scripts/buscar_secretos.py`
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_la_plantilla_solo_lleva_marcadores`

#### Scenario: Guarda invertida
- **WHEN** el ejemplo de `ADMIN_PASSWORD` vuelve a una contraseña que cumple la política
- **THEN** falla la prueba, que enseña el valor enmascarado
- **Verificado por**: mutación MS43 del diseño

### Requirement: La base de datos de desarrollo solo escucha en localhost
`docker-compose.yml` SHALL publicar el puerto de la base de desarrollo únicamente en `127.0.0.1` (`127.0.0.1:5433:5432`). Su contraseña es de desarrollo y está en el repositorio (`mabel_dev`): no SHALL responder a otras máquinas de la red.

#### Scenario: Puertos publicados
- **WHEN** se leen los puertos de cada servicio de `docker-compose.yml`
- **THEN** todos empiezan por `127.0.0.1:`, y hay al menos uno
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_la_base_de_desarrollo_solo_escucha_en_localhost`

#### Scenario: Guarda invertida
- **WHEN** el puerto vuelve a `"5433:5432"`
- **THEN** la prueba falla nombrando el servicio y el puerto
- **Verificado por**: mutación MS39 del diseño

### Requirement: El árbol no conserva los restos de la revisión de secretos
El árbol de HEAD SHALL no contener la contraseña de la base local de desarrollo en los `spec.md` de `openspec/` (H1, sustituida por `<usuario>:<contraseña>`), ni un ejemplo de contraseña de administrador que cumpla la política en `.env.example` (H5), ni la captura de pantalla con datos personales (H9, `docs/design-references/mabel-brand-skin/pasted-1779299679717-0.png`). El historial conserva esos valores: no se reescribe.

#### Scenario: Los restos
- **WHEN** corre la comprobación de secretos sobre el árbol, se revisa la plantilla y se busca la captura
- **THEN** no hay ninguna contraseña en una URL, la plantilla solo lleva marcadores y la captura no existe
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_el_arbol_del_repositorio_no_tiene_secretos` (H1), `backend/tests/test_proteccion_de_secretos.py::test_la_plantilla_solo_lleva_marcadores` (H5) y `::test_los_restos_de_la_revision_de_secretos_siguen_retirados` (H9)

#### Scenario: Ninguno cita la captura
- **WHEN** se busca el nombre de la captura retirada en el repositorio
- **THEN** ningún documento la cita
- **Verificado por**: `git grep pasted-1779299679717` sin resultados (tarea 5.3); no hay prueba, porque un documento que la citara lo detectaría `scripts/verify_docs.py`
