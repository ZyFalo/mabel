"""El saludo sin historial con la pila de verdad: `app.main.app` y un cliente que se va.

Por qué existe (validación de `flujo-del-estudiante`, C1/P1/D3, 2026-09-26).
Sin historial, el servidor anota que Mabel ya saludó (`saludo_generado_at`)
solo si quien pidió el saludo sigue ahí. Si se fue antes de recibirlo, el
estudiante no lo vio, y la próxima entrada tiene que poder pedirlo. El router
le pasa al servicio `request.is_disconnected`.

Hasta el cambio `saludo-con-latido` (2026-10-17) el caso de siempre era el
proxy: un saludo en frío tarda de 139 a 201 s, y Cloudflare cortaba a los 125
un saludo que viajaba sin latido. Ahora lleva latido, y el saludo de un
cliente que se fue, además de no anotarse, deja de generarse: las pruebas con
uvicorn lo exigen, y lo mismo para un mensaje.

Las pruebas de antes llamaban al servicio con un `se_fue` inventado o montaban
un `FastAPI()` desnudo, y ninguna vio que en la app real esa pregunta devolvía
siempre `False`. El `@app.middleware("http")` de `main.py` (en Starlette, un
`BaseHTTPMiddleware`) envuelve el `receive` y se come el `http.disconnect`.
Con esa marca escrita, el estudiante al que el proxy cortó el saludo no lo
recibía nunca.

Aquí la petición atraviesa la app entera, con todos sus middlewares, en dos
niveles:

- ASGI, como la llamaría uvicorn: el `receive` entrega el cuerpo y, cuando el
  cliente cerró, `http.disconnect`. Rápida y determinista.
- uvicorn de verdad en un puerto libre, con un socket que se cierra mientras el
  modelo genera.

Con el middleware viejo caen las dos del cliente que se va; con el ASGI puro
pasan. Y caen si el router deja de pasar `request.is_disconnected`.
"""

from __future__ import annotations

import asyncio
import socket
import threading
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from types import SimpleNamespace

import pytest
import uvicorn

from app.main import app
from app.middleware.auth import require_consent
from app.routers import session_router
from tests.support import evento_del_saludo, make_user
from tests.test_memoria_sin_historial import ModeloQueAnota, montar

SALUDO = ["Hola, ", "qué bueno verte. ", "¿Cómo llegas hoy?"]
LIMITE_S = 10


class ModeloQueTarda(ModeloQueAnota):
    """Mientras genera, pasa lo que la prueba diga: que el cliente se vaya, o que no."""

    def __init__(self, mientras_genera: Callable[[], Awaitable[None]]) -> None:
        super().__init__(SALUDO)
        self.mientras_genera = mientras_genera

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        await self.mientras_genera()
        async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
            yield trozo


@contextmanager
def app_con(h: SimpleNamespace) -> Iterator[None]:
    """`app.main.app` con el servicio de la prueba y sin autenticación; lo deja como estaba."""
    usuario = make_user(user_id=h.sesion.user_id)
    app.dependency_overrides[require_consent] = lambda: usuario
    app.dependency_overrides[session_router._get_chat_service] = lambda: h.servicio
    try:
        yield
    finally:
        app.dependency_overrides.pop(require_consent, None)
        app.dependency_overrides.pop(session_router._get_chat_service, None)


# --- Nivel ASGI --------------------------------------------------------------


class ClienteAsgi:
    """Lo que uvicorn le da a la app: el cuerpo y, si el cliente cerró, `http.disconnect`."""

    def __init__(self) -> None:
        self.cerro = asyncio.Event()
        self._cuerpo_entregado = False
        self.enviado: list[dict] = []

    async def receive(self) -> dict:
        if self.cerro.is_set():
            return {"type": "http.disconnect"}
        if not self._cuerpo_entregado:
            self._cuerpo_entregado = True
            return {"type": "http.request", "body": b"", "more_body": False}
        await self.cerro.wait()
        return {"type": "http.disconnect"}

    async def send(self, mensaje: dict) -> None:
        self.enviado.append(mensaje)

    def estado(self) -> int | None:
        return next((m["status"] for m in self.enviado if m["type"] == "http.response.start"), None)


def peticion_del_saludo(session_id) -> dict:
    ruta = f"/api/v1/sessions/{session_id}/greeting"
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": ruta,
        "raw_path": ruta.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [(b"host", b"prueba"), (b"content-length", b"0")],
        "client": ("127.0.0.1", 50000),
        "server": ("prueba", 80),
    }


async def test_si_el_cliente_se_va_mientras_mabel_saluda_no_se_marca():
    cliente = ClienteAsgi()

    async def el_proxy_corta() -> None:
        cliente.cerro.set()

    h = montar(save_history=False, modelo=ModeloQueTarda(el_proxy_corta))
    with app_con(h):
        await app(peticion_del_saludo(h.sesion.id), cliente.receive, cliente.send)

    assert len(h.modelo.llamadas) == 1, "el saludo no llegó al modelo"
    assert "saludo_generado_at" not in (h.sesion.meta or {}), (
        "se marcó un saludo que nadie recibió: la app no ve que el cliente se fue"
    )


async def test_si_el_cliente_sigue_ahi_se_marca():
    cliente = ClienteAsgi()

    async def nada() -> None:
        return None

    h = montar(save_history=False, modelo=ModeloQueTarda(nada))
    with app_con(h):
        await app(peticion_del_saludo(h.sesion.id), cliente.receive, cliente.send)

    assert cliente.estado() == 200
    assert "saludo_generado_at" in (h.sesion.meta or {}), "el saludo que el estudiante recibió no quedó marcado"


# --- uvicorn de verdad -------------------------------------------------------


@contextmanager
def uvicorn_en_un_puerto_libre(http: str = "auto") -> Iterator[int]:
    """`app.main.app` servida por uvicorn en un puerto que elige el sistema."""
    enchufe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    enchufe.bind(("127.0.0.1", 0))
    puerto = enchufe.getsockname()[1]
    servidor = uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error", http=http))
    hilo = threading.Thread(target=servidor.run, kwargs={"sockets": [enchufe]}, daemon=True)
    hilo.start()
    limite = time.monotonic() + LIMITE_S
    while not servidor.started:
        assert time.monotonic() < limite, "uvicorn no arrancó"
        time.sleep(0.02)
    try:
        yield puerto
    finally:
        servidor.should_exit = True
        hilo.join(timeout=LIMITE_S)
        enchufe.close()


def montar_con_senales() -> SimpleNamespace:
    """El saludo espera a la prueba: `genera` cuando empieza, `sigue` para terminar, `listo` al acabar.

    `cancelado` dice si lo cancelaron antes de terminar: desde el cambio
    `saludo-con-latido`, el saludo de un cliente que cerró la conexión deja de
    generarse. El router lo genera dentro del stream, con `generar_saludo`.
    """
    genera, sigue, listo, cancelado = threading.Event(), threading.Event(), threading.Event(), threading.Event()

    async def esperar_a_la_prueba() -> None:
        genera.set()
        limite = time.monotonic() + LIMITE_S
        while not sigue.is_set():
            if time.monotonic() > limite:
                raise TimeoutError("la prueba no dejó terminar al modelo")
            await asyncio.sleep(0.01)

    h = montar(save_history=False, modelo=ModeloQueTarda(esperar_a_la_prueba))
    original = h.servicio.generar_saludo

    async def avisando(*args, **kwargs):
        try:
            return await original(*args, **kwargs)
        except asyncio.CancelledError:
            cancelado.set()
            raise
        finally:
            listo.set()

    h.servicio.generar_saludo = avisando
    return SimpleNamespace(h=h, genera=genera, sigue=sigue, listo=listo, cancelado=cancelado)


def abrir_peticion(puerto: int, session_id, *, cerrar_al_terminar: bool = False) -> socket.socket:
    conexion = socket.create_connection(("127.0.0.1", puerto), timeout=LIMITE_S)
    cierre = "Connection: close\r\n" if cerrar_al_terminar else ""
    conexion.sendall(
        f"POST /api/v1/sessions/{session_id}/greeting HTTP/1.1\r\n"
        f"Host: 127.0.0.1:{puerto}\r\nContent-Length: 0\r\n{cierre}\r\n".encode()
    )
    return conexion


def sin_trozos(cuerpo: bytes) -> bytes:
    """El cuerpo de una respuesta `Transfer-Encoding: chunked`, sin el marco de los trozos."""
    salida = b""
    while cuerpo:
        tamano, _, resto = cuerpo.partition(b"\r\n")
        largo = int(tamano, 16)
        if largo == 0:
            break
        salida += resto[:largo]
        cuerpo = resto[largo + 2 :]
    return salida


# Producción usa `httptools` (el `auto` de uvicorn, con `uvicorn[standard]`); `h11` es el de reserva.
@pytest.mark.parametrize("http", ["httptools", "h11"])
def test_con_uvicorn_un_socket_que_se_cierra_no_deja_el_saludo_marcado(http):
    s = montar_con_senales()
    with app_con(s.h), uvicorn_en_un_puerto_libre(http) as puerto:
        conexion = abrir_peticion(puerto, s.h.sesion.id)
        assert s.genera.wait(LIMITE_S), "el saludo no llegó al modelo"
        conexion.close()  # el estudiante cierra la pestaña
        time.sleep(0.3)  # uvicorn se entera del cierre
        s.sigue.set()
        assert s.listo.wait(LIMITE_S), "el saludo no terminó"

    assert "saludo_generado_at" not in (s.h.sesion.meta or {}), (
        "con uvicorn, se marcó el saludo de un cliente que había cerrado la conexión"
    )
    assert s.cancelado.is_set(), "con uvicorn, el saludo de un cliente que cerró la conexión se siguió generando"


def test_con_uvicorn_el_cliente_que_espera_recibe_el_saludo_y_queda_marcado():
    s = montar_con_senales()
    with app_con(s.h), uvicorn_en_un_puerto_libre() as puerto:
        conexion = abrir_peticion(puerto, s.h.sesion.id, cerrar_al_terminar=True)
        assert s.genera.wait(LIMITE_S), "el saludo no llegó al modelo"
        s.sigue.set()
        respuesta = b""
        while trozo := conexion.recv(65536):
            respuesta += trozo
        conexion.close()
        assert s.listo.wait(LIMITE_S), "el saludo no terminó"

    cabecera, _, cuerpo = respuesta.partition(b"\r\n\r\n")
    assert cabecera.startswith(b"HTTP/1.1 200"), cabecera[:40]
    assert b"content-type: text/event-stream" in cabecera.lower(), cabecera
    assert evento_del_saludo(sin_trozos(cuerpo).decode())["greeting"]["content"] == "".join(SALUDO)
    assert "saludo_generado_at" in (s.h.sesion.meta or {})


@pytest.mark.parametrize("http", ["httptools", "h11"])
def test_con_uvicorn_un_mensaje_abandonado_deja_de_generarse(http):
    """Los mensajes ya se cancelaban con uvicorn (medido el 2026-10-17); esto lo fija.

    Starlette escucha `http.disconnect` porque uvicorn anuncia ASGI 2.3, y el
    `finally` del latido cancela la espera del modelo. Si uvicorn pasara a
    anunciar la 2.4, la pregunta de cada latido seguiría deteniendo la
    generación (`test_saludo_con_latido.py::TestSiElClienteSeVa`).
    """
    genera, sigue, cancelado = threading.Event(), threading.Event(), threading.Event()

    async def esperar_a_la_prueba() -> None:
        genera.set()
        limite = time.monotonic() + LIMITE_S
        try:
            while not sigue.is_set():
                if time.monotonic() > limite:
                    raise TimeoutError("la prueba no dejó terminar al modelo")
                await asyncio.sleep(0.01)
        except asyncio.CancelledError:
            cancelado.set()
            raise

    h = montar(save_history=False, modelo=ModeloQueTarda(esperar_a_la_prueba))
    cuerpo = b'{"content": "hola"}'
    try:
        with app_con(h), uvicorn_en_un_puerto_libre(http) as puerto:
            conexion = socket.create_connection(("127.0.0.1", puerto), timeout=LIMITE_S)
            conexion.sendall(
                f"POST /api/v1/sessions/{h.sesion.id}/messages HTTP/1.1\r\nHost: 127.0.0.1:{puerto}\r\n"
                f"Content-Type: application/json\r\nContent-Length: {len(cuerpo)}\r\n\r\n".encode()
                + cuerpo
            )
            assert genera.wait(LIMITE_S), "el mensaje no llegó al modelo"
            conexion.close()  # el estudiante cierra la pestaña
            assert cancelado.wait(LIMITE_S), (
                "con uvicorn, la respuesta de un cliente que cerró la conexión se siguió generando"
            )
    finally:
        sigue.set()
