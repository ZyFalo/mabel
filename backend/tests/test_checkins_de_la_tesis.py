"""Los check-ins de la tesis: solo de quien entra en la investigación, sin fechas y con etiquetas sorteadas.

Qué protege. Desde el 2026-10-17 el panel no muestra el check-in (cambio
`alcances-del-admin`, decisión 35 del PO), y los de la tesis salen una sola
vez, al cierre, de `scripts/checkins_de_la_tesis.py`. Ese archivo no puede
devolver lo que el panel dejó de dar:

- solo lleva a quien entra en la investigación;
- no lleva fechas, que casarían con las sesiones de Uso, ni identificadores;
- las etiquetas de cada participante se sortean, para que su orden no sea el
  de las cuentas;
- no lleva el texto libre del estudiante («Otro» y la nota);
- lleva la primera respuesta, «cómo llegó», aunque la persona la ajustara
  después, y marca las ajustadas y las que llegaron tarde, para que quien
  analice decida si las excluye (lo pidió la revisión del cambio: el rastro
  que guarda `ChatService.update_checkin` existe para eso).
"""

from __future__ import annotations

import re
import uuid

import pytest
from sqlalchemy.dialects import postgresql

from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from scripts import checkins_de_la_tesis as checkins
from tests.support import FakeResult

# En el orden en que los devolvería la consulta, que ordena por `user_id`.
ANA, BETO, CAROL = sorted(
    (
        uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111"),
        uuid.UUID("b2b2b2b2-2222-4222-8222-222222222222"),
        uuid.UUID("c3c3c3c3-3333-4333-8333-333333333333"),
    )
)
FUERA = uuid.UUID("d4d4d4d4-4444-4444-8444-444444444444")


class _Base:
    def __init__(self, filas: list[tuple]) -> None:
        # (persona, check-in) o (persona, check-in, meta): sin meta, `None`.
        self.filas = [f if len(f) == 3 else (*f, None) for f in filas]
        self.sql: list[str] = []
        self.parametros: list[dict] = []

    async def execute(self, stmt):
        compilada = stmt.compile(dialect=postgresql.dialect())
        self.sql.append(str(compilada))
        self.parametros.append(dict(compilada.params))
        return FakeResult(self.filas)


class _AlReves:
    """Un sorteo que se puede predecir: invierte la lista."""

    def shuffle(self, lista: list) -> None:
        lista.reverse()


async def _lanzar(monkeypatch, filas: list[tuple], elegibles: list[uuid.UUID], sorteo=None):
    async def conjunto(db):
        return elegibles

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", conjunto)
    base = _Base(filas)
    return await checkins.checkins_de_la_tesis(base, sorteo=sorteo or _AlReves()), base


def _respuesta(**campos) -> dict:
    return {"mood": 5, "energy": 2, "stress": 3, "loneliness": 2, "sleep_quality": "regular", "sleep": 6.5} | campos


async def test_solo_quien_entra_en_la_investigacion(monkeypatch):
    _, base = await _lanzar(monkeypatch, [(ANA, _respuesta())], [ANA, BETO])

    assert len(base.sql) == 1
    assert "sessions.user_id IN" in base.sql[0], "la consulta no filtra por la investigación"
    atados = [v for v in base.parametros[0].values() if isinstance(v, list)]
    assert atados == [[ANA, BETO]], "la consulta no se limita a quien entra en la investigación"


async def test_sin_nadie_en_la_investigacion_no_hay_nada(monkeypatch):
    filas, base = await _lanzar(monkeypatch, [(FUERA, _respuesta())], [])

    assert filas == []
    assert base.sql == [], "consultó los check-ins sin nadie en la investigación"


async def test_sin_fechas_ni_identificadores(monkeypatch):
    filas, base = await _lanzar(monkeypatch, [(ANA, _respuesta()), (BETO, _respuesta(mood=8))], [ANA, BETO])

    assert filas
    for fila in filas:
        assert tuple(fila) == checkins.COLUMNAS
        for valor in fila.values():
            assert not re.search(r"\d{4}-\d{2}-\d{2}", valor), f"una fecha en la salida: {valor}"
            assert not re.search(r"[0-9a-f]{8}-?[0-9a-f]{4}", valor), f"un identificador en la salida: {valor}"
    # Ni siquiera se lee: la hora del check-in solo ordena.
    lo_que_se_lee = re.split(r"\sFROM\s", base.sql[0])[0]
    assert lo_que_se_lee.startswith("SELECT sessions.user_id, sessions.checkin_payload")
    assert "checkin_completed_at" not in lo_que_se_lee
    assert "started_at" not in lo_que_se_lee


async def test_las_etiquetas_se_sortean(monkeypatch):
    filas, _ = await _lanzar(
        monkeypatch,
        [(ANA, _respuesta(mood=0)), (BETO, _respuesta(mood=5)), (CAROL, _respuesta(mood=10))],
        [ANA, BETO, CAROL],
    )

    # Con el sorteo al revés, P01 es la última cuenta: sin sorteo sería la primera.
    por_etiqueta = {fila["participante"]: fila["animo"] for fila in filas}
    assert por_etiqueta == {"P01": "5", "P02": "3", "P03": "1"}


async def test_sin_sorteo_de_prueba_usa_systemrandom(monkeypatch):
    usados: list[list] = []

    class _Sistema:
        def shuffle(self, lista):
            usados.append(list(lista))

    monkeypatch.setattr(checkins.secrets, "SystemRandom", _Sistema)

    async def conjunto(db):
        return [ANA, BETO]

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", conjunto)
    await checkins.checkins_de_la_tesis(_Base([(ANA, _respuesta()), (BETO, _respuesta())]))

    assert usados == [[ANA, BETO]], "las etiquetas no se sortearon con secrets.SystemRandom"


async def test_cada_participante_en_su_orden(monkeypatch):
    filas, base = await _lanzar(
        monkeypatch,
        [(ANA, _respuesta(mood=0)), (ANA, _respuesta(mood=5)), (ANA, _respuesta(mood=10)), (BETO, _respuesta())],
        [ANA, BETO],
    )

    de_ana = [(fila["orden"], fila["animo"]) for fila in filas if fila["participante"] == "P02"]
    assert de_ana == [("1", "1"), ("2", "3"), ("3", "5")]
    assert "ORDER BY sessions.user_id, sessions.checkin_completed_at, sessions.id" in base.sql[0]


@pytest.mark.parametrize(
    ("guardado", "carita"),
    [(0, 1), (2, 2), (5, 3), (8, 4), (10, 5), (3, 3), (9.5, 4), (None, None), ("5", None), (True, None)],
)
def test_el_animo_es_la_carita(guardado, carita):
    assert checkins.carita(guardado) == carita


async def test_no_saca_el_texto_del_estudiante(monkeypatch):
    respuesta = _respuesta(
        focus=["Academico", "Otro", "Mi jefe Andrés"],
        focus_other="mi novio Camilo",
        note="hoy hablé con Laura",
        sleep_quality="fatal, la verdad",
        energy="mucha",
        sleep=30,
    )
    filas, _ = await _lanzar(monkeypatch, [(ANA, respuesta)], [ANA])

    (fila,) = filas
    assert fila["preocupaciones"] == "Academico|Otro"
    assert fila["calidad_del_sueno"] == ""
    assert fila["energia"] == ""
    assert fila["horas_de_sueno"] == ""
    salida = " ".join(fila.values())
    for texto in ("Andrés", "Camilo", "Laura", "fatal", "mucha"):
        assert texto not in salida


async def test_lo_que_no_respondio_va_vacio(monkeypatch):
    filas, _ = await _lanzar(monkeypatch, [(ANA, {"mood": 8})], [ANA])

    (fila,) = filas
    assert fila["animo"] == "4"
    assert [fila[c] for c in checkins.COLUMNAS[3:9]] == [""] * 6
    assert (fila["editado"], fila["tardio"]) == ("0", "0")


async def test_sale_la_primera_respuesta_y_se_marca_la_editada(monkeypatch):
    meta = {
        "checkin_original": {"mood": 0, "energy": 1},
        "checkin_ediciones": [{"editado_en": "2031-06-03T12:05:00+00:00", "anterior": {"mood": 0}}],
        "saludo_generado_at": "2031-06-03T12:00:01+00:00",
    }
    filas, _ = await _lanzar(monkeypatch, [(ANA, {"mood": 10, "energy": 4}, meta), (BETO, _respuesta())], [ANA, BETO])

    de_ana = next(f for f in filas if f["editado"] == "1")
    assert (de_ana["animo"], de_ana["energia"]) == ("1", "1"), "salió el valor ajustado, no cómo llegó"
    salida = " ".join(" ".join(f.values()) for f in filas)
    assert "2031" not in salida, "salió una fecha del rastro de ediciones o del saludo"


async def test_se_marca_la_que_llego_tarde(monkeypatch):
    filas, _ = await _lanzar(
        monkeypatch,
        [(ANA, _respuesta(), {"checkin_tardio": True}), (BETO, _respuesta(), {"checkin_tardio": "sí"})],
        [ANA, BETO],
    )

    # Solo `True` cuenta: es lo único que escribe `update_checkin`.
    assert sorted(f["tardio"] for f in filas) == ["0", "1"]
