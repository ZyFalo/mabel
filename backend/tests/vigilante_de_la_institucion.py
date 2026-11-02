"""El vigilante de la institución: qué busca y dónde (cambio `institucion-en-un-sitio`).

Lo usan `test_institucion_en_un_sitio.py` (el guardián) y `test_la_institucion_del_servidor.py`.
No es una prueba: son los detectores, las rutas y la lista de pendientes de la segunda fase.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

from tests.test_motores_declarados import _sin_comentarios

BACKEND = Path(__file__).resolve().parents[1]
APP = BACKEND / "app"
RAIZ = BACKEND.parent
FRONTEND = RAIZ / "frontend"
CLIENTE = FRONTEND / "src"
DATOS = BACKEND / "tests" / "datos"
ARCHIVO_DEL_SERVIDOR = APP / "core" / "institucion.py"
ARCHIVO_DEL_CLIENTE = CLIENTE / "constants" / "institucion.ts"
MIGRACIONES = BACKEND / "alembic" / "versions"


# La palabra «UMB» entera, sin distinguir mayúsculas (`UMB`, `umb`, `Umb`, `academia.umb.edu.co`,
# `umb-shield.png`, `admin@umb`) pero no dentro de otra palabra (`number`, `umbral`, `columna`).
_PALABRA = re.compile(r"(?<![A-Za-z0-9])umb(?![A-Za-z0-9])|manuela|beltr(?:á|a|&aacute;|&#225;)n", re.I)
# La sigla dentro de un identificador: `UmbAvatar`, `esUmb`, `UMBAvatar`. Distingue mayúsculas: `Umbral` no.
_IDENTIFICADOR = re.compile(r"(?<![A-Za-z])Umb(?=[A-Z])|(?<=[a-z])Umb(?![a-z])|(?<![A-Za-z])UMB(?=[A-Z][a-z])")
_COLOR = re.compile(r"#a51916", re.I)


def _nombra_a_la_universidad(texto: str) -> bool:
    return bool(_PALABRA.search(texto) or _IDENTIFICADOR.search(texto))


def _docstrings(arbol: ast.AST) -> set[int]:
    ids: set[int] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and nodo.body:
            primero = nodo.body[0]
            if isinstance(primero, ast.Expr) and isinstance(primero.value, ast.Constant):
                ids.add(id(primero.value))
    return ids


def apariciones_en_el_servidor(fuente: str, buscar=_nombra_a_la_universidad) -> list[tuple[int, str]]:
    """Las cadenas de código Python (sin docstrings ni comentarios) que nombran a la universidad."""
    arbol = ast.parse(fuente)
    docstrings = _docstrings(arbol)
    return [
        (nodo.lineno, nodo.value)
        for nodo in ast.walk(arbol)
        if isinstance(nodo, ast.Constant)
        and isinstance(nodo.value, str)
        and id(nodo) not in docstrings
        and buscar(nodo.value)
    ]


def _sin_comentarios_del_cliente(fuente: str, sufijo: str) -> str:
    """El código del cliente sin sus comentarios, conservando los saltos de línea."""

    def saltos(m: re.Match) -> str:
        return "\n" * m.group(0).count("\n")

    if sufijo == ".css":
        return re.sub(r"/\*.*?\*/", saltos, fuente, flags=re.S)
    if sufijo == ".html":
        return re.sub(r"<!--.*?-->", saltos, fuente, flags=re.S)
    return _sin_comentarios(fuente)


def apariciones_en_el_cliente(
    fuente: str, sufijo: str = ".tsx", buscar=_nombra_a_la_universidad
) -> list[tuple[int, str]]:
    """Las líneas del cliente, sin comentarios, que nombran a la universidad."""
    return [
        (numero, linea.strip())
        for numero, linea in enumerate(_sin_comentarios_del_cliente(fuente, sufijo).splitlines(), start=1)
        if buscar(linea)
    ]


def _es_codigo_del_cliente(archivo: Path) -> bool:
    """Los `.ts`, `.tsx`, `.js`, `.jsx`, `.css` y `.html` de `frontend/src` que no son pruebas ni datos de prueba."""
    relativo = archivo.relative_to(CLIENTE)
    return (
        archivo.suffix in (".ts", ".tsx", ".js", ".jsx", ".css", ".html")
        and "__pruebas__" not in relativo.parts
        and relativo.parts[0] != "test"
        and ".test." not in archivo.name
    )


def archivos_del_cliente() -> list[Path]:
    """Todo el código del cliente que el guardián recorre: `src/`, `index.html`, `vite.config.js` y `vite/`."""
    archivos = [a for a in sorted(CLIENTE.rglob("*")) if a.is_file() and _es_codigo_del_cliente(a)]
    archivos += [FRONTEND / "index.html", FRONTEND / "vite.config.js"]
    archivos += sorted((FRONTEND / "vite").glob("*.js")) if (FRONTEND / "vite").is_dir() else []
    return archivos


# Archivos del cliente del estudiante que todavía nombran a la universidad: los rediseña D1-estudiante a la vez,
# y tocarlos aquí produciría conflictos. Se pasan al archivo de la institución en la segunda fase del cambio,
# cuando D1-estudiante entre en la rama base, y esta lista se vacía. Ruta relativa a `frontend/src`.
PENDIENTES_DE_LA_FASE_2: dict[str, str] = {
    "components/auth/AuthShell.tsx": "envoltura de las pantallas de entrada: nombre largo, sigla y escudo",
    "components/chat/SessionHeader.tsx": "importa el escudo (`UmbAvatar`)",
    "components/layout/StudentSidebarV3.tsx": "lateral del estudiante: el escudo y «UMB · Bienestar»",
    "components/ui/UmbAvatar.tsx": "el escudo del estudiante: rutas de las imágenes, texto alternativo y nombre",
    "constants/auth.ts": "dominio del correo del estudiante (registro, inicio de sesión, recuperación y portada)",
    "pages/Chat.tsx": "escudo junto a cada grupo de mensajes de Mabel",
    "pages/CheckIn.tsx": "escudo del check-in",
    "pages/ConsentRejected.tsx": "«institucionales de la UMB»",
    "pages/Home.tsx": "escudo y presentación de Mabel",
    "pages/Landing.tsx": "portada: nombre largo, eslogan y créditos",
    "pages/SessionDetail.tsx": "escudo del detalle de una conversación",
}


def _relativo_al_cliente(archivo: Path) -> str:
    try:
        return archivo.relative_to(CLIENTE).as_posix()
    except ValueError:
        return archivo.relative_to(FRONTEND).as_posix()
