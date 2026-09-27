## 1. Verificar el punto de partida

- [x] 1.1 Anotar las versiones que resuelve hoy una instalación limpia y las del `.venv` local, para dejar constancia de qué cambia en local (FastAPI, Starlette, Pydantic, numpy…). **2026-09-26**: del `.venv` al bloqueo, FastAPI 0.135.1 → 0.141.1, Starlette 0.52.1 → 1.7.0, SQLAlchemy 2.0.48 → 2.1.1, Uvicorn 0.41.0 → 0.54.0, Pydantic 2.12.5 → 2.13.5, pydantic-settings 2.13.1 → 2.15.0, Alembic 1.18.4 → 1.20.0, PyJWT 2.11.0 → 2.15.0, ruff 0.15.5 → 0.16.9; numpy 2.4.2 → 2.4.6 en 3.11 y 2.5.3 en 3.14
- [x] 1.2 Comprobar que `uv pip compile --universal --generate-hashes` resuelve para Python 3.11 y 3.14. **2026-09-26**: 66 paquetes (72 con pytest); tres se bifurcan por versión de Python con su marcador (numpy, scipy, google-api-core)

## 2. Los bloqueos

- [x] 2.1 Escribir `backend/tests/test_dependencias_fijadas.py` (todo fijado con hash; la imagen y el CI instalan desde el bloqueo; el bloqueo cumple los rangos pedidos) y verla fallar. **2026-09-26**: 6 casos, con uno añadido (los dos bloqueos fijan lo mismo); los 6 fallan sin bloqueos
- [x] 2.2 Generar `backend/requirements.lock` y `backend/requirements-dev.lock` con el comando del diseño, y dejar el comando escrito en la cabecera de cada archivo. **2026-09-26**: el de desarrollo, con `--constraint requirements.lock` (decisión 6 del diseño)
- [x] 2.3 `Dockerfile` y `.github/workflows/ci.yml` instalan desde los bloqueos, con `--require-hashes`
- [x] 2.4 Instalar desde los bloqueos en entornos limpios de 3.11 y 3.14 y pasar las 639 pruebas en ambos. **2026-09-26**: en una copia del repositorio sin `.env`, con `pip install --require-hashes` como el CI: `pip check` limpio, ruff limpio, 645 pasan y la aplicación arranca, en 3.11 y en 3.14. **Repetido tras la revisión**, con los bloqueos definitivos (extras y `packaging`): 648 pasan en las dos, y el paso de arranque nuevo da «73 operaciones en 64 rutas de la API»
- [x] 2.5 Sincronizar el `.venv` local con el bloqueo de desarrollo; pytest, y las 121 e2e contra el backend local. **2026-09-26**: el `.venv` (3.14) recibe las versiones del bloqueo sin quitarle nada (`pip check` limpio, 645 pasan). Las 121 e2e pasan (3,8 min) contra un backend en **Python 3.11 con `requirements.lock`**, más cerca de producción que el `.venv`, arrancado con la cadena del `CMD` (`alembic upgrade head`, `seed_admin.py`, uvicorn). En su registro, 1683 peticiones sin ningún 5xx ni traza. Hizo falta reinstalar el Chromium de Playwright: la caché `~/Library/Caches/ms-playwright` había desaparecido de la máquina. La regeneración posterior a la revisión no cambia ninguna versión instalada (66 y 72 paquetes comparados uno a uno), así que las e2e siguen valiendo; el `.venv` recibió el bloqueo definitivo y pasan 648
- [x] 2.6 Mutaciones M1 a M3; restaurar y `cmp`. **2026-09-26**: M1-M1g, M2, M2b, M3, M3b y M4 (12 en total) caen con su prueba y su mensaje; los 12 archivos, restaurados idénticos

## 3. Cierre

- [x] 3.1 Documentación en el mismo commit: `docs/LOCAL_DEV_SETUP.md` (instalar y actualizar desde los bloqueos) y `docs/DEPLOY_RUNBOOK.md` (qué instala la imagen). **2026-09-26**: también `README.md`, `docs/TECH_STACK.md` (sus referencias a líneas de `requirements.txt` y del `Dockerfile`, ya desfasadas antes de este cambio), `docs/TESTING_STRATEGY.md` §5, `CLAUDE.md` y las cabeceras de `requirements*.txt`
- [x] 3.2 Revisión de código de alto esfuerzo sobre lo preparado, y resolución de sus hallazgos
  - **La revisión del 2026-09-26 encontró 10 puntos, ninguno bloqueante**, y confirmó que los dos bloqueos instalan en Linux x86_64 con ruedas y hashes (3.11 y 3.14). Resueltos:
    1. La correspondencia solo miraba en un sentido: quitar un paquete de `requirements.txt` sin regenerar lo dejaba en la imagen. Nueva prueba `test_el_bloqueo_no_arrastra_lo_que_ya_no_se_pide`, con las anotaciones `# via -r` de uv (M7).
    2. Los extras no se miraban (uv los quitaba). Los bloqueos se generan con `--no-strip-extras` y la prueba exige los extras pedidos (M6). Mismas versiones instaladas, comprobado paquete a paquete, e instalación real en un entorno vacío con un control de hashes rotos que pip rechaza.
    3. La imagen base `python:3.11-slim` sigue flotante: el runbook y el comentario del `Dockerfile` dicen ahora solo lo que el bloqueo garantiza, los paquetes de Python. Fijarla por digest queda fuera (No-Goals del diseño).
    4. `packaging` se importaba sin declararse: declarado en `requirements-dev.txt`.
    5. El requisito «Python dependencies» de `backend-scaffold` contradecía el flujo nuevo: delta MODIFIED.
    6. La comparación de los dos bloqueos no miraba los hashes: ahora sí (M4b).
    7. La detección de órdenes de instalación no veía `uv pip sync` ni `uv sync`: ampliada (M8). La otra mitad del hallazgo, que un `pip install --upgrade pip` en el CI haría fallar la prueba, se deja así a propósito: un pip sin fijar también es deriva; si hace falta, se fija en el bloqueo.
    8. La bifurcación de `google-api-core` (3.14 recibe una versión más vieja, por el tope de `protobuf` del SDK heredado de Gemini) no estaba documentada: ahora en `LOCAL_DEV_SETUP.md`, `TECH_STACK.md` y el diseño.
    9. El paso «La aplicación arranca» contaba `len(app.routes)`, que con FastAPI 0.141 no aplana los routers (22): ahora cuenta desde OpenAPI («73 operaciones en 64 rutas de la API»).
    10. Una opción de pip en un `requirements*.txt` daba una traza de `packaging` sin contexto: ahora un fallo que nombra el archivo y la línea (M9).
  - Además, por iniciativa propia: `test_despliegue.py::test_lo_que_copia_el_dockerfile_viaja`, porque el CI no construye la imagen y un `*.lock` en el `.dockerignore` solo se habría visto al desplegar (M5, M5b).
  - **Revalidación tras los arreglos**: las 19 mutaciones (M1-M9 con sus variantes) caen con su prueba y su mensaje y los archivos quedan idénticos; ver 2.4 para los entornos limpios.
- [x] 3.3 Commit en `release/testing` y push. **2026-09-26**: `8838b2a`, por indicación del PO («cuando termine la revisión commitea y push»)
- [x] 3.4 **(PO)** Confirmar el CI en verde en GitHub Actions. **2026-09-26**: ejecución #85, «Success» en los cuatro jobs, leída en Actions desde el navegador del PO. En Linux, con Python 3.11.16, el job instala desde el bloqueo con hashes, recoge 648 pruebas que pasan, y el paso de arranque da «73 operaciones en 64 rutas de la API»
- [x] 3.5 **(PO)** Pedir el merge a `master`; tras el despliegue, comprobar que la aplicación arranca, que `/api/v1/health` responde y que una conversación de prueba funciona
  - **Comprobado el 2026-09-26.** El merge es `3e1444f`. La aplicación arrancó y `/api/v1/health` dio 200 en cada despliegue posterior (②, las cuatro olas de ③ a ⑧ y el arreglo del seed).
  - La conversación de prueba del PO, a las 22:34 (hora de Bogotá) y con este cambio ya desplegado, funcionó: saludo en 126 s (arranque en frío) y respuestas guardadas.
  - La segunda respuesta degeneró, pero fue un problema del modelo, no de las dependencias; lo resolvió el grupo 9 de `seguridad-del-estudiante`.
