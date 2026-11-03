"""La valoración de una conversación (los corazones, 1 a 5): quién la ve, quién la escribe y qué rastro deja.

Qué protege. `GET` y `PUT /api/v1/sessions/{id}/rating` alimentan la
Satisfacción del panel (`session_ratings`, filtrada por elegibilidad), y hasta
el 2026-11-03 no tenían ninguna prueba: el router leía y escribía la base él
mismo, con SQL dentro del handler (A-3 del cambio `capas-y-transacciones`).
Estas pruebas se escribieron ANTES de llevar las valoraciones a un servicio y
pasaban contra el router de entonces: fijan el comportamiento, y valen igual
antes y después del traslado.

- Solo el dueño de una conversación la valora y ve su valoración: una ajena da
  403, una inexistente 404, y ninguna de las dos lee ni escribe nada.
- La primera valoración crea la fila; las siguientes cambian el valor sin
  duplicarla. La bitácora recibe `session_rated` con el valor anterior solo
  cuando el valor cambia, y la valoración y su fila se confirman con un único
  `commit()`, después de la bitácora (D-12).
- Una conversación oculta se valora igual que una visible.

Entran por HTTP, con `app.main.app` entera y dos sustituciones: la sesión de
base de datos (un doble que sirve conversaciones y valoraciones, evalúa el WHERE
real de cada consulta con `cumple_el_where` y anota el orden de lo que se
escribe) y la identidad.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from app.core.database import get_db
from app.main import app
from app.middleware.auth import get_current_user, require_consent
from app.models.audit_log import AuditLog
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.models.user import User
from app.schemas.consent import ConsentStatusResponse
from app.services.consent_service import ConsentService
from tests.support import FakeResult, _entidad, cumple_el_where, make_user

# Lo que la base pone al insertar (`server_default=now()`), y que la sesión real
# trae con el `refresh` que sigue al commit.
AL_INSERTAR = datetime(2026, 11, 3, 15, 0, tzinfo=UTC)


class _BaseDeValoraciones:
    """Una sesión de base de datos con conversaciones y valoraciones.

    Sirve `sessions` y `session_ratings` evaluando el WHERE de verdad: una
    consulta que perdiera el filtro por persona devolvería la valoración de
    otra. Cualquier otra sentencia es un fallo ruidoso, no un resultado vacío.
    """

    def __init__(self, sesiones: list[Session], valoraciones: list[SessionRating] | None = None) -> None:
        self.sesiones = list(sesiones)
        self.valoraciones = list(valoraciones or [])
        self.added: list[Any] = []
        self.sentencias: list[Any] = []
        self.orden: list[str] = []

    @property
    def todas_las_valoraciones(self) -> list[SessionRating]:
        return self.valoraciones + [o for o in self.added if isinstance(o, SessionRating)]

    @property
    def bitacora(self) -> list[AuditLog]:
        return [o for o in self.added if isinstance(o, AuditLog)]

    @property
    def commits(self) -> int:
        return self.orden.count("commit")

    async def execute(self, stmt: Any) -> FakeResult:
        self.sentencias.append(stmt)
        entidad = _entidad(stmt)
        if entidad is Session:
            return FakeResult([f for f in self.sesiones if cumple_el_where(stmt.whereclause, f)])
        if entidad is SessionRating:
            return FakeResult([f for f in self.todas_las_valoraciones if cumple_el_where(stmt.whereclause, f)])
        raise NotImplementedError(f"la valoración no debía consultar esto: {stmt}")

    def add(self, obj: Any) -> None:
        self.added.append(obj)
        self.orden.append("bitacora" if isinstance(obj, AuditLog) else f"nueva {type(obj).__name__}")

    async def flush(self) -> None:
        self.orden.append("flush")

    async def commit(self) -> None:
        self.orden.append("commit")

    async def rollback(self) -> None:
        self.orden.append("rollback")

    async def refresh(self, obj: Any) -> None:
        if isinstance(obj, SessionRating) and obj.created_at is None:
            obj.created_at = obj.updated_at = AL_INSERTAR


def conversacion(dueno: User, *, oculta: bool = False) -> Session:
    return Session(
        id=uuid.uuid4(),
        user_id=dueno.id,
        started_at=datetime(2026, 11, 1, 10, 0, tzinfo=UTC),
        hidden_at=datetime(2026, 11, 2, 9, 0, tzinfo=UTC) if oculta else None,
    )


def valoracion(sesion: Session, valor: int) -> SessionRating:
    cuando = datetime(2026, 11, 2, 12, 0, tzinfo=UTC)
    return SessionRating(
        id=uuid.uuid4(),
        session_id=sesion.id,
        user_id=sesion.user_id,
        rating=valor,
        created_at=cuando,
        updated_at=cuando,
    )


@pytest.fixture
def estudiante() -> User:
    return make_user()


@pytest.fixture
def montar(estudiante) -> Iterator:
    """Monta la aplicación sobre una base dada, con el estudiante dentro y su consentimiento vigente."""

    def _montar(base: _BaseDeValoraciones) -> _BaseDeValoraciones:
        app.dependency_overrides[get_db] = lambda: base
        app.dependency_overrides[require_consent] = lambda: estudiante
        return base

    try:
        yield _montar
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(require_consent, None)
        app.dependency_overrides.pop(get_current_user, None)


async def pedir(metodo: str, sesion_id: uuid.UUID, valor: int | None = None) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        cuerpo = {"json": {"rating": valor}} if metodo == "PUT" else {}
        return await cliente.request(metodo, f"/api/v1/sessions/{sesion_id}/rating", **cuerpo)


# ---------------------------------------------------------------------------
# Quién
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("metodo", ["GET", "PUT"])
async def test_una_conversacion_ajena_da_403(montar, metodo):
    ajena = conversacion(make_user())
    base = montar(_BaseDeValoraciones([ajena], [valoracion(ajena, 5)]))

    respuesta = await pedir(metodo, ajena.id, 2)

    assert respuesta.status_code == 403, respuesta.text
    assert respuesta.json() == {"detail": "Acceso denegado"}
    assert base.added == [], "se escribió algo sobre una conversación ajena"
    assert base.commits == 0
    assert all(_entidad(s) is Session for s in base.sentencias), "se leyó la valoración de otra persona"
    assert base.valoraciones[0].rating == 5


@pytest.mark.parametrize("metodo", ["GET", "PUT"])
async def test_una_conversacion_inexistente_da_404(montar, metodo):
    base = montar(_BaseDeValoraciones([]))

    respuesta = await pedir(metodo, uuid.uuid4(), 3)

    assert respuesta.status_code == 404, respuesta.text
    assert respuesta.json() == {"detail": "Sesión no encontrada"}
    assert base.added == []
    assert base.commits == 0


async def test_sin_consentimiento_vigente_da_403(estudiante, monkeypatch):
    """Sin sustituir `require_consent`: la puerta de verdad, con el consentimiento revocado."""

    async def revocado(self, user_id):
        return ConsentStatusResponse(status="revoked")

    monkeypatch.setattr(ConsentService, "get_consent_status", revocado)
    propia = conversacion(estudiante)
    base = _BaseDeValoraciones([propia])
    app.dependency_overrides[get_db] = lambda: base
    app.dependency_overrides[get_current_user] = lambda: estudiante
    try:
        respuesta = await pedir("PUT", propia.id, 4)
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)

    assert respuesta.status_code == 403, respuesta.text
    assert respuesta.json()["detail"]["consent_status"] == "revoked"
    assert base.added == []
    assert base.commits == 0


# ---------------------------------------------------------------------------
# Qué queda
# ---------------------------------------------------------------------------


async def test_sin_valorar_devuelve_null(montar, estudiante):
    propia = conversacion(estudiante)
    # Una valoración de otra persona sobre la misma conversación no es la suya.
    de_otra = valoracion(propia, 1)
    de_otra.user_id = uuid.uuid4()
    montar(_BaseDeValoraciones([propia], [de_otra]))

    respuesta = await pedir("GET", propia.id)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() is None


async def test_valorar_crea_y_anota_en_la_bitacora(montar, estudiante):
    propia = conversacion(estudiante)
    base = montar(_BaseDeValoraciones([propia]))

    respuesta = await pedir("PUT", propia.id, 4)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {
        "rating": 4,
        "created_at": AL_INSERTAR.isoformat().replace("+00:00", "Z"),
        "updated_at": AL_INSERTAR.isoformat().replace("+00:00", "Z"),
    }
    (fila,) = base.todas_las_valoraciones
    assert (fila.session_id, fila.user_id, fila.rating) == (propia.id, estudiante.id, 4)
    (registro,) = base.bitacora
    assert registro.action == "session_rated"
    assert registro.actor_id == estudiante.id
    assert registro.actor_role == "student"
    assert registro.target_type == "session"
    assert registro.target_id == propia.id
    assert registro.detail == {"rating": 4, "previous_rating": None}
    assert registro.ip_address == "127.0.0.1"


async def test_valorar_confirma_una_vez_con_su_bitacora(montar, estudiante):
    propia = conversacion(estudiante)
    base = montar(_BaseDeValoraciones([propia]))

    respuesta = await pedir("PUT", propia.id, 4)

    assert respuesta.status_code == 200, respuesta.text
    assert base.commits == 1, f"la valoración se confirmó {base.commits} veces: {base.orden}"
    assert base.orden.index("bitacora") < base.orden.index("commit"), (
        f"el commit llegó antes que la bitácora: {base.orden}"
    )
    assert base.orden.index("nueva SessionRating") < base.orden.index("commit")


async def test_cambiar_el_valor_anota_el_anterior(montar, estudiante):
    propia = conversacion(estudiante)
    previa = valoracion(propia, 4)
    base = montar(_BaseDeValoraciones([propia], [previa]))

    respuesta = await pedir("PUT", propia.id, 2)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["rating"] == 2
    assert base.todas_las_valoraciones == [previa], "se duplicó la fila en vez de cambiarla"
    assert previa.rating == 2
    assert previa.updated_at > previa.created_at, "no se movió `updated_at`"
    (registro,) = base.bitacora
    assert registro.detail == {"rating": 2, "previous_rating": 4}
    assert base.commits == 1
    assert base.orden.index("bitacora") < base.orden.index("commit")


async def test_repetir_el_mismo_valor_no_escribe_bitacora(montar, estudiante):
    propia = conversacion(estudiante)
    previa = valoracion(propia, 4)
    base = montar(_BaseDeValoraciones([propia], [previa]))

    respuesta = await pedir("PUT", propia.id, 4)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["rating"] == 4
    assert base.bitacora == [], "un clic repetido dejó una fila de bitácora sin cambio"
    assert base.todas_las_valoraciones == [previa]


@pytest.mark.parametrize("metodo", ["GET", "PUT"])
async def test_una_conversacion_oculta_se_puede_valorar(montar, estudiante, metodo):
    oculta = conversacion(estudiante, oculta=True)
    base = montar(_BaseDeValoraciones([oculta], [valoracion(oculta, 3)]))

    respuesta = await pedir(metodo, oculta.id, 5)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["rating"] == (5 if metodo == "PUT" else 3)
    if metodo == "PUT":
        assert base.bitacora[0].detail == {"rating": 5, "previous_rating": 3}
