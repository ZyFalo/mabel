"""La tasa de respuestas con señal de riesgo no cuenta los saludos, con filas de verdad.

Lo que la prueba sin base no puede ver: que el predicado deja fuera la fila del
saludo y cuenta la respuesta, que no lleva la clave `greeting`, en la pestaña
Seguridad y en las cifras de la tesis. Una conversación con un saludo, una
respuesta y una detección: la tasa es del 100 %, no del 50 %. Ver
`tests/test_tasa_sin_saludos.py`.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta

import pytest
from sqlalchemy import delete

from app.core.fechas import BOGOTA
from app.models.message import Message
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin.metrics_service import AdminMetricsService
from scripts import cifras_de_seguridad_de_la_tesis as cifras

pytestmark = pytest.mark.postgres

# Un día en el que no hay nada más en la base de pruebas: la pestaña cuenta
# todos los eventos y todas las respuestas del rango, sean de quien sean.
DIA = date(2031, 9, 23)
A_MEDIODIA = datetime.combine(DIA, time(12, 0), tzinfo=BOGOTA)


async def test_un_saludo_una_respuesta_y_una_deteccion_dan_el_cien_por_cien(fabrica, monkeypatch):
    persona = User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )
    # Ya terminada: una persona no puede tener dos conversaciones abiertas (`uq_sessions_user_active`).
    conversacion = SessionModel(id=uuid.uuid4(), user_id=persona.id, ended_at=A_MEDIODIA + timedelta(hours=1))
    saludo = Message(
        id=uuid.uuid4(),
        session_id=conversacion.id,
        role="assistant",
        content="…",
        meta={"model": "m", "provider": "p", "greeting": True},
        created_at=A_MEDIODIA,
    )
    respuesta = Message(
        id=uuid.uuid4(),
        session_id=conversacion.id,
        role="assistant",
        content="…",
        meta={"model": "m", "provider": "p"},
        created_at=A_MEDIODIA + timedelta(minutes=2),
    )
    deteccion = SafetyEvent(
        id=uuid.uuid4(),
        user_id=persona.id,
        session_id=conversacion.id,
        event_type="risk_detected",
        payload={"severity": 4, "keywords": ["no puedo más"]},
        status="active",
        created_at=A_MEDIODIA + timedelta(minutes=1),
    )
    async with fabrica() as db:
        db.add(persona)
        await db.flush()
        db.add(conversacion)
        await db.flush()
        db.add_all([saludo, respuesta, deteccion])
        await db.commit()

    async def elegibles(db):
        return [persona.id]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    try:
        async with fabrica() as db:
            pestana = await AdminMetricsService(db).metrics_safety(DIA, DIA)
        async with fabrica() as db:
            tesis = await cifras.cifras_de_seguridad(db, DIA, DIA)
    finally:
        async with fabrica() as db:
            await db.execute(delete(SafetyEvent).where(SafetyEvent.id == deteccion.id))
            await db.execute(delete(Message).where(Message.id.in_([saludo.id, respuesta.id])))
            await db.execute(delete(SessionModel).where(SessionModel.id == conversacion.id))
            await db.execute(delete(User).where(User.id == persona.id))
            await db.commit()

    assert pestana["infraction_rate"] == 100.0, "la tasa de la pestaña cuenta el saludo en el denominador"
    assert tesis["respuestas_de_mabel_guardadas"] == 1, "las cifras de la tesis cuentan el saludo como respuesta"
    # El saludo sí cuenta para saber que la conversación guarda los mensajes de Mabel.
    assert tesis["detecciones_en_conversaciones_guardadas"] == 1
    assert tesis["tasa_de_respuestas_con_senal_de_riesgo_por_ciento"] == 100.0
