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
import uuid
from datetime import date
from pathlib import Path

from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin.metrics_service import AdminMetricsService
from scripts import cifras_de_seguridad_de_la_tesis as cifras
from tests.test_latencia_sin_saludos import PREDICADO, _SesionQueCompila

PARTICIPANTE = uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111")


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
        from app.services.admin.metricas import exportacion, rendimiento, resumen, seguridad

        assert cifras.no_es_un_saludo is message.no_es_un_saludo
        # Las cuatro superficies de Métricas que leen la latencia o la tasa (`archivos-grandes`, 2026-11-03).
        for superficie in (resumen, rendimiento, seguridad, exportacion):
            assert superficie.no_es_un_saludo is message.no_es_un_saludo
            assert not hasattr(superficie, "_sin_el_saludo"), "el servicio conserva su propia copia del predicado"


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
