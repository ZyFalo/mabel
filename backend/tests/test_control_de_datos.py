"""El control de datos del estudiante: cada acción y su rastro, en una sola transacción (A-4).

Qué protege. Las cinco rutas de `data_control_router.py` —apagar y encender el
historial, ocultar una conversación, borrarla y borrarlas todas— ejercen el
derecho de supresión (Ley 1581, art. 8): la acción, la preferencia
`save_history` cuando la acción la cambia y la fila de bitácora tienen que
confirmarse juntas, con un único `commit()` posterior a la bitácora (D-12). Si
algo falla antes, nada de eso persiste. Hasta el 2026-11-03 el router hacía el
commit, y mutaba la preferencia a mano para esquivar el commit escondido de
`PreferenceRepository.update`; ahora el dueño de la transacción es
`HistoryService` (cambio `capas-y-transacciones`, decisión 8).

Dos piezas:

- **Por HTTP** (`app.main.app` entera, con la sesión de base de datos y la
  identidad sustituidas): las respuestas, la fila de bitácora y el único commit
  tras ella. Se escribieron antes del traslado y pasaban contra el router de
  entonces, así que fijan que nada de lo que se ve cambió.
- **En el servicio**: los cinco métodos de flujo confirman ellos mismos, sin que
  nadie más lo haga.
"""

from __future__ import annotations

import ast
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from sqlalchemy.sql.dml import Delete, Update

from app.core.database import get_db
from app.main import app
from app.middleware.auth import get_current_user
from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.message import Message
from app.models.preference import Preference
from app.models.session import Session
from app.services.history_service import HistoryService
from tests.support import FakeAsyncSession, FakeResult, _entidad, cumple_el_where, make_user

ANTES = datetime(2026, 10, 1, 12, 0, tzinfo=UTC)
YA_OCULTA = datetime(2026, 10, 20, 9, 0, tzinfo=UTC)


class _BaseDeControl(FakeAsyncSession):
    """La sesión de base de datos del estudiante: sus conversaciones, su preferencia y su consentimiento.

    Aplica los `DELETE` y `UPDATE` de `sessions` evaluando su WHERE, sirve la
    preferencia y cuenta mensajes, y anota en `orden` lo que se escribe y cuándo
    se confirma.
    """

    def __init__(self, *, sesiones: list[Session], preferencia: Preference | None, n_mensajes: int, **kwargs) -> None:
        super().__init__(sesiones=sesiones, **kwargs)
        self.preferencia = preferencia
        self.n_mensajes = n_mensajes
        self.orden: list[str] = []

    async def execute(self, stmt: Any) -> Any:
        if isinstance(stmt, Delete) and stmt.table.name == "sessions":
            borradas = [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]
            self.sesiones = [s for s in self.sesiones if s not in borradas]
            self.orden.append("borrar")
            return SimpleNamespace(rowcount=len(borradas))
        if isinstance(stmt, Update) and stmt.table.name == "sessions":
            tocadas = [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]
            for sesion in tocadas:
                sesion.hidden_at = datetime.now(UTC)
                sesion.hidden_reason = "user_toggle_off"
            self.orden.append("ocultar")
            return SimpleNamespace(rowcount=len(tocadas))
        if "count(" in str(stmt).lower():
            return SimpleNamespace(scalar=lambda: self.n_mensajes)
        entidad = _entidad(stmt)
        if entidad is Preference:
            return FakeResult([self.preferencia] if self.preferencia is not None else [])
        if entidad is Message:
            return FakeResult([uuid.uuid4() for _ in range(self.n_mensajes)])
        if entidad is Session and len(stmt.column_descriptions) == 1 and stmt.column_descriptions[0]["name"] == "id":
            return FakeResult([s.id for s in self.sesiones if cumple_el_where(stmt.whereclause, s)])
        return await super().execute(stmt)

    def add(self, obj: Any) -> None:
        super().add(obj)
        if isinstance(obj, AuditLog):
            self.orden.append("bitacora")

    async def flush(self) -> None:
        await super().flush()
        self.orden.append("flush")

    async def commit(self) -> None:
        await super().commit()
        self.orden.append("commit")

    async def delete(self, obj: Any) -> None:
        await super().delete(obj)
        if isinstance(obj, Session):
            self.sesiones = [s for s in self.sesiones if s is not obj]
            self.orden.append("borrar")


def _sesion(dueno: uuid.UUID, *, oculta: bool = False) -> Session:
    return Session(
        id=uuid.uuid4(),
        user_id=dueno,
        started_at=ANTES,
        hidden_at=YA_OCULTA if oculta else None,
        hidden_reason="user_per_session" if oculta else None,
    )


def _consentimiento(dueno: uuid.UUID, alcance: str) -> Consent:
    return Consent(id=uuid.uuid4(), user_id=dueno, scope=alcance, accepted_at=ANTES, consent_version_id=uuid.uuid4())


def montar(
    *, alcance: str = "uso_mejora_anon", save_history: bool | None = True, oculta: bool = False
) -> SimpleNamespace:
    """Un estudiante con dos conversaciones suyas (la primera, oculta si se pide), una ajena y siete mensajes."""
    alumno = make_user()
    suya, otra = _sesion(alumno.id, oculta=oculta), _sesion(alumno.id)
    ajena = _sesion(uuid.uuid4())
    preferencia = None if save_history is None else Preference(user_id=alumno.id, save_history=save_history)
    db = _BaseDeControl(
        users=[alumno],
        sesiones=[suya, otra, ajena],
        preferencia=preferencia,
        n_mensajes=7,
        consentimientos=[_consentimiento(alumno.id, alcance)],
    )
    return SimpleNamespace(alumno=alumno, db=db, suya=suya, otra=otra, ajena=ajena, preferencia=preferencia)


@pytest.fixture
def con_la_app() -> Iterator:
    def _con(h: SimpleNamespace) -> SimpleNamespace:
        app.dependency_overrides[get_db] = lambda: h.db
        app.dependency_overrides[get_current_user] = lambda: h.alumno
        return h

    try:
        yield _con
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)


async def pedir(metodo: str, ruta: str, **kwargs) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.request(metodo, f"/api/v1{ruta}", **kwargs)


def _una_vez_tras_la_bitacora(db: _BaseDeControl) -> None:
    assert db.commit_count == 1, f"la acción se confirmó {db.commit_count} veces: {db.orden}"
    assert db.orden.index("bitacora") < db.orden.index("commit"), f"el commit llegó antes que la bitácora: {db.orden}"


# ---------------------------------------------------------------------------
# Por HTTP: lo que se ve no cambia
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(("alcance", "comportamiento"), [("solo_uso", "hard_delete"), ("uso_mejora_anon", "soft_hide")])
async def test_apagar_el_historial_confirma_una_vez_tras_la_bitacora(con_la_app, alcance, comportamiento):
    h = con_la_app(montar(alcance=alcance))

    respuesta = await pedir("POST", "/users/me/history/toggle-off")

    assert respuesta.status_code == 200, respuesta.text
    afectadas = 2
    mensajes = 7 if comportamiento == "hard_delete" else 0
    assert respuesta.json() == {
        "behavior": comportamiento,
        "affected_sessions": afectadas,
        "deleted_messages": mensajes,
    }
    (fila,) = h.db.audit_rows
    assert fila.action == "history_toggle_off"
    assert (fila.actor_id, fila.actor_role, fila.target_type, fila.target_id) == (
        h.alumno.id,
        "student",
        "user",
        h.alumno.id,
    )
    assert fila.detail == {
        "behavior": comportamiento,
        "scope": alcance,
        "affected_sessions": afectadas,
        "deleted_messages": mensajes,
    }
    assert fila.ip_address == "127.0.0.1"
    _una_vez_tras_la_bitacora(h.db)
    assert h.ajena in h.db.sesiones and h.ajena.hidden_at is None, "se tocó la conversación de otra persona"


async def test_apagar_el_historial_guarda_la_preferencia(con_la_app):
    h = con_la_app(montar(save_history=True))

    respuesta = await pedir("POST", "/users/me/history/toggle-off")

    assert respuesta.status_code == 200, respuesta.text
    assert h.preferencia.save_history is False, "el historial se apagó y la preferencia sigue encendida"
    assert h.db.orden.index("commit") > h.db.orden.index("bitacora")


async def test_apagar_el_historial_sin_preferencias_no_las_crea(con_la_app):
    h = con_la_app(montar(save_history=None))

    respuesta = await pedir("POST", "/users/me/history/toggle-off")

    assert respuesta.status_code == 200, respuesta.text
    assert not [o for o in h.db.added if isinstance(o, Preference)], "se crearon preferencias que nunca existieron"


async def test_encender_el_historial_confirma_una_vez_tras_la_bitacora(con_la_app):
    h = con_la_app(montar(save_history=False))

    respuesta = await pedir("POST", "/users/me/history/toggle-on")

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True}
    assert h.preferencia.save_history is True
    (fila,) = h.db.audit_rows
    assert fila.action == "history_toggle_on"
    assert fila.detail == {}
    assert fila.target_id == h.alumno.id
    _una_vez_tras_la_bitacora(h.db)
    # Encender no des-oculta nada (es de un solo sentido).
    assert all(s.hidden_at is None for s in h.db.sesiones)


async def test_ocultar_una_sesion_confirma_una_vez_tras_la_bitacora(con_la_app):
    h = con_la_app(montar())

    respuesta = await pedir("PATCH", f"/sessions/{h.suya.id}/hide")

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True, "changed": True}
    assert h.suya.hidden_at is not None and h.suya.hidden_reason == "user_per_session"
    assert h.otra.hidden_at is None
    (fila,) = h.db.audit_rows
    assert fila.action == "session_hidden"
    assert (fila.target_type, fila.target_id) == ("session", h.suya.id)
    assert fila.detail == {"reason": "user_per_session"}
    _una_vez_tras_la_bitacora(h.db)


async def test_ocultar_una_sesion_ya_oculta_no_escribe_bitacora(con_la_app):
    h = con_la_app(montar(oculta=True))

    respuesta = await pedir("PATCH", f"/sessions/{h.suya.id}/hide")

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True, "changed": False}
    assert h.db.audit_rows == [], "un doble clic dejó una fila de bitácora sin cambio de estado"
    assert h.suya.hidden_at == YA_OCULTA, "se volvió a escribir la hora en que se ocultó"


async def test_borrar_una_sesion_confirma_una_vez_tras_la_bitacora(con_la_app):
    h = con_la_app(montar())

    respuesta = await pedir("DELETE", f"/sessions/{h.suya.id}")

    assert respuesta.status_code == 204, respuesta.text
    assert respuesta.content == b""
    assert h.suya not in h.db.sesiones
    assert h.otra in h.db.sesiones and h.ajena in h.db.sesiones
    (fila,) = h.db.audit_rows
    assert fila.action == "session_deleted_hard"
    assert (fila.target_type, fila.target_id) == ("session", h.suya.id)
    assert fila.detail == {"messages_deleted": 7}
    _una_vez_tras_la_bitacora(h.db)
    assert h.db.orden.index("borrar") < h.db.orden.index("bitacora")


async def test_borrar_todas_las_sesiones_confirma_una_vez_tras_la_bitacora(con_la_app):
    h = con_la_app(montar())

    respuesta = await pedir("DELETE", "/users/me/messages", json={"confirmation": "CONFIRMAR"})

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"affected_sessions": 2, "deleted_messages": 7}
    assert h.db.sesiones == [h.ajena], "no se borraron todas las suyas, o se borró una ajena"
    (fila,) = h.db.audit_rows
    assert fila.action == "user_messages_hard_delete"
    assert fila.detail == {"sessions_deleted": 2, "messages_deleted": 7}
    _una_vez_tras_la_bitacora(h.db)


@pytest.mark.parametrize("cual", ["ajena", "inexistente"])
@pytest.mark.parametrize(("metodo", "accion"), [("PATCH", "hide"), ("DELETE", "")])
async def test_una_sesion_ajena_o_inexistente_no_escribe_nada(con_la_app, cual, metodo, accion):
    h = con_la_app(montar())
    sesion_id = h.ajena.id if cual == "ajena" else uuid.uuid4()
    ruta = f"/sessions/{sesion_id}" + (f"/{accion}" if accion else "")

    respuesta = await pedir(metodo, ruta)

    codigo, texto = (403, "Acceso denegado") if cual == "ajena" else (404, "Sesión no encontrada")
    assert respuesta.status_code == codigo, respuesta.text
    assert respuesta.json() == {"detail": texto}
    assert h.db.audit_rows == []
    assert h.db.commit_count == 0
    assert h.ajena in h.db.sesiones and h.ajena.hidden_at is None


# Las cinco respuestas, exactamente como las recibía el cliente antes del traslado.
_RESPUESTAS = {
    "apagar": ("POST", "/users/me/history/toggle-off", {}, 200),
    "encender": ("POST", "/users/me/history/toggle-on", {}, 200),
    "ocultar": ("PATCH", "/sessions/{suya}/hide", {}, 200),
    "borrar": ("DELETE", "/sessions/{suya}", {}, 204),
    "borrar todas": ("DELETE", "/users/me/messages", {"json": {"confirmation": "CONFIRMAR"}}, 200),
}
_CUERPOS = {
    "apagar": {"behavior": "soft_hide", "affected_sessions": 2, "deleted_messages": 0},
    "encender": {"ok": True},
    "ocultar": {"ok": True, "changed": True},
    "borrar": None,
    "borrar todas": {"affected_sessions": 2, "deleted_messages": 7},
}


@pytest.mark.parametrize("accion", list(_RESPUESTAS))
async def test_las_respuestas_no_cambian(con_la_app, accion):
    h = con_la_app(montar())
    metodo, ruta, extra, codigo = _RESPUESTAS[accion]

    respuesta = await pedir(metodo, ruta.format(suya=h.suya.id), **extra)

    assert respuesta.status_code == codigo, respuesta.text
    if _CUERPOS[accion] is None:
        assert respuesta.content == b""
    else:
        assert respuesta.json() == _CUERPOS[accion]


# ---------------------------------------------------------------------------
# En el servicio: el dueño de la transacción
# ---------------------------------------------------------------------------


async def test_apagar_el_historial_lo_confirma_el_servicio():
    h = montar(alcance="solo_uso")

    resultado = await HistoryService(h.db).turn_history_off(h.alumno.id, ip="10.0.0.1")

    assert resultado == {"behavior": "hard_delete", "affected_sessions": 2, "deleted_messages": 7}
    assert h.preferencia.save_history is False
    assert h.db.audit_rows[0].ip_address == "10.0.0.1"
    _una_vez_tras_la_bitacora(h.db)


async def test_encender_el_historial_lo_confirma_el_servicio():
    h = montar(save_history=False)

    assert await HistoryService(h.db).turn_history_on(h.alumno.id, ip=None) == {"ok": True}

    assert h.preferencia.save_history is True
    _una_vez_tras_la_bitacora(h.db)


async def test_ocultar_lo_confirma_el_servicio():
    h = montar()

    assert await HistoryService(h.db).hide(h.suya.id, h.alumno.id, ip=None) == {"ok": True, "changed": True}

    _una_vez_tras_la_bitacora(h.db)


async def test_borrar_una_sesion_lo_confirma_el_servicio():
    h = montar()

    await HistoryService(h.db).delete_session(h.suya.id, h.alumno.id, ip=None)

    assert h.suya not in h.db.sesiones
    _una_vez_tras_la_bitacora(h.db)


async def test_borrar_todas_lo_confirma_el_servicio():
    h = montar()

    resultado = await HistoryService(h.db).delete_all_sessions(h.alumno.id, ip=None)

    assert resultado == {"affected_sessions": 2, "deleted_messages": 7}
    _una_vez_tras_la_bitacora(h.db)


async def test_un_fallo_en_la_bitacora_no_confirma_la_accion(monkeypatch):
    """Si la fila de bitácora no se puede escribir, el borrado no se confirma (D-12)."""
    from app.services import history_service

    async def falla(*args, **kwargs):
        raise RuntimeError("la bitácora no está disponible")

    monkeypatch.setattr(history_service, "audit_log_action", falla)
    h = montar()

    with pytest.raises(RuntimeError):
        await HistoryService(h.db).delete_session(h.suya.id, h.alumno.id, ip=None)

    assert h.db.commit_count == 0


def test_el_router_ya_no_toca_la_preferencia_ni_la_bitacora():
    """El atajo que esquivaba el commit de `PreferenceRepository.update` ya no hace falta.

    Se lee el AST del router (no su texto, que puede nombrarlos en un comentario).
    """
    from app.routers import data_control_router

    arbol = ast.parse(Path(data_control_router.__file__).read_text(encoding="utf-8"))
    asigna_la_preferencia = [
        n
        for n in ast.walk(arbol)
        if isinstance(n, ast.Assign | ast.AugAssign)
        for destino in (n.targets if isinstance(n, ast.Assign) else [n.target])
        if isinstance(destino, ast.Attribute) and destino.attr == "save_history"
    ]
    nombra_la_bitacora = [n for n in ast.walk(arbol) if isinstance(n, ast.Name) and n.id == "audit_log_action"]
    assert not asigna_la_preferencia, "el router vuelve a mutar la preferencia a mano"
    assert not nombra_la_bitacora, "el router vuelve a escribir la bitácora"
