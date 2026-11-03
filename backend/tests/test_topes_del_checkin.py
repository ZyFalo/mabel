"""La lista de focos del check-in tiene tope (PER2-04).

Qué protege. `focus` admitía listas de cualquier largo. Cada valor tiene que ser
del vocabulario cerrado, pero nada impedía repetirlos: una lista con miles de
«Academico» se guardaba en `sessions.checkin_payload` y viajaba en el prompt de
CADA mensaje de la conversación, porque el check-in se inyecta en el primer
turno de la ventana (`entrada_del_modelo._inject_context_into_first_user_turn`). El
tope es 8, el número de opciones distintas, así que la interfaz nunca lo supera.

Se prueba por HTTP, como lo vería un cliente: el 422 lo produce la validación
antes de llegar al servicio, y eso es lo que se afirma, que no se guarda nada.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import httpx
from fastapi import FastAPI

from app.middleware.auth import require_consent
from app.routers import session_router
from tests.support import make_user

# Las ocho opciones del formulario del check-in.
FOCOS = ["Academico", "Social", "Familiar", "Pareja", "Salud", "Economico", "Futuro", "Otro"]


def _sesion(checkin: dict | None) -> SimpleNamespace:
    ahora = datetime.now(UTC)
    return SimpleNamespace(
        id=uuid.uuid4(),
        started_at=ahora,
        ended_at=None,
        topic_hint=None,
        checkin_opt_in=True,
        checkin_completed_at=ahora if checkin else None,
        avatar_used=False,
        checkin_payload=checkin,
        meta=None,
    )


class ServicioQueAnota:
    """Doble de `SessionService` (el ciclo de vida, desde ARQ2-03b): anota los check-in que le llegan a guardar."""

    def __init__(self) -> None:
        self.creadas: list[dict | None] = []
        self.ajustes: list[dict] = []

    async def create_session(self, user_id, topic_hint=None, checkin_payload=None):
        self.creadas.append(checkin_payload)
        return _sesion(checkin_payload), False

    async def update_checkin(self, session_id, user_id, checkin_payload):
        self.ajustes.append(checkin_payload)
        return _sesion(checkin_payload)


def cliente(servicio: ServicioQueAnota) -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(session_router.router, prefix="/api/v1")
    app.dependency_overrides[require_consent] = lambda: make_user()
    app.dependency_overrides[session_router._get_session_service] = lambda: servicio
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


def es_por_el_tope(respuesta: httpx.Response) -> bool:
    """¿El 422 lo produce el tope de la lista, y no otra regla?"""
    return any(e.get("type") == "too_long" and "focus" in e.get("loc", []) for e in respuesta.json()["detail"])


async def test_focus_con_nueve_valores_se_rechaza():
    servicio = ServicioQueAnota()
    async with cliente(servicio) as c:
        respuesta = await c.post(
            "/api/v1/sessions", json={"checkin_payload": {"mood": 5, "focus": FOCOS + ["Academico"]}}
        )

    assert respuesta.status_code == 422, f"una lista de 9 focos se aceptó ({respuesta.status_code})"
    assert es_por_el_tope(respuesta), respuesta.json()
    assert servicio.creadas == [], "el check-in llegó al servicio: se habría guardado"


async def test_focus_con_ocho_valores_se_acepta():
    servicio = ServicioQueAnota()
    async with cliente(servicio) as c:
        respuesta = await c.post("/api/v1/sessions", json={"checkin_payload": {"mood": 5, "focus": FOCOS}})

    assert respuesta.status_code == 201, respuesta.text
    assert servicio.creadas == [{"mood": 5, "focus": FOCOS}]


async def test_focus_como_texto_sigue_valiendo():
    """El formato antiguo, un solo valor como texto, no cambia."""
    servicio = ServicioQueAnota()
    async with cliente(servicio) as c:
        respuesta = await c.post("/api/v1/sessions", json={"checkin_payload": {"focus": "Academico"}})

    assert respuesta.status_code == 201, respuesta.text
    assert servicio.creadas == [{"focus": "Academico"}]


async def test_el_ajuste_tambien_tiene_tope():
    servicio = ServicioQueAnota()
    sesion = uuid.uuid4()
    async with cliente(servicio) as c:
        # Control: con ocho, el ajuste se guarda. Así el 422 de abajo solo
        # puede deberse al tope, no a que el ajuste falle por otra cosa.
        bien = await c.patch(f"/api/v1/sessions/{sesion}", json={"checkin_payload": {"focus": FOCOS}})
        de_mas = await c.patch(f"/api/v1/sessions/{sesion}", json={"checkin_payload": {"focus": FOCOS + ["Otro"]}})

    assert bien.status_code == 200, bien.text
    assert de_mas.status_code == 422, f"un ajuste con 9 focos se aceptó ({de_mas.status_code})"
    assert es_por_el_tope(de_mas), de_mas.json()
    assert len(servicio.ajustes) == 1, "el ajuste con 9 focos llegó al servicio: el check-in guardado habría cambiado"
