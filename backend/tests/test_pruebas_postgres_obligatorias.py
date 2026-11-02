"""En el job de PostgreSQL del CI una prueba `postgres` que se saltara es un fallo.

Qué protege. Las pruebas marcadas `postgres` (`backend/tests/postgres/`) se
saltan solas si falta `PRUEBAS_POSTGRES_URL` o si la base no se llama como una
desechable. Es lo que se quiere en una máquina sin base. Pero en el job
`postgres` del CI, un salto es el peor resultado posible: quitar una variable
del job, o apuntarla a otra base, dejaría el job en verde con 37 pruebas
«saltadas» y ninguna ejecutada. Es R2-2 con otra forma: el CI de backend estuvo
diez días sin proteger ningún merge y marcaba verde en local.

Con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, `tests/postgres/conftest.py` convierte
ese salto en un error de recolección que dice por qué. Sin la variable, en
local, se siguen saltando como siempre.

Cómo lo mira. Lanza un pytest hijo sobre `tests/postgres` con el entorno que
cada caso quiere, y mira el código de salida y el mensaje: es lo que hace el
job. No necesita base de datos, porque justo prueba lo que pasa cuando no la hay.

Cambio `ci-completo` (decisión 3 de su diseño).
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def _pytest_hijo(**entorno: str) -> subprocess.CompletedProcess:
    """`pytest tests/postgres` con un entorno sin ninguna variable de PostgreSQL, más lo que pida el caso."""
    base = {k: v for k, v in os.environ.items() if not k.startswith("PRUEBAS_POSTGRES")}
    # `app.core.config` exige `DATABASE_URL` para importarse; ninguna conexión se abre.
    base.setdefault("JWT_SECRET", "solo-para-esta-prueba")
    base.setdefault("DATABASE_URL", "postgresql+asyncpg://x:x@localhost:5432/x")
    base["PYTHONDONTWRITEBYTECODE"] = "1"
    base.update(entorno)
    return subprocess.run(
        [sys.executable, "-B", "-m", "pytest", "tests/postgres", "-q", "-p", "no:cacheprovider", "--no-header"],
        cwd=BACKEND,
        env=base,
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )


def test_obligatorias_y_sin_base_falla_la_recoleccion():
    hijo = _pytest_hijo(PRUEBAS_POSTGRES_OBLIGATORIAS="1")
    salida = hijo.stdout + hijo.stderr

    assert hijo.returncode != 0, f"con las pruebas obligatorias y sin base, pytest salió con 0:\n{salida}"
    assert "no hay PostgreSQL contra el que probar" in salida, salida
    assert "PRUEBAS_POSTGRES_OBLIGATORIAS" in salida, "el mensaje no dice qué variable las hizo obligatorias"
    assert " passed" not in salida and " skipped" not in salida, f"no debió ejecutar ni saltar nada:\n{salida}"


def test_obligatorias_y_una_base_que_no_es_desechable_falla_la_recoleccion():
    # La otra razón para saltarse: la URL existe, pero la base se llama como la de desarrollo.
    hijo = _pytest_hijo(
        PRUEBAS_POSTGRES_OBLIGATORIAS="1",
        PRUEBAS_POSTGRES_URL="postgresql+asyncpg://x:x@localhost:5432/mabel_ia",
    )
    salida = hijo.stdout + hijo.stderr

    assert hijo.returncode != 0, f"con una base que no es desechable, pytest salió con 0:\n{salida}"
    assert "desechable" in salida, salida


def test_sin_la_variable_se_saltan_como_hoy():
    # El control: en local, sin base, nada cambia.
    hijo = _pytest_hijo()
    salida = hijo.stdout + hijo.stderr

    assert hijo.returncode == 0, salida
    assert " skipped" in salida and " passed" not in salida and " failed" not in salida, salida


def test_la_variable_en_cero_no_obliga():
    hijo = _pytest_hijo(PRUEBAS_POSTGRES_OBLIGATORIAS="0")
    salida = hijo.stdout + hijo.stderr

    assert hijo.returncode == 0, salida
    assert " skipped" in salida, salida
