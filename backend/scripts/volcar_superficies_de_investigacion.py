"""Vuelca a JSON todo lo que Métricas calcula sobre una siembra fija, para comparar antes y después.

Para qué. Mover la regla de quién entra en la tesis, o las consultas que la usan,
no puede cambiar ningún número (cambio `capas-y-transacciones`, decisión 5). Se
vuelca antes y después del cambio y se compara con `cmp`: los dos archivos tienen
que ser idénticos byte a byte. Sirve después a cualquier cambio que toque esas
consultas.

Qué vuelca. Sobre la siembra de `tests/postgres/siembra_de_investigacion.py` (una
persona elegible y tres que no), con el reloj de las métricas y la clave de
seudónimos fijos: Uso, Bienestar, Técnicas, las series del Resumen y los CSV de
Uso y Rendimiento, cada uno sin grupo y con grupo; y lo operativo: el Resumen, la
pestaña Seguridad y su CSV.

Cómo se usa, desde `backend/` y contra un PostgreSQL local:

    PRUEBAS_POSTGRES_URL=postgresql+asyncpg://…@localhost/…prueba… \\
        python -m scripts.volcar_superficies_de_investigacion /ruta/al/volcado.json

Crea una base propia en ese servidor (con «prueba» en el nombre), la siembra,
vuelca y la borra. Se niega si el servidor no es local o si la base de la URL no
lleva «prueba» o «test» en el nombre: es una herramienta de desarrollo, nunca de
producción, y queda fuera de la imagen por la lista de permitidos del
`.dockerignore`.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import uuid
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import _coerce_async_pg_url, settings
from app.models.base import Base
from tests.postgres.siembra_de_investigacion import CLAVE_DE_SEUDONIMOS, con_reloj_fijo, sembrar, volcado

SERVIDORES_LOCALES = {"localhost", "127.0.0.1", "::1"}


def _url_comprobada() -> str:
    """La URL de pruebas, si apunta a un servidor local y a una base desechable."""
    url = os.environ.get("PRUEBAS_POSTGRES_URL", "")
    if not url:
        sys.exit("Falta PRUEBAS_POSTGRES_URL: el volcado necesita un PostgreSQL local de pruebas.")
    partes = make_url(_coerce_async_pg_url(url))
    if partes.host not in SERVIDORES_LOCALES:
        sys.exit(f"El servidor «{partes.host}» no es local: el volcado solo corre en una máquina de desarrollo.")
    nombre = partes.database or ""
    if "prueba" not in nombre and "test" not in nombre:
        sys.exit(f"La base «{nombre}» no lleva «prueba» ni «test» en el nombre: no parece desechable.")
    return _coerce_async_pg_url(url)


async def _orden_de_servicio(url: str, sql: str) -> None:
    gestor = create_async_engine(url, isolation_level="AUTOCOMMIT")
    try:
        async with gestor.connect() as conexion:
            await conexion.execute(text(sql))
    finally:
        await gestor.dispose()


async def volcar(salida: Path) -> None:
    url = _url_comprobada()
    nombre = f"prueba_volcado_{uuid.uuid4().hex[:10]}"
    url_propia = make_url(url).set(database=nombre).render_as_string(hide_password=False)
    con_reloj_fijo(setattr)
    settings.EXPORT_PSEUDONYM_KEY = CLAVE_DE_SEUDONIMOS
    await _orden_de_servicio(url, f'CREATE DATABASE "{nombre}"')
    motor = create_async_engine(url_propia)
    try:
        async with motor.begin() as conexion:
            await conexion.run_sync(Base.metadata.create_all)
        fabrica = async_sessionmaker(motor, expire_on_commit=False)
        async with fabrica() as db:
            await sembrar(db)
        async with fabrica() as db:
            datos = await volcado(db)
    finally:
        await motor.dispose()
        await _orden_de_servicio(url, f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)')
    salida.write_text(
        json.dumps(datos, ensure_ascii=False, indent=1, sort_keys=True, default=str) + "\n", encoding="utf-8"
    )
    print(f"Volcado en {salida}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Uso: python -m scripts.volcar_superficies_de_investigacion <salida.json>")
    asyncio.run(volcar(Path(sys.argv[1])))
