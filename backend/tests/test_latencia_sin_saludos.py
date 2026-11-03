"""Ninguna cifra de latencia cuenta el saludo (cambio `saludo-con-latido`).

Qué protege. La latencia de Mabel es la de sus respuestas a un mensaje del
estudiante: el criterio de éxito de la tesis es una mediana de 20 s o menos en
caliente. El saludo no responde a nada, y su espera es sobre todo la del
arranque del modelo, que en frío tarda de 139 a 201 s. Con historial, el saludo
se guarda con su `latency_ms`, y hasta el 2026-10-17 entraba en todas las
cifras: el Resumen, la pestaña Técnica, su CSV y el guion de latencias del
estudio (auditoría del 2026-09-27, §3, decisión 1).

La marca ya existía: todo saludo guardado lleva `meta.greeting = true`, porque
el índice único `uq_messages_session_greeting` la usa para que no se dupliquen.
Lo que faltaba era dejarlo fuera. Estas pruebas miran:

- que la marca está en el saludo y no en una respuesta (`TestLaMarca`);
- las consultas del panel, compiladas: toda la que lee `messages.latency_ms`
  lleva el predicado, un `IS DISTINCT FROM` que cuenta las respuestas, que no
  llevan la clave `greeting`, y
  la del consumo de fichas no (`TestLasConsultasDeLatencia`). Como en
  `test_checkin_fuera_del_panel.py`, una consulta nueva que lo olvide cae aquí
  aunque nadie le escriba una prueba;
- el guion: el saludo fuera de las cifras y dentro de la línea de actividad,
  porque un saludo que despertó el modelo hace caliente a la respuesta
  siguiente (`TestElGuionDeLatencias`).

La semántica con filas de verdad, una respuesta sin `meta` incluida, está en
`tests/postgres/test_latencia_sin_saludos_en_postgres.py`.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.models.message import no_es_un_saludo
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin.metrics_service import AdminMetricsService
from scripts.medir_latencias_del_estudio import clasificar
from tests.test_checkin_fuera_del_panel import _Vacio
from tests.test_memoria_sin_historial import montar

# El predicado del saludo, tal como lo compila PostgreSQL con sus valores.
PREDICADO = "(messages.meta ->> 'greeting') IS DISTINCT FROM 'true'"
# Las cifras de latencia de una pasada: la media y la serie del Resumen, y los
# percentiles, el total de turnos, los turnos bajo 20 s y el CSV de Técnicas.
CONSULTAS_DE_LATENCIA = 6


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


class TestLaMarca:
    async def test_el_saludo_lleva_la_marca_y_la_respuesta_no(self):
        h = montar(save_history=True)

        await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
        _ = [evento async for evento in h.servicio.send_message(h.sesion.id, h.sesion.user_id, "hola")]

        de_mabel = [c for c in h.mensajes.creados if c["role"] == "assistant"]
        assert [c["meta"].get("greeting") for c in de_mabel] == [True, None], (
            "la marca del saludo tiene que estar en el saludo, y solo en él: "
            "es la que las cifras de latencia dejan fuera"
        )


class _SesionQueCompila:
    """Guarda cada sentencia compilada para PostgreSQL, con sus valores a la vista."""

    def __init__(self) -> None:
        self.sentencias: list[str] = []

    async def execute(self, stmt):
        self.sentencias.append(str(stmt.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})))
        return _Vacio()


async def _lo_que_pregunta_el_panel_por_la_latencia(monkeypatch, cohort: str | None) -> list[str]:
    """Las sentencias del Resumen, de la pestaña Técnica y de su CSV."""

    async def conjunto(db):
        return [uuid.uuid4()]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", conjunto)
    db = _SesionQueCompila()
    servicio = AdminMetricsService(db)
    await servicio.dashboard_kpis(cohort=cohort)
    await servicio.metrics_technical(None, None, cohort=cohort)
    _ = [fila async for fila in servicio.export_csv("technical", None, None, cohort=cohort)]
    return db.sentencias


class TestLasConsultasDeLatencia:
    @pytest.mark.parametrize("cohort", [None, "grupo-a"], ids=["sin-grupo", "con-grupo"])
    async def test_toda_consulta_del_panel_que_lee_la_latencia_deja_fuera_el_saludo(self, monkeypatch, cohort):
        sentencias = await _lo_que_pregunta_el_panel_por_la_latencia(monkeypatch, cohort)

        de_latencia = [sql for sql in sentencias if "messages.latency_ms" in sql]
        assert len(de_latencia) == CONSULTAS_DE_LATENCIA, (
            f"la premisa falló: se esperaban {CONSULTAS_DE_LATENCIA} consultas que leen la latencia y hubo "
            f"{len(de_latencia)}"
        )
        for sql in de_latencia:
            assert PREDICADO in sql, f"una cifra de latencia cuenta el saludo:\n{sql}"

    async def test_el_consumo_de_fichas_sigue_contando_el_saludo(self, monkeypatch):
        sentencias = await _lo_que_pregunta_el_panel_por_la_latencia(monkeypatch, None)

        de_fichas = [sql for sql in sentencias if "sum(messages.tokens_prompt)" in sql]
        assert de_fichas, "la premisa falló: ninguna consulta suma las fichas"
        for sql in de_fichas:
            assert PREDICADO not in sql, f"el consumo de fichas dejó fuera el saludo, que también gasta modelo:\n{sql}"

    def test_el_predicado_cuenta_las_respuestas_sin_la_marca(self):
        # Ninguna respuesta lleva la clave `greeting`: en todas, `meta ->> 'greeting'`
        # es NULL. Con `!=` o `NOT (… = …)`, NULL deja la fila fuera, y la cifra se
        # queda sin respuestas; `IS DISTINCT FROM` da verdadero.
        compilado = str(no_es_un_saludo().compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
        assert compilado == PREDICADO, (
            f"el predicado del saludo deja fuera las respuestas, que no llevan la clave: {compilado}"
        )


# Un saludo que tardó 180 s despertando al modelo, y una respuesta que empieza
# un minuto después de que el saludo terminara.
INICIO_DEL_SALUDO = datetime(2026, 10, 20, 12, 0, tzinfo=UTC)
FIN_DEL_SALUDO = INICIO_DEL_SALUDO + timedelta(seconds=180)
FILAS = [
    (FIN_DEL_SALUDO, 180_000, True),
    (FIN_DEL_SALUDO + timedelta(seconds=65), 5_000, False),
]


class TestElGuionDeLatencias:
    def test_el_saludo_no_entra_en_ninguna_cifra(self):
        calientes, frias, saludos = clasificar(FILAS)

        assert 180.0 not in calientes + frias, "el guion contó el saludo como una respuesta"
        assert sorted(calientes + frias) == [5.0]
        assert saludos == 1, "el guion no dijo cuántos saludos dejó fuera"

    def test_el_saludo_cuenta_como_actividad_para_el_siguiente(self):
        calientes, frias, _ = clasificar(FILAS)

        assert (calientes, frias) == ([5.0], []), (
            "la respuesta que siguió al saludo se contó como fría: el saludo ya había despertado al modelo"
        )
