"""El evento del panel de ayuda solo se atribuye a conversaciones del propio estudiante (SEG-11).

Qué protege. Cada vez que se abre el panel SOS, el navegador registra un evento
`redirect_shown` con la conversación que lee de la URL (`StudentLayout.tsx`).
Hasta el 2026-10-17 la ruta guardaba ese `session_id` tal cual llegara:

- la conversación de otra persona quedaba atribuida al evento, y la cola de
  revisión clínica lo agrupaba bajo una conversación que no era de quien vio
  el panel;
- una conversación que ya no existe —la URL de una que el estudiante acaba de
  borrar, sin manipular nada— chocaba con la clave foránea: 500, y el evento
  se perdía. Reproducido contra PostgreSQL en
  `tests/postgres/test_evento_del_panel_sos_en_postgres.py`.

Ahora la ruta guarda la conversación solo si es del estudiante, también si la
tiene oculta. En los demás casos registra el evento igual, sin conversación, y
deja un aviso en el registro sin identificadores: el panel sí se mostró, y
perder el evento sería perder una señal de seguridad (D10).

Sin base de datos: `FakeAsyncSession` evalúa el WHERE real de la búsqueda de
la conversación, así que comprobarla sin incluir las ocultas se nota aquí.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI

from app.core.database import get_db
from app.middleware.auth import require_consent
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.routers import safety_event_router
from tests.support import FakeAsyncSession, make_user

CUANDO = datetime(2026, 10, 17, 15, 0, tzinfo=UTC)


class _Base(FakeAsyncSession):
    """La sesión que recibe la ruta, con lo que la base pone al insertar un evento."""

    async def refresh(self, obj):
        await super().refresh(obj)
        if isinstance(obj, SafetyEvent):
            obj.id = obj.id or uuid.uuid4()
            obj.status = obj.status or "active"
            obj.created_at = obj.created_at or CUANDO

    @property
    def guardados(self) -> list[SafetyEvent]:
        return [obj for obj in self.added if isinstance(obj, SafetyEvent)]


def conversacion(dueno, *, oculta: bool = False) -> Session:
    return Session(
        id=uuid.uuid4(),
        user_id=dueno.id,
        started_at=CUANDO,
        hidden_at=CUANDO if oculta else None,
        hidden_reason="user_per_session" if oculta else None,
    )


async def registrar(estudiante, db: _Base, session_id: uuid.UUID | None) -> httpx.Response:
    """`POST /safety-events` como lo hace `SosPanel.tsx`, con la ruta real."""
    app = FastAPI()
    app.include_router(safety_event_router.router)
    app.dependency_overrides[require_consent] = lambda: estudiante
    app.dependency_overrides[get_db] = lambda: db
    cuerpo = {
        "event_type": "redirect_shown",
        "payload": {"trigger": "manual", "lines_shown": ["Línea 106"]},
        "session_id": str(session_id) if session_id else None,
    }
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.post("/safety-events", json=cuerpo)


@pytest.fixture
def estudiante():
    return make_user()


@pytest.fixture
def otra_persona():
    return make_user()


@pytest.mark.parametrize("oculta", [False, True], ids=["visible", "oculta"])
async def test_una_sesion_propia_se_registra_con_su_sesion(estudiante, oculta):
    suya = conversacion(estudiante, oculta=oculta)
    db = _Base(sesiones=[suya])

    respuesta = await registrar(estudiante, db, suya.id)

    assert respuesta.status_code == 201, respuesta.text
    (evento,) = db.guardados
    assert evento.session_id == suya.id, "la conversación propia no se guardó con el evento"
    assert evento.user_id == estudiante.id


async def test_una_sesion_ajena_se_registra_sin_sesion(estudiante, otra_persona):
    ajena = conversacion(otra_persona)
    db = _Base(sesiones=[ajena])

    respuesta = await registrar(estudiante, db, ajena.id)

    assert respuesta.status_code == 201, (
        f"con la conversación de otra persona respondió {respuesta.status_code}: el panel sí se mostró, "
        "y el evento se tiene que registrar igual"
    )
    (evento,) = db.guardados
    assert evento.session_id is None, "el evento quedó atribuido a la conversación de otra persona"
    assert evento.user_id == estudiante.id


async def test_una_sesion_inexistente_se_registra_sin_sesion(estudiante):
    # La URL de una conversación que el estudiante acaba de borrar.
    db = _Base(sesiones=[])

    respuesta = await registrar(estudiante, db, uuid.uuid4())

    assert respuesta.status_code == 201, respuesta.text
    (evento,) = db.guardados
    assert evento.session_id is None, (
        "se guardó una conversación que no existe: en PostgreSQL choca con la clave foránea y da 500"
    )
    assert evento.user_id == estudiante.id


async def test_sin_sesion_se_registra_igual(estudiante):
    db = _Base(sesiones=[])

    respuesta = await registrar(estudiante, db, None)

    assert respuesta.status_code == 201, respuesta.text
    (evento,) = db.guardados
    assert evento.session_id is None
    assert evento.payload == {"trigger": "manual", "lines_shown": ["Línea 106"]}


@pytest.mark.parametrize("caso", ["ajena", "inexistente"])
async def test_el_aviso_no_lleva_identificadores(estudiante, otra_persona, caso, caplog):
    ajena = conversacion(otra_persona)
    session_id = ajena.id if caso == "ajena" else uuid.uuid4()
    db = _Base(sesiones=[ajena])

    with caplog.at_level(logging.WARNING, logger=safety_event_router.__name__):
        respuesta = await registrar(estudiante, db, session_id)

    assert respuesta.status_code == 201
    avisos = [r for r in caplog.records if r.name == safety_event_router.__name__]
    assert avisos, "no quedó ningún aviso en el registro: una manipulación pasaría sin dejar rastro"
    texto = " ".join(r.getMessage() for r in avisos)
    for identificador in (session_id, estudiante.id, otra_persona.id):
        assert str(identificador) not in texto and identificador.hex not in texto, (
            "el aviso lleva un identificador: el registro del servidor no es sitio para unir personas y conversaciones"
        )


async def test_una_sesion_propia_no_deja_aviso(estudiante, caplog):
    suya = conversacion(estudiante)
    db = _Base(sesiones=[suya])

    with caplog.at_level(logging.WARNING, logger=safety_event_router.__name__):
        await registrar(estudiante, db, suya.id)

    assert not [r for r in caplog.records if r.name == safety_event_router.__name__], (
        "el aviso salta también con la conversación propia, y deja de distinguir lo raro de lo normal"
    )
