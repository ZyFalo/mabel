"""La redirección al dominio canónico, contra la app de verdad (`app.main.app`).

Lo que entra por un host antiguo (`REDIRECT_HOSTS`, el `*.up.railway.app` de
antes de `soymabel.com`) se lleva al canónico: 301 para GET y HEAD, 308 para
lo demás, porque los navegadores convierten un 301 en GET y perderían el
cuerpo. El sondeo de salud de Railway queda fuera: llega con el host interno,
y un 301 haría que el despliegue se diera por fallido.

Estas pruebas fijan ese comportamiento para poder cambiar cómo está montado:
hasta el 2026-09-26 era un `@app.middleware("http")`, que en Starlette es un
`BaseHTTPMiddleware`, y eso le ocultaba al saludo que el cliente se había ido
(`request.is_disconnected()` devolvía siempre `False`; validación de
`flujo-del-estudiante`, C1/P1). Ahora es un middleware ASGI puro, con las
mismas redirecciones y la misma excepción. Se escribieron antes del cambio y
pasaban con el middleware viejo.
"""

from __future__ import annotations

import httpx
import pytest

from app.core.config import settings
from app.main import CanonicalHostMiddleware, app

CANONICO = "soymabel.com"
ANTIGUO = "mabel-web.up.railway.app"


@pytest.fixture
def dominios(monkeypatch):
    monkeypatch.setattr(settings, "CANONICAL_HOST", CANONICO)
    monkeypatch.setattr(settings, "REDIRECT_HOSTS", f"{ANTIGUO},otro-viejo.example.com")


async def pedir(metodo: str, ruta: str, host: str) -> httpx.Response:
    transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        return await cliente.request(metodo, ruta, headers={"host": host})


@pytest.mark.parametrize(
    ("metodo", "codigo"),
    [("GET", 301), ("HEAD", 301), ("POST", 308), ("PUT", 308), ("PATCH", 308), ("DELETE", 308)],
)
async def test_un_host_antiguo_va_al_canonico_con_su_codigo(dominios, metodo, codigo):
    respuesta = await pedir(metodo, "/session/abc/chat?modo=voz&x=1", ANTIGUO)

    assert respuesta.status_code == codigo, f"{metodo} desde el host antiguo dio {respuesta.status_code}"
    assert respuesta.headers["location"] == f"https://{CANONICO}/session/abc/chat?modo=voz&x=1"


async def test_el_puerto_y_las_mayusculas_del_host_no_lo_esconden(dominios):
    respuesta = await pedir("GET", "/home", "Mabel-Web.UP.railway.app:443")

    assert respuesta.status_code == 301
    assert respuesta.headers["location"] == f"https://{CANONICO}/home"


async def test_una_peticion_de_la_api_desde_el_host_antiguo_no_llega_a_la_api(dominios):
    # Ni autenticación ni base: la redirección responde antes que nada.
    respuesta = await pedir("POST", "/api/v1/sessions/abc/messages", ANTIGUO)

    assert respuesta.status_code == 308
    assert respuesta.headers["location"] == f"https://{CANONICO}/api/v1/sessions/abc/messages"


async def test_el_sondeo_de_railway_no_se_redirige(dominios):
    respuesta = await pedir("GET", "/api/v1/health", ANTIGUO)

    assert respuesta.status_code == 200, "el sondeo de salud se redirigió: Railway daría el despliegue por fallido"
    assert respuesta.json()["status"] == "ok"


async def test_el_host_canonico_pasa_sin_tocar(dominios):
    respuesta = await pedir("GET", "/api/v1/health", CANONICO)

    assert respuesta.status_code == 200


@pytest.mark.parametrize("que_falta", ["CANONICAL_HOST", "REDIRECT_HOSTS"])
async def test_sin_configurar_no_se_redirige_nada(dominios, monkeypatch, que_falta):
    monkeypatch.setattr(settings, que_falta, "")

    respuesta = await pedir("GET", "/api/v1/health", ANTIGUO)

    assert respuesta.status_code == 200


async def test_lo_que_no_es_http_pasa_de_largo(dominios):
    """El arranque (`lifespan`) y los websockets siguen hasta la app sin tocarse."""
    vistos: list[str] = []

    async def interior(scope, receive, send):
        vistos.append(scope["type"])

    middleware = CanonicalHostMiddleware(interior)
    for tipo in ("lifespan", "websocket"):
        await middleware({"type": tipo, "headers": [(b"host", ANTIGUO.encode())]}, None, None)

    assert vistos == ["lifespan", "websocket"]
