"""Pruebas contra un PostgreSQL de verdad, marcadas `postgres`.

El resto de la suite corre sin base de datos, con dobles (`tests/support.py`),
y así debe seguir. Pero hay garantías que ningún doble puede imitar: un
`SELECT … FOR UPDATE` que hace esperar a una segunda conexión, o un `UPDATE`
condicionado que decide la propia base. Esas viven aquí.

Se ejecutan solo si `PRUEBAS_POSTGRES_URL` apunta a una base **desechable**: su
nombre tiene que contener «prueba» o «test», para que nadie las lance por error
contra la base de desarrollo. Crean las tablas con los modelos si faltan
(`create_all`) y borran solo lo que crean. Sin la variable, se saltan: es lo
que se quiere en una máquina sin base. La de la limpieza de los datos de prueba
es la excepción: crea y borra sus propias bases, en el mismo servidor, migradas
con `alembic upgrade head` (`test_limpieza_de_datos_de_prueba_en_postgres.py`).

El CI las corre en cada push, en el job `postgres` (`.github/workflows/ci.yml`),
contra un PostgreSQL 18 que levanta el propio job. Ahí un salto sería el peor
resultado, porque dejaría el job en verde sin haber probado nada: por eso el
job define `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, y con ella una prueba `postgres`
que se saltaría hace fallar la recolección y dice por qué
(`tests/test_pruebas_postgres_obligatorias.py`; cambio `ci-completo`, Q-3).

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
    config.addinivalue_line(
        "markers",
        "postgres: prueba contra PostgreSQL real; se salta sin PRUEBAS_POSTGRES_URL, "
        "y falla con PRUEBAS_POSTGRES_OBLIGATORIAS=1",
    )


def obligatorias() -> bool:
    """¿Es un fallo que una prueba `postgres` se salte? Lo es en el job `postgres` del CI."""
    return os.environ.get("PRUEBAS_POSTGRES_OBLIGATORIAS", "").strip().lower() not in ("", "0", "false", "no")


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
    marcadas = [item for item in items if "postgres" in item.keywords]
    if marcadas and obligatorias():
        raise pytest.UsageError(
            f"PRUEBAS_POSTGRES_OBLIGATORIAS está activa y {len(marcadas)} pruebas `postgres` se saltarían: {motivo}. "
            "En el job de PostgreSQL del CI un salto es un fallo: no se habría probado nada."
        )
    for item in marcadas:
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
