# Local Dev Setup — Mabel IA

> **Estado**: alineado al 2026-05-24 · commit `899bd44`
> **Audiencia**: dev que clona el repo por primera vez en macOS / Linux y necesita correr Mabel IA localmente con el stack completo (backend + frontend + Postgres + opcionalmente LLM y voz).
> **Tiempo estimado**: 25-40 minutos primera vez (incluye descargas).
> **Para deploy producción**: ver `docs/DEPLOY_RUNBOOK.md`.

---

## Pre-requisitos

| Herramienta | Versión mínima | Cómo verificar |
|---|---|---|
| Python | 3.11.x (recomendado 3.11-slim para coincidir con Docker) | `python3 --version` |
| Node.js | 20.x LTS | `node --version` |
| npm | (viene con Node) | `npm --version` |
| Git | cualquier reciente | `git --version` |
| Docker + Docker Compose | cualquier reciente (para Postgres local) | `docker --version && docker compose version` |
| (opcional) Modal CLI | última | `modal --version` — solo si tocas el repo del modelo |
| (opcional) uv | 0.11 o posterior | `uv --version` — solo para regenerar los bloqueos de dependencias (§4.1.bis) |

**Por qué Python 3.11 y no 3.12+**: el `Dockerfile` usa `python:3.11-slim`; mantener la misma versión en local evita divergencias con producción.

---

## 1. Clonar el repo y crear `.env`

```bash
git clone <repo-url> Mabel-IA
cd Mabel-IA
cp .env.example .env  # si existe; si no, crear desde cero (ver §2)
```

---

## 2. Variables de entorno mínimas (`.env` en la raíz)

```bash
# Postgres local (Docker Compose lo expone en 5433 con creds del docker-compose.yml)
DATABASE_URL=postgresql+asyncpg://mabel:mabel_dev@localhost:5433/mabel_ia

# JWT — generar uno random (NO usar el de producción)
JWT_SECRET=$(openssl rand -hex 32)

# LLM, con solo una clave de Gemini (lo más simple en local). Qué motor
# responde lo decide el panel (Configuración → Modelo de lenguaje): cada motor
# es una ficha declarada en backend/app/services/llm/motores.py, y estas
# variables las lee la ficha que las declara. La migración 013 deja activa la
# de Mabel-Gemma4 v1, pero sin LLM_BASE_URL está sin configurar, y entonces
# responde la que diga LLM_PROVIDER: aquí, Gemini. No hace falta tocar el panel.
LLM_PROVIDER=gemini
GEMINI_API_KEY=<tu-gemini-api-key>
GEMINI_MODEL=gemini-2.5-flash
# La ficha de Mabel-Gemma4 v1 lee las LLM_*: déjalas sin poner (para Modal,
# ver abajo).

# Correo saliente (opcional) — sin RESEND_API_KEY no se envía nada y el
# flujo de recuperación funciona igual: crea el token y no lo entrega.
# En local los enlaces apuntan a http://localhost:5173 (CANONICAL_HOST vacío).
# RESEND_API_KEY=re_...
# EMAIL_FROM=Mabel IA <no-reply@soymabel.com>

# Nada más: el archivo solo admite variables que `Settings` declara
# (backend/app/core/config.py). Una clave de más —una variable retirada como
# LLM_FLAVOR, una errata, o las ADMIN_* del seed— impide arrancar con
# `extra_forbidden`, que nombra la clave. Las del seed van en la línea de
# órdenes (§4.3).
```

**Si arranca sin un motor que responda**, el backend lo dice al arrancar, una línea por cada motor declarado sin configurar: «El motor «Mabel-Gemma4 v1» (mabel_gemma4) no está configurado en este servidor: falta LLM_BASE_URL…». Un motor así no responde (el chat pide avisar al administrador), no se sondea (el chip queda en «no disponible») y el panel no deja elegirlo; si la base lo tiene activo, responde el de `LLM_PROVIDER`. Hasta el 2026-10-18, `LLM_BASE_URL` apuntaba por defecto al endpoint de Gemini compatible con OpenAI, y un clon nuevo, con la ficha de Mabel activa, fallaba en cada mensaje (el párrafo de abajo dice por qué). Una dirección que no sea http(s) de verdad, como el marcador `https://<workspace>--…` de `.env.example`, cuenta como sin poner.

**Para usar Mabel-Gemma4 vía Modal localmente**: `LLM_BASE_URL=https://<modal-url>/v1` (con eso, su ficha queda configurada y manda el motor activo de la base: `LLM_PROVIDER` ya no pinta nada), `LLM_MODEL` si el alias del fine-tune en tu servidor no es el de producción (`mabel-gemma4-e4b-Q4_K_M`, que es el valor por defecto), `LLM_TIMEOUT_MS=180000` para el arranque en frío, y Mabel-Gemma4 v1 como motor activo (Configuración del panel). `LLM_API_KEY=sin-clave`: el servidor de Modal no exige clave (riesgo aceptado, decisión 9, `docs/DEPLOY_RUNBOOK.md` §4.3); cualquier texto no vacío que no sea un secreto, y nunca el token de tu cuenta de Modal. Los ajustes del fine-tune —sin razonamiento oculto, tope de 1000 fichas y el recorte del contexto a su ranura— los lleva su ficha (`docs/BACKEND_SERVICES.md` §4.2.bis); hasta el 2026-10-17 dependían de que `LLM_MODEL` empezara por `mabel-gemma4`, y ahora el alias es libre. `LLM_FLAVOR` ya no existe (se retiró el 2026-09-26): si tu `.env` la conserva, el backend no arranca (`extra_forbidden`) hasta que borres la línea. Aplica el arranque en frío: de dos a tres minutos hasta la primera palabra tras más de 5 min sin tráfico (medido el 2026-09-26, de 139 a 201 s; cifras en `frontend/src/constants/llmWait.ts`).

**No apuntes la ficha de Mabel al endpoint de Gemini** (cambio `motores-declarados`, 2026-10-17). Hasta entonces se podía dejar `mabel_gemma4` activo con `LLM_BASE_URL` en el endpoint de Gemini compatible con OpenAI y un modelo de Gemini: los ajustes del fine-tune se encendían por el nombre del modelo, y con ese nombre no se mandaban. Ahora los lleva la ficha, y la capa compatible de Gemini responde 400 a un campo que no conoce, como `chat_template_kwargs` («Invalid JSON payload… Cannot find field»): el chat da error. **Para desarrollar contra Gemini, usa su ficha**: `LLM_PROVIDER=gemini` sin `LLM_BASE_URL`, como en el bloque de arriba, o elige Gemini en el panel. Su ficha usa `GEMINI_API_KEY` y, si va vacía, `LLM_API_KEY`. Para las e2e, el backend apunta la ficha de Mabel al modelo falso (`LLM_BASE_URL=http://127.0.0.1:8031/v1`, `docs/TESTING_STRATEGY.md`), que ignora los campos que no usa.

**Para probar otro modelo** (Ollama, vLLM, otro servidor compatible con OpenAI): añádele una ficha y sigue `docs/COMO_CONECTAR_OTRO_MODELO.md`.

**Para correr sin LLM**: no pongas ninguna clave ni `LLM_BASE_URL`. El backend arranca y avisa de la ficha de Mabel sin configurar; el chat responde con el aviso de configuración hasta que configures un motor.

---

## 3. Levantar Postgres local

```bash
docker compose up -d        # arranca postgres:16 en puerto 5433
docker compose ps           # debe mostrar el container running
```

Si tienes otro Postgres en 5433, edita `docker-compose.yml` para usar otro puerto y ajusta `DATABASE_URL`.

**La base solo escucha en tu máquina.** La compose publica el puerto en `127.0.0.1` (`127.0.0.1:5433:5432`), no en todas las interfaces: la contraseña de esa base (`mabel_dev`) está en el repositorio, y desde otra máquina de la red no se tiene que poder entrar con ella. Si algún día necesitas alcanzarla desde otro equipo, usa un túnel (`ssh -L`) y no vuelvas a publicarla abierta; `backend/tests/test_proteccion_de_secretos.py` falla si un puerto de la compose no empieza por `127.0.0.1:`. Ya estaba levantada con la configuración anterior: `docker compose up -d` la recrea con el puerto nuevo.

---

## 4. Backend (FastAPI)

### 4.1 Entorno virtual + dependencias

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install --require-hashes -r requirements-dev.lock
```

Desde el 2026-09-26 (cambio `fijar-dependencias`) se instala desde el **bloqueo** y no desde `requirements.txt`: versiones exactas, también las transitivas, con sus hashes, las mismas que instalan el CI y la imagen de producción. `requirements.txt` y `requirements-dev.txt` siguen diciendo **lo que se pide** (rangos); los bloqueos, **lo que se instala**:

| Archivo | Lo instala | Contiene |
|---|---|---|
| `requirements.lock` | la imagen (`Dockerfile`) | lo que pide `requirements.txt` |
| `requirements-dev.lock` | el CI y este entorno | lo mismo, en las mismas versiones, más pytest |

`pip install` no quita del `.venv` lo que ya hubiera y no esté en el bloqueo. Para dejarlo idéntico al bloqueo: `uv pip sync requirements-dev.lock`.

### 4.1.bis Cambiar una dependencia a propósito

Los bloqueos no se editan a mano: se regeneran los dos, en este orden y desde `backend/`, con [uv](https://docs.astral.sh/uv/):

```bash
uv pip compile requirements.txt --universal --python-version 3.11 --generate-hashes --no-strip-extras -o requirements.lock
uv pip compile requirements-dev.txt --constraint requirements.lock --universal --python-version 3.11 --generate-hashes --no-strip-extras -o requirements-dev.lock
```

- `--universal --python-version 3.11`: un solo bloqueo válido desde 3.11 (producción) en adelante (3.14 en el equipo y en el CI). Donde no hay una versión que sirva para todas, el bloqueo lleva dos, cada una con su marcador de Python. Hoy son dos paquetes: numpy, cuyas versiones nuevas ya no admiten 3.11, y `google-api-core`, al revés: en 3.14 baja a 2.25.2 (en 3.11, 2.33.0) porque desde la 2.26 pide allí un `grpcio-status` que exige `protobuf` ≥ 6, y el SDK heredado de Gemini lo limita a < 6. Así que el job de 3.14 del CI no prueba exactamente esos dos paquetes como los corre producción.
- `--generate-hashes`: los hashes de todas las ruedas publicadas de cada versión, no solo de las de esta máquina; por eso instala igual en el Linux del CI y de Railway.
- `--no-strip-extras`: el bloqueo conserva `uvicorn[standard]` o `sqlalchemy[asyncio]` tal cual. Sin esto, uv los reduce a `uvicorn` y la prueba no podría ver un extra pedido sin regenerar el bloqueo, que pip dejaría sin instalar.
- `--constraint requirements.lock`: el bloqueo de desarrollo fija lo compartido igual que el de producción, hashes incluidos. `tests/test_dependencias_fijadas.py` falla si no, y también si un bloqueo no corresponde a lo que pide su `requirements*.txt` en cualquiera de los dos sentidos.
- **Qué va en cada archivo**: lo que corre en producción, en `requirements.txt` (de ahí sale el bloqueo que instala la imagen); `pytest`, `pytest-asyncio`, `packaging` y `ruff`, que solo hacen falta para desarrollar y en el CI, en `requirements-dev.txt`. `ruff` viajó dentro de la imagen hasta el 2026-11-03; `tests/test_dependencias_fijadas.py` falla si alguna herramienta de desarrollo vuelve a `requirements.txt` o a `requirements.lock`.
- `uv` conserva las versiones del bloqueo que ya existe y solo cambia lo que el rango nuevo obliga a cambiar. Para subir un paquete concreto se añade `--upgrade-package <paquete>` al primer comando; `--upgrade` lo sube todo.

Después: `pip install --require-hashes -r requirements-dev.lock`, la suite de backend y las e2e (`docs/TESTING_STRATEGY.md` §4.4), porque las pruebas de backend no abren una base de datos real. Los bloqueos regenerados van en el mismo commit que el cambio de `requirements*.txt`.

### 4.2 Aplicar migraciones

```bash
alembic upgrade head      # debe terminar con "OK"
# Verificar:
psql "$DATABASE_URL" -c "\dt"   # 15 tablas si todo bien
```

### 4.3 (Opcional) Seed admin

```bash
ADMIN_EMAIL=admin@local.dev ADMIN_PASSWORD='Admin123!' python -m scripts.seed_admin
# imprime: [seed_admin] created admin admin@local.dev
```

`seed_admin.py` lee `ADMIN_EMAIL`, `ADMIN_PASSWORD` y `ADMIN_DISPLAY_NAME` del entorno del proceso, no del `.env`; sin ellas hace skip silencioso. Si la cuenta ya existe, no le toca la contraseña; para restablecerla, añade `ADMIN_RESET_PASSWORD=1` a esa orden.

### 4.4 Arrancar servidor

```bash
uvicorn app.main:app --reload --port 8000
# Server corre en http://localhost:8000
# Docs OpenAPI en http://localhost:8000/docs
# Health: http://localhost:8000/api/v1/health
```

### 4.5 Verificación rápida

```bash
curl -s http://localhost:8000/api/v1/health | jq
# {"status":"ok"}
```

---

## 5. Frontend (React + Vite)

### 5.1 Dependencias

```bash
cd frontend
npm ci
```

### 5.2 Dev server

```bash
npm run dev
# Vite arranca en http://localhost:5173
# Proxy automático a /api/* → http://localhost:8000
```

### 5.3 Verificación

Abrir `http://localhost:5173`. Si el backend está arriba, la landing carga; si vas a `/login` puedes autenticarte con el admin seeded.

---

## 6. Voz

No requiere setup: ASR y TTS corren en el navegador (Web Speech API, desde 2026-09-06). Prueba el micrófono en Chrome o Edge; Safari funciona con prefijo `webkit`; Firefox no soporta `SpeechRecognition`. En Chrome el reconocimiento usa un servicio remoto (necesita internet).

---

## 7. (Opcional) Cron L2 — probar el script localmente

```bash
cd backend
source .venv/bin/activate
python -m scripts.redact_old_message_ids
# [redact_message_ids] redacted message_id from 0 safety_events older than 30 days
```

Para probarlo con datos no hace falta sembrar nada a mano: `backend/tests/postgres/test_cron_l2_en_postgres.py` crea los eventos (viejos, recientes, con la clave nula, sin payload), lanza este mismo comando y comprueba la salida y las filas; `docs/DATA_RETENTION_POLICY.md` §10 dice qué cubre y §9.bis de este documento cómo correrlo.

---

## 8. Comandos de mantenimiento

```bash
# Backend lint + formato (el CI exige los dos desde 2026-11-03)
cd backend && ruff check app tests scripts           # como el CI; alembic/ queda fuera: sus migraciones arrastran 39 avisos
cd backend && ruff format --check app tests scripts  # como el CI; para formatear, `ruff format app tests scripts`

# Frontend lint + formato (el CI exige los dos desde 2026-11-03)
cd frontend && npx eslint . --max-warnings=17        # techo de 17 avisos, como el CI
cd frontend && npx prettier --check src e2e vite scripts eslint.config.js vite.config.js vitest.config.ts playwright.config.ts svgo.config.mjs   # como el CI; para formatear, `--write` en lugar de `--check`

# El contrato de la API: tras cambiar una ruta o un modelo de respuesta, se vuelve a exportar
# y se revisa su diff en el commit (backend/tests/test_contrato_publicado.py falla si no)
cd backend && python -m scripts.exportar_openapi              # escribe frontend/src/api/generado/openapi.json
cd backend && python -m scripts.exportar_openapi --comprobar  # sale con 1 si está desfasado
# … y los tipos del cliente que salen de él (solo tipos; el CI corre `api:comprobar`)
cd frontend && npm run api:tipos       # escribe src/api/generado/esquema.d.ts
cd frontend && npm run api:comprobar   # falla si esquema.d.ts no corresponde al contrato

# TypeScript check (sin build)
cd frontend && npx tsc --noEmit

# Build frontend producción (solo verificar que no rompe)
cd frontend && npm run build
# Output en frontend/dist/ — esto es lo que el Dockerfile copia a /app/static
```

### 8.bis El gancho de pre-commit y los secretos

Cada clon instala el gancho **una vez** (los ganchos de git no se versionan, así que un clon nuevo no lo trae):

```bash
bash scripts/install_pre_commit_hook.sh     # idempotente; desde un worktree también vale
```

Antes de cada commit hace dos cosas:

1. **Bloquea si lo preparado trae un secreto.** Corre `python3 scripts/buscar_secretos.py --preparado` sobre el **índice** (lo que `git commit` guardaría, no el archivo del disco), toque o no documentos. Busca claves de proveedor (Google, OpenAI, Anthropic, Resend, Modal, GitHub, Hugging Face…), JWT, claves privadas, URL con `usuario:clave@` y un hexadecimal largo asignado a un `*SECRET*` o una `*KEY*`. Un hallazgo (salida 1) y no haber podido comprobar (salida 2) detienen el commit.
2. **Avisa de referencias rotas en los documentos**, si el commit toca `docs/`, `CLAUDE.md` o un agente. Esta parte no bloquea: las violaciones las bloquea el CI.

**Si encuentra algo**, el aviso dice archivo, línea y tipo, y del valor solo su longitud y, como mucho, los primeros caracteres: nunca el valor ni la línea. Qué hacer:
- *Es una clave real*: quítala del archivo, vuelve a prepararlo (`git add`) y **rótala** en el servicio que la emitió. Si ya la habías subido, el historial la conserva: no basta con borrarla.
- *Es un marcador o un valor de prueba*: escribe un marcador entre ángulos (`<contraseña>`, `<clave-del-servidor-del-modelo>`), que nunca se bloquea. Si de verdad tiene que ser un valor, añádelo a la lista de permitidos de `scripts/buscar_secretos.py` **con su porqué** (la lista es exacta, sin comodines, y una prueba lo exige).
- Saltarse el gancho (`git commit --no-verify`) solo mueve el aviso al CI, que corre la misma comprobación sobre el árbol entero (`docs/TESTING_STRATEGY.md` §5) y también bloquea.

Sin instalar el gancho también puedes mirar a mano: `python3 scripts/buscar_secretos.py --preparado` (lo que vas a subir) y `--arbol` (todo lo rastreado en HEAD, lo que mira el CI). `.gitignore` ya ignora `.env.*` (menos `.env.example`), las claves `.pem` y `.key`, `credentials*.json`, `.mabel/` y `prod-readonly.env`, y el `.dockerignore` no deja entrar ningún `.env` en la imagen.

---

## 9. Crear una nueva migración

```bash
cd backend && source .venv/bin/activate
# 1. Editar el modelo SQLAlchemy en backend/app/models/
# 2. Generar la migración
alembic revision --autogenerate -m "descripcion_corta_en_ingles"
# 3. Revisar el archivo generado en backend/alembic/versions/ — autogenerate falla con:
#    - índices parciales (los crea manualmente)
#    - cambios de CHECK constraints
#    - cambios solo de docstring/server_default sin tipo
# 4. Aplicar
alembic upgrade head
# 5. Si quieres bajar:
alembic downgrade -1
```

### 9.bis Reproducir el job `postgres` del CI

Cada push corre contra un PostgreSQL 18 que las migraciones suben, coinciden con los modelos, bajan hasta la base vacía y vuelven a subir, y después las pruebas `postgres` (`.github/workflows/ci.yml`, job `postgres`). Antes de empujar una migración nueva, o cuando el job falle y quieras verlo en tu máquina:

```bash
# 1. Una base desechable: el nombre tiene que llevar «prueba» o «test». Vale el Postgres
#    nativo del 5432 o el de la compose (5433), con la credencial de tu .env. Versión 16 o
#    posterior (el cron de las notas usa `pg_input_is_valid`); producción es la 18.
createdb mabel_ci_prueba            # o: psql -c 'create database mabel_ci_prueba'

# 2. Las mismas variables del job, apuntando a esa base. Se declaran las dos URL porque
#    unas pruebas usan la del motor de la aplicación (DATABASE_URL) y otras la desechable.
export DATABASE_URL=postgresql+asyncpg://USUARIO:CLAVE@localhost:5432/mabel_ci_prueba
export PRUEBAS_POSTGRES_URL=$DATABASE_URL
export PRUEBAS_POSTGRES_OBLIGATORIAS=1          # una prueba que se salte es un fallo
export JWT_SECRET=solo-para-ci-no-es-un-secreto-real

# 3. Los cinco pasos del job, en su orden, y las pruebas
cd backend && source .venv/bin/activate
alembic upgrade head && alembic check && alembic downgrade base && alembic upgrade head && alembic check
python -m pytest tests/postgres -v

# 4. Al terminar
dropdb mabel_ci_prueba
```

La prueba de la limpieza de los datos de prueba (`tests/postgres/test_limpieza_de_datos_de_prueba_en_postgres.py`) no usa esa base: crea y borra las suyas (`prueba_limpieza_…`), en el mismo servidor y con la misma credencial, y las migra con `alembic upgrade head`. El rol tiene que poder crear bases, como el de `createdb` del paso 1.

Si `alembic check` dice «New upgrade operations detected», un modelo cambió sin su migración. Si `downgrade base` falla, hay un `downgrade()` que no se puede ejecutar. `alembic check` **no ve** las restricciones CHECK ni el predicado de los índices parciales (el paso 3 del bloque anterior: autogenerate tampoco): esos cambios se prueban a mano o con una prueba en `backend/tests/postgres/`. Si `PRUEBAS_POSTGRES_URL` apunta a una base que no se llama como una desechable (la de desarrollo, `mabel_ia`), las pruebas `postgres` se niegan a correr, y con `PRUEBAS_POSTGRES_OBLIGATORIAS=1` fallan la recolección diciéndolo.

### 9.ter Correr las pruebas de extremo a extremo (e2e)

Las e2e de `frontend/e2e/` (Playwright) corren contra **una base desechable que se siembra sola**, no contra la de desarrollo (cambio `ci-completo`, 2026-11-02; `docs/TESTING_STRATEGY.md` §4.4). Una sola orden: Playwright levanta el modelo falso, el backend conectado a él y a esa base, y Vite, y antes de la primera prueba migra la base y la deja en un estado conocido (`backend/scripts/sembrar_e2e.py`).

```bash
# 1. UNA VEZ: una base desechable para las e2e. El nombre tiene que llevar «prueba» o «test»:
#    la siembra BORRA y recrea cuentas con una contraseña conocida y se niega ante cualquier otra,
#    la de desarrollo (mabel_ia) incluida. Vale el Postgres nativo (5432) o el de la compose (5433).
createdb mabel_e2e_prueba            # o: psql -c 'create database mabel_e2e_prueba'

# 2. La serie. E2E_DATABASE_URL es la URL de esa base, con la credencial de tu .env.
#    Necesita el .env de la raíz (JWT_SECRET) y el entorno virtual del backend (o E2E_PYTHON).
cd frontend
E2E_DATABASE_URL=postgresql+asyncpg://USUARIO:CLAVE@localhost:5432/mabel_e2e_prueba npx playwright test

# Un archivo, o con el relleno (40 estudiantes, conversaciones, eventos y reportes de más,
# con fechas de antes y de después: el veredicto no puede cambiar)
E2E_DATABASE_URL=… npx playwright test e2e/panel-estados.spec.ts
E2E_DATABASE_URL=… E2E_RELLENO=40 npx playwright test
```

- **La cuenta** de las pruebas es la de `frontend/e2e/cuenta-de-pruebas.json` (la única; cumple la política del registro). La siembra la crea cada vez con un id nuevo. El personal (una cuenta `admin` y una `clinical_reviewer`) recibe una contraseña aleatoria que se descarta: las pruebas del panel entran con `backend/scripts/token_de_prueba.py`.
- **No hay nada que levantar a mano, y el 8000 tiene que estar libre.** Playwright arranca el modelo falso (8031), el backend (8000) y Vite (5173). El modelo falso y Vite se reutilizan si ya están levantados; **el backend no se reutiliza nunca**: uno ya levantado no trae el entorno de las pruebas (el modelo falso, las claves ficticias, el correo apagado) y, con un modelo real en el `.env`, el chat de la suite lo despertaría. Si el 8000 está ocupado (típicamente el `uvicorn` del desarrollo), Playwright se detiene con «… is already used» antes de sembrar nada: ciérralo (`lsof -i :8000`) y vuelve a lanzar. Si algo ajeno atendiera igualmente el 8000, la comprobación de `e2e/preparar-la-base.ts` —entra con la cuenta sembrada, que `E2E_EMAIL` y `E2E_PASSWORD` no sustituyen— detiene la corrida antes de la primera prueba.
- **Sin `E2E_DATABASE_URL`**, la siembra usa `DATABASE_URL` (del entorno o de `.env`) y se niega si no es una base desechable. Se niega también si la URL trae `host`, `hostaddr`, `port`, `database`, `dbname`, `service` o `dsn` en la query (`…/mabel_e2e_prueba?database=mabel_ia` conecta a `mabel_ia`, no a la que dice el camino): el host y la base van en el propio camino de la URL.
- **La configuración** (`system_config`: el motor activo, la detección, el bloqueo de estudio, las líneas SOS) vuelve cada vez a como la dejan las migraciones; lo que una corrida cambió desde el panel no decide la siguiente.
- **El proyecto `build`** (la política de contenido, `docs/TESTING_STRATEGY.md` §4.6) se monta igual, con `E2E_BUILD=1 npx playwright test --project=build` después de copiar el build a `backend/static`.
- Lo mismo corre en el CI a demanda: job `e2e` (`docs/TESTING_STRATEGY.md` §5).

---

## 10. Troubleshooting frecuente

| Síntoma | Causa | Fix |
|---|---|---|
| `ModuleNotFoundError: No module named 'app'` al correr scripts | `PYTHONPATH` no setea cwd | usar `python -m scripts.<name>` (no `python scripts/<name>.py`) — el `-m` agrega cwd a sys.path |
| `pg_isready` not found | no instalado | `brew install libpq` (macOS) o `apt install postgresql-client` (Linux) |
| `psycopg2` / `asyncpg` build fail | falta libpq dev | `brew install libpq postgresql` |
| Vite dev server muestra HTML pero la API da CORS error | dev server no proxa | verificar `vite.config.ts` tiene proxy `/api → http://localhost:8000` |
| `JWT_SECRET no está configurado` al iniciar uvicorn | `.env` mal cargado | verificar que ejecutas desde `backend/` con el venv activo; ver `app/core/config.py:6` (resolución del `.env`) |
| `Address already in use` puerto 8000 | otro proceso | `lsof -ti :8000 | xargs kill -9` o cambia `--port` |
| Postgres en docker no arranca | puerto 5433 ocupado | editar `docker-compose.yml` |
| `make_interval` falla en cron | versión vieja de Postgres | requiere PG 13+; el `docker-compose.yml` usa 16 ✓ |

---

## 11. Editor / IDE

Recomendado VS Code con extensiones:
- **Python** + **Pylance**
- **Ruff** (integrado con el formatter)
- **ESLint** + **Prettier**
- **Tailwind CSS IntelliSense**

`.vscode/settings.json` no está commiteado para no imponer configuración personal; configura tú localmente.

---

## 12. Conexión a datos en local — interfaz GUI

| Herramienta | Conexión |
|---|---|
| **psql CLI** | `psql -h localhost -p 5433 -U mabel mabel_ia` (password `mabel_dev`, definido en `docker-compose.yml`) |
| **DBeaver / TablePlus** | Host=localhost · Port=5433 · DB=mabel_ia · User=mabel · Password=mabel_dev |
| **`/docs` de FastAPI** | http://localhost:8000/docs — Swagger UI interactivo |

---

## Referencias

- Estructura completa del proyecto: `CLAUDE.md`
- Stack completo: `docs/TECH_STACK.md`
- Schema BD: `docs/DB_SCHEMA.md`
- API: `docs/API_REFERENCE.md`
- Deploy producción: `docs/DEPLOY_RUNBOOK.md`
- Política de retención (cron L2): `docs/DATA_RETENTION_POLICY.md`
