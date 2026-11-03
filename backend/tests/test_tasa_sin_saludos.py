"""La tasa de respuestas con señal de riesgo no cuenta los saludos.

Qué protege. La pestaña Seguridad de Métricas y las cifras de seguridad de la
tesis dan la tasa de respuestas de Mabel con señal de riesgo: las detecciones
(`risk_detected`) entre las respuestas de Mabel del rango. Hasta el 2026-10-17
el denominador contaba todo mensaje de Mabel, y el saludo con que abre la
conversación también lo es: no responde a ningún mensaje, así que no puede ser
una respuesta con señal de riesgo, y con historial se guarda uno por
conversación. En una conversación con un saludo y una respuesta que llevó una
detección, la tasa salía del 50 % y no del 100 %. Lo encontró B2
(`saludo-con-latido`), que ya lo dejó fuera de las cifras de latencia.

El predicado es el mismo de la latencia, `no_es_un_saludo`
(`IS DISTINCT FROM`, que cuenta las respuestas, que no llevan la clave
`greeting`), y vive junto al modelo, `app/models/message.py`: el servicio y
el guion lo toman de allí. Hasta el 2026-10-18 el guion importaba el privado
`_sin_el_saludo` del servicio (hallazgo 7 de la revisión de código de la rama
`repaso-del-panel`). Aquí se compilan las consultas: el
denominador lo lleva y el numerador no. En el guion, la condición
`con_respuestas_guardadas` tampoco: un saludo guardado prueba igual que esa
conversación guarda las respuestas de Mabel.

Con filas de verdad: `tests/postgres/test_tasa_sin_saludos_en_postgres.py`.
"""

from __future__ import annotations

import ast
import importlib
import uuid
from collections.abc import Iterator
from datetime import date
from pathlib import Path

from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin import metrics_service
from app.services.admin.metricas import fechas
from app.services.admin.metrics_service import AdminMetricsService
from scripts import cifras_de_seguridad_de_la_tesis as cifras
from tests.test_latencia_sin_saludos import PREDICADO, _SesionQueCompila

PARTICIPANTE = uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111")

# El servicio de Métricas y todas sus superficies (`metricas/`, desde el 2026-11-03, cambio `archivos-grandes`):
# se recorre la carpeta, como en `test_un_solo_corte_del_dia.py`, y no una lista escrita a mano.
CARPETA_DE_METRICAS = Path(fechas.__file__).parent


def _archivos_de_metricas() -> list[Path]:
    return [Path(metrics_service.__file__), *sorted(CARPETA_DE_METRICAS.glob("*.py"))]


def _modulos_de_metricas() -> list:
    return [
        metrics_service,
        *(
            importlib.import_module(
                "app.services.admin.metricas" + ("" if ruta.stem == "__init__" else f".{ruta.stem}")
            )
            for ruta in sorted(CARPETA_DE_METRICAS.glob("*.py"))
        ),
    ]


def _constantes_de_codigo(arbol: ast.AST) -> Iterator[ast.Constant]:
    """Los textos que el código escribe, sin los docstrings (que pueden contar lo que el módulo no hace)."""
    docstrings = {
        id(nodo.body[0].value)
        for nodo in ast.walk(arbol)
        if isinstance(nodo, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef)
        and nodo.body
        and isinstance(nodo.body[0], ast.Expr)
        and isinstance(nodo.body[0].value, ast.Constant)
    }
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.Constant) and isinstance(nodo.value, str) and id(nodo) not in docstrings:
            yield nodo


def _cuenta_respuestas(sql: str) -> bool:
    return sql.startswith("SELECT count(*) AS count_1 \nFROM messages")


def _cuenta_detecciones(sql: str) -> bool:
    return sql.startswith("SELECT count(*) AS count_1 \nFROM safety_events") and "'risk_detected'" in sql


async def _lo_que_pregunta_la_pestana() -> list[str]:
    db = _SesionQueCompila()
    await AdminMetricsService(db).metrics_safety(None, None)
    return db.sentencias


async def _lo_que_pregunta_el_guion(monkeypatch) -> list[str]:
    async def elegibles(db):
        return [PARTICIPANTE]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    db = _SesionQueCompila()
    await cifras.cifras_de_seguridad(db, date(2026, 11, 1), date(2026, 12, 15))
    return db.sentencias


class TestLaPestanaSeguridad:
    async def test_el_denominador_deja_fuera_el_saludo(self):
        sentencias = await _lo_que_pregunta_la_pestana()

        respuestas = [sql for sql in sentencias if _cuenta_respuestas(sql)]
        assert len(respuestas) == 1, f"la premisa falló: se esperaba una consulta que cuente respuestas\n{sentencias}"
        assert PREDICADO in respuestas[0], (
            f"el denominador de la tasa cuenta el saludo, que no responde a nada:\n{respuestas[0]}"
        )

    async def test_el_numerador_no_cambia(self):
        sentencias = await _lo_que_pregunta_la_pestana()

        detecciones = [sql for sql in sentencias if _cuenta_detecciones(sql)]
        assert len(detecciones) == 1, f"la premisa falló: se esperaba una consulta que cuente detecciones\n{sentencias}"
        assert PREDICADO not in detecciones[0], f"el numerador de la tasa cambió:\n{detecciones[0]}"


class TestUnSoloPredicado:
    """El predicado del saludo vive junto al modelo, y nadie lo importa de un privado."""

    def test_el_guion_no_importa_nombres_privados_de_la_app(self):
        guion = Path(cifras.__file__)
        privados = [
            f"{nodo.module}.{alias.name}"
            for nodo in ast.walk(ast.parse(guion.read_text(encoding="utf-8")))
            if isinstance(nodo, ast.ImportFrom) and (nodo.module or "").startswith("app.")
            for alias in nodo.names
            if alias.name.startswith("_")
        ]
        assert privados == [], f"el guion de la tesis importa nombres privados de la app: {privados}"

    def test_el_servicio_y_el_guion_usan_el_del_modelo(self):
        from app.models import message

        assert cifras.no_es_un_saludo is message.no_es_un_saludo
        # Todas las superficies de Métricas, no una lista escrita a mano (revisión de código de
        # `archivos-grandes`, 2026-11-03): la que lea la latencia o la tasa lo trae del modelo, y ninguna
        # conserva una copia suya.
        for modulo in _modulos_de_metricas():
            if hasattr(modulo, "no_es_un_saludo"):
                assert modulo.no_es_un_saludo is message.no_es_un_saludo, modulo.__name__
            assert not hasattr(modulo, "_sin_el_saludo"), f"{modulo.__name__} conserva su propia copia del predicado"

    def test_las_cuatro_superficies_que_cuentan_respuestas_lo_usan(self):
        """El piso: quitarlo de una de las que hoy lo usan la volvería a contar el saludo (lo cazan, además,
        las consultas compiladas de esta batería y las de PostgreSQL)."""
        usan = {m.__name__.rsplit(".", 1)[-1] for m in _modulos_de_metricas() if hasattr(m, "no_es_un_saludo")}
        assert {"resumen", "rendimiento", "seguridad", "exportacion"} <= usan, usan

    def test_ninguna_superficie_de_metricas_escribe_su_propio_filtro_del_saludo(self):
        """Un módulo de `metricas/` que filtrara el saludo por su cuenta, con `!=` o con `.is_distinct_from`
        sobre `meta["greeting"]`, volvería a contarlo en cuanto la marca cambiara: la clave del saludo solo se
        escribe en `app/models/message.py`, y las demás piezas llaman a `no_es_un_saludo()`."""
        propios = [
            f"{ruta.name}:{nodo.lineno}"
            for ruta in _archivos_de_metricas()
            for nodo in _constantes_de_codigo(ast.parse(ruta.read_text(encoding="utf-8")))
            if "greeting" in nodo.value
        ]
        assert propios == [], (
            f"estas piezas de Métricas nombran la clave `greeting` en vez de llamar a `no_es_un_saludo()`: {propios}"
        )

    def test_la_contraprueba_ve_un_filtro_hecho_con_distinto(self):
        """El recorrido ve un filtro propio escrito con `!=`, con `.is_distinct_from` o con `->>`."""
        for fuente in (
            'filtro = Message.meta["greeting"].astext != "true"\n',
            'filtro = Message.meta["greeting"].astext.is_distinct_from("true")\n',
            "filtro = text(\"meta->>'greeting' IS DISTINCT FROM 'true'\")\n",
        ):
            assert [n.lineno for n in _constantes_de_codigo(ast.parse(fuente)) if "greeting" in n.value] == [1]
        # Y no se queja de un docstring que lo cuenta ni de lo que no lo nombra.
        assert not [
            n
            for n in _constantes_de_codigo(ast.parse('"""Cuenta el greeting."""\nfiltro = no_es_un_saludo()\n'))
            if "greeting" in n.value
        ]


class TestElGuionDeLaTesis:
    async def test_el_denominador_deja_fuera_el_saludo(self, monkeypatch):
        sentencias = await _lo_que_pregunta_el_guion(monkeypatch)

        respuestas = [sql for sql in sentencias if _cuenta_respuestas(sql)]
        assert len(respuestas) == 1, f"la premisa falló: se esperaba una consulta que cuente respuestas\n{sentencias}"
        assert PREDICADO in respuestas[0], (
            f"el denominador de la tasa de la tesis cuenta el saludo, que no responde a nada:\n{respuestas[0]}"
        )

    async def test_las_detecciones_de_conversaciones_guardadas_no_cambian(self, monkeypatch):
        # El numerador de la tasa, con su `EXISTS` sobre los mensajes de Mabel:
        # que esa conversación guardó un saludo prueba que guarda sus mensajes.
        sentencias = await _lo_que_pregunta_el_guion(monkeypatch)

        guardadas = [sql for sql in sentencias if _cuenta_detecciones(sql) and "EXISTS" in sql]
        assert len(guardadas) == 1, f"la premisa falló: se esperaba una consulta con EXISTS\n{sentencias}"
        assert PREDICADO not in guardadas[0], (
            f"las detecciones de conversaciones guardadas dejan fuera las que solo guardaron el saludo:\n{guardadas[0]}"
        )
