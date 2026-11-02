"""Tope al tamaño del cuerpo de las peticiones, como middleware ASGI puro (D16 de `sesion-y-cabeceras`).

FastAPI lee entero el cuerpo de cualquier ruta que lo declara, y un 422 lo
devuelve dentro del error: una petición de megas ocupaba la memoria del único
proceso mientras se leía y se volvía a pagar al responder. Este middleware
corta antes de que ninguna ruta lea nada.

Cómo corta, según lo que la petición diga de sí misma:

- Con `Content-Length` mayor que el tope, responde el 413 sin llamar a la
  aplicación: ni se lee el cuerpo ni se espera a que llegue.
- Sin `Content-Length` (`Transfer-Encoding: chunked`), o con uno que miente,
  cuenta lo que entrega `receive`. En cuanto se pasa **no lanza nada**: le dice
  a la aplicación lo mismo que le diría un cliente que se fue, un
  `http.disconnect`, y a partir de ahí no vuelve a leer del servidor. Quien
  contesta es el propio middleware, igual en todas las rutas:
  - Si la respuesta aún no empezó, un 413 limpio (`{"detail": ...}`, con
    `Connection: close`) y se descarta lo que la aplicación conteste después:
    una ruta que lee el cuerpo (FastAPI) responde un 400 «There was an error
    parsing the body» al ver la desconexión, y no es ese el aviso que vale.
  - Si ya empezó (un stream, como el saludo con latido: no lee el cuerpo, pero
    Starlette sí consume sus mensajes para enterarse de la desconexión), el 200
    ya salió y no se puede cambiar. La aplicación ve la desconexión, deja de
    generar y cancela lo que estaba esperando (el modelo incluido), y el
    middleware cierra el cuerpo con un último trozo vacío. **El cliente ve un
    200 con un stream que termina sin lo que faltaba, bien formado**, no una
    conexión abortada, y el registro no queda con una excepción sin tratar.
  - Una excepción de la aplicación después del corte no escapa (se anota); una
    sin corte sigue su camino hacia `ServerErrorMiddleware`.

  El primer diseño lanzaba una `HTTPException(413)` desde `receive` y dependía
  de que FastAPI estuviera leyendo el cuerpo y la relanzara (`routing.py`: «If a
  middleware raises an HTTPException, it should be raised again»). Una ruta que
  nunca lo lee y devuelve un `StreamingResponse` tiene a Starlette consumiendo
  esos mensajes dentro del grupo de tareas de la respuesta
  (`listen_for_disconnect`): la excepción escapaba a mitad del stream
  (revisión de código, 2026-10-17).

Qué no hace, a propósito:

- Antes del corte no toca `http.disconnect` ni ningún mensaje que no sea
  `http.request`: el saludo sin historial pregunta `request.is_disconnected()`
  para no dar por entregado un saludo que el proxy cortó (`CLAUDE.md`, «No
  `@app.middleware`»), y un `BaseHTTPMiddleware` o un `receive` que se come
  mensajes lo ocultan. Lo fijan `tests/test_tope_del_cuerpo.py` y
  `tests/test_saludo_con_la_pila_real.py`.
- No cierra por sí mismo la conexión de un cuerpo que sigue llegando: el 413
  lleva `Connection: close` y es el servidor quien la cierra. Tras un stream ya
  empezado no hay cabecera que añadir, y el servidor descarta lo que quede del
  cuerpo.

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
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger(__name__)

KIB = 1024
MIB = 1024 * KIB

# 128 KiB: unas siete veces lo mayor que escribe una persona en las demás rutas,
# el texto del consentimiento (18,5 KB, `docs/CONSENTIMIENTO_v3.2.md`).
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
        cortado = False  # el cuerpo pasó del tope: el cliente «se fue» para la aplicación
        iniciada = False  # ya salió un `http.response.start`, el de la aplicación o el 413
        terminada = False  # ya salió el último trozo del cuerpo
        descartar = False  # el middleware ya cerró la respuesta (su 413, o el final de un stream): lo demás se descarta

        async def responder_413() -> None:
            nonlocal iniciada, terminada, descartar
            if iniciada:
                return
            iniciada = descartar = True  # antes de esperar: dos tareas no lo mandan dos veces
            respuesta = JSONResponse({"detail": mensaje}, status_code=413, headers=_CERRAR)
            await respuesta(scope, receive_con_tope, send)
            terminada = True

        async def receive_con_tope() -> Message:
            nonlocal recibidos, cortado
            if cortado:
                return {"type": "http.disconnect"}
            mensaje_asgi = await receive()
            if mensaje_asgi["type"] == "http.request":
                recibidos += len(mensaje_asgi.get("body", b""))
                if recibidos > tope:
                    cortado = True
                    logger.warning(
                        "Cuerpo cortado: %s pasó de %d bytes (el tope es %d)", scope["method"], recibidos, tope
                    )
                    return {"type": "http.disconnect"}
            return mensaje_asgi

        async def send_con_tope(mensaje_asgi: Message) -> None:
            nonlocal iniciada, terminada
            if descartar:
                return
            if cortado and not iniciada:
                # La aplicación contesta algo después del corte (un 400 por el cuerpo que no llegó, un
                # error): el aviso que vale es el 413.
                await responder_413()
                return
            if mensaje_asgi["type"] == "http.response.start":
                iniciada = True
            elif mensaje_asgi["type"] == "http.response.body" and not mensaje_asgi.get("more_body", False):
                terminada = True
            await send(mensaje_asgi)

        try:
            await self.app(scope, receive_con_tope, send_con_tope)
        except Exception as error:
            if not cortado:
                raise
            # La aplicación no soportó que el cliente «se fuera». No es un fallo suyo: el cliente es
            # quien mandó de más, y la respuesta se resuelve abajo.
            logger.info("Cuerpo cortado: la aplicación terminó con %s tras el corte", type(error).__name__)

        if cortado:
            if not iniciada:
                await responder_413()
            elif not terminada:
                # Un stream que ya empezó: el 200 salió y no se cambia; se cierra bien formado.
                terminada = descartar = True
                await send({"type": "http.response.body", "body": b"", "more_body": False})
