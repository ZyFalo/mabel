# despliegue Specification

## Purpose
Qué lleva la imagen de producción y cómo se construye: solo lo que producción ejecuta, instalado desde versiones fijadas. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: La imagen de producción solo lleva los guiones que producción ejecuta
El `.dockerignore` SHALL tratar `backend/scripts/` como lista de permitidos: a la imagen solo van `__init__.py`, `seed_admin.py` (CMD del `Dockerfile`) y `redact_old_message_ids.py` (cron de `railway.cron.toml`). Las herramientas de desarrollo —el emisor de tokens sin contraseña, los smoke tests que crean y borran cuentas, el banco de prompts y sus salidas— NO SHALL viajar en la imagen, y un guion nuevo SHALL quedar fuera por defecto. Los archivos siguen en el repositorio.

#### Scenario: Qué viaja
- **WHEN** se evalúa cada archivo real de `backend/scripts/` con la semántica de Docker (la última regla que casa gana, `*` no cruza directorios, `**` sí, un directorio excluido excluye su contenido)
- **THEN** solo quedan dentro los tres permitidos
- **Verificado por**: `backend/tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` y `::test_el_emisor_de_tokens_no_viaja`; el comparador se contrastó con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin discrepancias

#### Scenario: Lo que ejecuta producción está permitido
- **WHEN** el CMD del `Dockerfile` o `railway.cron.toml` usan un guion
- **THEN** ese guion no queda fuera de la imagen; si quedara, el contenedor no arrancaría
- **Verificado por**: `backend/tests/test_despliegue.py::test_lo_que_ejecuta_produccion_esta_permitido`

#### Scenario: Guarda invertida
- **WHEN** se quita la lista de permitidos (D1), se añade al final una negación amplia como `!backend/scripts/*.py` (D2), se quita el permiso del cron (D3) o se añade `backend/scripts/**` (D4)
- **THEN** falla al menos una de las tres pruebas, con el motivo
- **Verificado por**: mutaciones D1 a D4 del diseño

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
La fila «Versión de la app» de Configuración → Estado del sistema SHALL enseñar el hash corto (7 caracteres) del commit con el que se construyó el frontend desplegado, y «compilación local» cuando el build no lo recibió. NO SHALL enseñar un número de versión inventado. El `Dockerfile` SHALL declarar `ARG RAILWAY_GIT_COMMIT_SHA` en la etapa del frontend, antes del build, y SHALL pasarle `VITE_APP_VERSION` a `npm run build` en la misma orden. Railway solo entrega sus variables a un build con Dockerfile si la etapa las declara. Decisión 7.4 del PO, 2026-09-26; hasta el 2026-09-27 la fila decía siempre «0.1.0».

#### Scenario: El build recibe el hash del commit
- **GIVEN** la etapa `frontend-build` del `Dockerfile`
- **WHEN** se leen sus líneas
- **THEN** `ARG RAILWAY_GIT_COMMIT_SHA` va antes de la orden que ejecuta `npm run build`
- **AND** esa orden es `RUN VITE_APP_VERSION="…RAILWAY_GIT_COMMIT_SHA…" npm run build`, sin `;` ni `&&` entre la variable y npm
- **Verificado por**: `backend/tests/test_despliegue.py::test_el_build_del_frontend_recibe_el_hash_del_commit`

#### Scenario: Configuración pinta el hash corto
- **GIVEN** un build con `VITE_APP_VERSION=d0beb8f`
- **WHEN** se pinta Configuración
- **THEN** la fila «Versión de la app» dice `d0beb8f`, y en ningún sitio «0.1.0»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx` y `frontend/src/utils/__pruebas__/version-de-la-app.test.ts`

#### Scenario: Sin hash lo dice
- **GIVEN** un build sin `VITE_APP_VERSION`, como en local o en el CI
- **WHEN** se pinta Configuración
- **THEN** la fila dice «compilación local»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el `ARG` va después del build, o la variable se separa de npm con `;` o `&&`, o la fila pinta otra cosa, o vuelve el «0.1.0»
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.4a a M-7.4d y R-3a a R-4b (`tasks.md`, grupo 7)

