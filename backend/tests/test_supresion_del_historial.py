"""El derecho de supresión del historial: `DELETE /users/me/messages` exige confirmación.

Qué protege. Ajustes → «Mis datos» ofrece «Borrar todas mis conversaciones»
(cambio `sesion-y-cabeceras`, D11), y la ruta que está detrás borra todas las
sesiones de la cuenta con sus mensajes. Hasta el 2026-10-17 la ruta no pedía
nada: cualquier petición autenticada, de un cliente con un fallo o de un
`curl`, vaciaba el historial entero de una cuenta. Ahora exige en el cuerpo
`{"confirmation": "CONFIRMAR"}`, como `DELETE /users/me` exige «ELIMINAR», y
responde 422 sin borrar nada si falta o no coincide.

Lo que tiene que seguir siendo verdad con la confirmación, y lo que la
interfaz promete al estudiante:

- **Se borran las conversaciones** y lo que cae con ellas, y la respuesta dice
  cuántas fueron (`affected_sessions`) y cuántos mensajes.
- **Se conservan la cuenta, las preferencias, el consentimiento y los avisos de
  seguridad.** Esto último lo hace la base (`safety_events.session_id` es
  `ON DELETE SET NULL`); lo que se prueba aquí es que el servidor no toca esas
  tablas: la única sentencia de borrado es la de `sessions`.
- **Queda constancia**: una fila `user_messages_hard_delete` con los recuentos,
  escrita en la misma transacción que el borrado, sin ningún texto de las
  conversaciones.

Las peticiones atraviesan `app.main.app` entera, con una sesión de base de datos
en memoria que guarda las sentencias que recibe y el orden en que se escribe y
se confirma.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from app.core.database import get_db
from app.main import app
from app.middleware.auth import get_current_user
from app.models.audit_log import AuditLog
from app.models.user import User
from tests.support import make_user

URL = "/api/v1/users/me/messages"

# Tablas que la supresión NO puede tocar: la cuenta y todo lo que el estudiante
# conserva. Los mensajes caen con sus sesiones por la base, pero el servidor
# solo los cuenta (SELECT); no los borra a mano.
TABLAS_QUE_SE_CONSERVAN = ("users", "preferences", "consents", "safety_events", "audit_logs")


class _Resultado:
    def __init__(self, filas: list[Any] | None = None, escalar: Any = None) -> None:
        self._filas = filas or []
        self._escalar = escalar

    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list[Any]:
        return list(self._filas)

    def scalar(self) -> Any:
        return self._escalar


class _BaseDeConversaciones:
    """Una sesión de base de datos con `n_sesiones` conversaciones y `n_mensajes` mensajes."""

    def __init__(self, n_sesiones: int, n_mensajes: int) -> None:
        self.ids = [uuid.uuid4() for _ in range(n_sesiones)]
        self.n_mensajes = n_mensajes
        self.sentencias: list[str] = []
        self.filas_de_bitacora: list[AuditLog] = []
        # El orden de lo que pasó, para comprobar que la bitácora y el borrado
        # van en la misma transacción: todo antes del único `commit`.
        self.orden: list[str] = []

    async def execute(self, stmt: Any) -> _Resultado:
        sql = str(stmt).lower()
        self.sentencias.append(sql)
        if sql.startswith("delete"):
            self.orden.append("borrar")
            return _Resultado()
        if "count(" in sql:
            return _Resultado(escalar=self.n_mensajes)
        return _Resultado(filas=self.ids)

    def add(self, obj: Any) -> None:
        if isinstance(obj, AuditLog):
            self.filas_de_bitacora.append(obj)
            self.orden.append("bitacora")

    async def flush(self) -> None:
        pass

    async def refresh(self, obj: Any) -> None:
        pass

    async def commit(self) -> None:
        self.orden.append("commit")

    async def rollback(self) -> None:
        self.orden.append("rollback")


@pytest.fixture
def base() -> Iterator[_BaseDeConversaciones]:
    """Tres conversaciones y siete mensajes; la aplicación entera usa esta sesión."""
    db = _BaseDeConversaciones(n_sesiones=3, n_mensajes=7)
    app.dependency_overrides[get_db] = lambda: db
    try:
        yield db
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)


async def _suprimir(cuenta: User, **peticion: Any) -> httpx.Response:
    app.dependency_overrides[get_current_user] = lambda: cuenta
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.request("DELETE", URL, **peticion)


@pytest.mark.parametrize(
    "peticion",
    [
        pytest.param({}, id="sin cuerpo"),
        pytest.param({"json": {}}, id="cuerpo vacío"),
        pytest.param({"json": {"confirmation": ""}}, id="palabra vacía"),
        pytest.param({"json": {"confirmation": "confirmar"}}, id="en minúsculas"),
        pytest.param({"json": {"confirmation": "CONFIRMAR "}}, id="con un espacio de más"),
        pytest.param({"json": {"confirmation": "ELIMINAR"}}, id="la palabra de borrar la cuenta"),
        pytest.param({"json": {"confirmacion": "CONFIRMAR"}}, id="con otro nombre de campo"),
    ],
)
async def test_sin_confirmacion_no_se_borra_nada(base, peticion):
    respuesta = await _suprimir(make_user(), **peticion)

    assert respuesta.status_code == 422, (
        f"sin la palabra exacta la ruta respondió {respuesta.status_code}: {respuesta.text}"
    )
    assert base.sentencias == [], "la ruta consultó o borró algo sin que nadie confirmara"
    assert base.filas_de_bitacora == [], "se dejó constancia de un borrado que no ocurrió"
    assert "commit" not in base.orden


async def test_con_confirmacion_borra_las_conversaciones_y_conserva_la_cuenta(base):
    respuesta = await _suprimir(make_user(), json={"confirmation": "CONFIRMAR"})

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"affected_sessions": 3, "deleted_messages": 7}
    borrados = [s for s in base.sentencias if s.startswith("delete")]
    assert len(borrados) == 1, f"debía haber un solo borrado, el de las sesiones: {borrados}"
    assert borrados[0].startswith("delete from sessions"), borrados[0]
    for sentencia in base.sentencias:
        for tabla in TABLAS_QUE_SE_CONSERVAN:
            assert f"from {tabla}" not in sentencia and f"into {tabla}" not in sentencia, (
                f"la supresión tocó «{tabla}», que el estudiante conserva: {sentencia}"
            )


async def test_deja_su_fila_en_la_bitacora(base):
    cuenta = make_user()

    respuesta = await _suprimir(cuenta, json={"confirmation": "CONFIRMAR"})

    assert respuesta.status_code == 200, respuesta.text
    (fila,) = base.filas_de_bitacora
    assert fila.action == "user_messages_hard_delete"
    assert fila.actor_id == cuenta.id
    assert fila.actor_role == "student"
    assert fila.target_type == "user"
    assert fila.target_id == cuenta.id
    # Solo los recuentos: ningún texto de las conversaciones.
    assert fila.detail == {"sessions_deleted": 3, "messages_deleted": 7}
    # Y en la misma transacción que el borrado: todo antes del único commit.
    assert base.orden == ["borrar", "bitacora", "commit"], base.orden


async def test_sin_conversaciones_responde_cero_y_deja_constancia(base):
    base.ids = []
    base.n_mensajes = 0

    respuesta = await _suprimir(make_user(), json={"confirmation": "CONFIRMAR"})

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"affected_sessions": 0, "deleted_messages": 0}
    (fila,) = base.filas_de_bitacora
    assert fila.detail == {"sessions_deleted": 0, "messages_deleted": 0}


@pytest.mark.parametrize("rol", ["admin", "clinical_reviewer"])
async def test_el_personal_no_suprime_historiales(base, rol):
    """La ruta es del estudiante sobre lo suyo. Una cuenta de personal no tiene conversaciones que borrar."""
    respuesta = await _suprimir(make_user(role=rol), json={"confirmation": "CONFIRMAR"})

    assert respuesta.status_code == 403
    assert base.sentencias == []
    assert base.filas_de_bitacora == []
