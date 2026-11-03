"""Las métricas responden lo mismo con su contrato, con filas de verdad (T-2, `contratos-en-las-fronteras`).

Lo que la prueba sin base no puede ver: lo que devuelve el servicio de verdad, con
sus agregados de PostgreSQL (medias, percentiles, recuentos por día de Bogotá),
pasado por el modelo de cada ruta. Siembra conversaciones, mensajes con latencia y
fichas, un saludo, eventos de seguridad, valoraciones y un reporte, y para cada
ruta (y el Resumen con grupo) exige que lo que sirve la ruta sea byte a byte lo que
servía antes del contrato con ese mismo diccionario: lo que daba la anotación
`dict[str, Any]`. Ver `tests/test_contrato_de_metricas.py`.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete

from app.core.database import get_db
from app.middleware.auth import require_admin
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.session_rating import SessionRating
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.routers.admin import metrics_router
from app.services.admin.metrics_service import AdminMetricsService
from tests.support import make_user

pytestmark = pytest.mark.postgres


async def _como_antes(datos: dict[str, Any]) -> bytes:
    """Lo que servía una ruta anotada `-> dict[str, Any]`, como las cinco antes del contrato."""
    antes = FastAPI()

    @antes.get("/antes")
    async def _ruta() -> dict[str, Any]:
        return datos

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=antes), base_url="http://test") as cliente:
        return (await cliente.get("/antes")).content


async def _sembrar(fabrica) -> dict[str, list]:
    ahora = datetime.now(UTC)
    grupo = f"contrato-{uuid.uuid4().hex[:8]}"
    personas = [
        User(
            id=uuid.uuid4(),
            email=f"prueba-contrato-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
            hashed_password="no-es-un-hash",
            role="student",
            cohort=grupo,
        )
        for _ in range(2)
    ]
    a, b = personas
    conversaciones = [
        SessionModel(
            id=uuid.uuid4(),
            user_id=a.id,
            started_at=ahora - timedelta(days=2),
            ended_at=ahora - timedelta(days=2) + timedelta(minutes=13),
        ),
        SessionModel(
            id=uuid.uuid4(),
            user_id=a.id,
            started_at=ahora - timedelta(days=1),
            ended_at=ahora - timedelta(days=1) + timedelta(minutes=7),
        ),
        SessionModel(
            id=uuid.uuid4(),
            user_id=b.id,
            started_at=ahora - timedelta(days=1),
            ended_at=ahora - timedelta(days=1) + timedelta(minutes=21),
        ),
    ]
    mensajes, valoraciones = [], []
    for indice, conversacion in enumerate(conversaciones):
        inicio = conversacion.started_at
        mensajes.append(
            Message(
                id=uuid.uuid4(),
                session_id=conversacion.id,
                role="assistant",
                content="…",
                meta={"model": "m", "provider": "p", "greeting": True},
                latency_ms=150_000,
                created_at=inicio,
            )
        )
        mensajes.append(
            Message(
                id=uuid.uuid4(),
                session_id=conversacion.id,
                role="user",
                content="…",
                created_at=inicio + timedelta(minutes=1),
            )
        )
        for turno in range(1 + indice):
            mensajes.append(
                Message(
                    id=uuid.uuid4(),
                    session_id=conversacion.id,
                    role="assistant",
                    content="…",
                    meta={"model": "m", "provider": "p"},
                    latency_ms=4_321 + 7_919 * (indice + turno),
                    tokens_prompt=900 + 13 * turno,
                    tokens_completion=120 + 7 * indice,
                    created_at=inicio + timedelta(minutes=2 + turno),
                )
            )
        valoraciones.append(
            SessionRating(
                id=uuid.uuid4(),
                session_id=conversacion.id,
                user_id=conversacion.user_id,
                rating=3 + indice,
                created_at=inicio + timedelta(minutes=10),
                updated_at=inicio + timedelta(minutes=10),
            )
        )
    eventos = [
        SafetyEvent(
            id=uuid.uuid4(),
            user_id=a.id,
            session_id=conversaciones[0].id,
            event_type="risk_detected",
            payload={"severity": 4, "keywords": ["no puedo más", "Ansiedad "]},
            status="active",
            created_at=conversaciones[0].started_at + timedelta(minutes=1),
        ),
        SafetyEvent(
            id=uuid.uuid4(),
            user_id=a.id,
            session_id=conversaciones[0].id,
            event_type="redirect_shown",
            payload={"trigger": "auto", "lines_shown": ["106"]},
            status="reviewed",
            created_at=conversaciones[0].started_at + timedelta(minutes=2),
        ),
        SafetyEvent(
            id=uuid.uuid4(),
            user_id=b.id,
            session_id=conversaciones[2].id,
            event_type="risk_detected",
            payload={"severity": "5", "keywords": ["no puedo más"]},
            status="active",
            created_at=conversaciones[2].started_at + timedelta(minutes=3),
        ),
    ]
    reporte = MessageReport(
        id=uuid.uuid4(),
        message_id=mensajes[2].id,
        reporter_id=a.id,
        reason="low_empathy",
        status="open",
        severity=2,
    )
    async with fabrica() as db:
        db.add_all(personas)
        await db.flush()
        db.add_all(conversaciones)
        await db.flush()
        db.add_all(mensajes)
        await db.flush()
        db.add_all([*valoraciones, *eventos, reporte])
        await db.commit()
    return {
        "personas": personas,
        "conversaciones": conversaciones,
        "mensajes": mensajes,
        "valoraciones": valoraciones,
        "eventos": eventos,
        "reportes": [reporte],
        "grupo": [grupo],
    }


async def _limpiar(fabrica, filas: dict[str, list]) -> None:
    async with fabrica() as db:
        await db.execute(delete(MessageReport).where(MessageReport.id.in_([r.id for r in filas["reportes"]])))
        await db.execute(delete(SessionRating).where(SessionRating.id.in_([v.id for v in filas["valoraciones"]])))
        await db.execute(delete(SafetyEvent).where(SafetyEvent.id.in_([e.id for e in filas["eventos"]])))
        await db.execute(delete(Message).where(Message.id.in_([m.id for m in filas["mensajes"]])))
        await db.execute(delete(SessionModel).where(SessionModel.id.in_([c.id for c in filas["conversaciones"]])))
        await db.execute(delete(User).where(User.id.in_([p.id for p in filas["personas"]])))
        await db.commit()


async def test_con_filas_de_verdad_cada_ruta_responde_lo_mismo_que_antes(fabrica, monkeypatch):
    filas = await _sembrar(fabrica)
    hoy = datetime.now(UTC).date()
    desde = (hoy - timedelta(days=4)).isoformat()
    hasta = (hoy + timedelta(days=1)).isoformat()

    async def elegibles(db):
        return [p.id for p in filas["personas"]]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)

    grabado: dict[str, dict] = {}
    for metodo in ("dashboard_kpis", "metrics_usage", "metrics_wellbeing", "metrics_technical", "metrics_safety"):
        original = getattr(AdminMetricsService, metodo)

        async def grabar(self, *args, _original=original, _metodo=metodo, **kwargs):
            datos = await _original(self, *args, **kwargs)
            grabado[_metodo] = datos
            return datos

        monkeypatch.setattr(AdminMetricsService, metodo, grabar)

    app = FastAPI()
    app.include_router(metrics_router.router)

    async def base():
        async with fabrica() as db:
            yield db

    app.dependency_overrides[require_admin] = lambda: make_user("admin")
    app.dependency_overrides[get_db] = base

    casos = [
        ("dashboard_kpis", "/admin/dashboard"),
        ("dashboard_kpis", f"/admin/dashboard?cohort={filas['grupo'][0]}"),
        ("metrics_usage", f"/admin/metrics/usage?from={desde}&to={hasta}"),
        ("metrics_usage", f"/admin/metrics/usage?from={desde}&to={hasta}&cohort={filas['grupo'][0]}"),
        ("metrics_wellbeing", f"/admin/metrics/wellbeing?from={desde}&to={hasta}"),
        ("metrics_technical", f"/admin/metrics/technical?from={desde}&to={hasta}"),
        ("metrics_safety", f"/admin/metrics/safety?from={desde}&to={hasta}"),
    ]
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
            for metodo, ruta in casos:
                grabado.pop(metodo, None)
                respuesta = await cliente.get(ruta)
                assert respuesta.status_code == 200, f"{ruta}: {respuesta.status_code} {respuesta.text[:300]}"
                assert respuesta.content == await _como_antes(grabado[metodo]), (
                    f"{ruta} ya no responde lo mismo que antes del contrato con filas de verdad:\n"
                    f"antes: {(await _como_antes(grabado[metodo]))[:400]!r}\nahora: {respuesta.content[:400]!r}"
                )
                # Que la siembra se vea: si todo saliera vacío, la prueba no mediría nada.
                if metodo == "metrics_technical":
                    assert grabado[metodo]["latency_percentiles_per_day"], "Rendimiento salió sin percentiles"
                if metodo == "metrics_safety":
                    assert grabado[metodo]["top_keywords"], "Seguridad salió sin claves"
                if metodo == "metrics_wellbeing":
                    assert grabado[metodo]["session_rating_summary"]["mean"] is not None
    finally:
        await _limpiar(fabrica, filas)
