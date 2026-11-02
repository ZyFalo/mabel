"""La migración 018 corrige la semilla de las líneas de crisis solo donde nadie la tocó, con filas de verdad.

Lo que la prueba sin base no puede ver (DEF-25, decisión D10 de
`openspec/changes/archive/2026-11-02-institucion-en-un-sitio`): que el `UPDATE` condicionado lo decide
la propia base. Con una condición mal escrita, la 018 pisaría las líneas que el
administrador cargó, o no corregiría la semilla de una instalación nueva. Se ejecuta
la `upgrade()` y la `downgrade()` reales de la migración, con el contexto de Alembic
sobre una conexión de la base de pruebas.

Cada prueba guarda la fila de `sos_hotline_numbers` que hubiera y la devuelve al
acabar: la base de pruebas es compartida con otras.
"""

from __future__ import annotations

import importlib.util
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import text

pytestmark = pytest.mark.postgres

VERSIONES = Path(__file__).resolve().parents[2] / "alembic" / "versions"
CLAVE = "sos_hotline_numbers"
ANTIGUA = datetime(2020, 1, 1, tzinfo=UTC)


def _migracion():
    especificacion = importlib.util.spec_from_file_location(
        "migracion_018_en_postgres", VERSIONES / "018_lineas_de_la_semilla.py"
    )
    assert especificacion and especificacion.loader
    modulo = importlib.util.module_from_spec(especificacion)
    especificacion.loader.exec_module(modulo)
    return modulo


MIGRACION = _migracion()


async def _correr(fabrica, funcion) -> None:
    """Ejecuta `upgrade()` o `downgrade()` de la 018 con un contexto de Alembic sobre la base de pruebas."""
    async with fabrica() as db:
        conexion = await db.connection()

        def dentro(sync_conexion) -> None:
            contexto = MigrationContext.configure(sync_conexion)
            with Operations.context(contexto):
                funcion()

        await conexion.run_sync(dentro)
        await db.commit()


async def _poner(db, valor, descripcion: str | None) -> None:
    """Deja la fila como la dejaría una instalación: `valor` (JSON), `descripcion` y un `updated_at` antiguo."""
    await db.execute(text("DELETE FROM system_config WHERE key = :clave"), {"clave": CLAVE})
    await db.execute(
        text(
            "INSERT INTO system_config (key, value, description, updated_at) "
            "VALUES (:clave, CAST(:valor AS jsonb), :descripcion, :antigua)"
        ),
        {"clave": CLAVE, "valor": json.dumps(valor), "descripcion": descripcion, "antigua": ANTIGUA},
    )
    await db.commit()


async def _fila(db):
    resultado = await db.execute(
        text("SELECT value, description, updated_at FROM system_config WHERE key = :clave"), {"clave": CLAVE}
    )
    return resultado.first()


async def _las_demas(db):
    resultado = await db.execute(
        text("SELECT key, value, description, updated_at FROM system_config WHERE key <> :clave ORDER BY key"),
        {"clave": CLAVE},
    )
    return [tuple(f) for f in resultado.all()]


@pytest.fixture
async def base(fabrica):
    """La fábrica de sesiones, con la fila de las líneas guardada y devuelta al acabar."""
    async with fabrica() as db:
        guardada = await _fila(db)
    yield fabrica
    async with fabrica() as db:
        await db.execute(text("DELETE FROM system_config WHERE key = :clave"), {"clave": CLAVE})
        if guardada is not None:
            await db.execute(
                text(
                    "INSERT INTO system_config (key, value, description, updated_at) "
                    "VALUES (:clave, CAST(:valor AS jsonb), :descripcion, :actualizada)"
                ),
                {
                    "clave": CLAVE,
                    "valor": json.dumps(guardada.value),
                    "descripcion": guardada.description,
                    "actualizada": guardada.updated_at,
                },
            )
        await db.commit()


async def test_una_instalacion_nueva_recibe_las_lineas_correctas(base):
    async with base() as db:
        await _poner(db, MIGRACION.SEMILLA_ORIGINAL, MIGRACION.DESCRIPCION_ORIGINAL)
        demas_antes = await _las_demas(db)

    await _correr(base, MIGRACION.upgrade)

    async with base() as db:
        fila = await _fila(db)
        assert fila.value == MIGRACION.SEMILLA_CORREGIDA
        assert [linea["number"] for linea in fila.value] == ["106", "123", "155"]
        assert fila.description == MIGRACION.DESCRIPCION_CORREGIDA
        assert fila.updated_at.year > 2020, "la fila corregida tiene que llevar la fecha del cambio"
        assert await _las_demas(db) == demas_antes, "solo cambia la fila de las líneas, ninguna otra clave"


async def test_no_toca_lo_que_alguien_cambio(base):
    """Una lista que ya no es la semilla —un rótulo cambiado basta— no se pisa."""
    cambiada = [dict(linea) for linea in MIGRACION.SEMILLA_ORIGINAL]
    cambiada[0]["name"] = "Línea 106 — la del administrador"
    async with base() as db:
        await _poner(db, cambiada, "Descripción del administrador")
        antes = await _fila(db)

    await _correr(base, MIGRACION.upgrade)

    async with base() as db:
        despues = await _fila(db)
        assert despues.value == cambiada
        assert despues.description == "Descripción del administrador"
        assert despues.updated_at == antes.updated_at


async def test_no_toca_una_lista_vacia(base):
    """Producción: vacía desde el 2026-09-18. La 018 no cambia nada (el PO carga las suyas con su SQL)."""
    async with base() as db:
        await _poner(db, [], "Líneas de producción")
        antes = await _fila(db)

    await _correr(base, MIGRACION.upgrade)

    async with base() as db:
        despues = await _fila(db)
        assert despues.value == []
        assert despues.description == "Líneas de producción"
        assert despues.updated_at == antes.updated_at


async def test_no_crea_la_fila_si_falta(base):
    async with base() as db:
        await db.execute(text("DELETE FROM system_config WHERE key = :clave"), {"clave": CLAVE})
        await db.commit()

    await _correr(base, MIGRACION.upgrade)

    async with base() as db:
        assert await _fila(db) is None, "la 018 corrige una semilla, no la siembra"


async def test_subir_dos_veces_no_vuelve_a_tocar(base):
    async with base() as db:
        await _poner(db, MIGRACION.SEMILLA_ORIGINAL, MIGRACION.DESCRIPCION_ORIGINAL)

    await _correr(base, MIGRACION.upgrade)
    async with base() as db:
        primera = await _fila(db)
    await _correr(base, MIGRACION.upgrade)

    async with base() as db:
        segunda = await _fila(db)
        assert segunda.value == MIGRACION.SEMILLA_CORREGIDA
        assert segunda.updated_at == primera.updated_at


async def test_una_lista_guardada_por_alguien_no_se_pisa_aunque_coincida(base):
    usuario = uuid.uuid4()
    async with base() as db:
        await db.execute(
            text("INSERT INTO users (id, email, hashed_password, role) VALUES (:id, :email, 'x', 'admin')"),
            {"id": usuario, "email": f"{usuario}@prueba.test"},
        )
        await db.commit()

    for valor, descripcion, migracion in (
        (MIGRACION.SEMILLA_CORREGIDA, "Guardada desde el panel", MIGRACION.downgrade),
        (MIGRACION.SEMILLA_ORIGINAL, "Guardada desde el panel", MIGRACION.upgrade),
    ):
        async with base() as db:
            await _poner(db, valor, descripcion)
            await db.execute(
                text("UPDATE system_config SET updated_by = :usuario WHERE key = :clave"),
                {"usuario": usuario, "clave": CLAVE},
            )
            await db.commit()

        await _correr(base, migracion)

        async with base() as db:
            fila = await _fila(db)
            assert fila.value == valor, "la migración pisó una lista que alguien guardó a propósito"
            assert fila.description == descripcion


async def test_la_bajada_restaura_solo_la_semilla_corregida(base):
    async with base() as db:
        await _poner(db, MIGRACION.SEMILLA_CORREGIDA, MIGRACION.DESCRIPCION_CORREGIDA)

    await _correr(base, MIGRACION.downgrade)

    async with base() as db:
        fila = await _fila(db)
        assert fila.value == MIGRACION.SEMILLA_ORIGINAL
        assert fila.description == MIGRACION.DESCRIPCION_ORIGINAL

    # Una lista distinta (la que carga el PO al final) se queda como está.
    propia = [{"name": "Bienestar", "number": "6015460600"}]
    async with base() as db:
        await _poner(db, propia, "Líneas del PO")
        antes = await _fila(db)

    await _correr(base, MIGRACION.downgrade)

    async with base() as db:
        despues = await _fila(db)
        assert despues.value == propia
        assert despues.description == "Líneas del PO"
        assert despues.updated_at == antes.updated_at
