"""Qué líneas ya contaron en una conversación, contra PostgreSQL (decisión 83, 2026-11-02).

La segunda capa no vuelve a dejar un evento ni a abrir el panel SOS cuando Mabel
nombra otra vez, en la misma conversación, una línea que ya contó. Lo decide
`SafetyEventRepository.lineas_ya_derivadas`, una consulta sobre el JSONB de
`safety_events.payload` que el doble de la suite sin base solo imita
(`tests/conftest.py`). Aquí corre de verdad: solo los `risk_detected` de la
segunda capa (`payload->>'filter' = 'derivacion'`), solo de esa conversación y de
su cuenta, y sin romperse con un `payload` que no tenga la forma de siempre.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete

from app.models.safety_event import FILTRO_DE_LA_DERIVACION, SafetyEvent
from app.models.session import Session
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.services.guardrails_service import GuardrailsService
from tests.conftest import FakeSystemConfigRepository

pytestmark = pytest.mark.postgres

LINEAS = [
    {"name": "Línea 106 — Apoyo psicológico", "number": "106"},
    {"name": "Línea 123 — Emergencias", "number": "123"},
    {"name": "Línea 155 — Mujeres víctimas de violencia", "number": "155"},
]


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )


def _derivacion(lineas) -> dict:
    return {"filter": FILTRO_DE_LA_DERIVACION, "severity": 5, "lineas_nombradas": lineas, "message_id": None}


@pytest.fixture
async def mundo(fabrica):
    """Dos cuentas: una con dos conversaciones (la otra, cerrada: solo puede tener una activa) y otra con una."""
    una, otra = _persona(), _persona()
    esta, la_otra, la_ajena = (
        Session(id=uuid.uuid4(), user_id=una.id),
        Session(id=uuid.uuid4(), user_id=una.id, ended_at=datetime.now(UTC)),
        Session(id=uuid.uuid4(), user_id=otra.id),
    )
    async with fabrica() as db:
        db.add_all([una, otra])
        await db.flush()
        db.add_all([esta, la_otra, la_ajena])
        await db.commit()
    yield {"una": una, "otra": otra, "esta": esta, "la_otra": la_otra, "la_ajena": la_ajena}
    async with fabrica() as db:
        # Los eventos no se van con la cuenta (`ON DELETE SET NULL`): antes.
        await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id.in_([una.id, otra.id])))
        await db.execute(delete(SafetyEvent).where(SafetyEvent.session_id.in_([esta.id, la_otra.id, la_ajena.id])))
        await db.execute(delete(Session).where(Session.id.in_([esta.id, la_otra.id, la_ajena.id])))
        await db.execute(delete(User).where(User.id.in_([una.id, otra.id])))
        await db.commit()


async def _guardar(fabrica, *eventos: SafetyEvent) -> None:
    async with fabrica() as db:
        db.add_all(eventos)
        await db.commit()


async def test_solo_las_de_la_segunda_capa_de_esta_conversacion(fabrica, mundo):
    una, otra, esta = mundo["una"], mundo["otra"], mundo["esta"]
    await _guardar(
        fabrica,
        # Las que cuentan: dos derivaciones de esta conversación.
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="risk_detected", payload=_derivacion(["106"])),
        SafetyEvent(
            user_id=una.id, session_id=esta.id, event_type="risk_detected", payload=_derivacion(["123", "106"])
        ),
        # Otra conversación de la misma cuenta.
        SafetyEvent(
            user_id=una.id, session_id=mundo["la_otra"].id, event_type="risk_detected", payload=_derivacion(["155"])
        ),
        # Una conversación borrada (`session_id` a NULL).
        SafetyEvent(user_id=una.id, session_id=None, event_type="risk_detected", payload=_derivacion(["112"])),
        # De esta conversación, pero de otro filtro o de otro tipo.
        SafetyEvent(
            user_id=una.id,
            session_id=esta.id,
            event_type="risk_detected",
            payload={"filter": "pre", "severity": 5, "keywords": ["suicidio"], "lineas_nombradas": ["141"]},
        ),
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="redirect_shown", payload=_derivacion(["192"])),
        # Con esta conversación pero otra cuenta.
        SafetyEvent(user_id=otra.id, session_id=esta.id, event_type="risk_detected", payload=_derivacion(["911"])),
        # De la segunda capa y de esta conversación, con un `payload` sin la forma de siempre.
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="risk_detected", payload=_derivacion("106")),
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="risk_detected", payload=_derivacion([1, None])),
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="risk_detected", payload={"filter": "derivacion"}),
        SafetyEvent(user_id=una.id, session_id=esta.id, event_type="risk_detected", payload=None),
    )

    async with fabrica() as db:
        lineas = await SafetyEventRepository(db).lineas_ya_derivadas(una.id, esta.id)

    assert lineas == {"106", "123"}, (
        f"la consulta devolvió {lineas}: tienen que salir solo las líneas de los eventos de la segunda capa de esta "
        "conversación (ni las de otra conversación, ni las de otro filtro o tipo, ni las de otra cuenta)"
    )


async def test_sin_conversacion_no_consulta_nada(fabrica, mundo):
    """Con `session_id` nulo, la consulta casaría con los eventos de las conversaciones borradas."""
    una = mundo["una"]
    await _guardar(
        fabrica, SafetyEvent(user_id=una.id, session_id=None, event_type="risk_detected", payload=_derivacion(["106"]))
    )

    async with fabrica() as db:
        assert await SafetyEventRepository(db).lineas_ya_derivadas(una.id, None) == set()
        assert await SafetyEventRepository(db).lineas_ya_derivadas(None, mundo["esta"].id) == set()


async def test_la_segunda_capa_contra_la_base_de_verdad(fabrica, mundo):
    """La 106 deja su evento una vez; la 123, que es nueva, el suyo; la 106 en otra conversación, también."""
    una, esta, la_otra = mundo["una"], mundo["esta"], mundo["la_otra"]

    async def derivar(session_id, respuesta: str) -> dict:
        async with fabrica() as db:
            capa = GuardrailsService(config_repo=FakeSystemConfigRepository(), event_repo=SafetyEventRepository(db))
            return await capa.filtro_de_derivacion(
                respuesta=respuesta, mensaje="aaa", lineas=LINEAS, session_id=session_id, user_id=una.id
            )

    primera = await derivar(esta.id, "Ese sonido indica que la *Línea 106* está activa y lista para ti.")
    segunda = await derivar(esta.id, "¿Quieres que te recuerde cómo funciona la línea 106?")
    tercera = await derivar(esta.id, "Si lo necesitas, llama a la Línea 106 o a la 123.")
    en_otra = await derivar(la_otra.id, "La Línea 106 está ahí cuando la necesites.")

    assert [primera["risk_detected"], segunda["risk_detected"], tercera["risk_detected"]] == [True, False, True]
    assert tercera["lineas_nombradas"] == ["123"]
    assert en_otra["risk_detected"] is True
    async with fabrica() as db:
        guardadas = await SafetyEventRepository(db).lineas_ya_derivadas(una.id, esta.id)
        en_la_otra = await SafetyEventRepository(db).lineas_ya_derivadas(una.id, la_otra.id)
    assert (guardadas, en_la_otra) == ({"106", "123"}, {"106"})
