"""Nadie le pide a `chat_service.py` un nombre que vive en `services/chat/` (revisión de código de `archivos-grandes`).

Qué protege. Al partir `chat_service.py` (2026-11-03), las funciones puras del turno
pasaron a `services/chat/`, y el archivo viejo las reexportaba con el alias redundante
(`X as X`) para que las pruebas y los guiones siguieran importándolas de donde estaban.
Con dos puertas al mismo nombre, parchear una (`monkeypatch.setattr(chat_service, "X", ...)`)
cambia solo los sitios que la usan por esa puerta: el módulo donde vive sigue con el
valor de antes, y la prueba verifica algo distinto de lo que cree.

Cómo. Se recorre todo el código de `backend/` (la aplicación, las pruebas, los guiones y
las migraciones) y se exige que lo que se pide a `app.services.chat_service` —con
`from … import X`, con `chat_service.X` o con el nombre completo entre comillas— sea algo que
ese archivo define de verdad (una clase, una función o una constante suya), no algo que
importa para usarlo adentro. Hay una contraprueba que demuestra que el recorrido ve lo que
busca.
"""

from __future__ import annotations

import ast
from pathlib import Path

MODULO = "app.services.chat_service"
RAIZ = Path(__file__).resolve().parents[1]
ARCHIVO = RAIZ / "app" / "services" / "chat_service.py"
# Carpetas de `backend/` con código nuestro. `.venv` y las cachés quedan fuera.
CARPETAS = ("app", "tests", "scripts", "alembic")


def _definidos(arbol: ast.Module) -> set[str]:
    """Lo que el archivo define en su nivel superior: clases, funciones y constantes suyas."""
    nombres: set[str] = set()
    for nodo in arbol.body:
        if isinstance(nodo, ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            nombres.add(nodo.name)
        elif isinstance(nodo, ast.Assign):
            nombres.update(t.id for t in nodo.targets if isinstance(t, ast.Name))
        elif isinstance(nodo, ast.AnnAssign) and isinstance(nodo.target, ast.Name):
            nombres.add(nodo.target.id)
    return nombres


def _pedidos(arbol: ast.AST) -> list[tuple[int, str]]:
    """Los nombres que este código le pide al módulo, con su línea: `(línea, nombre)`."""
    pedidos: list[tuple[int, str]] = []
    alias_del_modulo: set[str] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.ImportFrom) and nodo.module == MODULO and nodo.level == 0:
            pedidos.extend((nodo.lineno, a.name) for a in nodo.names)
        elif isinstance(nodo, ast.ImportFrom) and nodo.module == "app.services" and nodo.level == 0:
            alias_del_modulo.update(a.asname or a.name for a in nodo.names if a.name == "chat_service")
        elif isinstance(nodo, ast.Import):
            alias_del_modulo.update(a.asname for a in nodo.names if a.name == MODULO and a.asname)
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.Attribute) and isinstance(nodo.value, ast.Name) and nodo.value.id in alias_del_modulo:
            pedidos.append((nodo.lineno, nodo.attr))
        elif isinstance(nodo, ast.Constant) and isinstance(nodo.value, str):
            # Un parche por nombre (`patch("app.services.chat_service.X")`) o un `getattr` sobre el módulo.
            for resto in nodo.value.split(MODULO + ".")[1:]:
                nombre = "".join(c for c in resto if c.isalnum() or c == "_")
                if nombre:
                    pedidos.append((nodo.lineno, nombre))
    return pedidos


def _fuera_de_lugar(arbol: ast.AST, definidos: set[str]) -> list[str]:
    return [f"{nombre} (línea {linea})" for linea, nombre in _pedidos(arbol) if nombre not in definidos]


def _archivos_del_backend() -> list[Path]:
    return sorted(ruta for carpeta in CARPETAS for ruta in (RAIZ / carpeta).rglob("*.py"))


def test_nadie_le_pide_a_chat_service_un_nombre_que_vive_en_otro_modulo():
    """Las pruebas, los guiones y la aplicación importan cada nombre del módulo donde vive."""
    definidos = _definidos(ast.parse(ARCHIVO.read_text(encoding="utf-8")))
    assert {"ChatService", "SaludoPreparado", "CLAVE_DEL_PANEL_SOS"} <= definidos
    # Este archivo de prueba cita nombres de ejemplo a propósito (la contraprueba).
    este = Path(__file__).resolve()
    fallas = []
    for ruta in _archivos_del_backend():
        if ruta == este:
            continue
        texto = ruta.read_text(encoding="utf-8")
        fuera = _fuera_de_lugar(ast.parse(texto), definidos)
        if fuera:
            fallas.append(f"{ruta.relative_to(RAIZ)}: {', '.join(fuera)}")
    assert not fallas, (
        "Estos archivos le piden a `chat_service` nombres que viven en `services/chat/` "
        "(importa cada uno de su módulo, para que parchearlo cambie todos los sitios que lo usan):\n"
        + "\n".join(fallas)
    )


def test_la_contraprueba_ve_los_cuatro_modos_de_pedir_un_nombre():
    """El recorrido ve `from … import`, `chat_service.X`, el alias y el nombre entre comillas."""
    fuente = (
        "from app.services.chat_service import ChatService, SaludoFallido\n"
        "from app.services import chat_service as cs\n"
        "def f(monkeypatch):\n"
        "    cs._voice_mode_system_suffix()\n"
        '    monkeypatch.setattr("app.services.chat_service._lineas_reconocidas", None)\n'
    )
    definidos = {"ChatService"}
    fuera = _fuera_de_lugar(ast.parse(fuente), definidos)
    assert [f.split(" ")[0] for f in fuera] == ["SaludoFallido", "_voice_mode_system_suffix", "_lineas_reconocidas"]
    # Y no se queja de lo que el archivo define.
    assert _fuera_de_lugar(ast.parse("from app.services.chat_service import ChatService\n"), definidos) == []


def test_chat_service_no_reexporta_con_el_alias_redundante():
    """Ninguna importación de `chat_service.py` es `X as X`: lo que importa es para usarlo adentro."""
    arbol = ast.parse(ARCHIVO.read_text(encoding="utf-8"))
    redundantes = [
        f"{a.name} (línea {n.lineno})"
        for n in ast.walk(arbol)
        if isinstance(n, ast.ImportFrom)
        for a in n.names
        if a.asname == a.name
    ]
    assert not redundantes, f"`chat_service.py` vuelve a reexportar con `X as X`: {redundantes}"
