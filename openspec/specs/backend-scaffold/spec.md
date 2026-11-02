# backend-scaffold Specification

## Purpose
Creada al archivar fase-1-infraestructura-bd, ampliada por las fases 2 a 5, 7 y 8 (marzo-mayo de 2026). El 2026-09-26 se le dio el formato de especificación (seguía escrita como delta y OpenSpec no podía fusionar en ella los cambios que la amplían), sin revisar sus requisitos: lo viejo no se reconstruye (decisión del PO del 2026-09-25).
## Requirements
### Requirement: FastAPI application entry point
The backend SHALL have a FastAPI application at `backend/app/main.py` that can be started with Uvicorn. The application SHALL include CORS middleware configured from `CORS_ORIGINS` environment variable. The application SHALL register the following routers with prefix `/api/v1`:
- `auth_router` from `app.routers.auth_router` (prefix: `/auth`, tags: `["auth"]`)
- `consent_router` from `app.routers.consent_router` (prefix: ``, tags: `["consent"]`)
- `users_router` from `app.routers.users_router` (prefix: `/users`, tags: `["users"]`)

The health check endpoint `GET /api/v1/health` SHALL remain available. The application's version SHALL be `APP_VERSION` from `backend/app/core/config.py` (1.0.0, decisión 26 del PO), both in `FastAPI(version=…)` and in the health check.

#### Scenario: Server startup
- **WHEN** a developer runs `uvicorn app.main:app --reload` from `backend/`
- **THEN** the FastAPI server SHALL start on port 8000
- **THEN** Swagger docs SHALL be available at `http://localhost:8000/docs`

#### Scenario: Routers are registered
- **WHEN** the FastAPI application starts
- **THEN** all auth, consent, and users routers are accessible under `/api/v1/`

#### Scenario: Health check still works
- **WHEN** a GET request is sent to `/api/v1/health`
- **THEN** the response is `{ "status": "ok", "version": "1.0.0" }`, the same `APP_VERSION` that `frontend/package.json` declares
- **Verificado por**: `backend/tests/test_version_de_la_app.py`

### Requirement: Backend directory structure
The backend SHALL follow a layered architecture pattern with clear separation of concerns.

#### Scenario: Directory layout
- **WHEN** the backend scaffold is created
- **THEN** the following directories SHALL exist under `backend/app/`:
  - `core/` (config, database, security utilities)
  - `models/` (SQLAlchemy models)
  - `schemas/` (Pydantic schemas — empty for now)
  - `repositories/` (data access layer — empty for now)
  - `services/` (business logic — empty for now)
  - `routers/` (API endpoints — health check only for now)
  - `middleware/` (guardrails, auth — empty for now)

### Requirement: Pydantic Settings configuration
The backend SHALL use `pydantic-settings` to load and validate environment variables.

#### Scenario: Configuration loading
- **WHEN** the application starts
- **THEN** it SHALL load `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS`, `CORS_ORIGINS` from environment or `.env` file
- **THEN** `GEMINI_MODEL` SHALL default to `"gemini-2.5-flash"`
- **THEN** `GEMINI_TIMEOUT_MS` SHALL default to `30000`
- **THEN** `CORS_ORIGINS` SHALL default to `"http://localhost:5173"`

### Requirement: Async database session
The backend SHALL configure an async SQLAlchemy engine and session factory.

#### Scenario: Database connection
- **WHEN** the application starts
- **THEN** it SHALL create an async engine from `DATABASE_URL`
- **THEN** a `get_db` dependency SHALL provide async sessions to endpoints

### Requirement: Python dependencies
El backend SHALL declarar lo que pide en `requirements.txt` (producción) y `requirements-dev.txt` (desarrollo), con rangos que topan la versión mayor, y SHALL instalarse desde los bloqueos que se generan a partir de ellos, `requirements.lock` y `requirements-dev.lock`, con versiones exactas y hashes. Instalar desde los rangos no es el flujo de desarrollo: daría lo último publicado ese día, no lo que prueban el CI y la imagen.

#### Scenario: Dependencies installable
- **WHEN** un desarrollador ejecuta `pip install --require-hashes -r requirements-dev.lock` en `backend/`
- **THEN** se instalan todos los paquetes necesarios, en las mismas versiones que instalan el CI y la imagen: fastapi, uvicorn[standard], sqlalchemy[asyncio], asyncpg, alembic, pydantic-settings, pyjwt, bcrypt y python-dotenv, entre otros, además de pytest
- **Verificado por**: el paso «Instalar dependencias» del job `backend` del CI y `backend/tests/test_dependencias_fijadas.py`

### Requirement: Ruff configuration
Ruff SHALL be configured in `backend/pyproject.toml` with project-specific rules.

#### Scenario: Ruff config
- **WHEN** `ruff check` runs
- **THEN** it SHALL enforce line-length 120, target Python 3.11, and selected rule sets (E, F, I, UP)

