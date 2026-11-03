"""Dos primeras valoraciones a la vez no dan un 500: la segunda cambia la fila de la primera (H2 de la revisión de ⑩).

Qué protege. `SessionRatingService.rate` leía la valoración de la persona y, si no había,
la insertaba: dos `PUT` simultáneos —un doble clic en los corazones, o la misma pantalla
abierta en dos pestañas— leían ambos «no hay nada» y los dos insertaban. El segundo
chocaba con `uq_session_ratings_session_user` y la ruta respondía 500. Ahora la escritura
es un `INSERT … ON CONFLICT (session_id, user_id) DO UPDATE`: el segundo cambia el valor,
con la misma respuesta y la misma fila de siempre.

Solo una base de verdad cierra la carrera: un doble no sabe qué hace un índice único con
dos transacciones abiertas. El `get_for_user` de la prueba espera a que las dos llamadas
hayan leído antes de dejar seguir a ninguna, para que la carrera sea la misma cada vez y
no dependa de qué tarea corre primero.
"""

from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select

from app.models.audit_log import AuditLog
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.models.user import User
from app.repositories.session_rating_repository import SessionRatingRepository
from app.services.session_rating_service import SessionRatingService

pytestmark = pytest.mark.postgres


@pytest.fixture
async def conversacion(fabrica):
    """Un estudiante con una conversación suya; se borra todo lo suyo al terminar."""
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
    yield usuario.id, sesion.id
    async with fabrica() as db:
        await db.execute(delete(AuditLog).where(AuditLog.actor_id == usuario.id))
        await db.execute(delete(User).where(User.id == usuario.id))
        await db.commit()


@pytest.fixture
def ambas_leen_primero(monkeypatch):
    """Que `get_for_user` espere a que las dos valoraciones hayan leído antes de seguir."""
    llegadas = 0
    todas = asyncio.Event()
    leer = SessionRatingRepository.get_for_user

    async def get_for_user(self, session_id, user_id):
        nonlocal llegadas
        leida = await leer(self, session_id, user_id)
        llegadas += 1
        if llegadas >= 2:
            todas.set()
        await asyncio.wait_for(todas.wait(), timeout=10)
        return leida

    monkeypatch.setattr(SessionRatingRepository, "get_for_user", get_for_user)


async def _valorar(fabrica, user_id, session_id, valor):
    async with fabrica() as db:
        fila = await SessionRatingService(db).rate(session_id, user_id, valor, ip="190.0.0.7")
        return fila.rating


async def _filas(fabrica, session_id) -> list[SessionRating]:
    async with fabrica() as db:
        resultado = await db.execute(select(SessionRating).where(SessionRating.session_id == session_id))
        return list(resultado.scalars().all())


async def test_dos_primeras_valoraciones_a_la_vez_dan_una_sola_fila_y_ninguna_falla(
    fabrica, conversacion, ambas_leen_primero
):
    user_id, session_id = conversacion

    resultados = await asyncio.gather(
        _valorar(fabrica, user_id, session_id, 4),
        _valorar(fabrica, user_id, session_id, 5),
        return_exceptions=True,
    )

    fallos = [r for r in resultados if isinstance(r, BaseException)]
    assert not fallos, f"una de las dos valoraciones simultáneas falló: {fallos!r}"
    (fila,) = await _filas(fabrica, session_id)
    assert fila.rating in (4, 5)
    assert sorted(resultados) == [4, 5], "cada llamada devuelve el valor que ella escribió"


async def test_la_segunda_cambia_la_fila_de_la_primera_sin_duplicarla(fabrica, conversacion):
    user_id, session_id = conversacion

    await _valorar(fabrica, user_id, session_id, 2)
    (antes,) = await _filas(fabrica, session_id)
    await _valorar(fabrica, user_id, session_id, 5)

    (despues,) = await _filas(fabrica, session_id)
    assert despues.id == antes.id, "se creó otra fila en vez de cambiar la primera"
    assert despues.rating == 5
    assert despues.created_at == antes.created_at
    assert despues.updated_at > antes.updated_at, "no se movió `updated_at`"


async def test_repetir_el_mismo_valor_mueve_updated_at_y_no_deja_bitacora(fabrica, conversacion):
    """Como siempre: el `PUT` repetido toca `updated_at` pero no es una acción."""
    user_id, session_id = conversacion

    await _valorar(fabrica, user_id, session_id, 3)
    (antes,) = await _filas(fabrica, session_id)
    await _valorar(fabrica, user_id, session_id, 3)

    (despues,) = await _filas(fabrica, session_id)
    assert despues.updated_at > antes.updated_at
    async with fabrica() as db:
        filas = await db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.actor_id == user_id, AuditLog.action == "session_rated")
        )
    assert filas == 1, f"{filas} filas `session_rated` para una valoración repetida"


async def test_la_bitacora_dice_el_valor_anterior(fabrica, conversacion):
    user_id, session_id = conversacion

    await _valorar(fabrica, user_id, session_id, 2)
    await _valorar(fabrica, user_id, session_id, 5)

    async with fabrica() as db:
        resultado = await db.execute(
            select(AuditLog.detail).where(AuditLog.actor_id == user_id, AuditLog.action == "session_rated")
        )
        detalles = [fila[0] for fila in resultado.all()]
    assert sorted(detalles, key=lambda d: d["rating"]) == [
        {"rating": 2, "previous_rating": None},
        {"rating": 5, "previous_rating": 2},
    ]
