"""Cabeceras de seguridad en toda respuesta, como middleware ASGI puro (SEG-08a, D8 de `sesion-y-cabeceras`).

Medido en producción el 2026-09-27: ni el documento, ni la API, ni `sw.js` llevaban
HSTS, `nosniff`, `Referrer-Policy`, protección contra el enmarcado ni CSP.

Qué añade a cada respuesta:

- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: same-origin`, y no `strict-origin-when-cross-origin`: las rutas
  llevan el id de la conversación (`/session/<uuid>/chat`), las respuestas de Mabel
  pueden traer enlaces externos, y lo único que se pide a otro origen son las
  fuentes de Google.
- `X-Frame-Options: DENY` y, en la política de contenido, `frame-ancestors 'none'`:
  nadie puede enmarcar la aplicación. La segunda es la moderna; la primera cubre a
  los navegadores que no la leen.
- `Content-Security-Policy` (`POLITICA_DE_CONTENIDO`, SEG-08b): scripts solo del propio
  origen, sin `blob:` ni en línea; estilos propios y de Google (con `'unsafe-inline'`, por
  cuatro `<style>` del panel); fuentes de Google también en `connect-src`, porque las
  descarga el service worker con `fetch` y le rige la política de la respuesta de `sw.js`.
  Cada directiva y su porqué: `design.md` de `sesion-y-cabeceras`, D9. **Excepción**: la
  documentación de la API (`/docs`, `/redoc`) conserva solo `frame-ancestors 'none'`;
  Swagger UI y ReDoc cargan scripts de un CDN y llevan uno en línea, y con la política
  completa no abrirían.
- `Strict-Transport-Security`, solo con `CANONICAL_HOST` configurado: el backend no
  sabe si la petición llegó por HTTPS, porque detrás de Cloudflare y Railway ve la
  del proxy, y los navegadores ignoran HSTS recibido por HTTP. Sin dominio canónico
  (desarrollo, pruebas) no aportaría nada, y fijaría HTTPS en `localhost`. Un día
  en el primer despliegue; tras una semana sin incidencias, un commit aparte lo
  sube a un año. Ni `includeSubDomains` ni `preload`.

Por qué un middleware ASGI puro y registrado el último (el más externo de los
propios): también llevan las cabeceras la redirección canónica y los errores que
responde una ruta. Solo envuelve `send`; no toca `receive`, así que
`request.is_disconnected()` sigue viendo las desconexiones. Un
`@app.middleware("http")` es un `BaseHTTPMiddleware` y las oculta
(`tests/test_saludo_con_la_pila_real.py`).

Lo que queda fuera, y se documenta en vez de envolver la aplicación entera (eso
cambiaría el objeto `app` que importan uvicorn y las pruebas): el 500 de una
excepción no controlada. Lo genera `ServerErrorMiddleware`, que Starlette pone por
fuera de todo middleware propio. Es texto plano, sin datos.
"""

from __future__ import annotations

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings

# Un día. Se sube a 31 536 000 (un año) en un commit aparte, tras una semana sin
# incidencias (tarea 12.9 de `sesion-y-cabeceras`); su prueba se ajusta con él.
# Marcha atrás: `max-age=0` durante un día antes de retirar la cabecera, para
# deshacer lo que los navegadores ya recordaron (`docs/DEPLOY_RUNBOOK.md`).
HSTS_MAX_AGE_S = 86_400

# La política de D9, directiva por directiva. `default-src 'self'` cubre lo que no se nombra
# (por ejemplo `frame-src` y `child-src`). Quien la cambie cambia también `POLITICA_ESPERADA`
# en `tests/test_cabeceras_de_seguridad.py` y D9, a la vez.
POLITICA_DE_CONTENIDO = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self'",
        "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
        "worker-src 'self'",
        "manifest-src 'self'",
        "media-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)

# Lo que FastAPI sirve con scripts de un CDN y uno en línea (`/docs`, su redirección de OAuth y
# `/redoc`). Sin la excepción, la documentación de la API no abre ni en local.
POLITICA_DE_LA_DOCUMENTACION = "frame-ancestors 'none'"
RUTAS_DE_LA_DOCUMENTACION = ("/docs", "/redoc")

_FIJAS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
}


def _es_la_documentacion(ruta: str) -> bool:
    return any(ruta == base or ruta.startswith(base + "/") for base in RUTAS_DE_LA_DOCUMENTACION)


def cabeceras_de_seguridad(ruta: str = "") -> dict[str, str]:
    """Las cabeceras que lleva toda respuesta a `ruta` (HSTS depende de `CANONICAL_HOST`, que se lee en cada una)."""
    cabeceras = dict(_FIJAS)
    cabeceras["Content-Security-Policy"] = (
        POLITICA_DE_LA_DOCUMENTACION if _es_la_documentacion(ruta) else POLITICA_DE_CONTENIDO
    )
    if settings.CANONICAL_HOST:
        cabeceras["Strict-Transport-Security"] = f"max-age={HSTS_MAX_AGE_S}"
    return cabeceras


class CabecerasDeSeguridadMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_con_cabeceras(mensaje: Message) -> None:
            if mensaje["type"] == "http.response.start":
                cabeceras = MutableHeaders(scope=mensaje)
                for nombre, valor in cabeceras_de_seguridad(scope["path"]).items():
                    cabeceras[nombre] = valor
            await send(mensaje)

        await self.app(scope, receive, send_con_cabeceras)
