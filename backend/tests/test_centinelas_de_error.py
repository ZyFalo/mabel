"""Los centinelas de error se comparan por igualdad y se traducen en un solo sitio (A-8, `convenciones-y-herramientas`).

Qué protege. Un servicio lanza `ValueError("SESSION_NOT_FOUND")` y el router decide qué código y qué texto
recibe el cliente. Las rutas de conversaciones y reportes buscaban el centinela como SUBCADENA del texto de la
excepción (`"NOT_FOUND" in msg`, diecisiete comparaciones), y tres de ellas contestaban 403 «Acceso denegado» a
cualquier `ValueError` que no reconocían. Hoy no se alcanza ningún mal casado, pero es una trampa que espera:
un centinela nuevo cuyo nombre contenga uno viejo (`REPORT_NOT_FOUND`, `NOT_FOUND_IN_CACHE`…) se traduciría a la
respuesta equivocada, y un fallo propio saldría disfrazado de falta de permisos.

Ahora hay una tabla por familia de rutas (`app/routers/centinelas_http.py`) y un solo traductor, y las
constantes viven en `app/core/centinelas.py`. Lo que se fija aquí, por HTTP y con los routers reales:

- cada centinela de cada ruta da el mismo código y el mismo texto de siempre;
- lo que la ruta no conoce NO se disfraza: sale como un 500 (antes, tres rutas lo devolvían como 403);
- comparar es igualar: ni `NOT_FOUND` suelto ni `SESSION_NOT_FOUND_Y_MAS` casan con `SESSION_NOT_FOUND`.

Y, por AST, que ningún router vuelve a comparar por subcadena, que no escribe como literal un centinela
compartido, que hay un solo traductor y que cada constante la lanza algún servicio.
"""

from __future__ import annotations

import ast
import importlib
import uuid
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI, HTTPException

from app.middleware.auth import require_consent
from app.routers import data_control_router, report_router, session_router
from tests.support import make_user, peticion

APP = Path(__file__).resolve().parents[1] / "app"
ROUTERS = APP / "routers"

SESION = uuid.uuid4()

# Los textos que se prueban contra cada ruta: los centinelas de verdad, uno que la ruta no conoce y las tres
# formas de «casar por subcadena» que ya no casan.
TEXTOS = [
    "SESSION_NOT_FOUND",
    "ACCESS_DENIED",
    "SESSION_ENDED",
    "TITLE_EMPTY",
    "MESSAGE_NOT_FOUND",
    "CANNOT_REPORT_OWN_MESSAGE",
    "DUPLICATE_REPORT",
    "OTRA_COSA",
    "NOT_FOUND",
    "SESSION_NOT_FOUND_Y_MAS",
    "ACCESS_DENIED: con detalle",
    "REPORT_DUPLICATE",
]

NO_ENCONTRADA = (404, "Sesión no encontrada")
DENEGADO = (403, "Acceso denegado")
FINALIZADA = (409, "Sesión finalizada")
SIN_NOMBRE = (422, "El nombre no puede quedar vacío")

# ruta → qué responde a cada centinela que conoce. Todo lo demás es un 500.
SESIONES = {"SESSION_NOT_FOUND": NO_ENCONTRADA, "ACCESS_DENIED": DENEGADO}
SESIONES_ABIERTAS = {**SESIONES, "SESSION_ENDED": FINALIZADA}
SESIONES_EDITABLES = {**SESIONES_ABIERTAS, "TITLE_EMPTY": SIN_NOMBRE}
REPORTES = {
    "MESSAGE_NOT_FOUND": (404, "Mensaje no encontrado"),
    "ACCESS_DENIED": DENEGADO,
    "CANNOT_REPORT_OWN_MESSAGE": (400, "Solo puedes reportar mensajes del asistente"),
    "DUPLICATE_REPORT": (409, "Ya reportaste este mensaje"),
}

# (nombre, método, ruta, cuerpo) → lo que conoce
RUTAS_POR_HTTP = {
    "leer una conversación": ("GET", f"/api/v1/sessions/{SESION}", None, SESIONES),
    "listar sus mensajes": ("GET", f"/api/v1/sessions/{SESION}/messages", None, SESIONES),
    "pedir el saludo": ("POST", f"/api/v1/sessions/{SESION}/greeting", None, SESIONES),
    "terminar la conversación": ("PATCH", f"/api/v1/sessions/{SESION}", {"action": "end"}, SESIONES_EDITABLES),
    "renombrarla": ("PATCH", f"/api/v1/sessions/{SESION}", {"topic_hint": "Un nombre"}, SESIONES_EDITABLES),
    "enviar un mensaje": ("POST", f"/api/v1/sessions/{SESION}/messages", {"content": "Hola"}, SESIONES_ABIERTAS),
    "leer la valoración": ("GET", f"/api/v1/sessions/{SESION}/rating", None, SESIONES),
    "valorar": ("PUT", f"/api/v1/sessions/{SESION}/rating", {"rating": 4}, SESIONES),
    "reportar un mensaje": (
        "POST",
        f"/api/v1/messages/{uuid.uuid4()}/reports",
        {"reason": "harmful"},
        REPORTES,
    ),
}


class ServicioQueFalla:
    """Un servicio cuyo método, cualquiera que sea, lanza `ValueError(texto)`."""

    def __init__(self, texto: str) -> None:
        self.texto = texto

    async def _falla(self, *args, **kwargs):
        raise ValueError(self.texto)

    get_session = list_messages = end_session = rename_session = update_checkin = _falla
    validate_send = preparar_saludo = _falla
    get_rating = rate = create_report = _falla


def _cliente(texto: str) -> httpx.AsyncClient:
    servicio = ServicioQueFalla(texto)
    app = FastAPI()
    for router in (session_router.router, report_router.router):
        app.include_router(router, prefix="/api/v1")
    app.dependency_overrides[require_consent] = lambda: make_user("student")
    app.dependency_overrides[session_router._get_chat_service] = lambda: servicio
    # Leer, cambiar y listar los mensajes de una conversación no llaman al modelo: dependen del
    # `SessionService`, sin proveedor (ARQ2-03b, cambio `archivos-grandes`).
    app.dependency_overrides[session_router._get_session_service] = lambda: servicio
    app.dependency_overrides[session_router._get_rating_service] = lambda: servicio
    app.dependency_overrides[report_router._get_report_service] = lambda: servicio
    # Sin `raise_app_exceptions=False` el cliente re-lanzaría el error que revienta dentro de la app
    # y no se vería el 500 que vería el navegador.
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


@pytest.mark.parametrize("texto", TEXTOS)
@pytest.mark.parametrize("ruta", RUTAS_POR_HTTP)
async def test_cada_centinela_da_su_respuesta_y_lo_desconocido_es_un_500(ruta, texto):
    metodo, url, cuerpo, conocidos = RUTAS_POR_HTTP[ruta]

    async with _cliente(texto) as cliente:
        respuesta = await cliente.request(metodo, url, json=cuerpo)

    if texto in conocidos:
        codigo, detalle = conocidos[texto]
        assert (respuesta.status_code, respuesta.json()) == (codigo, {"detail": detalle}), (
            f"«{ruta}» con {texto}: esperaba {codigo} «{detalle}»"
        )
    else:
        assert respuesta.status_code == 500, (
            f"«{ruta}» con {texto!r}: la ruta no lo conoce, tiene que salir como un 500 y no disfrazarse "
            f"(salió {respuesta.status_code} {respuesta.text})"
        )


# ---------------------------------------------------------------------------
# El control de datos (la sesión se lee de `HistoryService`, que la ruta construye)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("texto", TEXTOS)
@pytest.mark.parametrize("ruta", ["hide_session", "hard_delete_session"])
async def test_el_control_de_datos_traduce_lo_mismo(monkeypatch, ruta, texto):
    servicio = ServicioQueFalla(texto)
    monkeypatch.setattr(
        data_control_router,
        "HistoryService",
        lambda db: SimpleNamespace(hide=servicio._falla, delete_session=servicio._falla),
    )
    llamar = getattr(data_control_router, ruta)

    try:
        await llamar(session_id=SESION, request=peticion(), current_user=make_user("student"), db=None)
    except HTTPException as e:
        assert texto in SESIONES, f"{texto!r} no es un centinela de sesión y salió como {e.status_code}"
        assert (e.status_code, e.detail) == SESIONES[texto]
    except ValueError as e:
        assert texto not in SESIONES and str(e) == texto
    else:
        pytest.fail("la ruta tenía que fallar")


# ---------------------------------------------------------------------------
# El texto del evento de error del stream del chat
# ---------------------------------------------------------------------------

GENERICO = "No pude enviar tu mensaje. Intenta de nuevo o avisa al administrador si persiste."


@pytest.mark.parametrize("texto", TEXTOS)
def test_el_evento_de_error_del_stream_dice_lo_que_dicen_las_rutas(texto):
    evento = session_router._evento_error(ValueError(texto))

    esperado = SESIONES_ABIERTAS[texto][1] if texto in SESIONES_ABIERTAS else GENERICO
    assert evento.error == esperado


# ---------------------------------------------------------------------------
# Las tablas y las constantes
# ---------------------------------------------------------------------------


def test_las_constantes_valen_lo_que_lanzan_los_servicios():
    centinelas = importlib.import_module("app.core.centinelas")

    assert centinelas.SESSION_NOT_FOUND == "SESSION_NOT_FOUND"
    assert centinelas.ACCESS_DENIED == "ACCESS_DENIED"
    assert centinelas.SESSION_ENDED == "SESSION_ENDED"
    assert centinelas.TITLE_EMPTY == "TITLE_EMPTY"
    assert centinelas.MESSAGE_NOT_FOUND == "MESSAGE_NOT_FOUND"
    assert centinelas.CANNOT_REPORT_OWN_MESSAGE == "CANNOT_REPORT_OWN_MESSAGE"
    assert centinelas.DUPLICATE_REPORT == "DUPLICATE_REPORT"
    assert centinelas.VERSION_ALREADY_EXISTS == "VERSION_ALREADY_EXISTS"


def test_el_traductor_compara_por_igualdad_y_devuelve_lo_que_no_conoce():
    http = importlib.import_module("app.routers.centinelas_http")

    assert http.respuesta_del_centinela(ValueError("SESSION_NOT_FOUND"), http.SESIONES) == NO_ENCONTRADA
    assert http.respuesta_del_centinela(ValueError("NOT_FOUND"), http.SESIONES) is None
    assert http.respuesta_del_centinela(ValueError("SESSION_NOT_FOUND "), http.SESIONES) is None
    assert http.respuesta_del_centinela(ValueError(), http.SESIONES) is None
    # No lanza nada: quien llama relanza lo que no se tradujo.
    assert http.traducir_centinela(ValueError("OTRA_COSA"), http.SESIONES) is None
    with pytest.raises(HTTPException) as lanzada:
        http.traducir_centinela(ValueError("ACCESS_DENIED"), http.SESIONES)
    assert (lanzada.value.status_code, lanzada.value.detail) == DENEGADO


def test_las_tablas_no_se_pueden_cambiar_en_marcha():
    http = importlib.import_module("app.routers.centinelas_http")

    for tabla in (http.SESIONES, http.SESIONES_ABIERTAS, http.SESIONES_EDITABLES, http.REPORTES):
        with pytest.raises(TypeError):
            tabla["OTRO"] = (500, "no")  # type: ignore[index]


# ---------------------------------------------------------------------------
# Estructura (AST)
# ---------------------------------------------------------------------------

# Las pocas comparaciones por prefijo que quedan, a propósito: el centinela lleva un dato detrás de los dos puntos
# (`DISABLED:{motivo}`, `INVALID_VALUE: {razón}`, `HAS_PLACEHOLDERS: {marcadores}`) y el router lo lee.
PREFIJOS_CON_DATO = {"DISABLED:", "INVALID_VALUE:", "HAS_PLACEHOLDERS:"}


def _comparaciones_por_subcadena(codigo: str) -> list[tuple[int, str]]:
    """Dónde el código busca algo DENTRO del texto de una excepción, en vez de igualarlo.

    El texto de la excepción es `str(<algo>)` o una variable a la que se le asignó `str(<nombre>)`. Se
    cuentan `"X" in texto` / `not in`, y `texto.startswith/endswith/find/count/index(...)` salvo los prefijos
    con dato de `PREFIJOS_CON_DATO`.
    """
    hallazgos: list[tuple[int, str]] = []
    for funcion in ast.walk(ast.parse(codigo)):
        if not isinstance(funcion, ast.FunctionDef | ast.AsyncFunctionDef):
            continue

        def es_str(n: ast.AST) -> bool:
            return isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "str"

        textos = {
            t.id
            for a in ast.walk(funcion)
            if isinstance(a, ast.Assign) and es_str(a.value)
            for t in a.targets
            if isinstance(t, ast.Name)
        }

        def es_texto(n: ast.AST, textos: set[str] = textos) -> bool:
            return es_str(n) or (isinstance(n, ast.Name) and n.id in textos)

        for n in ast.walk(funcion):
            if isinstance(n, ast.Compare):
                for op, derecha in zip(n.ops, n.comparators, strict=True):
                    if isinstance(op, ast.In | ast.NotIn) and es_texto(derecha):
                        hallazgos.append((n.lineno, "`in` sobre el texto de la excepción"))
            if (
                isinstance(n, ast.Call)
                and isinstance(n.func, ast.Attribute)
                and n.func.attr in {"startswith", "endswith", "find", "count", "index"}
                and es_texto(n.func.value)
            ):
                argumento = n.args[0].value if n.args and isinstance(n.args[0], ast.Constant) else None
                if n.func.attr == "startswith" and argumento in PREFIJOS_CON_DATO:
                    continue
                hallazgos.append((n.lineno, f"`.{n.func.attr}` sobre el texto de la excepción"))
    return hallazgos


def test_ningun_router_busca_un_centinela_dentro_del_texto_de_la_excepcion():
    sobran = [
        f"{archivo.relative_to(APP.parent)}:{linea}: {que}"
        for archivo in sorted(ROUTERS.rglob("*.py"))
        for linea, que in _comparaciones_por_subcadena(archivo.read_text(encoding="utf-8"))
    ]

    assert not sobran, (
        "compara el centinela por igualdad (`app/routers/centinelas_http.py`), no como subcadena:\n" + "\n".join(sobran)
    )


def _valores_de_centinelas() -> dict[str, str]:
    modulo = importlib.import_module("app.core.centinelas")
    return {nombre: valor for nombre, valor in vars(modulo).items() if nombre.isupper() and isinstance(valor, str)}


def test_ningun_router_escribe_un_centinela_compartido_como_literal():
    valores = set(_valores_de_centinelas().values())
    sobran = [
        f"{archivo.relative_to(APP.parent)}:{n.lineno}: {n.value!r}"
        for archivo in sorted(ROUTERS.rglob("*.py"))
        for n in ast.walk(ast.parse(archivo.read_text(encoding="utf-8")))
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and n.value in valores
    ]

    assert not sobran, "importa la constante de `app/core/centinelas.py`:\n" + "\n".join(sobran)


def test_hay_un_solo_traductor_de_centinelas():
    definiciones = [
        f"{archivo.relative_to(APP.parent)}:{n.lineno}: {n.name}"
        for archivo in sorted(ROUTERS.rglob("*.py"))
        for n in ast.walk(ast.parse(archivo.read_text(encoding="utf-8")))
        if isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef) and n.name.startswith("_traducir_error")
    ]

    assert not definiciones, "usa `traducir_centinela` de `centinelas_http.py`:\n" + "\n".join(definiciones)


def _lo_que_lanza_el_codigo() -> set[str]:
    """Los textos de `raise ValueError(<literal | NOMBRE | f"…">)` de todo `app/`, con las constantes resueltas."""
    constantes = _valores_de_centinelas()
    lanzados: set[str] = set()
    for archivo in APP.rglob("*.py"):
        for n in ast.walk(ast.parse(archivo.read_text(encoding="utf-8"))):
            if not (isinstance(n, ast.Raise) and isinstance(n.exc, ast.Call) and n.exc.args):
                continue
            if getattr(n.exc.func, "id", None) != "ValueError":
                continue
            argumento = n.exc.args[0]
            if isinstance(argumento, ast.Constant) and isinstance(argumento.value, str):
                lanzados.add(argumento.value)
            elif isinstance(argumento, ast.Name) and argumento.id in constantes:
                lanzados.add(constantes[argumento.id])
    return lanzados


def test_cada_constante_la_lanza_algun_servicio():
    huerfanas = sorted(
        nombre for nombre, valor in _valores_de_centinelas().items() if valor not in _lo_que_lanza_el_codigo()
    )

    assert not huerfanas, f"nadie lanza estos centinelas, así que sus traducciones no se alcanzan: {huerfanas}"


# ---------------------------------------------------------------------------
# El detector sabe ver lo que tiene que ver
# ---------------------------------------------------------------------------


def test_el_detector_ve_lo_que_tiene_que_ver():
    assert _comparaciones_por_subcadena('def f(e):\n    msg = str(e)\n    if "NOT_FOUND" in msg:\n        pass\n')
    assert _comparaciones_por_subcadena('def f(e):\n    if "NOT_FOUND" in str(e):\n        pass\n')
    assert _comparaciones_por_subcadena('def f(e):\n    if "X" not in str(e):\n        pass\n')
    assert _comparaciones_por_subcadena('def f(e):\n    msg = str(e)\n    if msg.startswith("OTRO:"):\n        pass\n')
    assert _comparaciones_por_subcadena('def f(e):\n    msg = str(e)\n    return msg.find("X")\n')
    # Lo que no es buscar dentro del texto:
    assert not _comparaciones_por_subcadena('def f(e):\n    if str(e) == "X":\n        pass\n')
    assert not _comparaciones_por_subcadena('def f(e):\n    msg = str(e)\n    if msg in ("A", "B"):\n        pass\n')
    assert not _comparaciones_por_subcadena('def f(e):\n    if "X" in lista:\n        pass\n')
    assert not _comparaciones_por_subcadena(
        'def f(e):\n    msg = str(e)\n    if msg.startswith("DISABLED:"):\n        pass\n'
    )
    assert not _comparaciones_por_subcadena('def f(d):\n    nombre = d.name\n    return "x" in nombre\n')
