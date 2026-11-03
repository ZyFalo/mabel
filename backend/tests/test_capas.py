"""La regla de capas del backend, vigilada (A-2a, cambio `capas-y-transacciones`).

La regla está escrita en `docs/BACKEND_SERVICES.md` §1: **repositorio obligatorio
para escribir, y para toda lectura con una regla de privacidad**; los agregados
analíticos pueden vivir en el servicio. Escrita no basta: nada impedía que el
código se alejara más de ella, y se había alejado en los sitios que importan (la
regla de quién entra en la tesis en `services/`, las valoraciones escritas desde
el router, cuatro repositorios que confirmaban a escondidas).

Qué cuenta, con el AST de cada módulo de `backend/app/` (no con texto: así no
cuentan los comentarios, los docstrings ni las llamadas homónimas de otros
objetos, como `dict.update` o `set.add`):

- **consultas**: llamadas a `select` y `text` de SQLAlchemy, importados tal cual
  (`from sqlalchemy import select`), por un módulo con alias (`sa.select`) o por
  una cadena de atributos de SQLAlchemy (`sqlalchemy.sql.select`,
  `sa.dialects.postgresql.insert`, o `sql.select` tras `from sqlalchemy import sql`);
- **escrituras**: llamadas a `update`, `delete` e `insert` de SQLAlchemy, de las
  mismas formas, y a `add`, `add_all`, `delete` y `merge` sobre la sesión: un
  receptor que se llame `db`, `session` o `sesion`, solo o como atributo
  (`self.db`, `self.repo.session`…);
- **`commit()`**, en los routers y en los repositorios;
- **importaciones de `fastapi` o `starlette`** en `app/core/`.

Fuera de `repositories/` y `models/`, cada archivo tiene un techo de consultas y
otro de escrituras, y el recuento tiene que coincidir con él: si sube, la prueba
pide llevar la consulta a un repositorio; si baja, pide bajar el techo, para que
el mapa diga siempre lo que hay y no se pueda volver a subir en silencio. Subir
un techo es una decisión que se ve en la revisión.

Limitaciones conocidas: una escritura por atributo (`fila.campo = valor` y
`flush()`) no se ve desde el AST, ni una consulta construida desde la tabla
(`Modelo.__table__.select()`, que nadie usa), ni una sesión que se llame de otra
manera (`conn`, `s`). El trinquete vigila construcciones, no el ORM entero.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[1] / "app"

# Lo que no se recorre para las consultas y escrituras: ahí viven por derecho.
CAPAS_DE_DATOS = ("repositories", "models")

REGLA = "muévela a un repositorio (docs/BACKEND_SERVICES.md §1)"

# ---------------------------------------------------------------------------
# Los techos. Un archivo que no está vale 0. Cada grupo del cambio baja los suyos.
# ---------------------------------------------------------------------------

TECHO_DE_CONSULTAS: dict[str, int] = {
    "services/account_service.py": 5,
    "services/admin/config_service.py": 4,
    "services/admin/metricas/bienestar.py": 2,
    "services/admin/metricas/exportacion.py": 3,
    "services/admin/metricas/rendimiento.py": 4,
    "services/admin/metricas/resumen.py": 13,
    "services/admin/metricas/seguridad.py": 5,
    "services/admin/metricas/uso.py": 4,
    "services/admin/usuarios/base.py": 4,
    "services/admin/usuarios/ficha.py": 5,
    "services/admin/usuarios/listado.py": 4,
    "services/audit_service.py": 1,
    "services/history_service.py": 7,
    "services/notas_de_revision.py": 2,
}

TECHO_DE_ESCRITURAS: dict[str, int] = {
    "services/admin/config_service.py": 3,
    "services/admin/usuarios/acciones.py": 2,
    "services/admin/usuarios/roles.py": 1,
    "services/chat_service.py": 1,
    "services/history_service.py": 4,
}

# Un router solo confirma para soltar la conexión antes de una espera externa
# (`/llm/health`, R2-5, y los lotes de la exportación de la bitácora) y en los
# flujos heredados que escriben la bitácora con datos de la petición. Una
# escritura nueva se confirma en su servicio.
TECHO_DE_COMMITS_EN_ROUTERS: dict[str, int] = {
    "routers/admin/audit_logs_router.py": 2,
    "routers/admin/config_router.py": 5,
    "routers/admin/metrics_router.py": 1,
    "routers/auth_router.py": 4,
    "routers/llm_health_router.py": 1,
    "routers/safety_event_router.py": 1,
    "routers/users_router.py": 1,
}

# Vacío desde el grupo 5 (A-4): ningún repositorio confirma. Quien orquesta la
# escritura decide cuándo, una sola vez y después de su bitácora (D-12).
TECHO_DE_COMMITS_EN_REPOSITORIOS: dict[str, int] = {}

# Vacío desde el grupo 3 (ARQ2-04b): el núcleo no depende de la capa HTTP. La
# respuesta 429 de los límites se construye en `middleware/limites_http.py`.
TECHO_DE_IMPORTS_HTTP_EN_EL_NUCLEO: dict[str, int] = {}

# ---------------------------------------------------------------------------
# El detector
# ---------------------------------------------------------------------------

_CONSULTAS = {"select", "text"}
_ESCRITURAS = {"update", "delete", "insert"}
_ESCRITURAS_DE_LA_SESION = {"add", "add_all", "delete", "merge"}
_CAPA_HTTP = ("fastapi", "starlette")

# Cómo se llama en este código una `AsyncSession`: `db` en casi todo, `session` o
# `sesion` en lo que no es de aquí. Un nombre más largo (`sessions`, `session_repo`)
# no es la sesión.
_NOMBRES_DE_LA_SESION = {"db", "session", "sesion"}

# Los submódulos de SQLAlchemy que se importan con `from sqlalchemy[.x] import <submódulo>`
# y luego se usan como `sql.select(...)` o `postgresql.insert(...)`. Una lista y no
# «todo lo que viene de SQLAlchemy»: `from sqlalchemy import select` trae una función.
_SUBMODULOS_DE_SQLALCHEMY = {
    "sql",
    "orm",
    "dialects",
    "postgresql",
    "sqlite",
    "mysql",
    "expression",
    "dml",
    "selectable",
    "elements",
}


@dataclass(frozen=True)
class Recuento:
    consultas: int = 0
    escrituras: int = 0
    commits: int = 0
    imports_http: int = 0


def _de_sqlalchemy(modulo: str | None) -> bool:
    return modulo is not None and (modulo == "sqlalchemy" or modulo.startswith("sqlalchemy."))


def _nombres_de_sqlalchemy(arbol: ast.AST) -> tuple[dict[str, str], set[str]]:
    """Los nombres locales que vienen de SQLAlchemy: `{local: original}` y los alias del módulo.

    Recorre todo el módulo, también las importaciones dentro de una función. Los
    módulos son los de `import sqlalchemy[.x] [as a]` y los submódulos conocidos de
    `from sqlalchemy[.x] import <submódulo>`.
    """
    locales: dict[str, str] = {}
    modulos: set[str] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.ImportFrom) and _de_sqlalchemy(nodo.module):
            for alias in nodo.names:
                local = alias.asname or alias.name
                locales[local] = alias.name
                if alias.name in _SUBMODULOS_DE_SQLALCHEMY:
                    modulos.add(local)
        elif isinstance(nodo, ast.Import):
            for alias in nodo.names:
                if _de_sqlalchemy(alias.name):
                    modulos.add(alias.asname or alias.name.split(".")[0])
    return locales, modulos


def _es_la_sesion(receptor: ast.AST) -> bool:
    """`db`, `self.db`, `session`, `self.repo.sesion`…: lo que en este código es una `AsyncSession`."""
    if isinstance(receptor, ast.Name):
        return receptor.id in _NOMBRES_DE_LA_SESION
    return isinstance(receptor, ast.Attribute) and receptor.attr in _NOMBRES_DE_LA_SESION


def _raiz(nodo: ast.AST) -> str | None:
    """El nombre con el que empieza `a.b.c`: «a», o `None` si empieza por otra cosa (una llamada, un subíndice…)."""
    while isinstance(nodo, ast.Attribute):
        nodo = nodo.value
    return nodo.id if isinstance(nodo, ast.Name) else None


def _importa_la_capa_http(nodo: ast.AST) -> bool:
    if isinstance(nodo, ast.ImportFrom) and nodo.module and nodo.level == 0:
        return nodo.module.split(".")[0] in _CAPA_HTTP
    if isinstance(nodo, ast.Import):
        return any(alias.name.split(".")[0] in _CAPA_HTTP for alias in nodo.names)
    return False


def contar(codigo: str) -> Recuento:
    """Consultas, escrituras, `commit()` e imports de la capa HTTP de un módulo."""
    arbol = ast.parse(codigo)
    locales, modulos = _nombres_de_sqlalchemy(arbol)
    consultas = escrituras = commits = imports_http = 0
    for nodo in ast.walk(arbol):
        if _importa_la_capa_http(nodo):
            imports_http += 1
        if not isinstance(nodo, ast.Call):
            continue
        funcion = nodo.func
        original = None
        if isinstance(funcion, ast.Name):
            original = locales.get(funcion.id)
        elif isinstance(funcion, ast.Attribute) and _raiz(funcion.value) in modulos:
            original = funcion.attr
        if original in _CONSULTAS:
            consultas += 1
        elif original in _ESCRITURAS:
            escrituras += 1
        if isinstance(funcion, ast.Attribute):
            if funcion.attr in _ESCRITURAS_DE_LA_SESION and _es_la_sesion(funcion.value):
                escrituras += 1
            if funcion.attr == "commit" and not nodo.args and not nodo.keywords:
                commits += 1
    return Recuento(consultas, escrituras, commits, imports_http)


def _modulos(*carpetas: str) -> dict[str, Recuento]:
    """`{ruta relativa a app/: recuento}` de los módulos de esas carpetas (todas si no se dice)."""
    raices = [APP / c for c in carpetas] if carpetas else [APP]
    recuentos: dict[str, Recuento] = {}
    for raiz in raices:
        for ruta in sorted(raiz.rglob("*.py")):
            recuentos[ruta.relative_to(APP).as_posix()] = contar(ruta.read_text(encoding="utf-8"))
    return recuentos


def _fuera_de_las_capas_de_datos() -> dict[str, Recuento]:
    return {ruta: r for ruta, r in _modulos().items() if ruta.split("/")[0] not in CAPAS_DE_DATOS}


def _contra_el_techo(recuentos: dict[str, int], techos: dict[str, int], que: str, regla: str) -> list[str]:
    """Los desajustes entre lo contado y el techo, con lo que hay que hacer en cada uno."""
    errores = []
    for ruta in sorted(set(recuentos) | set(techos)):
        hay, techo = recuentos.get(ruta, 0), techos.get(ruta, 0)
        if hay > techo:
            errores.append(f"{ruta}: {hay} {que}, techo {techo}: {regla}")
        elif hay < techo:
            errores.append(f"{ruta}: {hay} {que}, techo {techo}: baja el techo a {hay} en tests/test_capas.py")
    return errores


# ---------------------------------------------------------------------------
# Las pruebas
# ---------------------------------------------------------------------------


def test_el_sql_fuera_de_los_repositorios_no_crece():
    recuentos = _fuera_de_las_capas_de_datos()
    errores = _contra_el_techo(
        {ruta: r.consultas for ruta, r in recuentos.items() if r.consultas},
        TECHO_DE_CONSULTAS,
        "consultas",
        REGLA,
    ) + _contra_el_techo(
        {ruta: r.escrituras for ruta, r in recuentos.items() if r.escrituras},
        TECHO_DE_ESCRITURAS,
        "escrituras con la sesión",
        REGLA,
    )
    assert not errores, "\n".join(errores)


def test_ningun_router_construye_sql_ni_escribe_con_el_orm():
    """Toda lectura y escritura de la base pasa por un servicio o un repositorio (decisión 2).

    Una regla nítida en vez de un techo: «un router no toca la base» se revisa
    mejor que un número.
    """
    con_sql = sorted(
        f"{ruta}: {r.consultas} consultas y {r.escrituras} escrituras con la sesión"
        for ruta, r in _modulos("routers").items()
        if r.consultas or r.escrituras
    )
    assert not con_sql, (
        "un router construye SQL o escribe con la sesión; llévalo a un servicio o a un repositorio:\n"
        + ("\n".join(con_sql))
    )


def test_los_routers_no_ganan_commits():
    recuentos = {ruta: r.commits for ruta, r in _modulos("routers").items() if r.commits}
    errores = _contra_el_techo(
        recuentos,
        TECHO_DE_COMMITS_EN_ROUTERS,
        "commit()",
        "una escritura nueva se confirma en su servicio (docs/BACKEND_SERVICES.md §9)",
    )
    assert not errores, "\n".join(errores)


def test_los_repositorios_no_confirman():
    recuentos = {ruta: r.commits for ruta, r in _modulos("repositories").items() if r.commits}
    errores = _contra_el_techo(
        recuentos,
        TECHO_DE_COMMITS_EN_REPOSITORIOS,
        "commit()",
        "un repositorio solo hace flush; confirma quien orquesta la escritura (D-12)",
    )
    assert not errores, "\n".join(errores)


def test_el_nucleo_no_importa_la_capa_http():
    recuentos = {ruta: r.imports_http for ruta, r in _modulos("core").items() if r.imports_http}
    errores = _contra_el_techo(
        recuentos,
        TECHO_DE_IMPORTS_HTTP_EN_EL_NUCLEO,
        "imports de fastapi o starlette",
        "lo que construye respuestas HTTP vive en routers/ o en middleware/",
    )
    assert not errores, "\n".join(errores)


def test_los_techos_nombran_archivos_que_existen():
    """Un techo de un archivo borrado o movido no vigila nada: hay que quitarlo."""
    techos = (
        TECHO_DE_CONSULTAS,
        TECHO_DE_ESCRITURAS,
        TECHO_DE_COMMITS_EN_ROUTERS,
        TECHO_DE_COMMITS_EN_REPOSITORIOS,
        TECHO_DE_IMPORTS_HTTP_EN_EL_NUCLEO,
    )
    sobran = sorted({ruta for mapa in techos for ruta in mapa if not (APP / ruta).is_file()})
    assert not sobran, f"techos de archivos que ya no existen: {sobran}"


# Qué cuenta el detector y qué no. Cada fragmento es un módulo entero.
_LO_QUE_CUENTA = {
    "select": ("from sqlalchemy import select\nselect(User)\n", Recuento(consultas=1)),
    "sa.select": ("import sqlalchemy as sa\nsa.select(User)\n", Recuento(consultas=1)),
    "text importado dentro de una función": (
        "def f():\n    from sqlalchemy import text\n    return text('SELECT 1')\n",
        Recuento(consultas=1),
    ),
    "insert de postgresql con alias": (
        "from sqlalchemy.dialects.postgresql import insert as pg_insert\npg_insert(Tabla)\n",
        Recuento(escrituras=1),
    ),
    "update de sqlalchemy": ("from sqlalchemy import update\nupdate(User)\n", Recuento(escrituras=1)),
    "db.add": ("db.add(fila)\n", Recuento(escrituras=1)),
    "self.repo.db.delete": ("async def f(self):\n    await self.repo.db.delete(fila)\n", Recuento(escrituras=1)),
    "session.add": ("session.add(fila)\n", Recuento(escrituras=1)),
    "sesion.add_all": ("sesion.add_all([a, b])\n", Recuento(escrituras=1)),
    "self.session.merge": ("async def f(self):\n    await self.session.merge(fila)\n", Recuento(escrituras=1)),
    "self.repo.sesion.delete": (
        "async def f(self):\n    await self.repo.sesion.delete(fila)\n",
        Recuento(escrituras=1),
    ),
    "sqlalchemy.sql.select": ("import sqlalchemy\nsqlalchemy.sql.select(User)\n", Recuento(consultas=1)),
    "sa.sql.expression.text": (
        "import sqlalchemy as sa\nsa.sql.expression.text('SELECT 1')\n",
        Recuento(consultas=1),
    ),
    "sa.dialects.postgresql.insert": (
        "import sqlalchemy as sa\nsa.dialects.postgresql.insert(Tabla)\n",
        Recuento(escrituras=1),
    ),
    "import sqlalchemy.sql as con alias": (
        "import sqlalchemy.sql as expresion\nexpresion.update(Tabla)\n",
        Recuento(escrituras=1),
    ),
    "submódulo importado con from": (
        "from sqlalchemy import sql\nsql.select(User)\n",
        Recuento(consultas=1),
    ),
    "dialecto importado con from": (
        "from sqlalchemy.dialects import postgresql\npostgresql.insert(Tabla)\n",
        Recuento(escrituras=1),
    ),
    "commit sobre la sesión": ("async def f(self):\n    await self.db.commit()\n", Recuento(commits=1)),
    "from fastapi import": ("from fastapi import HTTPException\n", Recuento(imports_http=1)),
    "import starlette": ("import starlette.responses\n", Recuento(imports_http=1)),
}

_LO_QUE_NO_CUENTA = {
    "select en un comentario": "from sqlalchemy import select\n# select(User)\n",
    "select en un docstring": 'from sqlalchemy import select\n"""select(User).where(User.id == 1)"""\n',
    "dict.update": "from sqlalchemy import update\ndatos = {}\ndatos.update(otro)\n",
    "set.add": "vistas = set()\nvistas.add(1)\n",
    "select que no es de sqlalchemy": "def select(x):\n    return x\nselect(1)\n",
    "select_from de una sentencia": "from sqlalchemy import func\nconsulta.select_from(User)\n",
    "commit con argumentos": "repo.commit('mensaje')\n",
    "import relativo que se llama fastapi": "from .fastapi import algo\n",
    "un conjunto que se llama sessions": "sessions = set()\nsessions.add(1)\n",
    "un repositorio de sesiones": "async def f(self):\n    await self.session_repo.delete(fila)\n",
    "session.update no es una escritura de la sesión": "request.session.update(datos)\n",
    "select de un objeto que no es de sqlalchemy": (
        "import sqlalchemy as sa\notro.select(User)\notro.sql.select(User)\n"
    ),
    "lo de sqlalchemy que no es select ni escritura": (
        "import sqlalchemy as sa\nsa.func.now()\nsa.orm.relationship(Otra)\nsa.sql.expression.and_(a, b)\n"
    ),
    "submódulo importado con from sin consultas": "from sqlalchemy import orm\norm.relationship(Otra)\n",
    "nombre importado de sqlalchemy que no es un submódulo": "from sqlalchemy import func\nfunc.select(1)\n",
}


@pytest.mark.parametrize(("codigo", "esperado"), list(_LO_QUE_CUENTA.values()), ids=list(_LO_QUE_CUENTA))
def test_el_detector_cuenta_lo_que_debe(codigo, esperado):
    assert contar(codigo) == esperado


@pytest.mark.parametrize("codigo", list(_LO_QUE_NO_CUENTA.values()), ids=list(_LO_QUE_NO_CUENTA))
def test_el_detector_no_cuenta_lo_que_no_debe(codigo):
    assert contar(codigo) == Recuento()
