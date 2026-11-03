"""El ciclo de vida de una conversación, por HTTP, antes y después de `SessionService` (ARQ2-03b).

Qué protege. Crear, listar, leer, finalizar, renombrar, ajustar el check-in y
listar los mensajes de una conversación vivían en `ChatService`, y la partición
de `chat_service.py` los llevó a `SessionService` (cambio `archivos-grandes`).
Esta batería se escribió antes de mover nada y pasa igual antes y después:

- **Solo el dueño lee o cambia una conversación**: una ajena responde 403, y una
  que no existe, 404, en cada operación (también el saludo, el envío y la
  valoración). En ninguno de los dos casos se escribe nada, se llama al modelo ni
  se gasta cupo del límite de llamadas (R-4).
- **El contrato del ciclo de vida**: crear con check-in nace completada; crear con
  otra activa cierra la anterior y lo dice; finalizar dos veces, o ajustar el
  check-in de una terminada, responde 409; un nombre en blanco, 422.
- **Listar devuelve solo las propias.**

Cómo. Se entra por HTTP con la aplicación del router, sustituyendo solo la base
(`get_db`), la cuenta (`require_consent`), el motor (`get_llm_provider`) y el
límite de llamadas, nunca el servicio: las dependencias del router son justo lo
que la separación cambia. La base es un doble en memoria que entiende las
sentencias de los repositorios del ciclo de vida, aplica el índice único
`uq_sessions_user_active` (una sola conversación abierta por estudiante) y falla
con `NotImplementedError` ante cualquier otra cosa. Las respuestas exactas contra
PostgreSQL las fija la red de contratos (`tests/postgres/oro/`).
"""

from __future__ import annotations

import copy
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.exc import IntegrityError
from sqlalchemy.sql.dml import Update

from app.core.database import get_db
from app.middleware.auth import require_consent
from app.models.message import Message
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.models.system_config import SystemConfig
from app.routers import session_router
from tests.support import _entidad, _ordenar, cumple_el_where, make_user
from tests.test_send_message_status import FakeLlm

ESTUDIANTE = make_user()
OTRA = make_user()
COLUMNAS = [c.key for c in Session.__table__.columns]


def _fila(sesion: Session) -> dict:
    return {clave: copy.deepcopy(getattr(sesion, clave, None)) for clave in COLUMNAS}


def conversacion(dueno, *, terminada: bool = False, hace: timedelta = timedelta(hours=1), checkin=None) -> Session:
    ahora = datetime.now(UTC)
    return Session(
        id=uuid.uuid4(),
        user_id=dueno.id,
        started_at=ahora - hace,
        ended_at=ahora if terminada else None,
        topic_hint=None,
        meta=None,
        checkin_opt_in=True,
        checkin_payload=checkin,
        checkin_completed_at=(ahora - hace) if checkin else None,
        avatar_used=False,
        hidden_at=None,
        hidden_reason=None,
    )


class Resultado:
    def __init__(self, filas: list, rowcount: int = 0) -> None:
        self._filas = list(filas)
        self.rowcount = rowcount

    def scalar_one_or_none(self):
        assert len(self._filas) <= 1, f"scalar_one_or_none() con {len(self._filas)} filas"
        return self._filas[0] if self._filas else None

    def scalar_one(self):
        assert len(self._filas) == 1
        return self._filas[0]

    def scalars(self):
        return self

    def all(self):
        return list(self._filas)


class BaseDeConversaciones:
    """La `AsyncSession` de una petición, con `sessions`, `messages` y lo que el ciclo de vida lee."""

    def __init__(self, sesiones: list[Session], mensajes: list[Message] | None = None) -> None:
        self.sesiones = list(sesiones)
        self.mensajes = list(mensajes or [])
        self.pendientes: list = []
        self.escrituras: list[str] = []
        self.commits = 0

    async def execute(self, stmt):
        if isinstance(stmt, Update):
            assert stmt.table.name == Session.__tablename__, f"el doble no aplica un UPDATE de {stmt.table.name}"
            tocadas = [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]
            for sesion in tocadas:
                for columna, valor in stmt._values.items():
                    setattr(sesion, getattr(columna, "key", columna), valor.value)
            self.escrituras.append(f"UPDATE sessions ({len(tocadas)})")
            return Resultado([], rowcount=len(tocadas))
        entidad = _entidad(stmt)
        if entidad is Session:
            return Resultado(_ordenar(stmt, [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]))
        if entidad is Message or (entidad is None and Message.__table__ in stmt.get_final_froms()):
            filas = [m for m in self.mensajes if cumple_el_where(stmt.whereclause, m)]
            if entidad is None:
                return Resultado([len(filas)])  # `select(func.count()).select_from(Message)`
            return Resultado(_ordenar(stmt, filas))
        if entidad in (Preference, SystemConfig, SafetyEvent, SessionRating):
            # Sin preferencias (sin historial), sin configuración, sin eventos y sin valoraciones.
            return Resultado([])
        raise NotImplementedError(f"el doble no sabe servir {stmt}: actualízalo")

    def add(self, objeto) -> None:
        self.pendientes.append(objeto)

    async def flush(self) -> None:
        for objeto in self.pendientes:
            assert isinstance(objeto, Session), f"el doble solo inserta conversaciones, no {type(objeto).__name__}"
            abiertas = [s for s in self.sesiones if s.user_id == objeto.user_id and s.ended_at is None]
            if objeto.ended_at is None and abiertas:
                self.pendientes = []
                raise IntegrityError("INSERT INTO sessions", {}, Exception("uq_sessions_user_active"))
            objeto.id = objeto.id or uuid.uuid4()
            objeto.started_at = objeto.started_at or datetime.now(UTC)
            objeto.avatar_used = bool(objeto.avatar_used)
            self.sesiones.append(objeto)
            self.escrituras.append("INSERT sessions")
        self.pendientes = []

    async def refresh(self, objeto) -> None:
        return None

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.pendientes = []


class Llamadas:
    """Lo que el router le pide a lo que vive fuera de la base: el motor y el límite de llamadas."""

    def __init__(self) -> None:
        self.motores = 0
        self.cupo = 0
        self.llm = FakeLlm()

    async def get_llm_provider(self, db):
        self.motores += 1
        return self.llm, "generic"

    def comprobar_llamada_al_modelo(self, usuario_id) -> None:
        self.cupo += 1


@pytest.fixture
def llamadas(monkeypatch) -> Llamadas:
    registro = Llamadas()
    monkeypatch.setattr(session_router, "get_llm_provider", registro.get_llm_provider)
    monkeypatch.setattr(session_router, "comprobar_llamada_al_modelo", registro.comprobar_llamada_al_modelo)
    return registro


def cliente(base: BaseDeConversaciones, cuenta=ESTUDIANTE) -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(session_router.router, prefix="/api/v1")
    app.dependency_overrides[require_consent] = lambda: cuenta

    async def la_base():
        yield base

    app.dependency_overrides[get_db] = la_base
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


# (nombre, método, ruta bajo /sessions/{id}, cuerpo)
OPERACIONES = [
    ("leer", "GET", "", None),
    ("finalizar", "PATCH", "", {"action": "end"}),
    ("renombrar", "PATCH", "", {"topic_hint": "Mía"}),
    ("ajustar el check-in", "PATCH", "", {"checkin_payload": {"mood": 5}}),
    ("listar mensajes", "GET", "/messages", None),
    ("saludo", "POST", "/greeting", None),
    ("enviar", "POST", "/messages", {"content": "hola"}),
    ("leer la valoración", "GET", "/rating", None),
    ("guardar la valoración", "PUT", "/rating", {"rating": 4}),
]


async def _pedir(c: httpx.AsyncClient, metodo: str, ruta: str, cuerpo) -> httpx.Response:
    return await c.request(metodo, ruta, json=cuerpo) if cuerpo is not None else await c.request(metodo, ruta)


@pytest.mark.parametrize(("nombre", "metodo", "sufijo", "cuerpo"), OPERACIONES, ids=[o[0] for o in OPERACIONES])
async def test_una_conversacion_ajena_responde_403(llamadas, nombre, metodo, sufijo, cuerpo):
    ajena = conversacion(OTRA)
    antes = _fila(ajena)
    base = BaseDeConversaciones([ajena])
    async with cliente(base) as c:
        respuesta = await _pedir(c, metodo, f"/api/v1/sessions/{ajena.id}{sufijo}", cuerpo)

    assert respuesta.status_code == 403, f"{nombre}: {respuesta.status_code} {respuesta.text}"
    assert respuesta.json() == {"detail": "Acceso denegado"}
    assert _fila(ajena) == antes, f"{nombre}: la conversación ajena cambió"
    assert base.escrituras == [], f"{nombre}: se escribió {base.escrituras}"
    assert llamadas.llm.calls == [], f"{nombre}: se llamó al modelo"
    assert llamadas.cupo == 0, f"{nombre}: se gastó cupo del límite de llamadas"


@pytest.mark.parametrize(("nombre", "metodo", "sufijo", "cuerpo"), OPERACIONES, ids=[o[0] for o in OPERACIONES])
async def test_una_conversacion_inexistente_responde_404(llamadas, nombre, metodo, sufijo, cuerpo):
    base = BaseDeConversaciones([conversacion(ESTUDIANTE)])
    async with cliente(base) as c:
        respuesta = await _pedir(c, metodo, f"/api/v1/sessions/{uuid.uuid4()}{sufijo}", cuerpo)

    assert respuesta.status_code == 404, f"{nombre}: {respuesta.status_code} {respuesta.text}"
    assert respuesta.json() == {"detail": "Sesión no encontrada"}
    assert base.escrituras == [], f"{nombre}: se escribió {base.escrituras}"
    assert llamadas.llm.calls == [], f"{nombre}: se llamó al modelo"
    assert llamadas.cupo == 0, f"{nombre}: se gastó cupo del límite de llamadas"


async def test_listar_devuelve_solo_las_propias(llamadas):
    propias = [conversacion(ESTUDIANTE, terminada=True, hace=timedelta(days=2)), conversacion(ESTUDIANTE)]
    base = BaseDeConversaciones([*propias, conversacion(OTRA), conversacion(OTRA, terminada=True)])
    async with cliente(base) as c:
        respuesta = await c.get("/api/v1/sessions")

    assert respuesta.status_code == 200, respuesta.text
    # La más reciente primero, como la barra lateral.
    assert [s["id"] for s in respuesta.json()] == [str(propias[1].id), str(propias[0].id)]


async def test_crear_con_checkin_nace_completada(llamadas):
    base = BaseDeConversaciones([])
    async with cliente(base) as c:
        respuesta = await c.post("/api/v1/sessions", json={"checkin_payload": {"mood": 6, "focus": ["Academico"]}})

    assert respuesta.status_code == 201, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["checkin_completed_at"] is not None
    assert cuerpo["previous_session_closed"] is False
    (creada,) = base.sesiones
    assert creada.checkin_payload == {"mood": 6, "focus": ["Academico"]}
    assert creada.checkin_completed_at is not None
    assert creada.user_id == ESTUDIANTE.id


async def test_crear_cierra_la_conversacion_activa_anterior(llamadas):
    anterior = conversacion(ESTUDIANTE)
    base = BaseDeConversaciones([anterior])
    async with cliente(base) as c:
        respuesta = await c.post("/api/v1/sessions")

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["previous_session_closed"] is True
    assert anterior.ended_at is not None, "la conversación activa anterior no se cerró"
    nueva = next(s for s in base.sesiones if s.id != anterior.id)
    assert nueva.ended_at is None and str(nueva.id) == respuesta.json()["id"]


async def test_finalizar_dos_veces_responde_409(llamadas):
    terminada = conversacion(ESTUDIANTE, terminada=True)
    antes = _fila(terminada)
    base = BaseDeConversaciones([terminada])
    async with cliente(base) as c:
        respuesta = await c.patch(f"/api/v1/sessions/{terminada.id}", json={"action": "end"})

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json() == {"detail": "Sesión finalizada"}
    assert _fila(terminada) == antes


async def test_ajustar_el_checkin_de_una_terminada_responde_409(llamadas):
    terminada = conversacion(ESTUDIANTE, terminada=True, checkin={"mood": 3})
    antes = _fila(terminada)
    base = BaseDeConversaciones([terminada])
    async with cliente(base) as c:
        respuesta = await c.patch(f"/api/v1/sessions/{terminada.id}", json={"checkin_payload": {"mood": 8}})

    assert respuesta.status_code == 409, respuesta.text
    assert _fila(terminada) == antes


async def test_un_nombre_en_blanco_responde_422(llamadas):
    abierta = conversacion(ESTUDIANTE)
    antes = _fila(abierta)
    base = BaseDeConversaciones([abierta])
    async with cliente(base) as c:
        respuesta = await c.patch(f"/api/v1/sessions/{abierta.id}", json={"topic_hint": "   "})

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json() == {"detail": "El nombre no puede quedar vacío"}
    assert _fila(abierta) == antes


async def test_las_operaciones_propias_pasan(llamadas):
    """El control de las baterías de arriba: con la conversación propia, cada operación del ciclo de vida responde."""
    abierta = conversacion(ESTUDIANTE, checkin={"mood": 3})
    base = BaseDeConversaciones([abierta])
    async with cliente(base) as c:
        leida = await c.get(f"/api/v1/sessions/{abierta.id}")
        mensajes = await c.get(f"/api/v1/sessions/{abierta.id}/messages")
        renombrada = await c.patch(f"/api/v1/sessions/{abierta.id}", json={"topic_hint": "  Mi semana  "})
        ajustada = await c.patch(f"/api/v1/sessions/{abierta.id}", json={"checkin_payload": {"mood": 7}})
        finalizada = await c.patch(f"/api/v1/sessions/{abierta.id}", json={"action": "end"})

    assert [r.status_code for r in (leida, mensajes, renombrada, ajustada, finalizada)] == [200] * 5
    assert mensajes.json() == []
    assert abierta.topic_hint == "Mi semana"
    # El ajuste guarda el check-in como lo valida el esquema, con las claves que no llegaron en `None`.
    assert abierta.checkin_payload["mood"] == 7
    assert abierta.meta["checkin_original"] == {"mood": 3}
    assert abierta.ended_at is not None


# Las rutas del ciclo de vida, que nunca llaman al modelo (ARQ2-03b). Hasta el 2026-11-03
# `session_router._get_chat_service` construía el proveedor también para ellas: una
# consulta a `system_config` y un cliente del adaptador por petición, para nada.
RUTAS_SIN_MODELO = [
    ("crear", "POST", "/api/v1/sessions", None),
    ("listar", "GET", "/api/v1/sessions", None),
    ("leer", "GET", "/api/v1/sessions/{id}", None),
    ("cambiar", "PATCH", "/api/v1/sessions/{id}", {"topic_hint": "Mía"}),
    ("listar mensajes", "GET", "/api/v1/sessions/{id}/messages", None),
]


@pytest.mark.parametrize(("nombre", "metodo", "ruta", "cuerpo"), RUTAS_SIN_MODELO, ids=[r[0] for r in RUTAS_SIN_MODELO])
async def test_las_rutas_sin_modelo_no_construyen_el_proveedor(llamadas, nombre, metodo, ruta, cuerpo):
    propia = conversacion(ESTUDIANTE)
    base = BaseDeConversaciones([propia])
    async with cliente(base) as c:
        respuesta = await _pedir(c, metodo, ruta.format(id=propia.id), cuerpo)

    assert respuesta.status_code in (200, 201), f"{nombre}: {respuesta.status_code} {respuesta.text}"
    assert llamadas.motores == 0, f"{nombre}: la ruta construyó el proveedor del modelo ({llamadas.motores} veces)"


async def test_el_saludo_y_el_envio_construyen_el_proveedor(llamadas):
    """El control de la de arriba: las dos rutas que sí llaman al modelo lo construyen, una vez por petición."""
    propia = conversacion(ESTUDIANTE, checkin={"mood": 4})
    base = BaseDeConversaciones([propia])
    async with cliente(base) as c:
        saludo = await c.post(f"/api/v1/sessions/{propia.id}/greeting")
        tras_el_saludo = llamadas.motores
        envio = await c.post(f"/api/v1/sessions/{propia.id}/messages", json={"content": "hola"})

    assert saludo.status_code == 200, saludo.text
    assert envio.status_code == 200, envio.text
    assert (tras_el_saludo, llamadas.motores) == (1, 2)
    assert len(llamadas.llm.calls) == 2, "el saludo y el envío llaman al modelo una vez cada uno"
