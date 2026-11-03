"""Buscar una cuenta por un fragmento del correo: `%` y `_` no hacen de comodín (hallazgo 5 de la revisión de ⑩).

El filtro «Actor» de la bitácora admite un fragmento del correo (`_resolve_actor_filter`).
Iba a un `ILIKE` tal cual lo tecleaba el administrador: `%` casaba con todas las cuentas
y `_` con cualquier letra, así que buscar `ana_perez` traía también a `anaxperez`. Solo
PostgreSQL dice qué patrón entiende de verdad.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import delete

from app.models.user import User
from app.repositories.user_repository import UserRepository

pytestmark = pytest.mark.postgres


@pytest.fixture
async def cuentas(fabrica):
    """Tres cuentas de correo parecido; los ids por nombre y la marca que comparten."""
    marca = uuid.uuid4().hex[:10]
    correos = {
        "guion_bajo": f"ana_{marca}@academia.umb.edu.co",
        "otra_letra": f"anax{marca}@academia.umb.edu.co",
        "porcentaje": f"ana%{marca}@academia.umb.edu.co",
    }
    ids = {nombre: uuid.uuid4() for nombre in correos}
    async with fabrica() as db:
        db.add_all(
            User(id=ids[nombre], email=correo, hashed_password="x", display_name=nombre, role="student")
            for nombre, correo in correos.items()
        )
        await db.commit()
    yield marca, ids
    async with fabrica() as db:
        await db.execute(delete(User).where(User.id.in_(ids.values())))
        await db.commit()


async def _buscar(fabrica, fragmento: str) -> set[uuid.UUID]:
    async with fabrica() as db:
        return set(await UserRepository(db).find_ids_by_email_fragment(fragmento))


async def test_el_guion_bajo_es_una_letra_literal(fabrica, cuentas):
    marca, ids = cuentas

    # `_` como comodín traería también `anax…`.
    assert await _buscar(fabrica, f"ana_{marca}") == {ids["guion_bajo"]}


async def test_el_porcentaje_es_un_signo_literal(fabrica, cuentas):
    marca, ids = cuentas

    assert await _buscar(fabrica, f"ana%{marca}") == {ids["porcentaje"]}


async def test_un_porcentaje_solo_no_trae_todas_las_cuentas(fabrica, cuentas):
    _, ids = cuentas

    encontradas = await _buscar(fabrica, "%")

    # Solo casa con los correos que de verdad llevan un `%`: la cuenta de la prueba y, si hay, alguna más.
    assert ids["porcentaje"] in encontradas
    assert ids["guion_bajo"] not in encontradas and ids["otra_letra"] not in encontradas


async def test_el_fragmento_corriente_sigue_sin_distinguir_mayusculas(fabrica, cuentas):
    marca, ids = cuentas

    assert await _buscar(fabrica, f"ANAX{marca}".upper()) == {ids["otra_letra"]}
