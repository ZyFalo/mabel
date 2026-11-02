## MODIFIED Requirements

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
