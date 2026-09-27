"""Toda lectura de los datos del estudio pasa por el filtro de elegibilidad.

Qué protege (cambio `limpieza-previa`, hallazgo Muerto-2). `survey_responses`
y `empathy_ratings` guardan los instrumentos de la tesis: el SUS, el
bienestar antes y después y las valoraciones de empatía. Solo pueden llegar a
métricas y exportaciones los de quien consintió el uso para investigación
(`consent_eligibility`). `SurveyResponseRepository` y cinco métodos de
`EmpathyRatingRepository` estaban sin llamadores, y varios consultaban sin
ese filtro: una trampa esperando a que alguien los usara. Se retiraron, y
esta prueba impide que vuelvan, en esos módulos o en cualquier otro.

La regla en sí la prueba `test_research_eligibility.py`. Lo que falta, y
esto vigila, es que ningún acceso la esquive. Se recorre el AST de todo
`app/`, y cada consulta de esas tablas tiene que llevar el filtro de un modo
que se vea sin ejecutar nada:

- **Sin condición.** En la sentencia que crea la consulta, o en una
  continuación `x = x.where(<filtro>)` o `x = ayudante(x)` del mismo bloque,
  antes de cualquier otro uso de `x` y fuera de todo `if`, `try` o bucle. Un
  filtro que solo se aplica en una rama deja sin filtrar la otra (el camino
  con grupo o el que no lo tiene), y uno que llega después del `execute` no
  filtra nada.
- **Como término conjuntivo.** Un argumento del `where`, o una parte de un
  `and_(...)` o de un `&`. Dentro de un `or_`, de un `|`, de un `not_` o de
  un `~` ya no restringe nada.
- **Sobre la columna de la persona.** `survey_responses` se filtra por
  `SurveyResponse.user_id`. `empathy_ratings` valora un mensaje, así que se
  filtra por `SessionModel.user_id` y con la cadena de uniones
  `empathy_ratings → messages → sessions` en la misma consulta. Un filtro
  sobre otra tabla no restringe la leída: la cruza con ella, y pasan todas sus
  filas.

Qué cuenta como filtro:
- `research_user_id_filter(<Modelo>.user_id)`, o un nombre asignado una sola
  vez, en el cuerpo de la función, al resultado de esa llamada;
- `<Modelo>.user_id.in_(<lista>)`, con una lista cuyo nombre empieza por
  `eligible` (o lo lleva tras un `_`) y que tampoco se reasigna.

Un ayudante anidado, como `_attach_chain` en `stats()`, cuenta si recibe la
consulta, la filtra sin condición y la devuelve.

Qué cuenta como lectura:
- un `select(...)` que nombra el modelo;
- un `join`, `outerjoin`, `select_from` o `get` cuyo primer argumento es el
  modelo;
- un `text(...)` que nombra la tabla. Esta nunca pasa, porque desde el AST no
  se ve si su SQL filtra.

La condición de un `join` no es una lectura: `join(Message,
EmpathyRating.message_id == Message.id)` une mensajes a una consulta que ya
leía la tabla. Una subconsulta lleva su propio filtro.

La prueba es a propósito más estricta que SQL. Rechaza formas que sí
filtrarían, como el filtro después de un `if` que solo añade el grupo, a
cambio de no aceptar ninguna que no filtre. El código de hoy cumple todas las
reglas. Las pruebas sintéticas del final fijan qué acepta y qué no.

Queda eximida la importación de instrumentos (`study_import_service.py`). Es
la única vía de escritura hacia las dos tablas, y sus lecturas solo buscan
filas existentes para no duplicarlas: no devuelven datos a nadie.
"""

from __future__ import annotations

import ast
import re
import textwrap
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
APP = BACKEND / "app"

TABLAS = {"SurveyResponse": "survey_responses", "EmpathyRating": "empathy_ratings"}
SQL_EN_TEXTO = "SQL en texto"

# De qué columna sale la persona detrás de cada fila leída, y qué uniones
# hacen falta en la consulta para llegar a ella.
PERSONA: dict[str, tuple[str, frozenset[frozenset[str]]]] = {
    "SurveyResponse": ("SurveyResponse", frozenset()),
    "EmpathyRating": (
        "SessionModel",
        frozenset(
            {
                frozenset({"EmpathyRating.message_id", "Message.id"}),
                frozenset({"Message.session_id", "SessionModel.id"}),
            }
        ),
    ),
}

LEEN_SU_PRIMER_ARGUMENTO = {"join", "outerjoin", "select_from", "get"}
UNEN = {"join", "outerjoin"}
FILTRAN = {"where", "filter"}
FUNCIONES = ast.FunctionDef | ast.AsyncFunctionDef
COMPUESTAS = ast.If | ast.For | ast.AsyncFor | ast.While | ast.With | ast.AsyncWith | ast.Try | ast.TryStar | ast.Match
LISTA_DE_ELEGIBLES = re.compile(r"(?:^|_)eligible")

EXIMIDOS = {
    "app/services/admin/study_import_service.py": (
        "única vía de escritura; lee solo para no duplicar filas y no devuelve datos a nadie"
    ),
}


# ─────────────────────────────────────────────────────────────────────
# Lecturas y filtros
# ─────────────────────────────────────────────────────────────────────


def _nombre_de_llamada(nodo: ast.Call) -> str | None:
    if isinstance(nodo.func, ast.Name):
        return nodo.func.id
    if isinstance(nodo.func, ast.Attribute):
        return nodo.func.attr
    return None


def _modelos_leidos(nodo: ast.AST) -> set[str]:
    """Qué tablas del estudio lee esta llamada (ver el docstring del módulo)."""
    if not isinstance(nodo, ast.Call):
        return set()
    nombre = _nombre_de_llamada(nodo)
    if nombre == "select":
        argumentos = [*nodo.args, *(k.value for k in nodo.keywords)]
        return {n.id for a in argumentos for n in ast.walk(a) if isinstance(n, ast.Name) and n.id in TABLAS}
    if nombre in LEEN_SU_PRIMER_ARGUMENTO:
        primero = nodo.args[0] if nodo.args else None
        return {primero.id} if isinstance(primero, ast.Name) and primero.id in TABLAS else set()
    if nombre == "text":
        textos = [
            n.value for a in nodo.args for n in ast.walk(a) if isinstance(n, ast.Constant) and isinstance(n.value, str)
        ]
        return {SQL_EN_TEXTO} if any(t in texto for texto in textos for t in TABLAS.values()) else set()
    return set()


def _columna(nodo: ast.AST) -> str | None:
    """`Modelo` si el nodo es `Modelo.user_id`."""
    if isinstance(nodo, ast.Attribute) and nodo.attr == "user_id" and isinstance(nodo.value, ast.Name):
        return nodo.value.id
    return None


def _campo(nodo: ast.AST) -> str | None:
    """`"Modelo.campo"` si el nodo es `Modelo.campo`."""
    if isinstance(nodo, ast.Attribute) and isinstance(nodo.value, ast.Name):
        return f"{nodo.value.id}.{nodo.attr}"
    return None


def _terminos(condicion: ast.AST):
    """Los términos que una condición exige a la vez.

    `a & b` y `and_(a, b)` se abren; `or_`, `|`, `not_` y `~` no, porque lo que
    llevan dentro ya no restringe.
    """
    if isinstance(condicion, ast.BinOp) and isinstance(condicion.op, ast.BitAnd):
        yield from _terminos(condicion.left)
        yield from _terminos(condicion.right)
    elif isinstance(condicion, ast.Call) and _nombre_de_llamada(condicion) == "and_" and not condicion.keywords:
        for argumento in condicion.args:
            yield from _terminos(argumento)
    else:
        yield condicion


@dataclass
class _Unidad:
    """Lo que hace falta saber de una función para juzgar sus consultas."""

    nodo: ast.AST
    padres: dict[ast.AST, ast.AST]
    # Cuántas veces se asigna cada nombre en toda la unidad, parámetros incluidos.
    enlaces: Counter
    # Nombre que guarda el filtro → tabla cuya columna `user_id` restringe.
    variables: dict[str, str]
    ayudantes: dict[str, ast.AST]


def _columna_del_filtro(termino: ast.AST, unidad: _Unidad) -> str | None:
    """La tabla cuya columna `user_id` restringe el término a los elegibles, o None."""
    if isinstance(termino, ast.Await):
        termino = termino.value
    if isinstance(termino, ast.Name):
        return unidad.variables.get(termino.id)
    if not isinstance(termino, ast.Call) or termino.keywords or len(termino.args) != 1:
        return None
    nombre = _nombre_de_llamada(termino)
    if nombre == "research_user_id_filter":
        return _columna(termino.args[0])
    if nombre == "in_" and isinstance(termino.func, ast.Attribute):
        lista = termino.args[0]
        if isinstance(lista, ast.Name) and LISTA_DE_ELEGIBLES.search(lista.id) and unidad.enlaces[lista.id] <= 1:
            return _columna(termino.func.value)
    return None


def _preparar(nodo: ast.AST) -> _Unidad:
    padres = {hijo: padre for padre in ast.walk(nodo) for hijo in ast.iter_child_nodes(padre)}
    enlaces: Counter = Counter()
    for n in ast.walk(nodo):
        if isinstance(n, ast.Name) and not isinstance(n.ctx, ast.Load):
            enlaces[n.id] += 1
        elif isinstance(n, ast.arg):
            enlaces[n.arg] += 1
        elif isinstance(n, ast.alias):
            enlaces[(n.asname or n.name).split(".")[0]] += 1
        elif isinstance(n, FUNCIONES | ast.ClassDef) and n is not nodo:
            enlaces[n.name] += 1
    unidad = _Unidad(nodo, padres, enlaces, {}, {})
    # Solo un nombre asignado una única vez, en el cuerpo y no dentro de un `if`,
    # un `try` o un bucle. Si se reasigna en cualquier sitio
    # (`if incluir_todos: eligible_filter = true()`), la prueba ya no puede saber
    # qué filtro llega a la consulta.
    for sentencia in getattr(nodo, "body", []):
        if isinstance(sentencia, ast.Assign) and len(sentencia.targets) == 1:
            destino = sentencia.targets[0]
            if isinstance(destino, ast.Name) and enlaces[destino.id] == 1:
                tabla = _columna_del_filtro(sentencia.value, unidad)
                if tabla:
                    unidad.variables[destino.id] = tabla
    unidad.ayudantes = {n.name: n for n in ast.walk(nodo) if isinstance(n, FUNCIONES) and n is not nodo}
    return unidad


# ─────────────────────────────────────────────────────────────────────
# Consultas encadenadas
# ─────────────────────────────────────────────────────────────────────


def _cadena(llamada: ast.Call, padres: dict[ast.AST, ast.AST]) -> list[ast.Call]:
    """Las llamadas encadenadas de la consulta a la que pertenece `llamada`, de la primera a la última.

    `select(...).join(...).where(...)`: hacia atrás, el receptor de cada
    método; hacia delante, los métodos que se le encadenan después.
    """
    cadena = [llamada]
    actual = llamada
    while isinstance(actual.func, ast.Attribute) and isinstance(actual.func.value, ast.Call):
        actual = actual.func.value
        cadena.insert(0, actual)
    actual = llamada
    while True:
        atributo = padres.get(actual)
        siguiente = padres.get(atributo) if atributo is not None else None
        if not (
            isinstance(atributo, ast.Attribute)
            and atributo.value is actual
            and isinstance(siguiente, ast.Call)
            and siguiente.func is atributo
        ):
            return cadena
        cadena.append(siguiente)
        actual = siguiente


def _raiz(cadena: list[ast.Call]) -> str | None:
    """La variable sobre la que se encadena la consulta: `stmt` en `stmt.join(...).where(...)`."""
    primera = cadena[0].func
    if isinstance(primera, ast.Attribute) and isinstance(primera.value, ast.Name):
        return primera.value.id
    return None


def _uniones(cadena: list[ast.Call]) -> set[frozenset[str]]:
    """Las condiciones `A.x == B.y` de los `join` de la cadena."""
    uniones = set()
    for llamada in cadena:
        if _nombre_de_llamada(llamada) in UNEN:
            for argumento in llamada.args[1:]:
                for n in ast.walk(argumento):
                    if isinstance(n, ast.Compare) and len(n.ops) == 1 and isinstance(n.ops[0], ast.Eq):
                        lados = (_campo(n.left), _campo(n.comparators[0]))
                        if all(lados):
                            uniones.add(frozenset(lados))
    return uniones


def _cadena_filtra(cadena: list[ast.Call], tabla: str, uniones: set, unidad: _Unidad) -> bool:
    """Si algún `where` de la cadena restringe a los elegibles la persona de `tabla`."""
    if tabla not in PERSONA:
        return False
    columna, uniones_necesarias = PERSONA[tabla]
    if not uniones_necesarias <= uniones:
        return False
    return any(
        _columna_del_filtro(termino, unidad) == columna
        for llamada in cadena
        if _nombre_de_llamada(llamada) in FILTRAN
        for argumento in llamada.args
        for termino in _terminos(argumento)
    )


def _destino(sentencia: ast.stmt) -> str | None:
    if isinstance(sentencia, ast.Assign) and len(sentencia.targets) == 1 and isinstance(sentencia.targets[0], ast.Name):
        return sentencia.targets[0].id
    if isinstance(sentencia, ast.AnnAssign) and sentencia.value is not None and isinstance(sentencia.target, ast.Name):
        return sentencia.target.id
    return None


def _sentencia_y_bloque(nodo: ast.AST, padres: dict[ast.AST, ast.AST]):
    """La sentencia que contiene al nodo y la lista de sentencias (el bloque) donde está."""
    hijo = nodo
    while True:
        padre = padres.get(hijo)
        if padre is None:
            return None, None
        if isinstance(hijo, ast.stmt):
            for _, valor in ast.iter_fields(padre):
                if isinstance(valor, list) and any(v is hijo for v in valor):
                    return hijo, valor
            return None, None
        hijo = padre


def _menciona(sentencia: ast.stmt, nombre: str) -> bool:
    return any(isinstance(n, ast.Name) and n.id == nombre for n in ast.walk(sentencia))


# ─────────────────────────────────────────────────────────────────────
# ¿Llega el filtro, sin condición?
# ─────────────────────────────────────────────────────────────────────


def _filtra_despues(cuerpo: list[ast.stmt], desde: int, x: str, tabla: str, uniones: set, unidad: _Unidad) -> bool:
    """Si la consulta guardada en `x` recibe el filtro en `cuerpo[desde:]` antes de usarse para otra cosa."""
    for sentencia in cuerpo[desde:]:
        if not _menciona(sentencia, x):
            continue
        if isinstance(sentencia, COMPUESTAS):
            # Lo que pase dentro de un `if`, un `try` o un bucle no vale para todos los caminos.
            return False
        if _destino(sentencia) != x:
            # `x` se ejecuta, se devuelve o se pasa a otra cosa antes de filtrarse.
            return False
        valor = sentencia.value
        continuacion = _cadena(valor, {}) if isinstance(valor, ast.Call) else None
        if continuacion is not None and _raiz(continuacion) == x:
            uniones = uniones | _uniones(continuacion)
            if _cadena_filtra(continuacion, tabla, uniones, unidad):
                return True
            continue
        return _ayudante_que_filtra(valor, x, tabla, uniones, unidad)
    return False


def _ayudante_que_filtra(valor: ast.AST, x: str, tabla: str, uniones: set, unidad: _Unidad) -> bool:
    """`x = ayudante(x)`, con un ayudante anidado que filtra sin condición y devuelve la consulta."""
    if not (
        isinstance(valor, ast.Call)
        and isinstance(valor.func, ast.Name)
        and not valor.keywords
        and len(valor.args) == 1
        and isinstance(valor.args[0], ast.Name)
        and valor.args[0].id == x
    ):
        return False
    ayudante = unidad.ayudantes.get(valor.func.id)
    if ayudante is None or not ayudante.args.args or unidad.enlaces[valor.func.id] != 1:
        return False
    parametro = ayudante.args.args[0].arg
    devoluciones = [n for n in ast.walk(ayudante) if isinstance(n, ast.Return)]
    ultima = ayudante.body[-1]
    devuelve_la_consulta = (
        devoluciones == [ultima] and isinstance(ultima.value, ast.Name) and ultima.value.id == parametro
    )
    return devuelve_la_consulta and _filtra_despues(ayudante.body, 0, parametro, tabla, uniones, unidad)


def _lectura_filtrada(lectura: ast.Call, tabla: str, unidad: _Unidad) -> bool:
    cadena = _cadena(lectura, unidad.padres)
    uniones = _uniones(cadena)
    if _cadena_filtra(cadena, tabla, uniones, unidad):
        return True
    sentencia, cuerpo = _sentencia_y_bloque(lectura, unidad.padres)
    if sentencia is None:
        return False
    x = _destino(sentencia)
    if x is None or sentencia.value is not cadena[-1]:
        # La consulta no se guarda tal cual en una variable: o lleva el filtro
        # en su propia cadena, o no lo lleva.
        return False
    posicion = next(i for i, s in enumerate(cuerpo) if s is sentencia)
    return _filtra_despues(cuerpo, posicion + 1, x, tabla, uniones, unidad)


def _lecturas(unidad: _Unidad):
    for nodo in ast.walk(unidad.nodo):
        for tabla in sorted(_modelos_leidos(nodo)):
            yield nodo, tabla


# ─────────────────────────────────────────────────────────────────────
# El código de la aplicación
# ─────────────────────────────────────────────────────────────────────


def _unidades(arbol: ast.Module):
    """Cada función de módulo y cada método, con lo que llevan dentro, y el código suelto."""
    suelto = []
    for nodo in arbol.body:
        if isinstance(nodo, FUNCIONES):
            yield nodo.name, nodo
        elif isinstance(nodo, ast.ClassDef):
            de_la_clase = []
            for miembro in nodo.body:
                if isinstance(miembro, FUNCIONES):
                    yield f"{nodo.name}.{miembro.name}", miembro
                else:
                    de_la_clase.append(miembro)
            yield f"{nodo.name}.<clase>", ast.Module(body=de_la_clase, type_ignores=[])
        else:
            suelto.append(nodo)
    yield "<módulo>", ast.Module(body=suelto, type_ignores=[])


def _lecturas_del_estudio():
    """(archivo, unidad, línea, tabla, filtrada) de cada lectura de las dos tablas en `app/`."""
    for archivo in sorted(APP.rglob("*.py")):
        ruta = archivo.relative_to(BACKEND).as_posix()
        if ruta in EXIMIDOS:
            continue
        arbol = ast.parse(archivo.read_text(encoding="utf-8"))
        for nombre, nodo in _unidades(arbol):
            unidad = _preparar(nodo)
            for lectura, tabla in _lecturas(unidad):
                yield ruta, nombre, lectura.lineno, tabla, _lectura_filtrada(lectura, tabla, unidad)


def test_toda_lectura_analitica_aplica_el_filtro():
    for ruta in EXIMIDOS:
        assert (BACKEND / ruta).exists(), f"la exención apunta a un archivo que ya no existe: {ruta}"

    lecturas = list(_lecturas_del_estudio())
    # Que el recorrido midió de verdad: un detector roto no encontraría nada y
    # la prueba pasaría. Hoy leen las dos tablas `_sus_scores`,
    # `_wellbeing_pair_data` y `export_csv` en métricas y `stats()` en el
    # repositorio; que las encuentra todas lo prueban las mutaciones del cambio
    # `limpieza-previa` (M9, M-B y V-P).
    leidas = {tabla for _, _, _, tabla, _ in lecturas}
    assert {"SurveyResponse", "EmpathyRating"} <= leidas, f"el recorrido no vio las lecturas de hoy: {lecturas}"

    sin_filtro = [
        f"{ruta}::{nombre} (línea {linea}, {TABLAS.get(tabla, tabla)})"
        for ruta, nombre, linea, tabla, filtrada in lecturas
        if not filtrada
    ]
    assert not sin_filtro, (
        f"Consultas de `survey_responses` o `empathy_ratings` sin el filtro de elegibilidad de investigación: "
        f"{sin_filtro}. Cada una tiene que llevarlo sin condición (en la sentencia que la crea, o en "
        f"`x = x.where(...)` o `x = ayudante(x)` en el mismo bloque, fuera de todo `if`, y antes de ejecutarla), "
        f"como término del `where` (no dentro de un `or_`, un `|`, un `not_` ni un `~`) y sobre la columna de la "
        f"persona (`research_user_id_filter(SurveyResponse.user_id)`, o `SessionModel.user_id.in_(eligible_…)` con "
        f"la cadena messages → sessions en la empatía). Si no, los datos de quien no consintió llegan a métricas o "
        f"exportaciones. Detalle en el docstring de este archivo."
    )


# ─────────────────────────────────────────────────────────────────────
# El detector, con formas sintéticas
# ─────────────────────────────────────────────────────────────────────
#
# Cada forma es una función suelta. Las que no filtran son las que pasaban
# sin detectarse hasta la validación del 2026-09-26 (C1, P1 y P2), más sus
# vecinas. Las que filtran fijan que la regla no rechaza el código de hoy ni
# sus variantes legítimas.

NO_FILTRAN = {
    "sin-filtro": """
        async def f(self):
            stmt = select(SurveyResponse.score).where(SurveyResponse.instrument == "sus")
            return (await self.db.execute(stmt)).scalars().all()
    """,
    # V-P1: con `cohort=None`, el SUS de todos, también de quien no consintió.
    "filtro-solo-con-grupo": """
        async def f(self, cohort=None):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(SurveyResponse.instrument == "sus")
            if cohort is not None:
                stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
                stmt = stmt.where(eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    # M-B: con grupo, el grupo entero, también quien no consintió.
    "filtro-solo-sin-grupo": """
        async def f(self, cohort=None):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(SurveyResponse.instrument == "sus")
            if cohort is not None:
                stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
            else:
                stmt = stmt.where(eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-solo-si-no-se-piden-todos": """
        async def f(self, incluir_todos=False):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score)
            if not incluir_todos:
                stmt = stmt.where(eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "variable-del-filtro-reasignada": """
        async def f(self, incluir_todos=False):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            if incluir_todos:
                eligible_filter = true()
            stmt = select(SurveyResponse.score).where(eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    # V-P1-orden: la consulta ya se ejecutó cuando llega el filtro.
    "se-ejecuta-antes-de-filtrar": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score)
            filas = (await self.db.execute(stmt)).all()
            stmt = stmt.where(eligible_filter)
            return filas
    """,
    # V-P2-or: el patrón que Seguridad usa a propósito con los eventos anónimos.
    "filtro-bajo-or_": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(or_(eligible_filter, SurveyResponse.user_id.is_(None)))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-bajo-barra": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(eligible_filter | SurveyResponse.user_id.is_(None))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-negado-con-not_": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(not_(eligible_filter))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-negado-con-virgulilla": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(~eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    # V-P2-variable: el filtro vecino de la misma función. SQL cruza las dos tablas.
    "filtro-de-otra-tabla-por-la-variable": """
        async def f(self):
            eligible_session_filter = await self.research_user_id_filter(SessionModel.user_id)
            stmt = select(SurveyResponse).where(eligible_session_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    # V-P2-columna: la columna de 8 de las 11 llamadas del archivo.
    "filtro-de-otra-tabla-por-la-columna": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SessionModel.user_id)
            stmt = select(SurveyResponse.score).where(eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "in_-sobre-otra-tabla": """
        async def f(self, eligible_ids):
            stmt = select(SurveyResponse.score).where(SessionModel.user_id.in_(eligible_ids))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "lista-que-no-es-la-de-elegibles": """
        async def f(self, ineligible_ids):
            stmt = select(SurveyResponse.score).where(SurveyResponse.user_id.in_(ineligible_ids))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "empatia-sin-uniones": """
        async def f(self, eligible_user_ids):
            stmt = select(EmpathyRating.score).where(SessionModel.user_id.in_(eligible_user_ids))
            return (await self.db.execute(stmt)).all()
    """,
    "empatia-con-una-sola-union": """
        async def f(self, eligible_user_ids):
            stmt = (
                select(EmpathyRating.score)
                .join(Message, EmpathyRating.message_id == Message.id)
                .where(SessionModel.user_id.in_(eligible_user_ids))
            )
            return (await self.db.execute(stmt)).all()
    """,
    # M-B3: el ayudante de `stats()` con el filtro solo sin grupo.
    "ayudante-que-filtra-en-una-rama": """
        async def f(self, *, eligible_user_ids, cohort=None):
            def _attach_chain(stmt):
                stmt = stmt.join(Message, EmpathyRating.message_id == Message.id).join(
                    SessionModel, Message.session_id == SessionModel.id
                )
                if cohort is not None:
                    stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
                else:
                    stmt = stmt.where(SessionModel.user_id.in_(eligible_user_ids))
                return stmt

            agg_stmt = select(func.count(EmpathyRating.id))
            agg_stmt = _attach_chain(agg_stmt)
            return (await self.db.execute(agg_stmt)).one()
    """,
    "ayudante-que-devuelve-otra-cosa": """
        async def f(self, *, eligible_user_ids):
            def _encadenar(stmt, otra=None):
                stmt = (
                    stmt.join(Message, EmpathyRating.message_id == Message.id)
                    .join(SessionModel, Message.session_id == SessionModel.id)
                    .where(SessionModel.user_id.in_(eligible_user_ids))
                )
                return otra

            agg_stmt = select(func.count(EmpathyRating.id))
            agg_stmt = _encadenar(agg_stmt)
            return (await self.db.execute(agg_stmt)).one()
    """,
    "sql-en-texto": """
        async def f(self):
            return (await self.db.execute(text("SELECT score FROM survey_responses"))).all()
    """,
    "get-directo": """
        async def f(self, rid):
            return await self.db.get(SurveyResponse, rid)
    """,
    "tabla-unida-a-otra-consulta": """
        async def f(self):
            stmt = select(User.id).join(SurveyResponse, SurveyResponse.user_id == User.id)
            return (await self.db.execute(stmt)).all()
    """,
}

FILTRAN_BIEN = {
    # Las formas de hoy: `_sus_scores`, `_wellbeing_pair_data` y la pestaña Estudio.
    "filtro-en-la-sentencia-que-crea-la-consulta": """
        async def f(self, cohort=None):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(SurveyResponse.instrument == "sus", eligible_filter)
            if cohort is not None:
                stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-en-una-continuacion-del-mismo-bloque": """
        async def f(self, cohort=None):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score)
            stmt = stmt.where(SurveyResponse.instrument == "sus")
            stmt = stmt.where(eligible_filter)
            if cohort is not None:
                stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-dentro-de-and_": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where(and_(SurveyResponse.score.is_not(None), eligible_filter))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-unido-con-ampersand": """
        async def f(self):
            eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
            stmt = select(SurveyResponse.score).where((SurveyResponse.score > 0) & eligible_filter)
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "filtro-en-linea": """
        async def f(self):
            stmt = select(SurveyResponse.score).where(await self.research_user_id_filter(SurveyResponse.user_id))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "in_-sobre-la-columna-de-la-tabla-leida": """
        async def f(self):
            eligible_ids = await self._research_eligible_ids()
            stmt = select(SurveyResponse.score).where(SurveyResponse.user_id.in_(eligible_ids))
            return (await self.db.execute(stmt)).scalars().all()
    """,
    "empatia-con-la-cadena-en-la-misma-sentencia": """
        async def f(self, eligible_user_ids):
            stmt = (
                select(EmpathyRating.score)
                .join(Message, EmpathyRating.message_id == Message.id)
                .join(SessionModel, Message.session_id == SessionModel.id)
                .where(SessionModel.user_id.in_(eligible_user_ids))
            )
            return (await self.db.execute(stmt)).all()
    """,
    # La forma de `stats()`.
    "empatia-con-un-ayudante-que-une-y-filtra": """
        async def f(self, *, eligible_user_ids, cohort=None):
            def _attach_chain(stmt):
                \"\"\"Une y filtra.\"\"\"
                stmt = (
                    stmt.join(Message, EmpathyRating.message_id == Message.id)
                    .join(SessionModel, Message.session_id == SessionModel.id)
                    .where(SessionModel.user_id.in_(eligible_user_ids))
                )
                if cohort is not None:
                    stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
                return stmt

            agg_stmt = select(func.count(EmpathyRating.id))
            agg_stmt = _attach_chain(agg_stmt)
            dist_stmt = select(EmpathyRating.score, func.count(EmpathyRating.id))
            dist_stmt = _attach_chain(dist_stmt)
            dist_stmt = dist_stmt.group_by(EmpathyRating.score)
            return (await self.db.execute(agg_stmt)).one(), (await self.db.execute(dist_stmt)).all()
    """,
}


def _juzgar(codigo: str) -> tuple[int, list[int]]:
    """(lecturas, líneas sin filtro) de la función de `codigo`."""
    funcion = ast.parse(textwrap.dedent(codigo)).body[0]
    unidad = _preparar(funcion)
    lecturas = list(_lecturas(unidad))
    return len(lecturas), [n.lineno for n, tabla in lecturas if not _lectura_filtrada(n, tabla, unidad)]


@pytest.mark.parametrize("codigo", list(NO_FILTRAN.values()), ids=list(NO_FILTRAN))
def test_el_detector_rechaza_las_formas_que_no_filtran(codigo):
    lecturas, sin_filtro = _juzgar(codigo)
    assert lecturas, "el detector no vio ninguna lectura: la forma no mide nada"
    assert sin_filtro, "el detector dio por filtrada una consulta que no lo está"


@pytest.mark.parametrize("codigo", list(FILTRAN_BIEN.values()), ids=list(FILTRAN_BIEN))
def test_el_detector_acepta_las_formas_que_filtran(codigo):
    lecturas, sin_filtro = _juzgar(codigo)
    assert lecturas, "el detector no vio ninguna lectura: la forma no mide nada"
    assert not sin_filtro, f"el detector rechazó una consulta filtrada (líneas {sin_filtro})"
