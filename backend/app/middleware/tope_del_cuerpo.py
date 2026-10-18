"""Tope al tamaño del cuerpo de las peticiones, como middleware ASGI puro (D16 de `sesion-y-cabeceras`).

FastAPI lee entero el cuerpo de cualquier ruta que lo declara, y un 422 lo
devuelve dentro del error: una petición de megas ocupaba la memoria del único
proceso mientras se leía y se volvía a pagar al responder. Este middleware
corta antes de que ninguna ruta lea nada.

Cómo corta, según lo que la petición diga de sí misma:

- Con `Content-Length` mayor que el tope, responde el 413 sin llamar a la
  aplicación: ni se lee el cuerpo ni se espera a que llegue.
- Sin `Content-Length` (`Transfer-Encoding: chunked`), o con uno que miente,
  cuenta lo que entrega `receive`. En cuanto se pasa, lanza un
  `HTTPException(413)` desde `receive`: la ruta estaba leyendo el cuerpo, y
  FastAPI relanza tal cual toda `HTTPException` que sale de ahí (`routing.py`:
  «If a middleware raises an HTTPException, it should be raised again»), de
  modo que la responden los manejadores de siempre, con la misma forma
  `{"detail": ...}` que el resto de los errores y con las cabeceras de CORS y
  de seguridad que llevan todos. Cualquier otra excepción la volvería un 400
  «There was an error parsing the body».

Qué no hace, a propósito:

- No toca `http.disconnect` ni ningún mensaje que no sea `http.request`: el
  saludo sin historial pregunta `request.is_disconnected()` para no dar por
  entregado un saludo que el proxy cortó (`CLAUDE.md`, «No `@app.middleware`»),
  y un `BaseHTTPMiddleware` o un `receive` que se come mensajes lo ocultan.
  Lo fijan `tests/test_tope_del_cuerpo.py` y
  `tests/test_saludo_con_la_pila_real.py`.
- No cierra por sí mismo la conexión de un cuerpo que sigue llegando: el 413
  lleva `Connection: close` y es el servidor quien la cierra.

El tope de cada ruta sale de una tabla que arma `main.py` (`TOPES_DEL_CUERPO`)
con la medición de cada número; lo que no figura en ella usa
`TOPE_POR_DEFECTO`.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import NamedTuple

from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger(__name__)

KIB = 1024
MIB = 1024 * KIB

# 128 KiB: unas siete veces lo mayor que escribe una persona en las demás rutas,
# el texto del consentimiento (18,5 KB, `docs/CONSENTIMIENTO_v3.1.md`).
TOPE_POR_DEFECTO = 128 * KIB
MENSAJE_POR_DEFECTO = "La solicitud es demasiado grande."

# El 413 cierra la conexión: un cliente que mandó de más puede seguir mandando.
_CERRAR = {"Connection": "close"}


class Tope(NamedTuple):
    tope: int
    mensaje: str


@dataclass(frozen=True)
class TopeDeRuta:
    """Un tope propio para las peticiones de un método a las rutas que case `patron`."""

    metodo: str
    patron: re.Pattern[str]
    tope: int
    mensaje: str


def tope_para(topes: Sequence[TopeDeRuta], metodo: str, ruta: str) -> Tope:
    """El tope que rige para `metodo ruta`: el primero propio que case, o el de siempre."""
    for propio in topes:
        if propio.metodo == metodo and propio.patron.search(ruta):
            return Tope(propio.tope, propio.mensaje)
    return Tope(TOPE_POR_DEFECTO, MENSAJE_POR_DEFECTO)


def _largo_declarado(scope: Scope) -> int | None:
    """El `Content-Length` de la petición, o `None` si falta o no es un número.

    Uvicorn ya rechaza uno mal formado antes de que la petición llegue aquí; si
    algo llegara, se deja pasar y se cuenta el cuerpo de todos modos.
    """
    valor = Headers(scope=scope).get("content-length")
    if valor is None:
        return None
    try:
        return int(valor)
    except ValueError:
        return None


class TopeDelCuerpoMiddleware:
    def __init__(self, app: ASGIApp, topes: Sequence[TopeDeRuta] = ()) -> None:
        self.app = app
        self.topes = tuple(topes)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        tope, mensaje = tope_para(self.topes, scope["method"], scope["path"])

        declarado = _largo_declarado(scope)
        if declarado is not None and declarado > tope:
            # Sin identificadores: la ruta lleva ids de conversación o de cuenta.
            logger.warning("Cuerpo rechazado: %s declara %d bytes y el tope es %d", scope["method"], declarado, tope)
            respuesta = JSONResponse({"detail": mensaje}, status_code=413, headers=_CERRAR)
            await respuesta(scope, receive, send)
            return

        recibidos = 0

        async def receive_con_tope() -> Message:
            nonlocal recibidos
            mensaje_asgi = await receive()
            if mensaje_asgi["type"] == "http.request":
                recibidos += len(mensaje_asgi.get("body", b""))
                if recibidos > tope:
                    logger.warning(
                        "Cuerpo cortado: %s pasó de %d bytes (el tope es %d)", scope["method"], recibidos, tope
                    )
                    raise HTTPException(status_code=413, detail=mensaje, headers=_CERRAR)
            return mensaje_asgi

        await self.app(scope, receive_con_tope, send)
