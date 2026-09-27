## ADDED Requirements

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
