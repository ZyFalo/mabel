"""Las notas de revisión tienen un tope de 2 000 caracteres (SEG-09a).

Qué protege. Cada nota con que se revisa un evento de seguridad se acumula en
`safety_events.payload.admin_notes`, y las de un reporte, en el suyo, sin
ningún tope: una petición hecha a mano podía hacer crecer una fila sin
límite. El PO fijó el 2026-09-26 un tope de 2 000 caracteres para las dos,
varias veces una nota profesional larga.

Se prueba en el schema y en la ruta. La ruta demuestra que el tope está
cableado: una nota de más recibe 422 y el servicio no llega a ejecutarse. La
contraprueba, con 2 000, sí llega al servicio.
"""

from __future__ import annotations

import uuid

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.database import get_db
from app.middleware.auth import require_admin, require_admin_or_reviewer
from app.routers.admin import reports_router, safety_events_router
from app.schemas.admin import ReportStatusUpdate, SafetyEventStatusUpdate
from app.services.admin.reports_service import AdminReportsService
from app.services.admin.safety_events_service import AdminSafetyEventsService
from tests.support import FakeAsyncSession, make_user

TOPE = 2000

# caso → (schema, estado al que se pasa, ruta)
CASOS = {
    "evento": (SafetyEventStatusUpdate, "reviewed", "/admin/safety-events"),
    "reporte": (ReportStatusUpdate, "triaged", "/admin/reports"),
}


@pytest.mark.parametrize("caso", CASOS)
def test_una_nota_de_2000_caracteres_se_acepta(caso):
    schema, estado, _ = CASOS[caso]

    assert schema(status=estado, notes="x" * TOPE).notes == "x" * TOPE


@pytest.mark.parametrize("caso", CASOS)
def test_una_nota_de_mas_de_2000_caracteres_se_rechaza(caso):
    schema, estado, _ = CASOS[caso]

    with pytest.raises(ValidationError):
        schema(status=estado, notes="x" * (TOPE + 1))


def _cliente(monkeypatch, llamadas: list[str]) -> httpx.AsyncClient:
    """La app con los dos routers reales, sin autenticación ni base."""

    async def evento(self, **campos):
        llamadas.append("evento")
        raise ValueError("SAFETY_EVENT_NOT_FOUND")

    async def reporte(self, **campos):
        llamadas.append("reporte")
        raise ValueError("REPORT_NOT_FOUND")

    monkeypatch.setattr(AdminSafetyEventsService, "update_event_status", evento)
    monkeypatch.setattr(AdminReportsService, "update_report_status", reporte)
    app = FastAPI()
    app.include_router(safety_events_router.router)
    app.include_router(reports_router.router)
    app.dependency_overrides[require_admin_or_reviewer] = lambda: make_user("clinical_reviewer")
    app.dependency_overrides[require_admin] = lambda: make_user("admin")
    app.dependency_overrides[get_db] = lambda: FakeAsyncSession()
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.parametrize("caso", CASOS)
async def test_la_ruta_rechaza_la_nota_de_mas_sin_tocar_el_evento(monkeypatch, caso):
    _, estado, ruta = CASOS[caso]
    llamadas: list[str] = []

    async with _cliente(monkeypatch, llamadas) as cliente:
        respuesta = await cliente.patch(f"{ruta}/{uuid.uuid4()}", json={"status": estado, "notes": "x" * (TOPE + 1)})

    assert respuesta.status_code == 422, f"una nota de {TOPE + 1} caracteres dio {respuesta.status_code}"
    assert llamadas == [], "la nota de más llegó al servicio"


@pytest.mark.parametrize("caso", CASOS)
async def test_la_ruta_deja_pasar_una_nota_en_el_limite(monkeypatch, caso):
    _, estado, ruta = CASOS[caso]
    llamadas: list[str] = []

    async with _cliente(monkeypatch, llamadas) as cliente:
        respuesta = await cliente.patch(f"{ruta}/{uuid.uuid4()}", json={"status": estado, "notes": "x" * TOPE})

    # El servicio doble responde «no encontrado»: que se llegue ahí es lo que
    # demuestra que la validación dejó pasar la nota.
    assert respuesta.status_code == 404
    assert llamadas == [caso]
