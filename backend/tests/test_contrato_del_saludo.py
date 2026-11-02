"""El saludo tiene un contrato de respuesta declarado (ARQ2-01).

Qué protege. `POST /sessions/{id}/greeting` no declaraba `response_model`: el
router devolvía un diccionario armado a mano, y `created_at` salía en dos
formatos según el historial. Con él, `str(msg.created_at)` —«2026-09-26
13:05:00+00:00», con un espacio en medio—; sin él, `isoformat()`
—«2026-09-26T13:05:00+00:00»—. El cliente parseaba los dos porque `new Date()`
es tolerante, pero nada decía qué forma tenía la respuesta, y las dos ramas ya
habían divergido. Es lo que pasa con un contrato implícito.

Cómo lo mira. Por HTTP, con una aplicación mínima que solo monta
`session_router`, como `test_send_message_status.py`: el formato es lo que sale
por la red, no lo que devuelve el servicio. Y en el esquema OpenAPI, que es
donde el contrato queda declarado y de donde saldrán los tipos del cliente
(ARQ2-05).

Desde el cambio `saludo-con-latido` (2026-10-17), la respuesta es un stream de
eventos con latido, y el `GreetingResponse` viaja en su único evento: el
contrato es el mismo, dentro del stream (`evento_del_saludo`).

Montaje sin base de datos, como el resto de la suite. El `ChatService` es el
real; los repositorios, dobles mínimos. El de mensajes rellena `id` y
`created_at` al crear, que es lo que haría la base con sus valores por defecto:
sin eso, el saludo guardado saldría con los dos a `None` y la prueba del
formato no mediría nada.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI

from app.middleware.auth import require_consent
from app.models.message import Message
from app.models.session import Session
from app.routers import session_router
from app.services.chat_service import ChatService
from tests.support import FakeAsyncSession, evento_del_saludo, make_user

# ISO 8601 con fecha y hora separadas por «T» y con zona: lo que el cliente
# puede leer sin adivinar. El formato de `str(datetime)` —con un espacio— NO
# lo cumple, y es justo lo que salía con el historial encendido.
ISO_8601 = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})")

TOKENS = ["Hola, ", "qué bueno verte por aquí."]
CHECKIN = {"mood": 6, "energy": 3}


def _forma(fecha: str) -> str:
    """La forma de una fecha serializada, sin sus cifras ni sus fracciones de segundo.

    Dos fechas del mismo formato tienen la misma forma aunque sean de
    instantes distintos. Las fracciones se quitan porque un serializador puede
    omitirlas cuando valen cero, y eso no es otro formato.
    """
    return re.sub(r"\.d+", "", re.sub(r"\d", "d", fecha))


class RepoDeSesiones:
    def __init__(self, sesion: Session) -> None:
        self.sesion = sesion
        self.db = FakeAsyncSession()

    async def get_by_id(self, session_id, include_hidden: bool = False):
        return self.sesion if session_id == self.sesion.id else None

    async def fusionar_meta(self, session_id, aplicar):
        """Sin historial, el saludo deja su marca en `meta` (`test_saludo_sin_historial.py`)."""
        self.sesion.meta = aplicar(dict(self.sesion.meta or {}), self.sesion)
        return self.sesion


class RepoDeMensajes:
    """Los mensajes de la conversación, con los valores que pondría la base al guardar."""

    def __init__(self, guardados: list[Message] | None = None) -> None:
        self.guardados: list[Message] = list(guardados or [])
        self.db = FakeAsyncSession()

    async def list_by_session(self, session_id):
        return [m for m in self.guardados if m.session_id == session_id]

    async def create(self, **campos) -> Message:
        mensaje = Message(id=uuid.uuid4(), created_at=datetime.now(UTC), **campos)
        self.guardados.append(mensaje)
        return mensaje


class RepoDePreferencias:
    def __init__(self, save_history: bool) -> None:
        self.prefs = SimpleNamespace(save_history=save_history, checkin_enabled=True)

    async def get_by_user_id(self, user_id):
        return self.prefs


class ModeloFijo:
    model_name = "modelo-de-prueba"

    def __init__(self) -> None:
        self.llamadas = 0

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.llamadas += 1
        for token in TOKENS:
            yield token


def montar(*, save_history: bool, terminada: bool = False, con_mensajes: bool = False) -> SimpleNamespace:
    usuario = make_user()
    ahora = datetime.now(UTC)
    sesion = Session(
        id=uuid.uuid4(),
        user_id=usuario.id,
        started_at=ahora,
        ended_at=ahora if terminada else None,
        topic_hint=None,
        meta=None,
        checkin_opt_in=True,
        checkin_payload=CHECKIN,
        checkin_completed_at=ahora,
        avatar_used=False,
        hidden_at=None,
    )
    previos = (
        [Message(id=uuid.uuid4(), session_id=sesion.id, role="user", content="hola", created_at=ahora)]
        if con_mensajes
        else []
    )
    mensajes = RepoDeMensajes(previos)
    modelo = ModeloFijo()
    servicio = ChatService(
        session_repo=RepoDeSesiones(sesion),
        message_repo=mensajes,
        preference_repo=RepoDePreferencias(save_history),
        llm=modelo,
        guardrails=None,
        provider_name="mabel_gemma4",
    )

    # Lo que el servicio le entrega al router, para mirar el lado de dentro
    # de la frontera además del de fuera. El router genera el saludo dentro del
    # stream, con `generar_saludo` (cambio `saludo-con-latido`).
    devuelto: dict = {}
    original = servicio.generar_saludo

    async def espia(*args, **kwargs):
        resultado = await original(*args, **kwargs)
        devuelto["saludo"] = resultado
        return resultado

    servicio.generar_saludo = espia

    app = FastAPI()
    app.include_router(session_router.router)
    app.dependency_overrides[require_consent] = lambda: usuario
    app.dependency_overrides[session_router._get_chat_service] = lambda: servicio
    return SimpleNamespace(app=app, sesion=sesion, mensajes=mensajes, modelo=modelo, devuelto=devuelto)


async def pedir_saludo(h: SimpleNamespace) -> httpx.Response:
    transporte = httpx.ASGITransport(app=h.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        return await cliente.post(f"/sessions/{h.sesion.id}/greeting")


async def test_saludo_guardado_con_fecha_iso():
    h = montar(save_history=True)

    respuesta = await pedir_saludo(h)

    assert respuesta.status_code == 200, respuesta.text
    saludo = evento_del_saludo(respuesta.text)["greeting"]
    assert len(h.mensajes.guardados) == 1, "con el historial encendido el saludo se guarda"
    guardado = h.mensajes.guardados[0]
    assert saludo["id"] == str(guardado.id)
    assert saludo["role"] == "assistant"
    assert saludo["content"] == "".join(TOKENS)
    assert ISO_8601.fullmatch(saludo["created_at"]), (
        f"«{saludo['created_at']}» no es ISO 8601 con «T» y zona: es el formato de str(datetime), "
        "el que salía con el historial encendido"
    )
    assert datetime.fromisoformat(saludo["created_at"]) == guardado.created_at, "no es el instante guardado"
    # El servicio entrega la fecha como fecha y el contrato la serializa. Si la
    # volviera a convertir a texto, el formato dependería otra vez de quién la
    # convirtió, que es el defecto que esto cierra.
    assert isinstance(h.devuelto["saludo"]["created_at"], datetime), (
        "el servicio convierte created_at a texto por su cuenta: el formato vuelve a no ser del contrato"
    )


async def test_saludo_sin_guardar_con_el_mismo_formato():
    con = montar(save_history=True)
    sin = montar(save_history=False)

    guardado = evento_del_saludo((await pedir_saludo(con)).text)["greeting"]
    respuesta = await pedir_saludo(sin)

    assert respuesta.status_code == 200, respuesta.text
    saludo = evento_del_saludo(respuesta.text)["greeting"]
    assert saludo["id"] is None, "sin historial el saludo no se guarda, así que no tiene id"
    assert sin.mensajes.guardados == [], "se guardó un mensaje con el historial apagado"
    assert saludo["content"] == "".join(TOKENS)
    assert ISO_8601.fullmatch(saludo["created_at"]), f"«{saludo['created_at']}» no es ISO 8601 con «T» y zona"
    assert _forma(saludo["created_at"]) == _forma(guardado["created_at"]), (
        f"con historial sale «{guardado['created_at']}» y sin él «{saludo['created_at']}»: dos formatos para "
        "el mismo campo"
    )
    # Igual que con historial: la fecha sale del servicio como fecha. El
    # contrato reinterpretaría un texto sin avisar, así que mirar solo la red no
    # bastaría para ver que la rama sin historial volvió a formatear por su cuenta.
    assert isinstance(sin.devuelto["saludo"]["created_at"], datetime), (
        "sin historial, el servicio convierte created_at a texto por su cuenta"
    )


@pytest.mark.parametrize(
    "caso",
    [{"con_mensajes": True}, {"terminada": True}],
    ids=["ya-hay-mensajes", "conversacion-terminada"],
)
async def test_sin_saludo_responde_null(caso):
    h = montar(save_history=True, **caso)

    respuesta = await pedir_saludo(h)

    assert respuesta.status_code == 200, respuesta.text
    assert evento_del_saludo(respuesta.text) == {"greeting": None}
    assert h.modelo.llamadas == 0, "se llamó al modelo para un saludo que no tocaba"


def test_el_contrato_esta_declarado():
    """La respuesta figura en el esquema OpenAPI de la ruta.

    Sin declararla, FastAPI documenta la ruta con un esquema vacío: el contrato
    no existe fuera del código, y el cliente —y los tipos que se generen de
    OpenAPI— no tienen de dónde sacarlo. Desde el cambio `saludo-con-latido` es
    un stream de eventos: se declara como `text/event-stream`, con un
    `itemSchema` cuyo `data` es JSON de `GreetingResponse`, la forma que FastAPI
    da a su SSE nativo (OpenAPI 3.2). Desde la tercera revisión (2026-10-18), el
    `data` también puede ser el fallo del proveedor, `{"error": …}`
    (`test_saludo_que_falla.py`).
    """
    h = montar(save_history=True)

    esquema = h.app.openapi()

    operacion = esquema["paths"]["/sessions/{session_id}/greeting"]["post"]
    contenido = operacion["responses"]["200"]["content"]
    assert set(contenido) == {"text/event-stream"}, f"la ruta no declara un stream de eventos: {contenido}"
    evento = contenido["text/event-stream"].get("itemSchema", {})
    datos = evento.get("properties", {}).get("data", {})
    assert datos.get("contentMediaType") == "application/json", f"el evento no declara que su `data` es JSON: {evento}"
    saludo_o_fallo = datos.get("contentSchema", {}).get("oneOf", [])
    assert {"$ref": "#/components/schemas/GreetingResponse"} in saludo_o_fallo, (
        f"el evento del saludo no declara su contenido: {evento}"
    )
    (fallo,) = [s for s in saludo_o_fallo if "$ref" not in s]
    assert fallo.get("required") == ["error"], f"el evento de fallo no declara su `error`: {fallo}"
    assert {"type": "null"} in fallo["properties"]["error"].get("anyOf", []), (
        "el aviso del fallo tiene que poder ser null: entonces vale el de la pantalla"
    )
    assert evento.get("required") == ["data"]
    componentes = esquema["components"]["schemas"]
    saludo = componentes["GreetingResponse"]["properties"]["greeting"]
    variantes = saludo.get("anyOf", [])
    assert {"type": "null"} in variantes, "el saludo tiene que poder ser null: no siempre hay saludo que dar"
    assert {"$ref": "#/components/schemas/GreetingMessage"} in variantes
    campos = componentes["GreetingMessage"]["properties"]
    assert campos["created_at"].get("format") == "date-time", "created_at no se declara como fecha"
    tipos_del_id = campos["id"].get("anyOf", [])
    assert {"type": "null"} in tipos_del_id, "el id tiene que poder ser null: sin historial no se guarda"
    assert any(t.get("format") == "uuid" for t in tipos_del_id)
