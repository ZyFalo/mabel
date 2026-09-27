## MODIFIED Requirements

### Requirement: Python dependencies
El backend SHALL declarar lo que pide en `requirements.txt` (producción) y `requirements-dev.txt` (desarrollo), con rangos que topan la versión mayor, y SHALL instalarse desde los bloqueos que se generan a partir de ellos, `requirements.lock` y `requirements-dev.lock`, con versiones exactas y hashes. Instalar desde los rangos no es el flujo de desarrollo: daría lo último publicado ese día, no lo que prueban el CI y la imagen.

#### Scenario: Dependencies installable
- **WHEN** un desarrollador ejecuta `pip install --require-hashes -r requirements-dev.lock` en `backend/`
- **THEN** se instalan todos los paquetes necesarios, en las mismas versiones que instalan el CI y la imagen: fastapi, uvicorn[standard], sqlalchemy[asyncio], asyncpg, alembic, pydantic-settings, pyjwt, bcrypt y python-dotenv, entre otros, además de pytest
- **Verificado por**: el paso «Instalar dependencias» del job `backend` del CI y `backend/tests/test_dependencias_fijadas.py`
