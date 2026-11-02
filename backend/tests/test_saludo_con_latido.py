"""El saludo lleva latido, como los mensajes, y nada se genera para quien se fue (cambio `saludo-con-latido`).

Qué protege (ARQ3-04 y PER3-02, auditoría del 2026-09-27; decisión 8 del PO).
El saludo es la primera llamada al modelo de cada conversación con check-in, y
la que más a menudo cae en un arranque en frío de Modal: de 139 a 201 s,
medidos el 2026-09-26. Viajaba como un JSON que no mandaba nada hasta tenerlo
entero, y Cloudflare corta a los 125 s una respuesta sin tráfico: todo saludo
en frío acababa en un 524. Y como una ruta que devuelve JSON no se entera de
que el cliente se fue, el modelo lo terminaba igual, para nadie.

- **El latido.** El saludo responde ahora un stream de eventos, con el mismo
  latido que los mensajes (`: keepalive` cada `SSE_KEEPALIVE_SECONDS`) y un
  solo evento con el `GreetingResponse` de siempre. Nada fijaba el latido de
  los mensajes: aquí se fijan los dos.
- **Los errores, antes del stream.** El 404, el 403 y el 429 de R-4 se deciden
  antes de abrirlo (`preparar_saludo`), como `validate_send` en los mensajes:
  un código de estado ya enviado no se puede corregir.
- **El cliente que se va.** Con uvicorn, que anuncia ASGI 2.3, Starlette escucha
  la desconexión y cancela el stream. Con un servidor que anuncie la 2.4 no
  escucha nadie, y por eso cada latido pregunta si el cliente sigue: se
  prueban las dos versiones, en el saludo y en el mensaje, con `app.main.app`.
  Con uvicorn de verdad, en `test_saludo_con_la_pila_real.py`.
- **La conexión con el servidor del modelo.** Cancelar la generación cierra la
  conexión del adaptador, contra un servidor falso que escribe despacio.

Montaje sin base de datos: el `ChatService` real con los dobles de
`test_memoria_sin_historial.py`, y una pausa de latido de milisegundos para no
esperar 15 s.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable

import httpx
import pytest
from fastapi import FastAPI, HTTPException

from app.core.config import settings
from app.main import app
from app.middleware.auth import require_consent
from app.routers import session_router
from app.services.llm.openai_adapter import OpenAICompatAdapter
from tests.support import evento_del_saludo, eventos_del_flujo, make_user
from tests.test_memoria_sin_historial import RESPUESTA, ModeloQueAnota, montar
from tests.test_saludo_con_la_pila_real import app_con

# Un latido de milisegundos: el de producción, 15 s, haría esperar cada prueba.
LATIDO_S = 0.02
LIMITE_S = 5
SALUDO = ["Hola, ", "qué bueno verte. ", "¿Cómo llegas hoy?"]
# Cloudflare corta a los 125 s una respuesta que no manda nada.
CORTE_DEL_PROXY_S = 125


class ModeloQueTardaEnEmpezar(ModeloQueAnota):
    """Tarda en dar la primera palabra: un arranque en frío en pequeño."""

    def __init__(self, espera_s: float, respuesta: list[str] | None = None) -> None:
        super().__init__(respuesta)
        self.espera_s = espera_s

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        await asyncio.sleep(self.espera_s)
        async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
            yield trozo


class ModeloQueEspera(ModeloQueAnota):
    """Un arranque en frío de `paciencia_s`, que anota si lo cancelaron antes de terminar."""

    def __init__(self, paciencia_s: float = 1.0, respuesta: list[str] | None = None) -> None:
        super().__init__(respuesta)
        self.paciencia_s = paciencia_s
        self.empezo = asyncio.Event()
        self.cancelado = False
        self.termino = False

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.llamadas.append([dict(m) for m in messages])
        self.empezo.set()
        try:
            await asyncio.sleep(self.paciencia_s)
            for trozo in self.respuesta:
                yield trozo
            self.termino = True
        except asyncio.CancelledError:
            self.cancelado = True
            raise


async def hasta(condicion: Callable[[], bool], limite_s: float = LIMITE_S) -> None:
    """Espera a que se cumpla la condición: una cancelación pedida se atiende en la vuelta siguiente."""
    fin = time.monotonic() + limite_s
    while not condicion():
        assert time.monotonic() < fin, "la condición no llegó a cumplirse"
        await asyncio.sleep(0.01)


# --- Por HTTP, con una app mínima ---------------------------------------------


def app_minima(h, usuario=None) -> FastAPI:
    aplicacion = FastAPI()
    aplicacion.include_router(session_router.router)
    aplicacion.dependency_overrides[require_consent] = lambda: usuario or make_user(user_id=h.sesion.user_id)
    aplicacion.dependency_overrides[session_router._get_chat_service] = lambda: h.servicio
    return aplicacion


async def pedir_saludo(h, *, usuario=None, session_id=None) -> httpx.Response:
    transporte = httpx.ASGITransport(app=app_minima(h, usuario), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        return await cliente.post(f"/sessions/{session_id or h.sesion.id}/greeting")


async def enviar_mensaje(h) -> httpx.Response:
    transporte = httpx.ASGITransport(app=app_minima(h), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        return await cliente.post(f"/sessions/{h.sesion.id}/messages", json={"content": "hola"})


def latidos_antes_del_primer_evento(cuerpo: str) -> int:
    return cuerpo.split("data: ", 1)[0].count(": keepalive")


class TestElFlujoDelSaludo:
    async def test_el_saludo_llega_como_flujo_de_eventos(self):
        h = montar(save_history=False, modelo=ModeloQueAnota(SALUDO))

        respuesta = await pedir_saludo(h)

        assert respuesta.status_code == 200, respuesta.text
        assert respuesta.headers["content-type"].startswith("text/event-stream"), (
            f"el saludo llegó como «{respuesta.headers['content-type']}» y no como un stream de eventos: "
            "sin stream no puede llevar latido, y el proxy corta un saludo en frío"
        )
        saludo = evento_del_saludo(respuesta.text)["greeting"]
        assert saludo["content"] == "".join(SALUDO)
        assert saludo["id"] is None and saludo["firma"], "sin historial el saludo llega sin id y firmado"


class TestElLatido:
    async def test_mientras_el_modelo_no_responde_el_saludo_lleva_latido(self, monkeypatch):
        monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", LATIDO_S)
        h = montar(save_history=False, modelo=ModeloQueTardaEnEmpezar(0.2, SALUDO))

        respuesta = await pedir_saludo(h)

        assert latidos_antes_del_primer_evento(respuesta.text) >= 2, (
            f"el saludo no llevó latido mientras el modelo despertaba: {respuesta.text[:200]!r}"
        )
        assert evento_del_saludo(respuesta.text)["greeting"]["content"] == "".join(SALUDO)

    async def test_mientras_el_modelo_no_responde_el_mensaje_lleva_latido(self, monkeypatch):
        """El latido de los mensajes existía desde el 2026-09-24, pero nada lo fijaba."""
        monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", LATIDO_S)
        h = montar(save_history=False, modelo=ModeloQueTardaEnEmpezar(0.2))

        respuesta = await enviar_mensaje(h)

        assert respuesta.status_code == 200, respuesta.text
        # Sin historial, lo primero es la firma del mensaje: la espera viene después.
        assert respuesta.text.split('data: {"token"')[0].count(": keepalive") >= 2, (
            f"el mensaje no llevó latido mientras el modelo despertaba: {respuesta.text[:200]!r}"
        )
        eventos = eventos_del_flujo(respuesta.text)
        assert "".join(e.get("token", "") for e in eventos) == "".join(RESPUESTA)
        assert eventos[-1].get("done") is True

    def test_el_latido_va_muy_por_debajo_del_corte_del_proxy(self):
        # Con un latido de más de un cuarto del corte, un paquete perdido o un
        # proxy algo más impaciente bastan para que se corte la espera.
        assert 0 < session_router.SSE_KEEPALIVE_SECONDS <= CORTE_DEL_PROXY_S / 4


class TestLosErroresVanAntesDelFlujo:
    @pytest.mark.parametrize("caso", ["ajena", "inexistente"])
    async def test_una_sesion_ajena_o_inexistente_responde_con_su_codigo(self, caso):
        h = montar(save_history=False)
        if caso == "ajena":
            respuesta = await pedir_saludo(h, usuario=make_user())
            esperado, detalle = 403, "Acceso denegado"
        else:
            respuesta = await pedir_saludo(h, session_id="00000000-0000-4000-8000-000000000000")
            esperado, detalle = 404, "Sesión no encontrada"

        assert respuesta.status_code == esperado, (
            f"una conversación {caso} respondió {respuesta.status_code}: el error tiene que salir antes del stream, "
            "con su código, y no dentro de un 200"
        )
        assert respuesta.headers["content-type"].startswith("application/json")
        assert respuesta.json()["detail"] == detalle
        assert h.modelo.llamadas == []

    async def test_el_limite_de_r4_responde_429_sin_abrir_el_flujo(self, monkeypatch):
        def frena(user_id) -> None:
            raise HTTPException(
                status_code=429, detail="Llegaste al límite de mensajes.", headers={"Retry-After": "30"}
            )

        monkeypatch.setattr(session_router, "comprobar_llamada_al_modelo", frena)
        h = montar(save_history=False)

        respuesta = await pedir_saludo(h)

        assert respuesta.status_code == 429, (
            f"el límite de R-4 respondió {respuesta.status_code}: tiene que salir antes del stream, con su código"
        )
        assert respuesta.json()["detail"] == "Llegaste al límite de mensajes."
        assert respuesta.headers.get("retry-after") == "30"
        assert h.modelo.llamadas == []


# --- El cliente que se va, por `app.main.app` -------------------------------


class ClienteQueSeVa:
    """Lo que el servidor le da a la app: el cuerpo y, cuando el cliente cierra, `http.disconnect`."""

    def __init__(self, cuerpo: bytes = b"") -> None:
        self.cuerpo = cuerpo
        self.cerro = asyncio.Event()
        self._entregado = False
        self.enviado: list[dict] = []

    async def receive(self) -> dict:
        if self.cerro.is_set():
            return {"type": "http.disconnect"}
        if not self._entregado:
            self._entregado = True
            return {"type": "http.request", "body": self.cuerpo, "more_body": False}
        await self.cerro.wait()
        return {"type": "http.disconnect"}

    async def send(self, mensaje: dict) -> None:
        self.enviado.append(mensaje)

    def cuerpo_recibido(self) -> str:
        return b"".join(m.get("body", b"") for m in self.enviado if m["type"] == "http.response.body").decode()


def peticion(ruta: str, version: str, cuerpo: bytes = b"") -> dict:
    """El `scope` de una petición, con la versión de ASGI que anuncia el servidor."""
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": version},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": ruta,
        "raw_path": ruta.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"prueba"),
            (b"content-type", b"application/json"),
            (b"content-length", str(len(cuerpo)).encode()),
        ],
        "client": ("127.0.0.1", 50000),
        "server": ("prueba", 80),
    }


async def se_va_cuando_el_modelo_empieza(modelo: ModeloQueEspera, cliente: ClienteQueSeVa) -> None:
    await modelo.empezo.wait()
    cliente.cerro.set()


# uvicorn anuncia la 2.3, y con ella Starlette escucha la desconexión. Con la 2.4
# no escucha nadie: solo la pregunta de cada latido detiene la generación.
VERSIONES = pytest.mark.parametrize("version", ["2.3", "2.4"], ids=["asgi-2.3", "asgi-2.4"])


class TestSiElClienteSeVa:
    @VERSIONES
    async def test_el_saludo_deja_de_generarse(self, version, monkeypatch):
        monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", LATIDO_S)
        modelo = ModeloQueEspera()
        h = montar(save_history=False, modelo=modelo)
        cliente = ClienteQueSeVa()

        with app_con(h):
            await asyncio.wait_for(
                asyncio.gather(
                    app(peticion(f"/api/v1/sessions/{h.sesion.id}/greeting", version), cliente.receive, cliente.send),
                    se_va_cuando_el_modelo_empieza(modelo, cliente),
                ),
                LIMITE_S,
            )
            await hasta(lambda: modelo.cancelado or modelo.termino)

        assert modelo.cancelado and not modelo.termino, (
            "el saludo se siguió generando para un cliente que ya se había ido"
        )
        assert "saludo_generado_at" not in (h.sesion.meta or {}), "se anotó un saludo que nadie recibió"

    @VERSIONES
    async def test_el_mensaje_deja_de_generarse(self, version, monkeypatch):
        monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", LATIDO_S)
        modelo = ModeloQueEspera()
        h = montar(save_history=False, modelo=modelo)
        cliente = ClienteQueSeVa(cuerpo=b'{"content": "hola"}')

        with app_con(h):
            await asyncio.wait_for(
                asyncio.gather(
                    app(
                        peticion(f"/api/v1/sessions/{h.sesion.id}/messages", version, cliente.cuerpo),
                        cliente.receive,
                        cliente.send,
                    ),
                    se_va_cuando_el_modelo_empieza(modelo, cliente),
                ),
                LIMITE_S,
            )
            await hasta(lambda: modelo.cancelado or modelo.termino)

        assert modelo.cancelado and not modelo.termino, (
            "la respuesta se siguió generando para un cliente que ya se había ido"
        )

    async def test_con_historial_un_saludo_abandonado_no_se_guarda(self, monkeypatch):
        monkeypatch.setattr(session_router, "SSE_KEEPALIVE_SECONDS", LATIDO_S)
        modelo = ModeloQueEspera(respuesta=SALUDO)
        h = montar(save_history=True, modelo=modelo)
        ruta = f"/api/v1/sessions/{h.sesion.id}/greeting"
        se_fue = ClienteQueSeVa()
        se_queda = ClienteQueSeVa()

        with app_con(h):
            await asyncio.wait_for(
                asyncio.gather(
                    app(peticion(ruta, "2.3"), se_fue.receive, se_fue.send),
                    se_va_cuando_el_modelo_empieza(modelo, se_fue),
                ),
                LIMITE_S,
            )
            await hasta(lambda: modelo.cancelado or modelo.termino)
            assert h.mensajes.creados == [], "se guardó un saludo que nadie recibió"

            # Al volver, se pide otra vez y esta vez llega.
            modelo.paciencia_s = 0
            await asyncio.wait_for(app(peticion(ruta, "2.3"), se_queda.receive, se_queda.send), LIMITE_S)

        assert evento_del_saludo(se_queda.cuerpo_recibido())["greeting"]["content"] == "".join(SALUDO)
        assert [c["meta"].get("greeting") for c in h.mensajes.creados] == [True]


# --- La conexión con el servidor del modelo ---------------------------------

UN_TROZO = (
    b'data: {"id":"x","object":"chat.completion.chunk","created":0,"model":"modelo-falso",'
    b'"choices":[{"index":0,"delta":{"content":"Hola"},"finish_reason":null}]}\n\n'
)


class ServidorDelModeloQueSeCalla:
    """Un servidor compatible con OpenAI que da una palabra y se queda callado.

    Anota cuándo le cierran la conexión: es lo único que le puede pasar.
    """

    def __init__(self) -> None:
        self.atendida = asyncio.Event()
        self.cerrada = asyncio.Event()

    async def atender(self, lector: asyncio.StreamReader, escritor: asyncio.StreamWriter) -> None:
        cabecera = await lector.readuntil(b"\r\n\r\n")
        largo = 0
        for linea in cabecera.decode("latin-1").split("\r\n"):
            nombre, _, valor = linea.partition(":")
            if nombre.strip().lower() == "content-length":
                largo = int(valor.strip())
        await lector.readexactly(largo)
        escritor.write(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n")
        escritor.write(f"{len(UN_TROZO):x}\r\n".encode() + UN_TROZO + b"\r\n")
        await escritor.drain()
        self.atendida.set()
        await lector.read()  # hasta que el cliente cierre
        self.cerrada.set()
        escritor.close()


class TestLaPeticionAlModelo:
    async def test_cancelar_cierra_la_conexion_con_el_servidor_del_modelo(self, monkeypatch):
        falso = ServidorDelModeloQueSeCalla()
        servidor = await asyncio.start_server(falso.atender, "127.0.0.1", 0)
        puerto = servidor.sockets[0].getsockname()[1]
        monkeypatch.setattr(settings, "LLM_BASE_URL", f"http://127.0.0.1:{puerto}/v1")
        monkeypatch.setattr(settings, "LLM_API_KEY", "clave-falsa")
        monkeypatch.setattr(settings, "LLM_MODEL", "modelo-falso")
        adaptador = OpenAICompatAdapter()
        recibido: list[str] = []

        async def consumir() -> None:
            async for trozo in adaptador.generate_stream(
                messages=[{"role": "user", "content": "hola"}], system_prompt=""
            ):
                recibido.append(trozo)

        tarea = asyncio.ensure_future(consumir())
        try:
            await hasta(lambda: recibido == ["Hola"])
            tarea.cancel()
            try:
                await asyncio.wait_for(falso.cerrada.wait(), LIMITE_S)
            except TimeoutError:
                pass
        finally:
            tarea.cancel()
            servidor.close()

        assert falso.cerrada.is_set(), "cancelar la generación dejó abierta la conexión con el servidor del modelo"
