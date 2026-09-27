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
`app/` (no solo `metrics_service.py` y `repositories/`), y **cada consulta**,
no solo cada función, tiene que acabar filtrada. Una función con varias
consultas, como `export_csv`, que tiene una por pestaña, no queda cubierta
porque otra de sus consultas filtre.

Qué cuenta como lectura: un `select(...)`, `join(...)`, `outerjoin(...)`,
`select_from(...)` o `get(...)` que nombra el modelo, o un `text(...)` que
nombra la tabla.

Qué cuenta como filtro, dentro de un `.where(...)` (o `filter`, `having`):
- `research_user_id_filter(...)`, o el nombre al que se asigna su resultado;
- `.in_(...)` sobre la lista de ids elegibles, es decir, algo cuyo nombre
  contiene `eligible`, como el `eligible_user_ids` obligatorio de
  `EmpathyRatingRepository.stats`.

También cuenta la llamada a una función anidada que lo aplica, como
`_attach_chain` en `stats()`.

Una consulta queda filtrada en cualquiera de estos tres casos:
- lleva el filtro en la misma sentencia;
- continúa una variable que ya lo lleva (`stmt = stmt.join(...)`);
- se guarda en una variable que una sentencia posterior usa junto con el
  filtro: `agg_stmt = _attach_chain(agg_stmt)`, o una subconsulta
  correlacionada dentro de una consulta filtrada.

Queda eximida la importación de instrumentos (`study_import_service.py`). Es
la única vía de escritura hacia las dos tablas, y sus lecturas solo buscan
filas existentes para no duplicarlas: no devuelven datos a nadie.
"""

from __future__ import annotations

import ast
from collections import defaultdict
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
APP = BACKEND / "app"

MODELOS = {"SurveyResponse", "EmpathyRating"}
TABLAS = ("survey_responses", "empathy_ratings")
LLAMADAS_QUE_LEEN = {"select", "join", "outerjoin", "select_from", "get"}
LLAMADAS_QUE_FILTRAN = {"where", "filter", "filter_by", "having"}
CUERPOS = ("body", "orelse", "finalbody")
FUNCIONES = ast.FunctionDef | ast.AsyncFunctionDef

EXIMIDOS = {
    "app/services/admin/study_import_service.py": (
        "única vía de escritura; lee solo para no duplicar filas y no devuelve datos a nadie"
    ),
}


def _nombre_de_llamada(nodo: ast.Call) -> str | None:
    if isinstance(nodo.func, ast.Name):
        return nodo.func.id
    if isinstance(nodo.func, ast.Attribute):
        return nodo.func.attr
    return None


def _argumentos(nodo: ast.Call) -> list[ast.AST]:
    return [*nodo.args, *(k.value for k in nodo.keywords)]


def _es_lectura(nodo: ast.AST) -> bool:
    if not isinstance(nodo, ast.Call):
        return False
    nombre = _nombre_de_llamada(nodo)
    if nombre in LLAMADAS_QUE_LEEN:
        return any(isinstance(n, ast.Name) and n.id in MODELOS for a in _argumentos(nodo) for n in ast.walk(a))
    if nombre == "text":
        return any(
            isinstance(n, ast.Constant) and isinstance(n.value, str) and any(t in n.value for t in TABLAS)
            for a in _argumentos(nodo)
            for n in ast.walk(a)
        )
    return False


def _menciona_elegibles(nodo: ast.AST) -> bool:
    return any(
        (isinstance(n, ast.Name) and "eligible" in n.id) or (isinstance(n, ast.Attribute) and "eligible" in n.attr)
        for n in ast.walk(nodo)
    )


def _es_filtro(nodo: ast.AST) -> bool:
    """`research_user_id_filter(...)`, o `.in_(...)` sobre la lista de ids elegibles."""
    if not isinstance(nodo, ast.Call):
        return False
    nombre = _nombre_de_llamada(nodo)
    return nombre == "research_user_id_filter" or (nombre == "in_" and any(map(_menciona_elegibles, nodo.args)))


def _raiz(nodo: ast.AST) -> str | None:
    """La variable sobre la que se encadena una consulta: `stmt` en `stmt.join(...).where(...)`."""
    while True:
        if isinstance(nodo, ast.Await | ast.UnaryOp):
            nodo = nodo.operand if isinstance(nodo, ast.UnaryOp) else nodo.value
        elif isinstance(nodo, ast.Call):
            nodo = nodo.func
        elif isinstance(nodo, ast.Attribute):
            nodo = nodo.value
        elif isinstance(nodo, ast.Name):
            return nodo.id
        else:
            return None


def _en_orden(cuerpo: list[ast.stmt]):
    """Las sentencias de un cuerpo en el orden del código, sin entrar en funciones anidadas.

    De una sentencia compuesta sale primero su cabecera (la condición, el
    iterable, el `with`), como una expresión suelta, y después sus cuerpos.
    """
    for sentencia in cuerpo:
        if isinstance(sentencia, FUNCIONES | ast.ClassDef):
            continue
        compuesta = isinstance(sentencia, ast.Match) or any(
            isinstance(getattr(sentencia, c, None), list) for c in CUERPOS
        )
        if not compuesta:
            yield sentencia
            continue
        cabecera = [getattr(sentencia, c) for c in ("test", "iter", "subject") if getattr(sentencia, c, None)]
        cabecera += [item.context_expr for item in getattr(sentencia, "items", [])]
        if cabecera:
            yield ast.Expr(value=ast.Tuple(elts=cabecera, ctx=ast.Load()))
        for campo in CUERPOS:
            yield from _en_orden(getattr(sentencia, campo, None) or [])
        for manejador in getattr(sentencia, "handlers", []):
            yield from _en_orden(manejador.body)
        for caso in getattr(sentencia, "cases", []):
            yield from _en_orden(caso.body)


def _destino(sentencia: ast.stmt) -> str | None:
    if isinstance(sentencia, ast.Assign) and len(sentencia.targets) == 1 and isinstance(sentencia.targets[0], ast.Name):
        return sentencia.targets[0].id
    if isinstance(sentencia, ast.AnnAssign | ast.AugAssign) and isinstance(sentencia.target, ast.Name):
        return sentencia.target.id
    return None


def _lecturas_sin_filtro(unidad: ast.AST) -> tuple[int, list[int]]:
    """Cuántas lecturas hay en la unidad y las líneas de las que no acaban filtradas."""
    # Nombres que guardan el filtro (`eligible_filter = await self.research_user_id_filter(...)`)
    # y funciones anidadas que lo aplican (`_attach_chain`). Valen en toda la unidad.
    con_filtro = {
        t.id
        for n in ast.walk(unidad)
        if isinstance(n, ast.Assign) and any(map(_es_filtro, ast.walk(n.value)))
        for t in n.targets
        if isinstance(t, ast.Name)
    }

    def filtra(nodo: ast.AST) -> bool:
        for n in ast.walk(nodo):
            if isinstance(n, ast.Call) and _nombre_de_llamada(n) in LLAMADAS_QUE_FILTRAN:
                for a in _argumentos(n):
                    if any(_es_filtro(m) or (isinstance(m, ast.Name) and m.id in con_filtro) for m in ast.walk(a)):
                        return True
        return False

    anidadas = [n for n in ast.walk(unidad) if isinstance(n, FUNCIONES) and n is not unidad]
    ayudantes = {f.name for f in anidadas if filtra(f)}

    def filtra_la_sentencia(sentencia: ast.AST) -> bool:
        if filtra(sentencia):
            return True
        return any(
            isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in ayudantes
            for n in ast.walk(sentencia)
        )

    def recorrer(cuerpo: list[ast.stmt]) -> tuple[int, list[int]]:
        total, sin_filtro = 0, []
        # Variables que guardan una consulta ya filtrada, y lecturas que esperan
        # a que la variable donde se guardaron pase por el filtro.
        filtradas: set[str] = set()
        pendientes: dict[str, list[int]] = defaultdict(list)
        for sentencia in _en_orden(cuerpo):
            lecturas = [n for n in ast.walk(sentencia) if _es_lectura(n)]
            total += len(lecturas)
            filtrada = filtra_la_sentencia(sentencia)
            usadas = {n.id for n in ast.walk(sentencia) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
            destino = _destino(sentencia)
            valor = getattr(sentencia, "value", None)
            raiz_del_valor = _raiz(valor) if valor is not None else None

            if filtrada:
                # Lo que esperaba y esta sentencia usa junto con el filtro queda resuelto.
                for nombre in usadas:
                    pendientes.pop(nombre, None)
            nuevas = [n.lineno for n in lecturas if not filtrada and _raiz(n) not in filtradas]

            if destino is None:
                sin_filtro += nuevas
            elif filtrada or raiz_del_valor in filtradas:
                # Filtrada aquí, o continuación de una consulta filtrada: lo que
                # lleva dentro sale filtrado con ella.
                if destino not in usadas:
                    sin_filtro += pendientes.pop(destino, [])
                filtradas.add(destino)
            elif raiz_del_valor == destino:
                # Continúa una consulta que aún no está filtrada: lo nuevo espera con ella.
                pendientes[destino] += nuevas
            else:
                # Asignación desde cero. Si no usa el valor anterior, lo que esperaba
                # en esa variable ya no se filtrará nunca.
                filtradas.discard(destino)
                arrastradas = pendientes.pop(destino, [])
                if destino in usadas:
                    nuevas = arrastradas + nuevas
                else:
                    sin_filtro += arrastradas
                if nuevas:
                    pendientes[destino] = nuevas
        for lineas in pendientes.values():
            sin_filtro += lineas
        return total, sin_filtro

    cuerpo = unidad.body if isinstance(unidad, FUNCIONES | ast.Module) else []
    total, sin_filtro = recorrer(cuerpo)
    for anidada in anidadas:
        t, s = recorrer(anidada.body)
        total, sin_filtro = total + t, sin_filtro + s
    return total, sorted(set(sin_filtro))


def _unidades(arbol: ast.Module):
    """Cada función de módulo y cada método, con las funciones que llevan dentro."""
    for nodo in arbol.body:
        if isinstance(nodo, FUNCIONES):
            yield nodo.name, nodo
        elif isinstance(nodo, ast.ClassDef):
            for miembro in nodo.body:
                if isinstance(miembro, FUNCIONES):
                    yield f"{nodo.name}.{miembro.name}", miembro
    # Lo que corre al importar el módulo, fuera de toda función.
    resto = [n for n in arbol.body if not isinstance(n, FUNCIONES | ast.ClassDef)]
    yield "<módulo>", ast.Module(body=resto, type_ignores=[])


def _lecturas_del_estudio():
    """(archivo, unidad, lecturas, líneas sin filtro) de cada función que lee las dos tablas."""
    for archivo in sorted(APP.rglob("*.py")):
        ruta = archivo.relative_to(BACKEND).as_posix()
        if ruta in EXIMIDOS:
            continue
        arbol = ast.parse(archivo.read_text(encoding="utf-8"))
        for nombre, unidad in _unidades(arbol):
            total, sin_filtro = _lecturas_sin_filtro(unidad)
            if total:
                yield ruta, nombre, total, sin_filtro


def test_toda_lectura_analitica_aplica_el_filtro():
    for ruta in EXIMIDOS:
        assert (BACKEND / ruta).exists(), f"la exención apunta a un archivo que ya no existe: {ruta}"

    encontradas = list(_lecturas_del_estudio())
    # Que el recorrido midió de verdad: un detector roto no encontraría nada y
    # la prueba pasaría. Hoy leen las dos tablas cuatro funciones
    # (`_sus_scores`, `_wellbeing_pair_data`, `export_csv` y `stats()`), con
    # nueve consultas; que las encuentra todas lo prueban las mutaciones del
    # cambio `limpieza-previa` (M9c, M9d y M9e).
    assert any(r == "app/services/admin/metrics_service.py" for r, *_ in encontradas), (
        f"el recorrido no encontró ninguna lectura en `metrics_service.py`: {encontradas}"
    )

    sin_filtro = [
        f"{ruta}::{nombre} (línea {', '.join(map(str, lineas))})" for ruta, nombre, _, lineas in encontradas if lineas
    ]
    assert not sin_filtro, (
        f"Consultas de `survey_responses` o `empathy_ratings` que no acaban en el filtro de elegibilidad de "
        f"investigación: {sin_filtro}. Cada una tiene que llevar en su `.where(...)` "
        f"`research_user_id_filter(...)` o `.in_(...)` sobre la lista de ids elegibles: si no, los datos de "
        f"quien no consintió llegan a métricas o exportaciones."
    )
