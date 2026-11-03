"""Las métricas cortan el día con las mismas dos cotas que los filtros del panel.

Qué protege. `metrics_service._to_dt` escribía a mano el principio y el final
del día en Bogotá, con su propio `datetime.combine`, cuando ya existían
`inicio_del_dia_en_bogota` y `fin_del_dia_en_bogota` en `app/core/fechas.py`,
que usan la cola, Reportes, Usuarios y la Bitácora. Dos copias del mismo corte
divergen tarde o temprano, y entonces Métricas y los listados contarían días
distintos (revisión de código de la rama `repaso-del-panel`, hallazgo 6).
"""

from __future__ import annotations

import ast
from datetime import date
from pathlib import Path

import pytest

from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.services.admin import metrics_service
from app.services.admin.metricas import fechas

# El servicio y sus superficies (`metricas/`, desde el 2026-11-03, cambio `archivos-grandes`).
SERVICIOS = [Path(metrics_service.__file__), *sorted(Path(fechas.__file__).parent.glob("*.py"))]


@pytest.mark.parametrize("dia", [date(2026, 10, 13), date(2026, 1, 1), date(2026, 12, 31)])
def test_las_cotas_de_metricas_son_las_comunes(dia):
    assert fechas._to_dt(dia) == inicio_del_dia_en_bogota(dia)
    assert fechas._to_dt(dia, end=True) == fin_del_dia_en_bogota(dia)


def test_metricas_no_construye_sus_propias_cotas():
    copias = [
        f"{ruta.name}:{nodo.lineno}"
        for ruta in SERVICIOS
        for nodo in ast.walk(ast.parse(ruta.read_text(encoding="utf-8")))
        if isinstance(nodo, ast.Call)
        and isinstance(nodo.func, ast.Attribute)
        and nodo.func.attr == "combine"
        and isinstance(nodo.func.value, ast.Name)
        and nodo.func.value.id == "datetime"
    ]
    assert copias == [], (
        f"Métricas construye cotas del día con datetime.combine ({copias}): "
        "usa inicio_del_dia_en_bogota y fin_del_dia_en_bogota de app/core/fechas.py"
    )
