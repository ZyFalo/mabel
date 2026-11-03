"""Las cifras de seguridad de la tesis cuentan solo a quien entra en la investigación.

Qué protege. Desde el 2026-10-13 la pestaña Seguridad cuenta todos los eventos
(cambio `eventos-sueltos`): con el filtro de la investigación, quien entraba o
salía del conjunto dejaba ver cuáles eran sus eventos. Las cifras de la tesis
sí tienen que filtrar, y salen de `scripts/cifras_de_seguridad_de_la_tesis.py`,
una sola vez, al cierre. Aquí se comprueba que cada consulta de ese script
lleva el filtro y que lo que imprime son solo agregados. Que los números salen
bien con filas de verdad lo comprueba `tests/postgres/test_cifras_de_seguridad_en_postgres.py`.
"""

from __future__ import annotations

import re
import uuid
from datetime import date

from sqlalchemy.dialects import postgresql

from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from scripts import cifras_de_seguridad_de_la_tesis as cifras
from tests.test_eventos_sin_llaves import _ResultadoVacio

PARTICIPANTE = uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111")


class _Base:
    def __init__(self) -> None:
        self.sql: list[str] = []

    async def execute(self, stmt):
        self.sql.append(str(stmt.compile(dialect=postgresql.dialect())))
        return _ResultadoVacio()


async def _lanzar(monkeypatch) -> tuple[dict, list[str]]:
    async def elegibles(db):
        return [PARTICIPANTE]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", elegibles)
    base = _Base()
    salida = await cifras.cifras_de_seguridad(base, date(2026, 11, 1), date(2026, 12, 15))
    return salida, base.sql


async def test_cada_consulta_cuenta_solo_a_quien_entra_en_la_investigacion(monkeypatch):
    _, sentencias = await _lanzar(monkeypatch)

    assert len(sentencias) == 6, "la premisa falló: el script no hizo sus seis consultas"
    # `NOT IN` es la de cuántas personas quedan fuera: también decide por el
    # conjunto de la investigación, que es lo que se comprueba.
    for sql in sentencias:
        assert re.search(r"\b(safety_events|sessions)\.user_id (NOT )?IN\b", sql), (
            f"una consulta de las cifras de la tesis cuenta también a quien no entra en la investigación:\n{sql}"
        )


async def test_imprime_solo_agregados(monkeypatch):
    salida, _ = await _lanzar(monkeypatch)

    assert set(salida) == {
        "desde",
        "hasta",
        "participantes_en_la_investigacion",
        "eventos_por_tipo",
        "detecciones",
        "detecciones_en_conversaciones_guardadas",
        "respuestas_de_mabel_guardadas",
        "tasa_de_respuestas_con_senal_de_riesgo_por_ciento",
        "claves_mas_frecuentes",
        "personas_con_alguna_deteccion",
        "personas_con_alguna_deteccion_fuera_de_la_investigacion",
    }
    # Sin series por día: restadas de la pestaña del panel, que las da de
    # todos los eventos, señalarían los días de quien no entra.
    assert not any("dia" in clave for clave in salida)
    assert str(PARTICIPANTE) not in str(salida), "las cifras de la tesis llevan un identificador"
    # Sin respuestas no hay tasa: es desconocida, no cero.
    assert salida["tasa_de_respuestas_con_senal_de_riesgo_por_ciento"] is None
