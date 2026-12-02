"""Ninguna cifra de latencia cuenta el saludo, con filas de verdad.

Lo que la prueba sin base no puede ver: que el predicado del saludo deja fuera
la fila marcada y cuenta las respuestas, que no llevan la clave `greeting`, con
`meta` o sin ella (con `!=`, `meta ->> 'greeting'` es NULL en todas, y la media
se queda en 0), que los percentiles y los turnos bajo 20 s salen de las respuestas,
que el CSV técnico no trae la fila del saludo, que el consumo de fichas sí la
cuenta, y que la consulta del guion de latencias trae la marca. Ver
`tests/test_latencia_sin_saludos.py`.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta

import pytest
from sqlalchemy import delete

from app.core.anonimizacion import INVESTIGACION, seudonimo
from app.core.config import settings
from app.core.fechas import BOGOTA
from app.models.message import Message
from app.models.session import Session as SessionModel
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin.metrics_service import AdminMetricsService
from scripts import medir_latencias_del_estudio as guion

pytestmark = pytest.mark.postgres


def _persona(grupo: str) -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
        cohort=grupo,
    )


def _de_mabel(conversacion: SessionModel, cuando: datetime, latencia_ms: int, meta, prompt: int, completion: int):
    return Message(
        id=uuid.uuid4(),
        session_id=conversacion.id,
        role="assistant",
        content="…",
        meta=meta,
        latency_ms=latencia_ms,
        tokens_prompt=prompt,
        tokens_completion=completion,
        created_at=cuando,
    )


async def _guardar(fabrica, persona: User, conversacion: SessionModel, mensajes: list[Message]) -> None:
    async with fabrica() as db:
        db.add(persona)
        await db.flush()
        db.add(conversacion)
        await db.flush()
        db.add_all(mensajes)
        await db.commit()


async def _borrar(fabrica, persona: User, conversacion: SessionModel, mensajes: list[Message]) -> None:
    async with fabrica() as db:
        await db.execute(delete(Message).where(Message.id.in_([m.id for m in mensajes])))
        await db.execute(delete(SessionModel).where(SessionModel.id == conversacion.id))
        await db.execute(delete(User).where(User.id == persona.id))
        await db.commit()


async def test_las_cifras_del_panel_no_cuentan_el_saludo(fabrica, monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")
    # Hace dos días, a mediodía de Bogotá: dentro de los 30 días del Resumen y
    # en un solo día de la pestaña Técnica. El grupo, propio, aísla el Resumen
    # de cualquier otra fila de la base de pruebas.
    dia = datetime.now(BOGOTA).date() - timedelta(days=2)
    mediodia = datetime.combine(dia, time(12, 0), tzinfo=BOGOTA)
    persona = _persona(f"latencia-{uuid.uuid4().hex[:8]}")
    conversacion = SessionModel(id=uuid.uuid4(), user_id=persona.id, ended_at=mediodia + timedelta(hours=1))
    saludo = _de_mabel(
        conversacion, mediodia, 180_000, {"model": "m", "provider": "p", "greeting": True}, prompt=100, completion=50
    )
    rapida = _de_mabel(
        conversacion, mediodia + timedelta(minutes=5), 4_000, {"model": "m", "provider": "p"}, prompt=10, completion=5
    )
    sin_meta = _de_mabel(conversacion, mediodia + timedelta(minutes=10), 25_000, None, prompt=20, completion=7)
    mensajes = [saludo, rapida, sin_meta]
    await _guardar(fabrica, persona, conversacion, mensajes)

    async def elegibles(db):
        return [persona.id]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    try:
        async with fabrica() as db:
            servicio = AdminMetricsService(db)
            resumen = await servicio.dashboard_kpis(cohort=persona.cohort)
            tecnica = await servicio.metrics_technical(dia, dia)
            csv = [fila async for fila in servicio.export_csv("technical", dia, dia)]
    finally:
        await _borrar(fabrica, persona, conversacion, mensajes)

    # Las dos respuestas, 4 s y 25 s: la media, 14,5 s. Con el saludo, 69,7 s.
    assert resumen["latency_avg_ms"] == 14_500, "la media del Resumen cuenta el saludo, o deja fuera respuestas"
    assert [p["avg_ms"] for p in resumen["latency_per_day_30d"]] == [14_500]
    [percentiles] = tecnica["latency_percentiles_per_day"]
    assert percentiles["p50"] == pytest.approx(14_500), "la mediana de Técnicas cuenta el saludo"
    assert tecnica["pct_turns_under_20s"] == 50.0, "los turnos bajo 20 s cuentan el saludo"
    # El consumo de fichas sí cuenta el saludo: también gasta modelo.
    [fichas] = tecnica["tokens_per_day"]
    assert (fichas["prompt_tokens"], fichas["completion_tokens"]) == (130, 62)

    filas = csv[1:]
    hash_del_saludo = seudonimo(saludo.id, ambito=INVESTIGACION)
    assert hash_del_saludo not in {fila[1] for fila in filas}, "el CSV técnico trae la fila del saludo"
    assert sorted(fila[3] for fila in filas) == ["25000", "4000"]


async def test_sin_respuestas_medidas_la_media_del_resumen_es_nula(fabrica, monkeypatch):
    """Sin respuestas medidas no hay media: la cifra llega nula, no en 0.

    Con 0, el Resumen pintaba «0,00 s» con el punto verde del objetivo encima de
    «Sin tiempos medidos» (barrido visual del 2026-12-02). Un grupo propio con
    solo el saludo, que no cuenta, deja la ventana de 30 días sin respuestas.
    """
    dia = datetime.now(BOGOTA).date() - timedelta(days=2)
    mediodia = datetime.combine(dia, time(12, 0), tzinfo=BOGOTA)
    persona = _persona(f"sin-medidas-{uuid.uuid4().hex[:8]}")
    conversacion = SessionModel(id=uuid.uuid4(), user_id=persona.id, ended_at=mediodia + timedelta(hours=1))
    saludo = _de_mabel(
        conversacion, mediodia, 9_000, {"model": "m", "provider": "p", "greeting": True}, prompt=1, completion=1
    )
    mensajes = [saludo]
    await _guardar(fabrica, persona, conversacion, mensajes)

    async def elegibles(db):
        return [persona.id]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    try:
        async with fabrica() as db:
            resumen = await AdminMetricsService(db).dashboard_kpis(cohort=persona.cohort)
    finally:
        await _borrar(fabrica, persona, conversacion, mensajes)

    assert resumen["latency_avg_ms"] is None, "sin respuestas medidas, la media del Resumen no es nula"
    assert resumen["latency_per_day_30d"] == []


async def test_la_consulta_del_guion_marca_el_saludo(fabrica):
    # Un día sin nada más en la base de pruebas: la consulta del guion no
    # filtra por persona.
    dia = date(2031, 7, 14)
    mediodia = datetime.combine(dia, time(12, 0), tzinfo=BOGOTA)
    persona = _persona(f"latencia-{uuid.uuid4().hex[:8]}")
    conversacion = SessionModel(id=uuid.uuid4(), user_id=persona.id, ended_at=mediodia + timedelta(hours=1))
    mensajes = [
        _de_mabel(conversacion, mediodia, 180_000, {"greeting": True}, prompt=1, completion=1),
        _de_mabel(conversacion, mediodia + timedelta(minutes=5), 4_000, {"model": "m"}, prompt=1, completion=1),
        _de_mabel(conversacion, mediodia + timedelta(minutes=10), 25_000, None, prompt=1, completion=1),
    ]
    await _guardar(fabrica, persona, conversacion, mensajes)
    try:
        async with fabrica() as db:
            conexion = await db.connection()
            crudo = await conexion.get_raw_connection()
            filas = await crudo.driver_connection.fetch(
                guion.CONSULTA, mediodia - timedelta(hours=1), mediodia + timedelta(hours=1)
            )
    finally:
        await _borrar(fabrica, persona, conversacion, mensajes)

    assert [(f["latency_ms"], f["saludo"]) for f in filas] == [(180_000, True), (4_000, False), (25_000, False)], (
        "la consulta del guion no marca el saludo, o pierde una respuesta"
    )
