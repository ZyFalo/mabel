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
vuelca y la borra. Se niega si el servidor no es local o si el nombre de la base de
la URL no EMPIEZA o ACABA por una marca de prueba explícita (`prueba_…`, `test_…`,
`…_prueba`, `…_test`, y sus plurales): contener la palabra no basta, porque
`mabel_latest` («la última») contiene «test». Es una herramienta de desarrollo,
nunca de producción, y queda fuera de la imagen por la lista de permitidos del
`.dockerignore`. Importa la siembra de `tests/postgres/`, que tampoco viaja en la
imagen: sin esa carpeta (un clon completo del repositorio) falla diciéndolo.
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

try:
    from tests.postgres.siembra_de_investigacion import CLAVE_DE_SEUDONIMOS, con_reloj_fijo, sembrar, volcado
except ModuleNotFoundError as fallo:
    # Solo si lo que falta es la carpeta de pruebas; cualquier otro módulo ausente es un error de verdad.
    if (fallo.name or "").split(".")[0] != "tests":
        raise
    sys.exit(
        "Este guion necesita la carpeta `tests/` del repositorio (la siembra vive en `tests/postgres/`) y no está "
        "en la imagen de la aplicación: córrelo desde un clon completo, dentro de `backend/`."
    )

SERVIDORES_LOCALES = {"localhost", "127.0.0.1", "::1"}

# El nombre de una base desechable lo dice con una marca al principio o al final, no en medio:
# «mabel_latest» contiene «test» y no es de pruebas.
PREFIJOS_DE_BASE_DESECHABLE = ("prueba_", "pruebas_", "test_", "tests_")
SUFIJOS_DE_BASE_DESECHABLE = ("_prueba", "_pruebas", "_test", "_tests")
NOMBRES_DE_BASE_DESECHABLE = {"prueba", "pruebas", "test", "tests"}


def es_una_base_desechable(nombre: str) -> bool:
    """¿El nombre dice, con un prefijo o un sufijo explícito, que la base es de pruebas?"""
    return (
        nombre in NOMBRES_DE_BASE_DESECHABLE
        or nombre.startswith(PREFIJOS_DE_BASE_DESECHABLE)
        or nombre.endswith(SUFIJOS_DE_BASE_DESECHABLE)
    )


def _url_comprobada() -> str:
    """La URL de pruebas, si apunta a un servidor local y a una base desechable."""
    url = os.environ.get("PRUEBAS_POSTGRES_URL", "")
    if not url:
        sys.exit("Falta PRUEBAS_POSTGRES_URL: el volcado necesita un PostgreSQL local de pruebas.")
    partes = make_url(_coerce_async_pg_url(url))
    if partes.host not in SERVIDORES_LOCALES:
        sys.exit(f"El servidor «{partes.host}» no es local: el volcado solo corre en una máquina de desarrollo.")
    nombre = partes.database or ""
    if not es_una_base_desechable(nombre):
        sys.exit(
            f"La base «{nombre}» no empieza ni acaba por una marca de prueba (prueba_, test_, _prueba, _test): "
            "no parece desechable."
        )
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
