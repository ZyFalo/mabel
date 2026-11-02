# despliegue Specification

## Purpose
Qué lleva la imagen de producción y cómo se construye: solo lo que producción ejecuta, instalado desde versiones fijadas. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: La imagen de producción solo lleva los guiones que producción ejecuta
El `.dockerignore` SHALL tratar `backend/scripts/` como lista de permitidos: a la imagen solo van `__init__.py`, `seed_admin.py` (CMD del `Dockerfile`), `redact_old_message_ids.py` (cron de `railway.cron.toml`) y `resumen_diario_al_revisor.py` (cron de `railway.resumen-diario.toml`). Las herramientas de desarrollo —el emisor de tokens sin contraseña, los smoke tests que crean y borran cuentas, el banco de prompts y sus salidas— NO SHALL viajar en la imagen, y un guion nuevo SHALL quedar fuera por defecto. Los archivos siguen en el repositorio.

#### Scenario: Qué viaja
- **WHEN** se evalúa cada archivo real de `backend/scripts/` con la semántica de Docker (la última regla que casa gana, `*` no cruza directorios, `**` sí, un directorio excluido excluye su contenido)
- **THEN** solo quedan dentro los cuatro permitidos
- **Verificado por**: `backend/tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` y `::test_el_emisor_de_tokens_no_viaja`; el comparador se contrastó con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin discrepancias

#### Scenario: Lo que ejecuta producción está permitido
- **WHEN** el CMD del `Dockerfile` o cualquier `railway*.toml` usan un guion
- **THEN** ese guion no queda fuera de la imagen; si quedara, el contenedor no arrancaría
- **Verificado por**: `backend/tests/test_despliegue.py::test_lo_que_ejecuta_produccion_esta_permitido`, que lee todos los `railway*.toml` de la raíz y exige encontrar, entre los guiones que usan, el del resumen diario

#### Scenario: Guarda invertida
- **WHEN** se quita la lista de permitidos (D1), se añade al final una negación amplia como `!backend/scripts/*.py` (D2), se quita el permiso del cron de retención (D3), se añade `backend/scripts/**` (D4) o se quita el permiso del resumen diario (B3-M27)
- **THEN** falla al menos una de las tres pruebas, con el motivo
- **Verificado por**: mutaciones D1 a D4 del diseño de `red-de-pruebas-y-ci` y B3-M27 del diseño de `resumen-diario-al-revisor`

### Requirement: El emisor de tokens de prueba se niega fuera de una máquina local
Las dos guardas de `main()` en `backend/scripts/token_de_prueba.py` (dominio público configurado y base de datos remota) SHALL tener prueba en su cableado, no solo como funciones sueltas.

#### Scenario: main() con un dominio público configurado
- **GIVEN** `CANONICAL_HOST` con un dominio
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_dominio_publico`

#### Scenario: main() con una base remota
- **GIVEN** `DATABASE_URL` apuntando a un host que no es local
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_base_remota`

#### Scenario: Guarda invertida
- **WHEN** se quita cualquiera de las dos comprobaciones de `main()`
- **THEN** falla su prueba con «se llegó a emitir un token»
- **Verificado por**: mutaciones M11 y M12 del diseño

### Requirement: La imagen y el CI instalan versiones fijadas
El `Dockerfile` y el CI SHALL instalar las dependencias de Python desde un archivo de bloqueo con todas las versiones exactas, incluidas las transitivas, con sus extras y con sus hashes. `requirements.txt` SHALL seguir siendo la fuente de lo que se pide, y el bloqueo SHALL corresponderse con él en los dos sentidos: si alguien cambia un rango, añade o quita un paquete o un extra sin regenerar el bloqueo, algo tiene que fallar antes del despliegue.

#### Scenario: Todo está fijado
- **WHEN** se leen `backend/requirements.lock` y `backend/requirements-dev.lock`
- **THEN** cada paquete aparece con `==` y con al menos un hash
- **Verificado por**: `backend/tests/test_dependencias_fijadas.py::test_todo_el_bloqueo_esta_fijado`

#### Scenario: La imagen y el CI usan el bloqueo
- **WHEN** se leen el `Dockerfile` y `.github/workflows/ci.yml`
- **THEN** toda orden que instala paquetes (`pip install`, `pip sync`, `uv sync`) lo hace con `--require-hashes` desde `requirements.lock` (y el CI, desde `requirements-dev.lock`), nunca desde los rangos, y el `Dockerfile` copia el bloqueo antes de instalarlo
- **Verificado por**: `backend/tests/test_dependencias_fijadas.py::test_la_imagen_y_el_ci_instalan_desde_el_bloqueo`

#### Scenario: El bloqueo cumple lo que se pide
- **WHEN** un paquete de `requirements.txt` falta en el bloqueo, su versión fijada queda fuera del rango pedido, o se pide con un extra que el bloqueo no instala
- **THEN** la prueba falla nombrándolo
- **Verificado por**: `backend/tests/test_dependencias_fijadas.py::test_el_bloqueo_cumple_los_rangos_pedidos`

#### Scenario: El bloqueo no arrastra lo que ya no se pide
- **WHEN** el bloqueo da por pedido (anotación `# via -r requirements.txt` de uv) un paquete que `requirements.txt` ya no pide, o no anota como pedido uno que sí se pide
- **THEN** la prueba falla nombrando los que sobran y los que faltan
- **Verificado por**: `backend/tests/test_dependencias_fijadas.py::test_el_bloqueo_no_arrastra_lo_que_ya_no_se_pide`

#### Scenario: Desarrollo y producción fijan lo mismo
- **WHEN** se comparan `requirements.lock` y `requirements-dev.lock`
- **THEN** cada paquete del bloqueo de producción aparece en el de desarrollo con la misma versión, el mismo marcador, los mismos extras y los mismos hashes, porque el CI prueba con el segundo y la imagen instala el primero
- **Verificado por**: `backend/tests/test_dependencias_fijadas.py::test_desarrollo_y_produccion_fijan_las_mismas_versiones`

#### Scenario: Lo que el Dockerfile copia viaja en la imagen
- **WHEN** el `.dockerignore` excluye un archivo que el `Dockerfile` copia por su nombre, como el bloqueo
- **THEN** la prueba falla antes del despliegue, porque el CI no construye la imagen y la construcción fallaría en Railway
- **Verificado por**: `backend/tests/test_despliegue.py::test_lo_que_copia_el_dockerfile_viaja`

#### Scenario: Guarda invertida
- **WHEN** se aplica cualquiera de las mutaciones M1 a M9 del diseño: instalar desde los rangos o sin `--require-hashes`, copiar el bloqueo después de instalar, quitar un `==` o los hashes, pedir un paquete, un rango o un extra que el bloqueo no cumple, quitar un paquete sin regenerar, desigualar los dos bloqueos, excluir el bloqueo del contexto de la imagen o poner una opción de pip en un `requirements*.txt`
- **THEN** falla la prueba correspondiente, con un mensaje que nombra el archivo y el paquete
- **Verificado por**: mutaciones M1 a M9 del diseño

### Requirement: El panel dice con qué commit se construyó la app
La versión de la app SHALL declararse una vez por lado: `version` en `frontend/package.json` y `APP_VERSION` en `backend/app/core/config.py`, iguales (1.0.0, decisión 26 del PO), y una prueba SHALL fallar si se separan. El backend SHALL decirla en `FastAPI(version=…)` y en `/api/v1/health`. El panel SHALL enseñarla junto al hash corto (7 caracteres) del commit con el que se construyó el frontend desplegado («1.0.0 · d0beb8f»), o junto a «compilación local» cuando el build no lo recibió, en dos sitios: la fila «Versión de la app» de Configuración → Estado del sistema y el pie del menú del panel. El `Dockerfile` SHALL declarar `ARG RAILWAY_GIT_COMMIT_SHA` en la etapa del frontend, antes del build, y SHALL pasarle `VITE_APP_VERSION` a `npm run build` en la misma orden.

#### Scenario: El build recibe el hash del commit
- **GIVEN** la etapa `frontend-build` del `Dockerfile`
- **WHEN** se leen sus líneas
- **THEN** `ARG RAILWAY_GIT_COMMIT_SHA` va antes de la orden que ejecuta `npm run build`, y esa orden es `RUN VITE_APP_VERSION="…RAILWAY_GIT_COMMIT_SHA…" npm run build`
- **Verificado por**: `backend/tests/test_despliegue.py::test_el_build_del_frontend_recibe_el_hash_del_commit`

#### Scenario: Los dos lados dicen la misma versión
- **WHEN** se comparan `frontend/package.json`, `APP_VERSION`, la app y `/api/v1/health`
- **THEN** los cuatro dicen `1.0.0`
- **Verificado por**: `backend/tests/test_version_de_la_app.py`

#### Scenario: Configuración pinta la versión y el hash
- **GIVEN** un build con `VITE_APP_VERSION=d0beb8f`
- **WHEN** se pinta Configuración
- **THEN** la fila «Versión de la app» dice `1.0.0 · d0beb8f`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx` y `frontend/src/utils/__pruebas__/version-de-la-app.test.ts`

#### Scenario: Sin hash lo dice
- **GIVEN** un build sin `VITE_APP_VERSION`
- **WHEN** se pinta Configuración
- **THEN** la fila dice `1.0.0 · compilación local`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el `ARG` va después del build, la variable se separa de npm, `APP_VERSION` deja de coincidir con `package.json`, o la fila pierde la versión
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.4a a M-7.4d de `limpieza-previa`, y D1P-M33 y D1P-M38 de `repaso-del-panel`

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

