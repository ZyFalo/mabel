"""Pruebas contra un PostgreSQL de verdad, marcadas `postgres`.

El resto de la suite corre sin base de datos, con dobles (`tests/support.py`),
y así debe seguir. Pero hay garantías que ningún doble puede imitar: un
`SELECT … FOR UPDATE` que hace esperar a una segunda conexión, o un `UPDATE`
condicionado que decide la propia base. Esas viven aquí.

Se ejecutan solo si `PRUEBAS_POSTGRES_URL` apunta a una base **desechable**: su
nombre tiene que contener «prueba» o «test», para que nadie las lance por error
contra la base de desarrollo. Crean las tablas con los modelos si faltan
(`create_all`) y borran solo lo que crean. Sin la variable, se saltan: el CI
todavía no tiene PostgreSQL (Q-3), y quedan en el repositorio para ese día.

Cómo lanzarlas, en `docs/TESTING_STRATEGY.md`.
"""

from __future__ import annotations

import os

import pytest
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import _coerce_async_pg_url
from app.models.base import Base

URL = os.environ.get("PRUEBAS_POSTGRES_URL", "")


def pytest_configure(config):
    config.addinivalue_line("markers", "postgres: prueba contra PostgreSQL real; se salta sin PRUEBAS_POSTGRES_URL")


def _motivo_para_saltar() -> str | None:
    if not URL:
        return "sin PRUEBAS_POSTGRES_URL no hay PostgreSQL contra el que probar"
    nombre = make_url(_coerce_async_pg_url(URL)).database or ""
    if "prueba" not in nombre and "test" not in nombre:
        return "PRUEBAS_POSTGRES_URL tiene que apuntar a una base desechable (con «prueba» o «test» en el nombre)"
    return None


def pytest_collection_modifyitems(config, items):
    motivo = _motivo_para_saltar()
    if motivo is None:
        return
    for item in items:
        if "postgres" in item.keywords:
            item.add_marker(pytest.mark.skip(reason=motivo))


@pytest.fixture
async def fabrica():
    """Una fábrica de sesiones sobre la base de pruebas, con las tablas creadas.

    Por prueba y no por módulo: `pytest-asyncio` da un bucle de eventos a cada
    prueba, y un motor no puede cruzar de uno a otro.
    """
    motor = create_async_engine(_coerce_async_pg_url(URL))
    async with motor.begin() as conexion:
        await conexion.run_sync(Base.metadata.create_all)
    # Como `app/core/database.py`: lo leído sigue valiendo tras el `commit()`.
    # Es justo la condición en la que un objeto cargado puede quedarse viejo.
    yield async_sessionmaker(motor, expire_on_commit=False)
    await motor.dispose()
