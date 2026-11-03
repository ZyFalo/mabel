"""El sobre SSE del chat: los mismos eventos y los mismos bytes en cada camino (A-1, `contratos-en-las-fronteras`).

Qué protege. El stream de `POST /sessions/{id}/messages` es el camino de los
estudiantes, y lo leen clientes de la PWA que pueden ser de antes. Su sobre (qué
claves trae cada evento, cuándo aparece cada una, en qué orden y con qué escape) no
puede cambiar: ni una clave nueva, ni un discriminador `tipo`, ni las mismas claves
en otro orden. Este archivo lo fija con un casete grabado con el código de antes de
darle contrato (`tests/datos/sobre_del_chat.json`), camino por camino, y vigila el
contrato que entró con A-1: el servicio emite modelos (`schemas/chat.py`) y el router
es el único que los serializa (`session_router.serializar_evento`).

Cómo lo mira. Cada camino se recorre con el servicio real (`ChatService`) sobre
dobles en memoria, y cada evento se compara como texto, tal como sale detrás de
`data: `, con lo grabado. Solo se normaliza lo que cambia en cada ejecución: los
identificadores, la latencia y las firmas. El latido y el error a mitad del stream
se miran por la ruta.

Para volver a grabarlo, a propósito y revisando el diff:
`GRABAR_EL_SOBRE=1 python -m pytest tests/test_sobre_del_chat.py`.
"""

from __future__ import annotations

import ast
import asyncio
import json
import os
import re
import uuid
from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from pydantic import TypeAdapter

from app.main import app as aplicacion
from app.routers import session_router
from app.routers.session_router import serializar_evento
from app.schemas.chat import ChatEvent, DoneEvent, ErrorEvent, FirmaEvent, RiskEvent, SendMessageRequest, TokenEvent
from app.services.chat_service import ChatService
from tests import test_reintento_del_turno as reintento
from tests.support import leer_flujo, make_user
from tests.test_cierre_del_turno import LlmFijo, LlmQueFalla, LlmQueSeAtasca, make_session, montar

CASETE = Path(__file__).resolve().parent / "datos" / "sobre_del_chat.json"
GRABAR = os.environ.get("GRABAR_EL_SOBRE") == "1"

RESPUESTA = "Te escucho. Cuéntame qué pasó hoy, sin prisa."


def _al_cable(evento) -> str:
    """Lo que el router pone detrás de `data: ` para un evento del servicio.

    Cuando se grabó el casete, con el código de antes, el servicio ya emitía ese texto
    (lo escribía a mano); desde A-1 emite modelos y el router los serializa.
    """
    return serializar_evento(evento)


_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_LATENCIA = re.compile(r'"latency_ms": \d+')
_FIRMA = re.compile(r'"(firma_usuario|firma_respuesta)": "[^"]+"')


def _normalizar(texto: str) -> str:
    """Quita lo que cambia en cada ejecución: los identificadores, la latencia y las firmas."""
    texto = _UUID.sub("<uuid>", texto)
    texto = _LATENCIA.sub('"latency_ms": -1', texto)
    return _FIRMA.sub(r'"\1": "<firma>"', texto)


# --- Los modelos dobles de cada camino ---


class _ModeloDeTope:
    """Escribe `texto` y termina por su tope de fichas (`finish_reason = length`)."""

    model_name = "modelo-de-prueba"

    def __init__(self, texto: str) -> None:
        self.texto = texto

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None) -> AsyncGenerator[str, None]:
        if self.texto:
            yield self.texto
        if usage_sink is not None:
            usage_sink["finish_reason"] = "length"


class _ModeloQueDegeneraDeEntrada:
    """Un solo trozo de signos desde el principio: el freno corta antes de soltar nada."""

    model_name = "modelo-de-prueba"

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None) -> AsyncGenerator[str, None]:
        yield "¿¡?!" * 200


async def _recorrer(servicio: ChatService, sesion, contenido: str, **opciones) -> list:
    return [evento async for evento in servicio.send_message(sesion.id, sesion.user_id, contenido, **opciones)]


async def _camino(nombre: str, make_guardrails) -> list:
    """Los eventos, tal como los emite el servicio, de un camino del casete."""
    usuario = uuid.uuid4()
    con_titulo = make_session(usuario)
    sin_titulo = make_session(usuario, topic_hint=None)
    caminos = {
        "respuesta-con-historial": (con_titulo, LlmFijo(RESPUESTA), True, False, "hola"),
        "respuesta-sin-historial": (con_titulo, LlmFijo(RESPUESTA), False, False, "hola"),
        "primer-intercambio-con-titulo": (
            sin_titulo,
            reintento.Modelo(RESPUESTA, "Noche sin dormir"),
            True,
            False,
            "hola",
        ),
        "riesgo-en-el-prefiltro": (con_titulo, LlmFijo(RESPUESTA), True, True, "ya no quiero vivir"),
        "riesgo-en-la-respuesta": (
            con_titulo,
            LlmFijo("Lo que cuentas importa. Si lo necesitas, llama a la Línea 106, a cualquier hora."),
            True,
            True,
            "hola",
        ),
        "fallo-sin-texto-con-historial": (con_titulo, LlmQueFalla([]), True, False, "hola"),
        "fallo-sin-texto-sin-historial": (con_titulo, LlmQueFalla([]), False, False, "hola"),
        "fallo-tras-el-texto": (con_titulo, LlmQueFalla(["Te ", "escucho. ", "Cuéntame más."]), True, False, "hola"),
        "degeneracion-con-texto": (con_titulo, LlmQueSeAtasca(), True, False, "hola"),
        "degeneracion-sin-texto": (con_titulo, _ModeloQueDegeneraDeEntrada(), True, False, "hola"),
        "tope-con-texto": (con_titulo, _ModeloDeTope(RESPUESTA), True, False, "hola"),
        "tope-sin-texto": (con_titulo, _ModeloDeTope(""), False, False, "hola"),
        "corte-por-identidad": (
            con_titulo,
            LlmFijo("Soy un modelo de lenguaje entrenado por Google DeepMind. ¿En qué te ayudo?"),
            True,
            False,
            "¿qué modelo eres?",
        ),
        "respuesta-vacia": (con_titulo, LlmFijo("   "), True, False, "hola"),
    }
    if nombre == "respuesta-guardada-al-reintentar":
        # El primer intento se guardó, pero el cierre no llegó: reintentar entrega la misma.
        h = reintento.montar(save_history=True, modelo=reintento.Modelo(RESPUESTA))
        await _recorrer(h.servicio, h.sesion, "hola")
        return await _recorrer(h.servicio, h.sesion, "hola", reintento=True)
    sesion, modelo, save_history, con_guardas, contenido = caminos[nombre]
    guardrails = make_guardrails().service if con_guardas else None
    servicio, _ = montar(sesion, modelo, guardrails=guardrails, save_history=save_history)
    return await _recorrer(servicio, sesion, contenido)


CAMINOS = [
    "respuesta-con-historial",
    "respuesta-sin-historial",
    "primer-intercambio-con-titulo",
    "riesgo-en-el-prefiltro",
    "riesgo-en-la-respuesta",
    "fallo-sin-texto-con-historial",
    "fallo-sin-texto-sin-historial",
    "fallo-tras-el-texto",
    "degeneracion-con-texto",
    "degeneracion-sin-texto",
    "tope-con-texto",
    "tope-sin-texto",
    "corte-por-identidad",
    "respuesta-vacia",
    "respuesta-guardada-al-reintentar",
]


def _casete() -> dict[str, list[str]]:
    return json.loads(CASETE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def grabado():
    """Lo que se graba en esta ejecución, si se pidió grabar."""
    caminos: dict[str, list[str]] = {}
    yield caminos
    if GRABAR:
        CASETE.parent.mkdir(parents=True, exist_ok=True)
        CASETE.write_text(json.dumps(caminos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


@pytest.mark.parametrize("nombre", CAMINOS)
async def test_cada_camino_emite_el_sobre_de_siempre(nombre, make_guardrails, grabado):
    eventos = [_normalizar(_al_cable(e)) for e in await _camino(nombre, make_guardrails)]
    if GRABAR:
        grabado[nombre] = eventos
        return
    esperado = _casete()[nombre]
    assert eventos == esperado, (
        f"el sobre del camino «{nombre}» cambió: claves, presencia, orden o escape.\n"
        f"grabado: {esperado}\nahora:   {eventos}"
    )


def test_el_casete_cubre_cada_camino():
    """Un camino sin grabar, o uno grabado que ya no se recorre, es un casete que no dice la verdad."""
    assert sorted(_casete()) == sorted(CAMINOS)


@pytest.mark.parametrize(
    ("nombre", "sin_historial"),
    [
        ("respuesta-con-historial", False),
        ("respuesta-sin-historial", True),
        ("fallo-sin-texto-con-historial", False),
        ("fallo-sin-texto-sin-historial", True),
    ],
)
async def test_las_firmas_solo_viajan_sin_historial(nombre, sin_historial, make_guardrails):
    eventos = [json.loads(_al_cable(e)) for e in await _camino(nombre, make_guardrails)]
    con_firma = [e for e in eventos if "firma_usuario" in e or "firma_respuesta" in e]
    if sin_historial:
        assert con_firma, f"sin historial, «{nombre}» no firma el turno"
        assert all(isinstance(e.get("firma_usuario", ""), str) for e in con_firma)
    else:
        assert not con_firma, f"con historial, «{nombre}» firma el turno: {con_firma}"


# --- El contrato (A-1): modelos y un solo serializador ---

EVENTOS = (DoneEvent, ErrorEvent, TokenEvent, RiskEvent, FirmaEvent)


@pytest.mark.parametrize("nombre", CAMINOS)
async def test_el_servicio_emite_eventos_y_no_texto(nombre, make_guardrails):
    """El servicio construye los eventos; el formato de cable lo decide el router."""
    eventos = await _camino(nombre, make_guardrails)
    assert eventos, f"«{nombre}» no emitió nada"
    texto = [e for e in eventos if not isinstance(e, EVENTOS)]
    assert not texto, f"el camino «{nombre}» emite algo que no es un evento del chat: {texto[:2]!r}"


@pytest.mark.parametrize("nombre", CAMINOS)
async def test_cada_evento_valida_contra_su_modelo(nombre, make_guardrails):
    """Cada evento, leído como lo lee el cliente, es uno de los cinco, y vuelve a dar los mismos bytes."""
    adaptador = TypeAdapter(ChatEvent)
    for evento in await _camino(nombre, make_guardrails):
        texto = serializar_evento(evento)
        leido = adaptador.validate_python(json.loads(texto))
        assert type(leido) is type(evento), f"{texto} se lee como {type(leido).__name__}"
        assert serializar_evento(leido) == texto


# Los bytes, en casos fijos, contra lo que escribía el servicio a mano antes de A-1: el
# mismo armado, con su `_json_str` (el `json.dumps` de siempre: separadores `", "` y
# `": "`, y lo que no es ASCII escapado) y las claves opcionales solo cuando aplicaban.
def _json_str(valor: str | None) -> str:
    return "null" if valor is None else json.dumps(valor)


def _cierre_de_antes(message_id, latency_ms, **opcionales) -> str:
    texto = f'"done": true, "message_id": {_json_str(message_id)}, "latency_ms": {latency_ms}'
    if opcionales.get("risk_detected"):
        texto += ', "risk_detected": true'
    for clave in ("topic_hint", "aviso", "firma_usuario", "firma_respuesta"):
        if clave in opcionales:
            texto += f', "{clave}": {_json_str(opcionales[clave])}'
    return f"{{{texto}}}"


UN_ID = "3f2b6a8e-1c4d-4e5f-9a7b-0c1d2e3f4a5b"
CON_TILDES = 'Hola, ¿cómo estás? "Bien"\n'
TODO_EL_CIERRE = {
    "risk_detected": True,
    "topic_hint": "Exámenes",
    "aviso": "Se cortó.",
    "firma_usuario": "v1u",
    "firma_respuesta": None,
}
BYTES = [
    pytest.param(FirmaEvent(firma_usuario="v1abc"), f'{{"firma_usuario": {_json_str("v1abc")}}}', id="firma"),
    pytest.param(RiskEvent(risk_detected=True, severity=5), '{"risk_detected": true, "severity": 5}', id="riesgo"),
    pytest.param(TokenEvent(token=CON_TILDES), f'{{"token": {_json_str(CON_TILDES)}}}', id="token-con-tildes"),
    pytest.param(ErrorEvent(error="Sesión finalizada"), f'{{"error": {_json_str("Sesión finalizada")}}}', id="error"),
    pytest.param(
        ErrorEvent(error="x", firma_usuario=None), '{"error": "x", "firma_usuario": null}', id="error-con-firma-nula"
    ),
    pytest.param(DoneEvent(done=True, message_id=UN_ID, latency_ms=1234), _cierre_de_antes(UN_ID, 1234), id="cierre"),
    pytest.param(
        DoneEvent(done=True, message_id=None, latency_ms=0, **TODO_EL_CIERRE),
        _cierre_de_antes(None, 0, **TODO_EL_CIERRE),
        id="cierre-con-todo",
    ),
]


@pytest.mark.parametrize(("evento", "esperado"), BYTES)
def test_los_bytes_del_sobre_no_cambian(evento, esperado):
    assert serializar_evento(evento) == esperado


def test_los_bytes_escapan_lo_que_no_es_ascii():
    """El sobre sale en ASCII, como siempre: «¿» viaja como su escape, no como el carácter."""
    texto = serializar_evento(TokenEvent(token=CON_TILDES))
    assert texto.isascii()
    assert "¿" not in texto and "\\u00bf" in texto


def _llamadas(arbol: ast.AST, nombres: tuple[str, ...]) -> list[ast.Call]:
    return [
        n
        for n in ast.walk(arbol)
        if isinstance(n, ast.Call) and getattr(n.func, "attr", getattr(n.func, "id", None)) in nombres
    ]


def test_todo_evento_pasa_por_el_mismo_serializador():
    """Ni el servicio ni el router escriben el JSON del sobre por su cuenta: solo `serializar_evento`."""
    raiz = Path(session_router.__file__).resolve().parents[1]
    # El servicio y sus piezas de `services/chat/` (desde la partición de `archivos-grandes`): los avisos del
    # turno arman el evento de un turno sin respuesta.
    servicios = [raiz / "services" / "chat_service.py", *sorted((raiz / "services" / "chat").glob("*.py"))]
    en_el_servicio = [
        f"{ruta.name}:{n.lineno}"
        for ruta in servicios
        for n in _llamadas(ast.parse(ruta.read_text(encoding="utf-8")), ("dumps", "_json_str"))
    ]
    assert not en_el_servicio, f"el servicio del chat vuelve a serializar el sobre ({en_el_servicio}): emite modelos"

    router = ast.parse(Path(session_router.__file__).read_text(encoding="utf-8"))
    fuera = [
        f"{funcion.name}:{llamada.lineno}"
        for funcion in ast.walk(router)
        if isinstance(funcion, ast.FunctionDef | ast.AsyncFunctionDef) and funcion.name != "serializar_evento"
        for llamada in _llamadas(funcion, ("dumps",))
    ]
    assert not fuera, f"session_router.py serializa fuera de serializar_evento: {fuera}"


class _ServicioQueSeCierraAMitad:
    """Un turno que empieza y, a mitad del stream, se encuentra la sesión cerrada."""

    async def validate_send(self, session_id, user_id):
        return None

    async def es_de_riesgo(self, content: str) -> bool:
        # Con riesgo no se cuenta en el cupo (R-4): la prueba no toca el limitador.
        return True

    async def send_message(self, *args, **kwargs) -> AsyncGenerator:
        yield TokenEvent(token="Hola")
        raise ValueError("SESSION_ENDED")


async def _cuerpo_de(servicio) -> str:
    respuesta = await session_router.send_message(
        session_id=uuid.uuid4(),
        body=SendMessageRequest(content="hola"),
        current_user=make_user("student"),
        service=servicio,
        request=None,
    )
    return await leer_flujo(respuesta)


async def test_un_error_a_mitad_del_stream_sale_por_el_mismo_serializador():
    """El error del router sale con el escape de los demás eventos: el único cambio de bytes de A-1, declarado.

    Hasta A-1 lo escribía `_evento_error` con `ensure_ascii=False` («Sesión», sin escapar):
    el mismo JSON para `JSON.parse`, con otros bytes.
    """
    cuerpo = await _cuerpo_de(_ServicioQueSeCierraAMitad())

    assert cuerpo == (
        f'data: {{"token": "Hola"}}\n\ndata: {serializar_evento(ErrorEvent(error="Sesión finalizada"))}\n\n'
    )
    assert f'data: {{"error": {_json_str("Sesión finalizada")}}}' in cuerpo
    assert cuerpo.isascii(), "el error del router sale sin escapar las tildes, distinto de los demás eventos"


async def test_el_latido_sigue_siendo_el_de_siempre(monkeypatch):
    """Mientras el servicio no dice nada, el router manda `: keepalive`, y luego el evento."""

    class _Lento(_ServicioQueSeCierraAMitad):
        async def send_message(self, *args, **kwargs) -> AsyncGenerator:
            await asyncio.sleep(0.05)
            yield DoneEvent(done=True, message_id=None, latency_ms=50)

    monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", 0.01)
    cuerpo = await _cuerpo_de(_Lento())

    assert cuerpo.startswith(": keepalive\n\n")
    assert cuerpo.endswith('data: {"done": true, "message_id": null, "latency_ms": 50}\n\n')


def test_el_contrato_describe_el_stream_del_chat():
    """OpenAPI describe la ruta como un stream de eventos con los cinco modelos, por referencia."""
    doc = aplicacion.openapi()
    respuesta = doc["paths"]["/api/v1/sessions/{session_id}/messages"]["post"]["responses"]["200"]
    contenido = respuesta["content"]
    assert "application/json" not in contenido, "el stream del chat se publica como JSON"
    datos = contenido["text/event-stream"]["itemSchema"]["properties"]["data"]
    assert datos["contentMediaType"] == "application/json"
    referencias = [r["$ref"].rsplit("/", 1)[-1] for r in datos["contentSchema"]["oneOf"]]
    assert referencias == ["DoneEvent", "ErrorEvent", "TokenEvent", "RiskEvent", "FirmaEvent"]
    for nombre in referencias:
        assert nombre in doc["components"]["schemas"], f"{nombre} no está en components"
