## Context

- `backend/requirements.txt` declara 15 dependencias, todas con rangos (`fastapi>=0.115,<1`, `openai>=1.50,<2`…) y ninguna con `==`. `requirements-dev.txt` añade pytest. No hay archivo de bloqueo. El frontend sí lo tiene (`package-lock.json` con `npm ci`).
- El `Dockerfile` (`RUN pip install -r requirements.txt`) y el CI (`pip install -r requirements.txt -r requirements-dev.txt`) resuelven en cada construcción. Medido el 2026-09-25: una instalación limpia trae FastAPI 0.141.1 con Starlette 1.7.0; el `.venv` local, con el que se validaron las 121 e2e, tiene FastAPI 0.135.1 con Starlette 0.52.1. Con FastAPI 0.141, `app.routes` ya no aplana los routers incluidos: nada lo usa en la aplicación, pero es la clase de diferencia que una versión mayor trae sin avisar.
- No se puede saber qué versiones corre hoy producción: la imagen se construyó el 2026-09-23 con lo último de ese día, y la API no expone versiones.
- Producción corre Python 3.11 (`Dockerfile`); el equipo y el CI, también 3.14.

## Goals / Non-Goals

**Goals:**
- Que la imagen y el CI instalen exactamente las mismas versiones, validadas, en cada construcción.
- Que desfasar el bloqueo de lo que pide `requirements.txt` falle antes de desplegar.
- Un procedimiento claro para actualizar versiones a propósito.

**Non-Goals:**
- Actualizar versiones. Se congela un conjunto ya validado.
- Sacar `ruff` de producción o declarar `numpy`: van con `convenciones-y-herramientas` y `limpieza-previa`.
- **Fijar la imagen base.** `python:3.11-slim` sigue flotante: el parche de 3.11 y el pip con que se instala el bloqueo pueden cambiar entre construcciones. Fijarla por digest es otra decisión, con su contrapartida (dejar de recibir los parches de seguridad de la imagen sin un proceso para renovarla), y no entra aquí. La documentación dice solo lo que el bloqueo garantiza: las versiones de los paquetes de Python (hallazgo de la revisión del 2026-09-26).

## Decisions

1. **Qué versiones se congelan: las que resuelve hoy una instalación limpia** (FastAPI 0.141.1, Starlette 1.7.0…). **Decisión del PO del 2026-09-26**, frente a la recomendación de congelar las del `.venv` local (FastAPI 0.135.1, Starlette 0.52.1).
   - Es lo que instalaría de todos modos el próximo despliegue, y lo que ya instala el CI. Las 639 pruebas pasan con estas versiones en Python 3.11 (medido el 2026-09-25).
   - Lo que falta validar, y este cambio valida antes del commit: las 121 e2e, que ejercitan el streaming, el middleware y el servicio de la SPA, donde Starlette 1.x puede cambiar comportamiento. Para eso el `.venv` local se sincroniza con el bloqueo (tarea 2.5).
   - *Descartado por el PO*: congelar las del `.venv` local.
2. **`uv pip compile --universal --generate-hashes`**, sin restricciones adicionales, para generar un bloqueo válido en 3.11 y en 3.14 con marcadores donde haga falta. Tres paquetes se bifurcan por versión de Python: numpy y scipy, cuyas versiones nuevas ya no admiten 3.11, y `google-api-core`, al revés: en 3.14 baja a 2.25.2 (en 3.11 va la 2.33.0) porque desde la 2.26 pide allí `grpcio-status` ≥ 1.75.1, que exige `protobuf` ≥ 6.31, y el SDK heredado de Gemini (`google-generativeai` → `google-ai-generativelanguage` 0.6.15) limita `protobuf` a < 6.
   - *Descartado*: `pip freeze` del `.venv`. Sale de un entorno 3.14 concreto, sin hashes ni marcadores, y arrastraría paquetes instalados a mano.
   - *Descartado*: pasar a Poetry o a `uv` como gestor del proyecto. Es un cambio de herramientas, no de versiones.
3. **Con hashes.** Con hashes, `pip` rechaza un paquete que no sea exactamente el esperado; protege también de una publicación maliciosa con el mismo número de versión.
4. **Dos archivos**: `requirements.lock` (producción) y `requirements-dev.lock` (con pytest). La imagen solo instala el primero, como hoy solo instala `requirements.txt`.
5. **La prueba de correspondencia lee los archivos**, sin red: todo fijado con `==` y hash, la imagen y el CI instalando desde el bloqueo, y cada paquete de `requirements.txt` presente en el bloqueo con una versión dentro de su rango. Usa `packaging`, **declarado en `requirements-dev.txt`** en vez de contar con que llegue con pytest (el riesgo de numpy con scipy, DR-13; hallazgo de la revisión).
6. **El bloqueo de desarrollo se genera restringido al de producción** (`--constraint requirements.lock`). Si se generaran por separado, pytest podría arrastrar otra versión de un paquete compartido y el CI validaría algo distinto de lo que se despliega. La cuarta prueba lo comprueba (añadida al implementar, el 2026-09-26), hashes incluidos.
7. **Los bloqueos conservan los extras** (`--no-strip-extras`): `uvicorn[standard]`, `sqlalchemy[asyncio]`, `google-api-core[grpc]`. Por defecto uv los quita y deja sus dependencias como líneas sueltas, y así la prueba no podía ver un extra pedido sin regenerar: pip no instala lo que el bloqueo no lista, y el fallo aparecería al importar en producción. Con los extras en el bloqueo, las versiones instaladas son las mismas (comprobado paquete a paquete) y pip los acepta en modo hash (comprobado instalando en un entorno vacío, con un control de hashes rotos que falla).
8. **La correspondencia se mira en los dos sentidos** con las anotaciones `# via -r requirements.txt` que escribe uv: lo que el bloqueo da por pedido tiene que ser exactamente lo que se pide. Sin esto, quitar un paquete de `requirements.txt` sin regenerar lo dejaba instalado en la imagen sin que nada fallara.
9. **Lo que el `Dockerfile` copia por su nombre tiene que viajar en la imagen**: una prueba en `test_despliegue.py` evalúa el `.dockerignore` con el mismo comparador que ya vigila los guiones. El CI no construye la imagen, y un `*.lock` en el `.dockerignore` solo se habría visto al desplegar.

## Risks / Trade-offs

- **[Starlette 1.x cambia algo del streaming o del middleware]** → las 121 e2e contra el `.venv` sincronizado, y una conversación de prueba en producción tras el despliegue.
- **[Una versión no tiene rueda para 3.11 o 3.14]** → lo detecta la instalación desde el bloqueo en un entorno 3.11 limpio, antes del commit.
- **[Con hashes, instalar en otra plataforma falla por falta de hash]** → `uv pip compile --universal --generate-hashes` incluye los hashes de todas las ruedas publicadas de cada versión, no solo los de esta máquina.
- **[El bloqueo se queda viejo]** → es lo que se busca durante el estudio. Después se actualiza a propósito con el procedimiento de `LOCAL_DEV_SETUP.md` y sus pruebas.
- **[El primer despliegue cambia versiones en producción]** → se comprueba tras el despliegue que la aplicación arranca, que `/api/v1/health` responde y que el chat funciona, con una conversación de prueba.

## Plan de validación

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | El `Dockerfile` vuelve a instalar desde `requirements.txt`. Variantes: sin `--require-hashes` (M1c), el CI desde los rangos (M1d), la copia después de instalar (M1e), una segunda instalación desde los rangos en la misma orden (M1f) o con `pip3` (M1g) | `test_la_imagen_y_el_ci_instalan_desde_el_bloqueo` |
| M2 | Una línea del bloqueo pierde el `==` (M2) o sus hashes (M2b) | `test_todo_el_bloqueo_esta_fijado` |
| M3 | `requirements.txt` pide un paquete que el bloqueo no tiene (M3), o un rango que la versión fijada no cumple (M3b) | `test_el_bloqueo_cumple_los_rangos_pedidos` |
| M4 | El bloqueo de desarrollo fija otra versión (M4) o tiene otro hash (M4b) de un paquete compartido | `test_desarrollo_y_produccion_fijan_las_mismas_versiones` |
| M5 | El `.dockerignore` excluye `**/*.lock` (M5) o `frontend/package*.json` (M5b) | `test_despliegue.py::test_lo_que_copia_el_dockerfile_viaja` |
| M6 | `requirements.txt` pide un extra que el bloqueo no instala (`sqlalchemy[asyncio,mypy]`) | `test_el_bloqueo_cumple_los_rangos_pedidos` |
| M7 | Se quita `ruff` de `requirements.txt` sin regenerar | `test_el_bloqueo_no_arrastra_lo_que_ya_no_se_pide` |
| M8 | El `Dockerfile` añade `RUN uv pip sync requirements.txt` | `test_la_imagen_y_el_ci_instalan_desde_el_bloqueo` |
| M9 | `requirements-dev.txt` recibe una opción de pip (`-c constraints.txt`) | falla con un mensaje que nombra el archivo y la línea, no con una traza de `packaging` |

Además:
- instalación desde los bloqueos en entornos limpios de Python 3.11 y 3.14, y las 639 pruebas en ambos;
- el `.venv` local sincronizado con el bloqueo y las 121 e2e contra él;
- el job del CI en verde (lo confirma el PO en Actions);
- tras el despliegue: la aplicación arranca, `/api/v1/health` responde y una conversación de prueba funciona.

## Migration Plan

- El primer despliegue con el bloqueo instala exactamente las versiones validadas. Se despliega solo, cuando el PO pida el merge.
- Marcha atrás: revertir el commit; la imagen vuelve a resolver desde los rangos.
- Actualizar versiones más adelante: cambiar el rango en `requirements.txt` si hace falta, regenerar los bloqueos con el comando documentado, y pasar las pruebas y las e2e.

## Open Questions

- Ninguna: la decisión 1 la tomó el PO el 2026-09-26.
