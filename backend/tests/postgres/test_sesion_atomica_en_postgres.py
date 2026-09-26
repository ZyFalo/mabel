"""La carrera real de dos conexiones sobre `sessions.meta` y el título condicionado (ARQ2-02).

Qué protege. `SessionRepository.fusionar_meta` relee la fila con `SELECT … FOR
UPDATE` y `populate_existing`, y `titular_si_no_tiene_nombre` escribe con un
`UPDATE … WHERE topic_hint IS NULL`. Los dobles de `test_escrituras_de_la_sesion.py`
comprueban que el servicio escribe por ahí, pero el bloqueo solo lo puede
demostrar una base de verdad: que la segunda conexión espera a la primera y
que, al seguir, lee lo que la primera escribió.

Cada prueba crea un estudiante propio y lo borra al terminar (sus sesiones se
van en cascada).
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, select

from app.models.session import Session
from app.models.user import User
from app.repositories.session_repository import SessionRepository

pytestmark = pytest.mark.postgres


def poner(clave: str):
    def aplicar(meta: dict, fila) -> dict:
        meta[clave] = datetime.now(UTC).isoformat()
        return meta

    return aplicar


@pytest.fixture
async def sesion_de_prueba(fabrica):
    """Un estudiante y una sesión abierta, sin nombre y sin `meta`."""
    usuario = User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )
    sesion = Session(id=uuid.uuid4(), user_id=usuario.id, checkin_opt_in=True, avatar_used=False)
    async with fabrica() as db:
        db.add(usuario)
        await db.flush()
        db.add(sesion)
        await db.commit()
    yield sesion.id
    async with fabrica() as db:
        await db.execute(delete(User).where(User.id == usuario.id))
        await db.commit()


async def leer(fabrica, session_id) -> Session:
    async with fabrica() as db:
        return (await db.execute(select(Session).where(Session.id == session_id))).scalar_one()


async def test_dos_escrituras_concurrentes_conservan_las_dos(fabrica, sesion_de_prueba):
    session_id = sesion_de_prueba
    async with fabrica() as una, fabrica() as otra:
        # La segunda petición cargó la sesión al empezar —como un turno del
        # chat antes de esperar al modelo—: su copia en memoria no tiene nada.
        cargada = await SessionRepository(otra).get_by_id(session_id)
        assert cargada is not None and cargada.meta is None
        await otra.commit()

        # La primera escribe y, sin confirmar, retiene la fila.
        await SessionRepository(una).fusionar_meta(session_id, poner("de_la_primera"))

        async def la_segunda_escribe():
            await SessionRepository(otra).fusionar_meta(session_id, poner("de_la_segunda"))
            await otra.commit()

        segunda = asyncio.create_task(la_segunda_escribe())
        await asyncio.sleep(0.5)
        assert not segunda.done(), "la segunda escritura no esperó a la primera: no hay bloqueo de fila"

        await una.commit()
        await asyncio.wait_for(segunda, timeout=10)

    meta = (await leer(fabrica, session_id)).meta or {}
    assert set(meta) == {"de_la_primera", "de_la_segunda"}, (
        f"una de las dos escrituras se perdió: {sorted(meta)}. Sin FOR UPDATE la segunda lee el valor "
        "anterior; sin populate_existing, su copia vieja del mapa de identidad"
    )


async def test_titulo_condicionado_en_postgres(fabrica, sesion_de_prueba):
    session_id = sesion_de_prueba
    async with fabrica() as turno, fabrica() as renombrado:
        # El turno cargó la sesión sin nombre al empezar.
        cargada = await SessionRepository(turno).get_by_id(session_id)
        assert cargada is not None and cargada.topic_hint is None
        await turno.commit()

        # Mientras llegaba la primera respuesta, el estudiante la renombró.
        repo = SessionRepository(renombrado)
        await repo.update(await repo.get_by_id(session_id), topic_hint="Mi semana de parciales")
        await renombrado.commit()

        puesto = await SessionRepository(turno).titular_si_no_tiene_nombre(session_id, "Agotamiento académico")
        await turno.commit()

    assert puesto is False, "el título automático dice haberse puesto sobre una sesión con nombre"
    assert (await leer(fabrica, session_id)).topic_hint == "Mi semana de parciales", (
        "el título automático pisó el nombre puesto a mano"
    )


async def test_sin_nombre_el_titulo_se_pone(fabrica, sesion_de_prueba):
    """El contrapunto: sin esto, el arreglo podría ser «no titular nunca»."""
    async with fabrica() as db:
        puesto = await SessionRepository(db).titular_si_no_tiene_nombre(sesion_de_prueba, "Agotamiento académico")
        await db.commit()

    assert puesto is True
    assert (await leer(fabrica, sesion_de_prueba)).topic_hint == "Agotamiento académico"
