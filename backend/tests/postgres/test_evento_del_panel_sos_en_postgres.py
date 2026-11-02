"""El panel de ayuda abierto desde una conversación que ya no existe no da 500 (SEG-11), con filas de verdad.

Lo que la prueba sin base (`tests/test_evento_del_panel_sos.py`) no puede ver:
la clave foránea `safety_events.session_id → sessions.id`. Hasta el 2026-10-17
la ruta guardaba el `session_id` que llegara, y con el de una conversación
recién borrada —la URL sigue abierta en el navegador— el INSERT chocaba con
ella: 500, y el evento del panel se perdía. Reproducido el mismo día con esta
prueba sobre el código anterior.

Va también la conversación oculta, que solo se distingue de verdad aquí: la
búsqueda de la base filtra las ocultas por defecto.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, select

from app.core.database import get_db
from app.middleware.auth import require_consent
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.user import User
from app.routers import safety_event_router

pytestmark = pytest.mark.postgres


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )


@pytest.fixture
async def estudiante(fabrica):
    persona = _persona()
    async with fabrica() as db:
        db.add(persona)
        await db.commit()
    yield persona
    async with fabrica() as db:
        # Los eventos no se van con la cuenta (`ON DELETE SET NULL`): antes.
        await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id == persona.id))
        await db.execute(delete(User).where(User.id == persona.id))
        await db.commit()


async def _registrar(fabrica, estudiante: User, session_id: uuid.UUID) -> httpx.Response:
    app = FastAPI()
    app.include_router(safety_event_router.router)

    async def base():
        async with fabrica() as db:
            yield db

    app.dependency_overrides[require_consent] = lambda: estudiante
    app.dependency_overrides[get_db] = base
    cuerpo = {
        "event_type": "redirect_shown",
        "payload": {"trigger": "manual", "lines_shown": []},
        "session_id": str(session_id),
    }
    # Sin propagar las excepciones: así se ve lo que vería el navegador.
    transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://test") as cliente:
        return await cliente.post("/safety-events", json=cuerpo)


async def _eventos_de(fabrica, persona: User) -> list[SafetyEvent]:
    async with fabrica() as db:
        return list((await db.execute(select(SafetyEvent).where(SafetyEvent.user_id == persona.id))).scalars())


async def test_una_sesion_inexistente_no_da_500(fabrica, estudiante):
    respuesta = await _registrar(fabrica, estudiante, uuid.uuid4())

    assert respuesta.status_code == 201, (
        f"con una conversación que no existe respondió {respuesta.status_code}: la clave foránea tumbó el INSERT "
        "y el evento del panel de ayuda se perdió"
    )
    (evento,) = await _eventos_de(fabrica, estudiante)
    assert evento.session_id is None


async def test_una_sesion_propia_oculta_se_guarda(fabrica, estudiante):
    oculta = Session(
        id=uuid.uuid4(),
        user_id=estudiante.id,
        hidden_at=datetime.now(UTC),
        hidden_reason="user_per_session",
    )
    async with fabrica() as db:
        db.add(oculta)
        await db.commit()

    try:
        respuesta = await _registrar(fabrica, estudiante, oculta.id)
        eventos = await _eventos_de(fabrica, estudiante)
    finally:
        async with fabrica() as db:
            await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id == estudiante.id))
            await db.execute(delete(Session).where(Session.id == oculta.id))
            await db.commit()

    assert respuesta.status_code == 201, respuesta.text
    assert [e.session_id for e in eventos] == [oculta.id], "la conversación oculta del propio estudiante no se guardó"
