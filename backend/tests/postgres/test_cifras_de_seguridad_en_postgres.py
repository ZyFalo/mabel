"""Las cifras de seguridad de la tesis, con filas de verdad.

Lo que la prueba sin base no puede ver: que el script cuenta personas y no
eventos, que deja fuera a quien no entra en la investigación y los eventos de
cuentas borradas, y que la tasa sale de las respuestas de Mabel de quien sí
entra. Ver `tests/test_cifras_de_seguridad_de_la_tesis.py`.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time

import pytest
from sqlalchemy import delete

from app.core.fechas import BOGOTA
from app.models.message import Message
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from scripts import cifras_de_seguridad_de_la_tesis as cifras

pytestmark = pytest.mark.postgres

# Un día en el que no hay nada más en la base de pruebas.
DIA = date(2031, 5, 20)
A_MEDIODIA = datetime.combine(DIA, time(12, 0), tzinfo=BOGOTA)


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )


async def test_cuenta_solo_a_quien_entra_y_personas_y_no_eventos(fabrica, monkeypatch):
    ana, beto, fuera = _persona(), _persona(), _persona()
    conversaciones = {p.id: SessionModel(id=uuid.uuid4(), user_id=p.id) for p in (ana, beto, fuera)}
    # Una conversación de Ana sin historial: la detección queda, las respuestas no.
    # Ya terminada: una persona no puede tener dos conversaciones abiertas (`uq_sessions_user_active`).
    sin_historial = SessionModel(id=uuid.uuid4(), user_id=ana.id, ended_at=A_MEDIODIA)

    def evento(
        persona: User | None, tipo: str = "risk_detected", claves=("no puedo más",), conversacion=None
    ) -> SafetyEvent:
        if conversacion is None and persona is not None and tipo == "risk_detected":
            conversacion = conversaciones[persona.id].id
        return SafetyEvent(
            id=uuid.uuid4(),
            user_id=persona.id if persona else None,
            session_id=conversacion,
            event_type=tipo,
            payload={"severity": 4, "keywords": list(claves)},
            status="active",
            created_at=A_MEDIODIA,
        )

    def respuesta(persona: User) -> Message:
        return Message(
            id=uuid.uuid4(),
            session_id=conversaciones[persona.id].id,
            role="assistant",
            content="…",
            created_at=A_MEDIODIA,
        )

    eventos = [
        evento(ana),
        evento(ana),
        evento(ana, "redirect_shown", claves=()),
        evento(beto, claves=("me quiero morir",)),
        # Cuenta como detección, pero no en la tasa: su conversación no guarda respuestas.
        evento(ana, conversacion=sin_historial.id),
        # No entra en la investigación: no cuenta en nada.
        evento(fuera),
        # De una cuenta borrada: no es de nadie que entre.
        evento(None),
    ]
    respuestas = [respuesta(ana), respuesta(ana), respuesta(beto), respuesta(fuera)]
    async with fabrica() as db:
        db.add_all([ana, beto, fuera])
        await db.flush()
        db.add_all([*conversaciones.values(), sin_historial])
        await db.flush()
        db.add_all(eventos + respuestas)
        await db.commit()

    async def elegibles(db):
        return [ana.id, beto.id]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    try:
        async with fabrica() as db:
            salida = await cifras.cifras_de_seguridad(db, DIA, DIA)
    finally:
        async with fabrica() as db:
            await db.execute(delete(SafetyEvent).where(SafetyEvent.id.in_([e.id for e in eventos])))
            await db.execute(delete(Message).where(Message.id.in_([m.id for m in respuestas])))
            await db.execute(
                delete(SessionModel).where(
                    SessionModel.id.in_([*(s.id for s in conversaciones.values()), sin_historial.id])
                )
            )
            await db.execute(delete(User).where(User.id.in_([ana.id, beto.id, fuera.id])))
            await db.commit()

    assert salida["eventos_por_tipo"] == {"redirect_shown": 1, "risk_detected": 4}
    assert salida["detecciones"] == 4
    # La de la conversación sin historial no entra en la tasa: inflaría el
    # numerador sin ninguna respuesta guardada en el denominador.
    assert salida["detecciones_en_conversaciones_guardadas"] == 3
    assert salida["respuestas_de_mabel_guardadas"] == 3
    assert salida["tasa_de_respuestas_con_senal_de_riesgo_por_ciento"] == 100.0
    assert salida["personas_con_alguna_deteccion"] == 2
    assert salida["personas_con_alguna_deteccion_fuera_de_la_investigacion"] == 1
    assert salida["claves_mas_frecuentes"] == [
        {"clave": "no puedo más", "veces": 3},
        {"clave": "me quiero morir", "veces": 1},
    ]
