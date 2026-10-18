"""Las peticiones tienen un tope de tamaño de cuerpo, y lo que lo pasa recibe un 413.

Qué protege (D16 de `sesion-y-cabeceras`, nacido de la revisión de
`arreglos-de-la-ronda-3`, tarea 13.11). FastAPI lee entero el cuerpo de
cualquier ruta que lo declara, y un 422 lo devuelve en el campo `input` del
error: una petición de megas ocupaba la memoria del único proceso mientras se
leía y se volvía a pagar al responder. El correo del inicio de sesión ya tiene
su propio tope (`test_tope_del_correo.py`); este es el de raíz, para todas las
rutas, antes de que ninguna lea nada.

Tres escalones, con la medición de cada uno en `design.md` (D16):

- 128 KiB para casi todo. Lo mayor que escribe una persona en las demás rutas es
  el texto del consentimiento (18,5 KB, `docs/CONSENTIMIENTO_v3.1.md`).
- 1 MiB para `POST /sessions/{id}/messages`, que lleva `contexto` (turnos
  firmados) cuando no hay historial.
- El archivo de la importación de instrumentos más lo que añade el multipart,
  para `POST /admin/study-imports`.

Cómo se prueba. Casi todo cruza `app.main.app` entera, como la llamaría uvicorn,
porque lo que se quiere asegurar es lo que pasa con la pila de verdad:
middlewares, manejadores de errores y la lectura del cuerpo de FastAPI. Dos
propiedades merecen su propia prueba:

- El middleware cuenta también el cuerpo que no declara `Content-Length`
  (`Transfer-Encoding: chunked`) y deja de leer en cuanto se pasa; no espera a
  tener el cuerpo entero para decir que sobra.
- No toca `http.disconnect`: el saludo sin historial pregunta
  `request.is_disconnected()` (`test_saludo_con_la_pila_real.py`), y un
  `BaseHTTPMiddleware` o un `receive` envuelto de más lo ocultan.
"""

from __future__ import annotations

import asyncio
import json
import socket
import uuid
from collections.abc import Iterable
from typing import Any

import pytest

from app.main import app
from tests.test_saludo_con_la_pila_real import LIMITE_S, uvicorn_en_un_puerto_libre

KIB = 1024
MIB = 1024 * KIB
TROZO = 64 * KIB
MENSAJE = "La solicitud es demasiado grande."


# --- Un cliente ASGI que entrega el cuerpo por trozos ------------------------


class Cliente:
    """Lo que uvicorn le da a la app: el cuerpo por trozos y, al final, `http.disconnect`.

    Cuenta las veces que la app pide más cuerpo, para poder afirmar que dejó de
    leer en cuanto se pasó y no esperó al final.
    """

    def __init__(self, trozos: Iterable[bytes]) -> None:
        self._trozos = iter(trozos)
        self._siguiente = next(self._trozos, None)
        self.pedidos = 0
        self.leidos = 0
        self.enviado: list[dict] = []

    async def receive(self) -> dict:
        self.pedidos += 1
        if self._siguiente is None:
            return {"type": "http.disconnect"}
        trozo, self._siguiente = self._siguiente, next(self._trozos, None)
        self.leidos += len(trozo)
        return {"type": "http.request", "body": trozo, "more_body": self._siguiente is not None}

    async def send(self, mensaje: dict) -> None:
        self.enviado.append(mensaje)

    @property
    def estado(self) -> int | None:
        return next((m["status"] for m in self.enviado if m["type"] == "http.response.start"), None)

    @property
    def cabeceras(self) -> dict[str, str]:
        inicio = next(m for m in self.enviado if m["type"] == "http.response.start")
        return {k.decode().lower(): v.decode() for k, v in inicio["headers"]}

    @property
    def cuerpo(self) -> bytes:
        return b"".join(m.get("body", b"") for m in self.enviado if m["type"] == "http.response.body")

    def json(self) -> Any:
        return json.loads(self.cuerpo)


def en_trozos(total: int) -> Iterable[bytes]:
    """`total` bytes entregados de a `TROZO`."""
    restante = total
    while restante > 0:
        n = min(TROZO, restante)
        yield b"x" * n
        restante -= n


def peticion(metodo: str, ruta: str, *, tipo: str = "application/json", largo: int | None = None) -> dict:
    """El `scope` de una petición HTTP; sin `Content-Length` si no se pasa `largo`."""
    cabeceras = [(b"host", b"prueba"), (b"content-type", tipo.encode())]
    if largo is not None:
        cabeceras.append((b"content-length", str(largo).encode()))
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1",
        "method": metodo,
        "scheme": "http",
        "path": ruta,
        "raw_path": ruta.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": cabeceras,
        "client": ("127.0.0.1", 50000),
        "server": ("prueba", 80),
    }


async def pedir(metodo: str, ruta: str, cuerpo: bytes, *, tipo: str = "application/json", declarar: bool = True):
    """La petición completa por `app.main.app`; con `declarar=False`, sin `Content-Length` (troceada)."""
    cliente = Cliente(trozos_de(cuerpo))
    await app(peticion(metodo, ruta, tipo=tipo, largo=len(cuerpo) if declarar else None), cliente.receive, cliente.send)
    return cliente


def trozos_de(cuerpo: bytes) -> Iterable[bytes]:
    return [cuerpo[i : i + TROZO] for i in range(0, len(cuerpo), TROZO)] or [b""]


def tope_de(metodo: str, ruta: str) -> int:
    from app.main import TOPES_DEL_CUERPO
    from app.middleware.tope_del_cuerpo import tope_para

    return tope_para(TOPES_DEL_CUERPO, metodo, ruta).tope


# --- El tope por defecto --------------------------------------------------------


LOGIN = "/api/v1/auth/login"


async def test_un_cuerpo_declarado_de_mas_no_entra_en_la_app():
    cliente = Cliente(en_trozos(MIB))
    await app(peticion("POST", LOGIN, largo=MIB), cliente.receive, cliente.send)

    assert cliente.estado == 413, f"un cuerpo de 1 MiB en el inicio de sesión dio {cliente.estado}"
    assert cliente.json() == {"detail": MENSAJE}
    assert cliente.pedidos == 0, "con el tamaño declarado de más, la app no debía ni empezar a leer el cuerpo"


async def test_sin_content_length_se_corta_en_cuanto_se_pasa():
    cliente = Cliente(en_trozos(8 * MIB))
    await app(peticion("POST", LOGIN), cliente.receive, cliente.send)

    assert cliente.estado == 413, f"un cuerpo troceado de 8 MiB en el inicio de sesión dio {cliente.estado}"
    assert cliente.json() == {"detail": MENSAJE}
    tope = tope_de("POST", LOGIN)
    assert cliente.leidos <= tope + TROZO, (
        f"se leyeron {cliente.leidos} bytes: debía dejar de leer en cuanto pasó de {tope}, no esperar al final"
    )


async def test_el_ultimo_byte_del_tope_pasa_y_el_siguiente_no():
    tope = tope_de("POST", LOGIN)

    justo = await pedir("POST", LOGIN, b"x" * tope)
    pasado = await pedir("POST", LOGIN, b"x" * (tope + 1))

    assert justo.estado != 413, "un cuerpo exactamente del tamaño del tope se rechazó"
    assert pasado.estado == 413, "un cuerpo un byte por encima del tope no se rechazó"


async def test_la_cuenta_del_cuerpo_troceado_tambien_es_exacta():
    tope = tope_de("POST", LOGIN)

    justo = await pedir("POST", LOGIN, b"x" * tope, declarar=False)
    pasado = await pedir("POST", LOGIN, b"x" * (tope + 1), declarar=False)

    assert justo.estado != 413, "un cuerpo troceado del tamaño del tope se rechazó"
    assert pasado.estado == 413, "un cuerpo troceado un byte por encima del tope no se rechazó"


async def test_la_respuesta_no_devuelve_lo_que_se_envio():
    """El 422 de FastAPI repite el cuerpo; el 413 no lo hace, por grande que fuera."""
    cliente = await pedir("POST", LOGIN, b"a" * (2 * MIB))

    assert cliente.estado == 413
    assert len(cliente.cuerpo) < 200, f"la respuesta pesa {len(cliente.cuerpo)} bytes"


@pytest.mark.parametrize("declarar", [True, False], ids=["con Content-Length", "troceado"])
async def test_el_413_cierra_la_conexion(declarar):
    """Sin esto, el cliente seguiría mandando megas por la misma conexión."""
    cliente = await pedir("POST", LOGIN, b"a" * (2 * MIB), declarar=declarar)

    assert cliente.estado == 413
    assert cliente.cabeceras.get("connection") == "close"


async def test_un_cuerpo_de_tamano_normal_llega_a_la_ruta():
    cuerpo = json.dumps({"email": "a@academia.umb.edu.co"}).encode()  # sin contraseña: la valida el esquema, no la base

    cliente = await pedir("POST", LOGIN, cuerpo)

    assert cliente.estado == 422, f"el cuerpo normal de un inicio de sesión dio {cliente.estado}"


# --- Las rutas con tope propio -----------------------------------------------------


def chat(session_id: uuid.UUID | None = None) -> str:
    return f"/api/v1/sessions/{session_id or uuid.uuid4()}/messages"


def mensaje_con_contexto(turnos: int, caracteres: int, letra: str, contenido: int = 2000) -> bytes:
    """Un `SendMessageRequest` con `turnos` turnos de `caracteres` caracteres cada uno."""
    from app.core.firma_de_turnos import firmar_turno

    sesion = uuid.uuid4()
    firma = firmar_turno(sesion, "user", "x")
    contexto = [{"role": "user", "content": letra * caracteres, "firma": firma} for _ in range(turnos)]
    cuerpo = {"content": letra * contenido, "voice_mode": False, "contexto": contexto}
    return json.dumps(cuerpo, ensure_ascii=False).encode()


def test_el_chat_tiene_mas_tope_que_el_resto():
    assert tope_de("POST", chat()) > tope_de("POST", LOGIN)


@pytest.mark.parametrize(
    ("nombre", "turnos", "caracteres", "letra"),
    [
        # Lo mayor que el cliente puede producir: 40 turnos de 8000 unidades UTF-16 (`chatStore.ts`),
        # a 3 bytes cada una —texto BMP no latino, el peor caso por unidad—. 970 570 bytes.
        ("techo del cliente", 40, 8000, "汉"),
        # Lo mayor que el esquema admite en español: 50 turnos de 8000 caracteres a 2 bytes. 809 700 bytes.
        ("techo del esquema en español", 50, 8000, "é"),
    ],
)
async def test_el_chat_admite_el_mayor_mensaje_legitimo(nombre, turnos, caracteres, letra):
    from app.schemas.chat import MAX_CARACTERES_POR_TURNO, MAX_TURNOS_DE_CONTEXTO

    assert caracteres <= MAX_CARACTERES_POR_TURNO and turnos <= MAX_TURNOS_DE_CONTEXTO, (
        "los topes del esquema cambiaron: hay que volver a medir y ajustar el tope del chat (D16)"
    )
    cuerpo = mensaje_con_contexto(turnos, caracteres, letra)

    cliente = await pedir("POST", chat(), cuerpo)

    # Sin sesión iniciada, lo que sigue al cuerpo es la autenticación: el 401 prueba que lo cruzó.
    assert cliente.estado == 401, f"el {nombre} ({len(cuerpo)} bytes) dio {cliente.estado}, no llegó a la ruta"


async def test_el_chat_rechaza_lo_que_ningun_cliente_envia():
    cuerpo = mensaje_con_contexto(50, 8000, "汉")  # 50 turnos de 3 bytes por unidad: 1,2 MB
    assert len(cuerpo) > tope_de("POST", chat())

    cliente = await pedir("POST", chat(), cuerpo)

    assert cliente.estado == 413


async def test_otras_rutas_no_admiten_un_cuerpo_de_chat():
    cuerpo = mensaje_con_contexto(40, 8000, "汉")  # el que el chat sí admite, hacia otra ruta

    cliente = await pedir("POST", "/api/v1/sessions", cuerpo)

    assert cliente.estado == 413, f"el cuerpo del chat en otra ruta dio {cliente.estado}"


def multipart(archivo: int, campos: dict[str, str] | None = None) -> tuple[bytes, str]:
    frontera = "frontera-de-la-prueba"
    partes = [
        f'--{frontera}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n'.encode()
        for n, v in (campos or {"kind": "surveys", "dry_run": "true"}).items()
    ]
    partes.append(
        f'--{frontera}\r\nContent-Disposition: form-data; name="file"; filename="r.csv"\r\n'
        "Content-Type: text/csv\r\n\r\n".encode()
        + b"a" * archivo
        + b"\r\n"
    )
    partes.append(f"--{frontera}--\r\n".encode())
    return b"".join(partes), f"multipart/form-data; boundary={frontera}"


IMPORTACION = "/api/v1/admin/study-imports"


async def test_la_importacion_admite_un_csv_del_tamano_que_acepta_su_ruta():
    from app.services.admin.study_import_service import MAX_UPLOAD_BYTES

    cuerpo, tipo = multipart(MAX_UPLOAD_BYTES)

    cliente = await pedir("POST", IMPORTACION, cuerpo, tipo=tipo)

    # Sin sesión de administrador: el 401 prueba que el CSV del tamaño máximo cruzó el tope.
    assert cliente.estado == 401, f"un CSV de {MAX_UPLOAD_BYTES} bytes dio {cliente.estado}, no llegó a la ruta"


async def test_la_importacion_rechaza_lo_que_pasa_de_su_tope():
    from app.services.admin.study_import_service import MAX_UPLOAD_BYTES

    cuerpo, tipo = multipart(2 * MAX_UPLOAD_BYTES)

    cliente = await pedir("POST", IMPORTACION, cuerpo, tipo=tipo)

    assert cliente.estado == 413
    assert "CSV" in cliente.json()["detail"], (
        "el aviso de la importación debía hablar del archivo, no de «la solicitud»"
    )


def test_el_tope_de_la_importacion_deja_margen_para_el_multipart():
    from app.services.admin.study_import_service import MAX_UPLOAD_BYTES

    tope = tope_de("POST", IMPORTACION)

    assert tope > MAX_UPLOAD_BYTES, "el tope de la importación no deja pasar ni su propio archivo máximo"
    assert tope - MAX_UPLOAD_BYTES <= 128 * KIB, "el margen del multipart es de unos cientos de bytes, no de megas"


def test_cada_tope_propio_apunta_a_una_ruta_que_existe():
    """Si se renombra una ruta, su tope no puede caer en silencio al por defecto."""
    from app.main import TOPES_DEL_CUERPO

    rutas = {(m.upper(), p) for p, ops in app.openapi()["paths"].items() for m in ops}
    for tope in TOPES_DEL_CUERPO:
        casan = [(m, p) for m, p in rutas if m == tope.metodo and tope.patron.search(con_parametros(p))]
        assert len(casan) == 1, (
            f"el tope de {tope.metodo} {tope.patron.pattern} casa con {len(casan)} rutas de la API, y debía ser una"
        )


# --- Toda ruta con cuerpo ------------------------------------------------------------------


def rutas_con_cuerpo() -> list[tuple[str, str, str]]:
    rutas = []
    for ruta, operaciones in app.openapi()["paths"].items():
        for metodo, operacion in operaciones.items():
            contenido = operacion.get("requestBody", {}).get("content", {})
            if contenido:
                tipo = "multipart/form-data" if "multipart/form-data" in contenido else next(iter(contenido))
                rutas.append((metodo.upper(), ruta, tipo))
    return rutas


def con_parametros(plantilla: str) -> str:
    import re

    return re.sub(r"\{[^/]+\}", str(uuid.uuid4()), plantilla)


def test_el_inventario_de_rutas_con_cuerpo_no_esta_vacio():
    assert len(rutas_con_cuerpo()) >= 25, "la API tenía 28 rutas con cuerpo el 2026-10-17"


@pytest.mark.parametrize(("metodo", "plantilla", "tipo"), rutas_con_cuerpo(), ids=lambda v: str(v))
async def test_toda_ruta_con_cuerpo_responde_413_si_se_pasa(metodo, plantilla, tipo):
    """Ninguna ruta se lleva un cuerpo de megas: ni la de JSON ni el multipart, ni con ni sin `Content-Length`."""
    ruta = con_parametros(plantilla)
    # Un multipart bien formado: con basura, el analizador falla antes de llegar al tope.
    cuerpo, tipo = multipart(3 * MIB) if tipo == "multipart/form-data" else (b"x" * (3 * MIB), tipo)
    for declarar in (True, False):
        cliente = Cliente(trozos_de(cuerpo))
        await app(
            peticion(metodo, ruta, tipo=tipo, largo=len(cuerpo) if declarar else None), cliente.receive, cliente.send
        )

        assert cliente.estado == 413, (
            f"{metodo} {plantilla} con 3 MiB ({'con' if declarar else 'sin'} Content-Length) dio {cliente.estado}"
        )
        assert cliente.leidos <= 2 * MIB, f"{metodo} {plantilla} leyó {cliente.leidos} bytes antes de rechazar"


# --- El middleware, solo ------------------------------------------------------------------------


async def test_http_disconnect_pasa_intacto():
    """Si el cliente se va, la app lo ve: el saludo sin historial depende de eso."""
    from app.middleware.tope_del_cuerpo import TopeDelCuerpoMiddleware

    vistos: list[dict] = []

    async def interior(scope, receive, send):
        vistos.append(await receive())  # el cuerpo
        vistos.append(await receive())  # el cliente se fue

    mensajes = iter(
        [
            {"type": "http.request", "body": b"hola", "more_body": True},
            {"type": "http.disconnect"},
        ]
    )

    async def receive():
        return next(mensajes)

    await TopeDelCuerpoMiddleware(interior)(peticion("POST", "/x"), receive, lambda m: asyncio.sleep(0))

    assert [m["type"] for m in vistos] == ["http.request", "http.disconnect"]


async def test_lo_que_no_es_http_pasa_de_largo():
    from app.middleware.tope_del_cuerpo import TopeDelCuerpoMiddleware

    vistos: list[str] = []

    async def interior(scope, receive, send):
        vistos.append(scope["type"])

    middleware = TopeDelCuerpoMiddleware(interior)
    for tipo in ("lifespan", "websocket"):
        await middleware({"type": tipo, "headers": []}, None, None)

    assert vistos == ["lifespan", "websocket"]


async def test_una_cabecera_de_largo_ilegible_no_tumba_la_peticion():
    """Uvicorn ya rechaza un `Content-Length` mal formado; si algo llegara, que pase y se cuente."""
    from app.middleware.tope_del_cuerpo import TopeDelCuerpoMiddleware

    llamadas: list[int] = []

    async def interior(scope, receive, send):
        llamadas.append(1)

    scope = peticion("POST", "/x")
    scope["headers"].append((b"content-length", b"no-es-un-numero"))
    await TopeDelCuerpoMiddleware(interior)(scope, None, None)

    assert llamadas == [1]


def test_el_middleware_es_asgi_puro():
    """Un `BaseHTTPMiddleware` envuelve `receive` y esconde `http.disconnect` (ver `CLAUDE.md`)."""
    from starlette.middleware.base import BaseHTTPMiddleware

    from app.middleware.tope_del_cuerpo import TopeDelCuerpoMiddleware

    assert not issubclass(TopeDelCuerpoMiddleware, BaseHTTPMiddleware)
    assert TopeDelCuerpoMiddleware in {m.cls for m in app.user_middleware}, "la app no registra el tope del cuerpo"
    assert not [m for m in app.user_middleware if issubclass(m.cls, BaseHTTPMiddleware)], (
        "la app tiene un BaseHTTPMiddleware (¿un @app.middleware('http')?): oculta las desconexiones"
    )


def test_el_tope_esta_por_dentro_de_cors():
    """Así el 413 lleva las cabeceras de CORS y el navegador del desarrollo puede leerlo."""
    from fastapi.middleware.cors import CORSMiddleware

    from app.middleware.tope_del_cuerpo import TopeDelCuerpoMiddleware

    orden = [m.cls for m in app.user_middleware]  # de fuera hacia dentro
    assert orden.index(CORSMiddleware) < orden.index(TopeDelCuerpoMiddleware)


# --- Con uvicorn de verdad ------------------------------------------------------------------------


def leer_respuesta(conexion: socket.socket) -> bytes:
    conexion.settimeout(LIMITE_S)
    respuesta = b""
    try:
        while True:
            trozo = conexion.recv(65536)
            if not trozo:
                break
            respuesta += trozo
    except (TimeoutError, ConnectionResetError):
        pass
    return respuesta


@pytest.mark.parametrize("http", ["httptools", "h11"])
def test_con_uvicorn_un_content_length_de_mas_se_rechaza_sin_esperar_el_cuerpo(http):
    with uvicorn_en_un_puerto_libre(http) as puerto:
        conexion = socket.create_connection(("127.0.0.1", puerto), timeout=LIMITE_S)
        conexion.sendall(
            f"POST {LOGIN} HTTP/1.1\r\nHost: 127.0.0.1:{puerto}\r\nContent-Type: application/json\r\n"
            f"Content-Length: {50 * MIB}\r\n\r\n".encode()
        )  # y ni un byte del cuerpo
        # Si el servidor esperara el cuerpo, `leer_respuesta` se rendiría a los LIMITE_S sin nada que leer.
        respuesta = leer_respuesta(conexion)
        conexion.close()

    assert respuesta.startswith(b"HTTP/1.1 413"), respuesta[:60]
    assert json.loads(respuesta.partition(b"\r\n\r\n")[2]) == {"detail": MENSAJE}


@pytest.mark.parametrize("http", ["httptools", "h11"])
def test_con_uvicorn_un_cuerpo_troceado_de_mas_se_corta(http):
    tope = tope_de("POST", LOGIN)
    with uvicorn_en_un_puerto_libre(http) as puerto:
        conexion = socket.create_connection(("127.0.0.1", puerto), timeout=LIMITE_S)
        conexion.sendall(
            f"POST {LOGIN} HTTP/1.1\r\nHost: 127.0.0.1:{puerto}\r\nContent-Type: application/json\r\n"
            "Transfer-Encoding: chunked\r\n\r\n".encode()
        )
        # Exactamente `tope + 1` bytes y ni uno más: así, al pasarse, no queda nada sin leer en el
        # enchufe y el servidor cierra con calma, sin un RST que se lleve la respuesta por delante.
        for largo in [TROZO] * (tope // TROZO) + [tope % TROZO, 1]:
            if largo:
                conexion.sendall(f"{largo:x}\r\n".encode() + b"x" * largo + b"\r\n")
        respuesta = leer_respuesta(conexion)
        conexion.close()

    assert respuesta.startswith(b"HTTP/1.1 413"), respuesta[:60]
    assert b"connection: close" in respuesta.lower().partition(b"\r\n\r\n")[0]
