"""Cada superficie de investigación deja fuera a quien no consintió, sentencia por sentencia (A-2b).

Qué protege. La regla de quién entra en la tesis (el último consentimiento no
revocado con alcance `uso_mejora_anon`, y rol `student`) se aplica a mano en
cada consulta de las superficies de investigación de Métricas. Olvidarla una
vez publica en la tesis los datos de quien no consintió (Ley 1581, principio de
finalidad), y hasta el 2026-11-03 nada lo vigilaba para `sessions`, `messages`
y `session_ratings`: el detector de `limpieza-previa` cubría las dos tablas del
estudio, que se retiraron el 2026-10-18 (cambio `capas-y-transacciones`,
decisión 4, pieza sin base).

Cómo. Una sesión que anota cada sentencia, devuelve resultados neutros y
contesta a la consulta de elegibilidad con un id centinela. Se calcula cada
superficie, sin grupo y con grupo, y cada sentencia que lee una de esas tablas
tiene que llevar en su `WHERE`, alcanzable solo por conjunciones (nunca bajo
`or_`, `|`, `not_` ni `~`), un `IN` sobre la columna de la persona
(`sessions.user_id` o `session_ratings.user_id`) cuyo valor es el centinela. Se
recorre la expresión de SQLAlchemy, no el texto compilado: un filtro que se
construye y no llega a la sentencia no cuenta.

En el Resumen conviven las series de la tesis y las cifras de lo que pasa
ahora, que cuentan a todos (protocolo SOS, D-14): las que agrupan por día y la
valoración media llevan el filtro, y las sesiones de hoy y la latencia media
no lo pueden llevar. La pieza de PostgreSQL
(`tests/postgres/test_superficies_de_investigacion_en_postgres.py`) lo
comprueba además con datos de verdad.

No necesitan ningún cambio de código para existir: pasaban antes de llevar la
regla a `repositories/research_eligibility_repository.py`, salvo
`test_solo_el_repositorio_consulta_la_elegibilidad`, que es justo el traslado.
"""

from __future__ import annotations

import ast
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.sql import operators
from sqlalchemy.sql import util as sql_util
from sqlalchemy.sql.elements import BinaryExpression, BindParameter, BooleanClauseList, Grouping

from app.services.admin.metrics_service import AdminMetricsService

APP = Path(__file__).resolve().parents[1] / "app"

CENTINELA = uuid.UUID("00000000-0000-4000-8000-00000000e1e1")

TABLAS_DE_INVESTIGACION = {"sessions", "messages", "session_ratings"}

# La columna de la persona en cada tabla; los mensajes no tienen persona propia y
# se filtran por su unión a `sessions`.
COLUMNAS_DE_LA_PERSONA = {("sessions", "user_id"), ("session_ratings", "user_id")}


class _FilaNeutra:
    """Lo que devuelve `.one()`: se lee por posición (`fila[0]`) o por nombre (`fila.mean`)."""

    mean = None
    count = 0

    def __getitem__(self, i: int) -> Any:
        return (None, 0)[i]


class _ResultadoNeutro:
    def __init__(self, filas: list[Any] | None = None) -> None:
        self._filas = list(filas or [])

    def all(self) -> list[Any]:
        return list(self._filas)

    def scalars(self) -> _ResultadoNeutro:
        return self

    def scalar(self) -> Any:
        return None

    def scalar_one(self) -> int:
        return 0

    def one(self) -> _FilaNeutra:
        return _FilaNeutra()


def _tablas(stmt: Any) -> set[str]:
    return {t.name for t in sql_util.find_tables(stmt, include_joins=True)}


class _SesionQueAnota:
    """Anota cada sentencia; a la de elegibilidad (la que lee `consents`) le contesta con el centinela."""

    def __init__(self) -> None:
        self.sentencias: list[Any] = []
        self.consultas_de_elegibilidad = 0

    async def execute(self, stmt: Any) -> _ResultadoNeutro:
        if "consents" in _tablas(stmt):
            self.consultas_de_elegibilidad += 1
            return _ResultadoNeutro([(CENTINELA,)])
        self.sentencias.append(stmt)
        return _ResultadoNeutro()


def _terminos_por_conjuncion(clausula: Any) -> list[Any]:
    """Los términos del WHERE alcanzables desde la raíz solo por `AND`.

    Un `OR` o una negación es un término entero: lo que llevan dentro no cuenta,
    porque no restringe la sentencia.
    """
    if clausula is None:
        return []
    if isinstance(clausula, Grouping):
        return _terminos_por_conjuncion(clausula.element)
    if isinstance(clausula, BooleanClauseList) and clausula.operator is operators.and_:
        return [t for c in clausula.clauses for t in _terminos_por_conjuncion(c)]
    return [clausula]


def _lleva_el_filtro(stmt: Any) -> bool:
    for termino in _terminos_por_conjuncion(stmt.whereclause):
        if not (isinstance(termino, BinaryExpression) and termino.operator is operators.in_op):
            continue
        columna, valor = termino.left, termino.right
        tabla = getattr(getattr(columna, "table", None), "name", None)
        if (tabla, getattr(columna, "key", None)) not in COLUMNAS_DE_LA_PERSONA:
            continue
        if isinstance(valor, BindParameter) and list(valor.value or []) == [CENTINELA]:
            return True
    return False


def _sql(stmt: Any) -> str:
    return " ".join(str(stmt).split())[:300]


async def _csv(servicio: AdminMetricsService, pestana: str, cohort: str | None) -> None:
    async for _ in servicio.export_csv(pestana, None, None, cohort=cohort):
        pass


# Cada superficie: cómo se calcula, con un grupo o sin él.
SUPERFICIES: dict[str, Callable[[AdminMetricsService, str | None], Awaitable[Any]]] = {
    "uso": lambda s, g: s.metrics_usage(None, None, cohort=g),
    "bienestar": lambda s, g: s.metrics_wellbeing(None, None, cohort=g),
    "tecnicas": lambda s, g: s.metrics_technical(None, None, cohort=g),
    "resumen": lambda s, g: s.dashboard_kpis(cohort=g),
    "csv-uso": lambda s, g: _csv(s, "usage", g),
    "csv-tecnicas": lambda s, g: _csv(s, "technical", g),
}


def _es_operativa_del_resumen(superficie: str, stmt: Any) -> bool:
    """Las cifras del Resumen sin serie diaria (las sesiones de hoy y la latencia media) cuentan a todos."""
    return superficie == "resumen" and "session_ratings" not in _tablas(stmt) and not stmt._group_by_clauses


@pytest.mark.parametrize("cohort", [None, "grupo-a"], ids=["sin grupo", "con grupo"])
@pytest.mark.parametrize("superficie", list(SUPERFICIES))
async def test_cada_consulta_de_investigacion_lleva_el_filtro(superficie, cohort):
    sesion = _SesionQueAnota()

    await SUPERFICIES[superficie](AdminMetricsService(sesion), cohort)

    leidas = [s for s in sesion.sentencias if _tablas(s) & TABLAS_DE_INVESTIGACION]
    assert leidas, f"«{superficie}» no leyó ninguna tabla de investigación: la prueba no prueba nada"
    sin_filtro = [_sql(s) for s in leidas if not _es_operativa_del_resumen(superficie, s) and not _lleva_el_filtro(s)]
    assert not sin_filtro, (
        f"«{superficie}» lee datos de investigación sin el filtro de elegibilidad por conjunción:\n"
        + "\n".join(sin_filtro)
    )
    operativas_filtradas = [_sql(s) for s in leidas if _es_operativa_del_resumen(superficie, s) and _lleva_el_filtro(s)]
    assert not operativas_filtradas, (
        "una cifra operativa del Resumen dejó de contar a todos (protocolo SOS, D-14):\n"
        + "\n".join(operativas_filtradas)
    )


async def test_la_elegibilidad_se_consulta_una_vez_por_peticion():
    sesion = _SesionQueAnota()
    servicio = AdminMetricsService(sesion)

    # Una petición del Resumen pide el filtro en tres superficies; y aunque el
    # mismo servicio calcule más, la regla se consulta una sola vez.
    await servicio.dashboard_kpis()
    await servicio.metrics_usage(None, None)
    await servicio.metrics_technical(None, None)

    assert sesion.consultas_de_elegibilidad == 1, (
        f"la regla de elegibilidad se consultó {sesion.consultas_de_elegibilidad} veces en una petición"
    )


def _compara_con_el_alcance_de_investigacion(nodo: ast.AST) -> bool:
    """`… == RESEARCH_SCOPE`, o una columna `scope` comparada con el literal `"uso_mejora_anon"`."""
    if not isinstance(nodo, ast.Compare):
        return False
    lados = [nodo.left, *nodo.comparators]
    if any(isinstance(lado, ast.Name | ast.Attribute) and _nombre(lado) == "RESEARCH_SCOPE" for lado in lados):
        return True
    literal = any(isinstance(lado, ast.Constant) and lado.value == "uso_mejora_anon" for lado in lados)
    columna = any(isinstance(lado, ast.Attribute) and lado.attr == "scope" for lado in lados)
    return literal and columna


def _nombre(nodo: ast.AST) -> str | None:
    if isinstance(nodo, ast.Name):
        return nodo.id
    return nodo.attr if isinstance(nodo, ast.Attribute) else None


def test_solo_el_repositorio_consulta_la_elegibilidad():
    """La regla vive en un repositorio (decisión 3) y nadie más la repite."""
    quienes = sorted(
        ruta.relative_to(APP).as_posix()
        for ruta in APP.rglob("*.py")
        if any(_compara_con_el_alcance_de_investigacion(n) for n in ast.walk(ast.parse(ruta.read_text("utf-8"))))
    )

    assert not (APP / "services" / "consent_eligibility.py").exists(), (
        "la regla de elegibilidad sigue en services/: es una lectura con regla de privacidad "
        "y su sitio es repositories/ (docs/BACKEND_SERVICES.md §1)"
    )
    assert quienes == ["repositories/research_eligibility_repository.py"], (
        f"la regla de elegibilidad se escribe en: {quienes}"
    )
