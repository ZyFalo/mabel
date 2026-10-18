"""Toda respuesta de la aplicación lleva las cabeceras de seguridad básicas (SEG-08a, D8 de `sesion-y-cabeceras`).

Qué protege. Medido en producción el 2026-09-27 con `curl`: ni el documento, ni la
API, ni `sw.js` llevaban `Strict-Transport-Security`, `X-Content-Type-Options`,
`X-Frame-Options`, `Referrer-Policy` ni `Content-Security-Policy`. Un middleware
ASGI puro las añade a toda respuesta, y lo hace por fuera de todo lo demás: así
también las llevan la redirección canónica y los errores que responde una ruta.

Todo cruza `app.main.app` entera. Una prueba sobre el middleware solo no ve lo que
importa: que esté registrado, y en qué orden respecto de CORS, de la redirección
canónica y del tope del cuerpo.

Dos cosas quedan fuera, y el diseño las dice:

- El 500 de una excepción no controlada lo genera `ServerErrorMiddleware`, que
  Starlette pone por fuera de todo middleware propio. Es texto plano, sin datos.
- HSTS solo con `CANONICAL_HOST`: el backend no sabe si la petición llegó por HTTPS,
  porque detrás de Cloudflare y Railway ve la del proxy.
"""

from __future__ import annotations

import ast
import types
from pathlib import Path

import httpx
import pytest
from starlette.middleware.base import BaseHTTPMiddleware

import app.main as principal
from app.core.config import settings
from app.main import app
from app.middleware.auth import require_consent
from app.routers import session_router
from tests.support import make_user
from tests.test_memoria_sin_historial import montar

CANONICO = "soymabel.com"
ANTIGUO = "mabel-web.up.railway.app"

BASICAS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-frame-options": "DENY",
}


@pytest.fixture(autouse=True)
def sin_dominio(monkeypatch):
    """Cada prueba parte de un entorno sin dominio canónico; las que lo necesitan lo ponen."""
    monkeypatch.setattr(settings, "CANONICAL_HOST", "")
    monkeypatch.setattr(settings, "REDIRECT_HOSTS", "")


@pytest.fixture
def dominios(monkeypatch):
    monkeypatch.setattr(settings, "CANONICAL_HOST", CANONICO)
    monkeypatch.setattr(settings, "REDIRECT_HOSTS", f"{ANTIGUO},otro-viejo.example.com")


def cliente_de(aplicacion) -> httpx.AsyncClient:
    transporte = httpx.ASGITransport(app=aplicacion, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transporte, base_url="http://prueba")


def comprobar_las_basicas(respuesta: httpx.Response, que: str) -> None:
    for nombre, valor in BASICAS.items():
        assert respuesta.headers.get(nombre) == valor, (
            f"{que} ({respuesta.status_code}): {nombre} = {respuesta.headers.get(nombre)!r}, y debía ser {valor!r}"
        )
    politica = respuesta.headers.get("content-security-policy", "")
    assert "frame-ancestors 'none'" in politica, (
        f"{que} ({respuesta.status_code}): content-security-policy = {politica!r}"
    )


# --- Una aplicación con el build servido, sin tocar el repositorio -----------------------------


def cargar_la_app_con_la_spa(carpeta: Path) -> types.ModuleType:
    """`app/main.py` ejecutado otra vez, con `static/` apuntando a `carpeta`.

    El módulo decide al importarse si sirve la SPA (`backend/static` existe solo en la imagen de
    producción), y en un clon limpio no existe. Crearla aquí ensuciaría el repositorio y chocaría con
    quien tenga el build puesto (la serie e2e del proyecto `build`); en vez de eso se ejecuta el mismo
    texto del módulo con otra carpeta, y la aplicación que sale tiene la misma pila de middlewares y
    las mismas rutas que la de verdad.
    """
    ruta = Path(principal.__file__)
    fuente = ruta.read_text(encoding="utf-8")
    ancla = '_FRONTEND_DIR = (Path(__file__).resolve().parent.parent / "static").resolve()'
    assert ancla in fuente, "main.py cambió la línea que fija la carpeta del build: ajustar esta prueba"
    modulo = types.ModuleType("app.main_con_la_spa")
    modulo.__file__ = str(ruta)
    codigo = compile(fuente.replace(ancla, f"_FRONTEND_DIR = Path({str(carpeta)!r}).resolve()"), str(ruta), "exec")
    exec(codigo, modulo.__dict__)
    return modulo


@pytest.fixture
def app_con_la_spa(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-abc.js").write_text("export {}", encoding="utf-8")
    (tmp_path / "index.html").write_text("<!doctype html><title>Mabel</title>", encoding="utf-8")
    (tmp_path / "sw.js").write_text("self.skipWaiting()", encoding="utf-8")
    return cargar_la_app_con_la_spa(tmp_path).app


# --- Cada clase de respuesta ----------------------------------------------------------------------


async def pedir_la_salud():
    async with cliente_de(app) as cliente:
        return await cliente.get("/api/v1/health")


async def pedir_una_ruta_que_no_existe():
    async with cliente_de(app) as cliente:
        return await cliente.get("/api/v1/no-existe")


async def pedir_sin_sesion():
    async with cliente_de(app) as cliente:
        return await cliente.get("/api/v1/users/me")


async def pedir_un_cuerpo_mal_formado():
    async with cliente_de(app) as cliente:
        return await cliente.post("/api/v1/auth/login", json={"email": "a@academia.umb.edu.co"})


async def pedir_un_cuerpo_de_mas():
    async with cliente_de(app) as cliente:
        return await cliente.post("/api/v1/auth/login", content=b"x" * (1024 * 1024))


async def pedir_el_chat():
    """El flujo SSE del chat: la respuesta que más tarda y la única que se emite por trozos."""
    h = montar(save_history=False)
    usuario = make_user(user_id=h.sesion.user_id)
    app.dependency_overrides[require_consent] = lambda: usuario
    app.dependency_overrides[session_router._get_chat_service] = lambda: h.servicio
    try:
        async with cliente_de(app) as cliente:
            respuesta = await cliente.post(f"/api/v1/sessions/{h.sesion.id}/messages", json={"content": "hola"})
    finally:
        app.dependency_overrides.pop(require_consent, None)
        app.dependency_overrides.pop(session_router._get_chat_service, None)
    assert "text/event-stream" in respuesta.headers["content-type"], respuesta.text
    return respuesta


CLASES = {
    "la API": pedir_la_salud,
    "una ruta de la API que no existe (404)": pedir_una_ruta_que_no_existe,
    "una ruta sin sesión (401)": pedir_sin_sesion,
    "un cuerpo mal formado (422)": pedir_un_cuerpo_mal_formado,
    "un cuerpo demasiado grande (413)": pedir_un_cuerpo_de_mas,
    "el flujo SSE del chat": pedir_el_chat,
}


@pytest.mark.parametrize("pedir", CLASES.values(), ids=CLASES.keys())
async def test_toda_respuesta_lleva_las_cabeceras_basicas(pedir):
    respuesta = await pedir()

    comprobar_las_basicas(respuesta, "la respuesta")


@pytest.mark.parametrize("ruta", ["/", "/sw.js", "/assets/index-abc.js", "/session/abc/chat"])
async def test_el_documento_y_los_archivos_de_la_spa_las_llevan(app_con_la_spa, ruta):
    async with cliente_de(app_con_la_spa) as cliente:
        respuesta = await cliente.get(ruta)

    assert respuesta.status_code == 200, f"{ruta} dio {respuesta.status_code}"
    comprobar_las_basicas(respuesta, ruta)


async def test_el_404_de_un_artefacto_pwa_que_falta_las_lleva(app_con_la_spa):
    async with cliente_de(app_con_la_spa) as cliente:
        respuesta = await cliente.get("/workbox-que-no-existe.js")

    assert respuesta.status_code == 404
    comprobar_las_basicas(respuesta, "un 404 de la SPA")


async def test_la_respuesta_de_cors_las_lleva(monkeypatch):
    """Las dos cabeceras de CORS y las de seguridad conviven en la misma respuesta."""
    origen = settings.cors_origins_list[0]
    async with cliente_de(app) as cliente:
        respuesta = await cliente.get("/api/v1/health", headers={"origin": origen})

    assert respuesta.headers.get("access-control-allow-origin") == origen
    comprobar_las_basicas(respuesta, "una respuesta con CORS")


async def test_el_preflight_las_lleva():
    origen = settings.cors_origins_list[0]
    async with cliente_de(app) as cliente:
        respuesta = await cliente.options(
            "/api/v1/auth/login",
            headers={"origin": origen, "access-control-request-method": "POST"},
        )

    assert respuesta.status_code == 200
    comprobar_las_basicas(respuesta, "el preflight de CORS")


# --- La redirección canónica ------------------------------------------------------------------------


@pytest.mark.parametrize(("metodo", "codigo"), [("GET", 301), ("POST", 308)])
async def test_la_redireccion_tambien_las_lleva(dominios, metodo, codigo):
    async with cliente_de(app) as cliente:
        respuesta = await cliente.request(metodo, "/session/abc/chat", headers={"host": ANTIGUO})

    assert respuesta.status_code == codigo, "no hubo redirección: la prueba no mide lo que dice"
    comprobar_las_basicas(respuesta, "la redirección canónica")
    assert respuesta.headers.get("strict-transport-security"), "la redirección no lleva HSTS"


# --- HSTS: solo con dominio canónico -------------------------------------------------------------------


async def test_sin_dominio_canonico_no_hay_hsts():
    async with cliente_de(app) as cliente:
        respuesta = await cliente.get("/api/v1/health")

    assert "strict-transport-security" not in respuesta.headers, (
        "sin CANONICAL_HOST (desarrollo y pruebas) HSTS fijaría HTTPS en localhost"
    )
    comprobar_las_basicas(respuesta, "la respuesta sin dominio canónico")


async def test_con_dominio_canonico_hay_hsts(dominios):
    async with cliente_de(app) as cliente:
        respuesta = await cliente.get("/api/v1/health", headers={"host": CANONICO})

    hsts = respuesta.headers.get("strict-transport-security")
    # Un día en el primer despliegue; un año tras una semana sin incidencias (tarea 12.9).
    assert hsts == "max-age=86400", f"strict-transport-security = {hsts!r}"
    assert "includeSubDomains" not in hsts and "preload" not in hsts


# --- Cómo está montado --------------------------------------------------------------------------------


def test_el_middleware_es_asgi_puro():
    """Un `BaseHTTPMiddleware` envuelve `receive` y esconde `http.disconnect` (`CLAUDE.md`).

    La prueba de comportamiento es `test_saludo_con_la_pila_real.py`, que atraviesa esta misma app; esta
    mira lo que la deja romperse sin que nadie lo note: un `@app.middleware("http")` nuevo.
    """
    from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware

    assert not issubclass(CabecerasDeSeguridadMiddleware, BaseHTTPMiddleware)
    assert not [m for m in app.user_middleware if issubclass(m.cls, BaseHTTPMiddleware)], (
        "la app tiene un BaseHTTPMiddleware (¿un @app.middleware('http')?): oculta las desconexiones"
    )


def test_el_middleware_es_el_mas_externo_de_los_propios():
    from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware

    assert app.user_middleware[0].cls is CabecerasDeSeguridadMiddleware, (
        "debe registrarse el último para envolver también la redirección canónica y el CORS"
    )


async def test_no_envuelve_receive():
    """Solo toca `send`: lo que la app recibe es lo que el servidor entregó, objeto por objeto."""
    from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware

    visto = []

    async def interior(scope, receive, send):
        visto.append(receive)

    async def receive():
        return {"type": "http.disconnect"}

    await CabecerasDeSeguridadMiddleware(interior)({"type": "http", "headers": []}, receive, None)

    assert visto == [receive]


async def test_lo_que_no_es_http_pasa_de_largo():
    from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware

    vistos: list[tuple[str, object]] = []

    async def interior(scope, receive, send):
        vistos.append((scope["type"], send))

    async def send(mensaje):
        pass

    middleware = CabecerasDeSeguridadMiddleware(interior)
    for tipo in ("lifespan", "websocket"):
        await middleware({"type": tipo, "headers": []}, None, send)

    assert vistos == [("lifespan", send), ("websocket", send)], "el `send` de un websocket o del arranque no se toca"


async def test_si_una_ruta_fijo_la_suya_rige_la_de_la_aplicacion_sin_duplicarse():
    """Una sola copia de cada cabecera, y es la de la aplicación."""
    from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware

    enviados: list[dict] = []

    async def interior(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": [(b"x-frame-options", b"SAMEORIGIN")]})
        await send({"type": "http.response.body", "body": b""})

    async def send(mensaje):
        enviados.append(mensaje)

    await CabecerasDeSeguridadMiddleware(interior)({"type": "http", "path": "/", "headers": []}, None, send)

    marcos = [v for k, v in enviados[0]["headers"] if k == b"x-frame-options"]
    assert marcos == [b"DENY"]


def test_ningun_modulo_usa_un_middleware_que_oculte_las_desconexiones():
    """Ni en `main.py` ni en un módulo nuevo: el patrón que ocultó las desconexiones no puede volver."""
    raiz = Path(principal.__file__).parent
    culpables = []
    for archivo in raiz.rglob("*.py"):
        arbol = ast.parse(archivo.read_text(encoding="utf-8"))
        for nodo in ast.walk(arbol):
            if isinstance(nodo, ast.Call) and isinstance(nodo.func, ast.Attribute) and nodo.func.attr == "middleware":
                culpables.append(f"{archivo.relative_to(raiz)}:{nodo.lineno}")
            if isinstance(nodo, ast.ImportFrom) and nodo.module == "starlette.middleware.base":
                culpables.append(f"{archivo.relative_to(raiz)}:{nodo.lineno}")
    assert not culpables, f"usan un middleware que oculta las desconexiones: {culpables}"


# --- Las cabeceras en sí ---------------------------------------------------------------------------------------


def test_una_cabecera_http_es_latin_1_y_estas_son_ascii():
    """Un acento o un carácter raro en una cabecera rompería `MutableHeaders` en cada respuesta."""
    from app.middleware.cabeceras_de_seguridad import cabeceras_de_seguridad

    for nombre, valor in cabeceras_de_seguridad().items():
        assert nombre.isascii() and valor.isascii(), f"la cabecera {nombre} no es ASCII"


# --- La política de contenido (SEG-08b, D9) ---------------------------------------------------------------


def directivas(politica: str) -> dict[str, list[str]]:
    """`script-src 'self'; img-src 'self'` → `{"script-src": ["'self'"], "img-src": ["'self'"]}`."""
    resultado: dict[str, list[str]] = {}
    for parte in politica.split(";"):
        palabras = parte.split()
        if palabras:
            assert palabras[0] not in resultado, f"la directiva {palabras[0]} está repetida"
            resultado[palabras[0]] = palabras[1:]
    return resultado


async def la_politica_de(ruta: str, aplicacion=app) -> dict[str, list[str]]:
    async with cliente_de(aplicacion) as cliente:
        respuesta = await cliente.get(ruta)
    return directivas(respuesta.headers["content-security-policy"])


# La de D9, directiva por directiva. Si cambia, cambia aquí y en `design.md` a la vez.
POLITICA_ESPERADA = {
    "default-src": ["'self'"],
    "script-src": ["'self'"],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "img-src": ["'self'"],
    "connect-src": ["'self'", "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
    "worker-src": ["'self'"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
}


async def test_la_politica_es_la_de_d9():
    assert await la_politica_de("/api/v1/health") == POLITICA_ESPERADA


async def test_la_politica_no_admite_scripts_en_linea():
    politica = await la_politica_de("/api/v1/health")

    assert politica["script-src"] == ["'self'"], f"script-src = {politica['script-src']}"
    for directiva, fuentes in politica.items():
        assert "'unsafe-eval'" not in fuentes, f"{directiva} admite 'unsafe-eval'"
        if directiva != "style-src":
            assert "'unsafe-inline'" not in fuentes, f"{directiva} admite 'unsafe-inline'"
        assert "blob:" not in fuentes, f"{directiva} admite blob:"
        assert "data:" not in fuentes, f"{directiva} admite data:"
        assert "*" not in fuentes, f"{directiva} admite cualquier origen"
        assert "http:" not in fuentes, f"{directiva} admite cualquier origen http"


async def test_el_service_worker_puede_descargar_las_fuentes(app_con_la_spa):
    """El service worker las pide con `fetch` (`CacheFirst`), y le aplica la política de la respuesta de `sw.js`."""
    politica = await la_politica_de("/sw.js", app_con_la_spa)

    for origen in ("https://fonts.googleapis.com", "https://fonts.gstatic.com"):
        assert origen in politica["connect-src"], f"el service worker no podría descargar de {origen}"


async def test_las_fuentes_y_los_estilos_de_google_se_admiten_donde_se_usan():
    politica = await la_politica_de("/api/v1/health")

    assert "https://fonts.googleapis.com" in politica["style-src"], "la hoja de Google Fonts"
    assert "https://fonts.gstatic.com" in politica["font-src"], "los archivos woff2"
    assert "'unsafe-inline'" in politica["style-src"], "cuatro diálogos del panel llevan un <style> en línea"


@pytest.mark.parametrize("ruta", ["/docs", "/redoc"])
async def test_la_documentacion_de_la_api_conserva_su_politica_minima(ruta):
    """Swagger UI y ReDoc cargan scripts de un CDN y llevan uno en línea: con la política completa no abrirían."""
    politica = await la_politica_de(ruta)

    assert politica == {"frame-ancestors": ["'none'"]}


async def test_el_resto_de_los_estados_lleva_la_politica_completa(app_con_la_spa):
    async with cliente_de(app_con_la_spa) as cliente:
        for ruta in ("/", "/sw.js", "/api/v1/no-existe", "/api/v1/users/me"):
            respuesta = await cliente.get(ruta)
            assert directivas(respuesta.headers["content-security-policy"]) == POLITICA_ESPERADA, ruta
