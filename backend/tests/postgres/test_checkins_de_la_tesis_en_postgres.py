"""Los check-ins de la tesis, con filas de verdad.

Lo que la prueba sin base no puede ver: que el JSONB llega como se guardó, que
cada participante sale en el orden de sus check-ins y no en el de inserción,
que quedan fuera quien no entra en la investigación y las conversaciones sin
check-in, y que el rastro de `sessions.meta` (la primera respuesta y si llegó
tarde) se lee de la base. Ver `tests/test_checkins_de_la_tesis.py`.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta

import pytest
from sqlalchemy import delete

from app.core.fechas import BOGOTA
from app.models.session import Session as SessionModel
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from scripts import checkins_de_la_tesis as checkins

pytestmark = pytest.mark.postgres

A_MEDIODIA = datetime.combine(date(2031, 6, 3), time(12, 0), tzinfo=BOGOTA)


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )


def _conversacion(persona: User, dias: int, respuesta: dict | None, meta: dict | None = None) -> SessionModel:
    # Todas terminadas: una persona no puede tener dos abiertas (`uq_sessions_user_active`).
    cuando = A_MEDIODIA + timedelta(days=dias)
    return SessionModel(
        id=uuid.uuid4(),
        user_id=persona.id,
        started_at=cuando,
        ended_at=cuando + timedelta(minutes=20),
        checkin_payload=respuesta,
        checkin_completed_at=cuando if respuesta is not None else None,
        meta=meta or {},
    )


class _Igual:
    def shuffle(self, lista: list) -> None:
        return None


async def test_por_participante_en_orden_y_solo_quien_entra(fabrica, monkeypatch):
    ana, beto, fuera = _persona(), _persona(), _persona()
    # Se insertan desordenadas a propósito: el orden lo da la hora del check-in.
    conversaciones = [
        _conversacion(ana, 2, {"mood": 10, "focus": ["Futuro"]}),
        _conversacion(ana, 0, {"mood": 0, "energy": 1, "sleep_quality": "mal", "sleep": 4.5}),
        _conversacion(ana, 1, {"mood": 5, "focus": ["Academico", "Otro"], "focus_other": "texto"}),
        _conversacion(ana, 3, None),
        # Beto ajustó su check-in después, y lo había respondido tarde.
        _conversacion(
            beto,
            0,
            {"mood": 8, "stress": 4},
            {"checkin_original": {"mood": 2, "stress": 1}, "checkin_tardio": True},
        ),
        _conversacion(fuera, 0, {"mood": 2}),
    ]
    async with fabrica() as db:
        db.add_all([ana, beto, fuera])
        await db.flush()
        db.add_all(conversaciones)
        await db.commit()

    async def elegibles(db):
        return [ana.id, beto.id]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    try:
        async with fabrica() as db:
            filas = await checkins.checkins_de_la_tesis(db, sorteo=_Igual())
    finally:
        async with fabrica() as db:
            await db.execute(delete(SessionModel).where(SessionModel.id.in_([c.id for c in conversaciones])))
            await db.execute(delete(User).where(User.id.in_([ana.id, beto.id, fuera.id])))
            await db.commit()

    por_participante: dict[str, list[dict]] = {}
    for fila in filas:
        por_participante.setdefault(fila["participante"], []).append(fila)

    assert len(filas) == 4, "salió alguien que no entra, o una conversación sin check-in"
    assert sorted(len(v) for v in por_participante.values()) == [1, 3]
    (de_ana,) = (v for v in por_participante.values() if len(v) == 3)
    assert [(f["orden"], f["animo"]) for f in de_ana] == [("1", "1"), ("2", "3"), ("3", "5")]
    assert de_ana[0]["energia"] == "1"
    assert de_ana[0]["calidad_del_sueno"] == "mal"
    assert de_ana[0]["horas_de_sueno"] == "4.5"
    assert de_ana[1]["preocupaciones"] == "Academico|Otro"
    assert [(f["editado"], f["tardio"]) for f in de_ana] == [("0", "0")] * 3
    (de_beto,) = (v for v in por_participante.values() if len(v) == 1)
    assert (de_beto[0]["animo"], de_beto[0]["agobio"]) == ("2", "1"), "salió el valor ajustado"
    assert (de_beto[0]["editado"], de_beto[0]["tardio"]) == ("1", "1")
