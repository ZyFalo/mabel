"""La IP del cliente se lee en un solo sitio, y es la de la conexión (C-6 de `convenciones-y-herramientas`).

Qué protege. Ocho routers definían la misma `_client_ip` y otros tres la escribían en línea
(`request.client.host if request.client else None`, ocho veces): dieciséis lecturas de una regla
que no es trivial. Esa IP se guarda en `audit_logs.ip_address`, y la regla es leer la conexión y
NO las cabeceras `X-Forwarded-For` o `CF-Connecting-IP`: las escribe el cliente, así que una
bitácora que las creyera dejaría que cualquiera eligiera la IP que queda anotada. Con dieciséis
copias, quien «arregla» una no arregla las demás; con una, la decisión se ve y se prueba.

Lo que se sabe de la IP que hay (decisión del PO del 2026-09-23, límites por cuenta y no por IP):
detrás de Cloudflare y Railway el backend solo ve la IP del proxy (100.64.0.0/10), así que
`audit_logs.ip_address` no es la del estudiante. Esta prueba no cambia eso: fija que la lectura
sigue siendo la de la conexión.

Antes de unificar se comprobó que las ocho definiciones daban lo mismo ante cuatro peticiones (sin
conexión, con ella y con las dos cabeceras escritas, con el host vacío y con el host `None`), y que
las copias en línea solo se separan de ellas con un `client` que no sea `None` y a la vez sea falso,
cosa que `starlette.requests.Request` no produce (`Address` es una tupla con nombre de dos campos).
"""

from __future__ import annotations

import ast
from pathlib import Path
from types import SimpleNamespace

import pytest

APP = Path(__file__).resolve().parents[1] / "app"
EL_AYUDANTE = APP / "routers" / "client_ip.py"


class TestLaLecturaDeLaIp:
    def test_lee_el_host_de_la_conexion(self):
        from app.routers.client_ip import client_ip

        assert client_ip(SimpleNamespace(client=SimpleNamespace(host="100.64.0.7"), headers={})) == "100.64.0.7"

    def test_sin_conexion_no_hay_ip(self):
        from app.routers.client_ip import client_ip

        assert client_ip(SimpleNamespace(client=None, headers={})) is None

    @pytest.mark.parametrize("cabecera", ["x-forwarded-for", "cf-connecting-ip", "x-real-ip", "forwarded"])
    def test_no_cree_las_cabeceras_que_escribe_el_cliente(self, cabecera):
        from app.routers.client_ip import client_ip

        peticion = SimpleNamespace(client=SimpleNamespace(host="100.64.0.7"), headers={cabecera: "203.0.113.9"})

        assert client_ip(peticion) == "100.64.0.7"

    def test_con_una_peticion_de_starlette_de_verdad(self):
        from starlette.requests import Request

        from app.routers.client_ip import client_ip

        con_conexion = Request(
            {
                "type": "http",
                "client": ("100.64.0.7", 4321),
                "headers": [(b"x-forwarded-for", b"203.0.113.9")],
            }
        )
        sin_conexion = Request({"type": "http", "client": None, "headers": []})

        assert client_ip(con_conexion) == "100.64.0.7"
        assert client_ip(sin_conexion) is None


# ---------------------------------------------------------------------------
# La regla estructural: nadie más lee `request.client`
# ---------------------------------------------------------------------------


def _lecturas_de_la_conexion(codigo: str) -> list[int]:
    """Las líneas donde el código lee `<algo>.client.host`."""
    return [
        n.lineno
        for n in ast.walk(ast.parse(codigo))
        if isinstance(n, ast.Attribute)
        and n.attr == "host"
        and isinstance(n.value, ast.Attribute)
        and n.value.attr == "client"
    ]


def _definiciones_de_la_ip(codigo: str) -> list[int]:
    """Las líneas donde el código define una función que se llama `client_ip` o `_client_ip`."""
    return [
        n.lineno
        for n in ast.walk(ast.parse(codigo))
        if isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef) and n.name in {"client_ip", "_client_ip"}
    ]


def test_solo_el_ayudante_lee_la_conexion_y_solo_el_ayudante_la_define():
    sobran: list[str] = []
    for archivo in sorted(APP.rglob("*.py")):
        if archivo == EL_AYUDANTE:
            continue
        codigo = archivo.read_text(encoding="utf-8")
        ruta = archivo.relative_to(APP.parent)
        sobran += [f"{ruta}:{n}: lee `.client.host`" for n in _lecturas_de_la_conexion(codigo)]
        sobran += [f"{ruta}:{n}: define su propia `client_ip`" for n in _definiciones_de_la_ip(codigo)]

    assert not sobran, (
        "la IP del cliente se lee en `app/routers/client_ip.py` y en ningún otro sitio; importa `client_ip`:\n"
        + "\n".join(sobran)
    )


def test_el_ayudante_existe_y_lee_la_conexion():
    codigo = EL_AYUDANTE.read_text(encoding="utf-8")

    assert len(_lecturas_de_la_conexion(codigo)) == 1
    assert len(_definiciones_de_la_ip(codigo)) == 1


def test_el_detector_ve_lo_que_tiene_que_ver():
    assert _lecturas_de_la_conexion("ip = request.client.host if request.client else None\n") == [1]
    assert _lecturas_de_la_conexion("def f(r):\n    return r.client.host\n") == [2]
    assert _lecturas_de_la_conexion("self.client = Cliente()\nx = self.client.get('a')\n") == []
    assert _definiciones_de_la_ip("def _client_ip(request):\n    return None\n") == [1]
    assert _definiciones_de_la_ip("async def client_ip(request):\n    return None\n") == [1]
    assert _definiciones_de_la_ip("def otra(request):\n    return None\n") == []
