"""Lo que el administrador recibe de un evento no cambia por lo que haga un estudiante.

Qué protege. `eventos-sin-llaves` le quitó al administrador los campos que
unían un evento con una persona. Quedaban dos salidas que CAMBIABAN cuando un
estudiante hacía algo que el administrador también ve, y comparar dos lecturas
decía de quién eran unos eventos (cambio `eventos-sueltos`, decisiones 32 y 33
del PO, 2026-10-13):

- **La conversación.** Al borrar una conversación, o la cuenta, el evento se
  queda sin ella (`ON DELETE SET NULL`, D-14). El administrador lo veía pasar
  de «Sesión a1b2c3d4» a «Sin conversación asociada» con el mismo `id`, y la
  bitácora le decía quién había borrado algo. Ahora no recibe la conversación
  de ningún evento.
- **El conjunto de la investigación.** La pestaña Seguridad y su CSV contaban
  solo los eventos de quien entraba en la investigación. Quien entraba o salía
  (un cambio de consentimiento, una cuenta borrada, un rol concedido) hacía
  aparecer o desaparecer sus eventos de golpe. Ahora cuentan todos.

Las pruebas no miran campos sueltos sino la propiedad: borrar no cambia nada
de lo que sale, y dos conjuntos de investigación distintos lanzan exactamente
las mismas consultas. Es lo que una prueba campo a campo no veía.

Montaje: el mismo de `test_eventos_sin_llaves.py`, del que se importan los
datos de prueba y los ayudantes.
"""

from __future__ import annotations

import re
import uuid

import pytest
from sqlalchemy.dialects import postgresql

from app.core.anonimizacion import EVENTOS, INVESTIGACION, seudonimo
from app.core.config import settings
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.admin.metrics_service import AdminMetricsService
from tests.test_eventos_sin_llaves import (
    ADMIN,
    CONVERSACION,
    ESTUDIANTE,
    REVISOR,
    Datos,
    _ResultadoVacio,
    csv_de_la_cola,
    csv_de_seguridad,
    del_reporte,
    evento,
    listar,
    marcar,
    metricas_con,
    montar_datos,
    texto,
)

PREFIJO = str(CONVERSACION)[:8]


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


@pytest.fixture
def datos(monkeypatch) -> Datos:
    return montar_datos(monkeypatch)


def _tres_eventos():
    """Una detección, un panel de ayuda y un reporte, los tres en una conversación que existe."""
    return [
        evento(),
        evento("redirect_shown", payload={"trigger": "risk_detected", "lines_shown": ["155"]}),
        del_reporte(),
    ]


# ---------------------------------------------------------------------
# 1. Ningún evento lleva conversación (decisión 32)
# ---------------------------------------------------------------------


class TestNingunEventoLlevaConversacion:
    async def test_la_cola_no_lleva_la_conversacion_de_ningun_evento(self, datos):
        datos.eventos = _tres_eventos()

        filas = await listar(ADMIN)
        marcada = await marcar(ADMIN, datos.eventos[0].id)

        assert [f["session_id_truncated"] for f in filas] == [None, None, None]
        assert marcada["session_id_truncated"] is None, "el PATCH le devuelve la conversación al administrador"
        assert PREFIJO not in texto(filas, marcada), "la conversación sale por algún campo"

    async def test_ningun_csv_lleva_seudonimo_de_conversacion(self, monkeypatch):
        eventos = _tres_eventos()

        cola = await csv_de_la_cola(monkeypatch, eventos)
        seguridad = await csv_de_seguridad(eventos)

        for filas in (cola, seguridad):
            assert "session_id_hash" not in filas[0], f"un CSV de eventos lleva la conversación: {list(filas[0])}"
        for espacio in (EVENTOS, INVESTIGACION):
            assert seudonimo(CONVERSACION, ambito=espacio) not in texto(cola, seguridad)

    async def test_el_resumen_trae_eventos_sueltos(self):
        filas = await metricas_con(_tres_eventos())._last_safety_events()

        for fila in filas:
            assert set(fila) == {"id", "event_type", "severity", "status", "created_on"}, sorted(fila)
        assert PREFIJO not in texto(filas)

    async def test_el_resumen_pide_cinco_eventos(self):
        class Base:
            def __init__(self) -> None:
                self.limites: list[object] = []

            async def execute(self, stmt):
                compilada = stmt.compile(dialect=postgresql.dialect())
                self.limites.extend(v for k, v in compilada.params.items() if k.startswith("param_"))
                return _ResultadoVacio()

        base = Base()
        await AdminMetricsService(base)._last_safety_events()

        # El nombre `last_5_safety_events` dice cinco; se pedían treinta para
        # agruparlos por conversación en el panel.
        assert base.limites == [5], base.limites


class TestLaVistaClinicaNoCambia:
    async def test_el_revisor_sigue_recibiendo_la_conversacion(self, datos):
        datos.eventos = _tres_eventos()

        filas = await listar(REVISOR)

        assert [f["session_id_truncated"] for f in filas] == [PREFIJO, PREFIJO, PREFIJO]


# ---------------------------------------------------------------------
# 2. Borrar no cambia nada (D5)
# ---------------------------------------------------------------------


class TestBorrarNoCambiaNada:
    @pytest.mark.parametrize("tipo", ["risk_detected", "redirect_shown", "user_report"])
    async def test_borrar_la_conversacion_o_la_cuenta_no_cambia_lo_que_ve_el_administrador(
        self, datos, monkeypatch, tipo
    ):
        un_evento = evento(tipo, payload={"severity": 4, "keywords": ["no puedo más"], "filter": "pre"})
        datos.eventos = [un_evento]

        async def lo_que_ve() -> dict[str, object]:
            # El PATCH cambia el estado del evento: cada lectura empieza en el
            # mismo, y el PATCH va el último.
            un_evento.status = "active"
            return {
                "la cola": await listar(ADMIN),
                "el CSV de la cola": await csv_de_la_cola(monkeypatch, [un_evento]),
                "el Resumen": await metricas_con([un_evento])._last_safety_events(),
                "el CSV de Seguridad": await csv_de_seguridad([un_evento]),
                "el PATCH": await marcar(ADMIN, un_evento.id),
            }

        antes = await lo_que_ve()
        # Lo que hace la base al borrar la conversación (o la cuenta, que se
        # lleva sus conversaciones): `ON DELETE SET NULL` en los dos campos.
        un_evento.session_id = None
        un_evento.user_id = None
        despues = await lo_que_ve()

        for salida in antes:
            assert antes[salida] == despues[salida], (
                f"{salida} cambia al borrar: comparando dos lecturas se sabe de quién era el evento"
            )


# ---------------------------------------------------------------------
# 3. La pestaña Seguridad cuenta todos los eventos (decisión 33)
# ---------------------------------------------------------------------


class _SesionQueGuardaTodo:
    def __init__(self) -> None:
        self.sentencias: list[tuple[str, dict]] = []

    async def execute(self, stmt):
        compilada = stmt.compile(dialect=postgresql.dialect())
        self.sentencias.append((str(compilada), dict(compilada.params)))
        return _ResultadoVacio()


async def _consultas_de_seguridad(monkeypatch, elegibles: list[uuid.UUID]) -> list[tuple[str, dict]]:
    """Lo que la pestaña Seguridad y su CSV le preguntan a la base, con un conjunto de investigación dado."""

    async def conjunto(db):
        return elegibles

    monkeypatch.setattr(ResearchEligibilityRepository, "eligible_user_ids", conjunto)
    db = _SesionQueGuardaTodo()
    servicio = AdminMetricsService(db)
    await servicio.metrics_safety(None, None)
    _ = [fila async for fila in servicio.export_csv("safety", None, None)]
    return db.sentencias


class TestSeguridadOperativa:
    async def test_entrar_o_salir_de_la_investigacion_no_cambia_nada(self, monkeypatch):
        con_uno = await _consultas_de_seguridad(monkeypatch, [ESTUDIANTE])
        con_dos = await _consultas_de_seguridad(monkeypatch, [ESTUDIANTE, uuid.uuid4()])

        assert con_uno, "la premisa falló: la pestaña no consultó nada"
        # Si nada depende del conjunto, las consultas son las mismas, con los
        # mismos parámetros: lo que la base devuelva no puede cambiar.
        assert con_uno == con_dos, "la pestaña Seguridad pregunta distinto según quién entra en la investigación"

    async def test_ninguna_consulta_de_seguridad_filtra_por_la_persona(self, monkeypatch):
        sentencias = await _consultas_de_seguridad(monkeypatch, [ESTUDIANTE])

        # El CSV sigue calculando los filtros de las otras pestañas antes de
        # elegir la suya (así los reconoce la guarda de `test_datos_de_investigacion.py`);
        # lo que importa es que ninguna consulta de la pestaña los use.
        for sql, _ in sentencias:
            assert not re.search(r"\b(safety_events|sessions)\.user_id\s+IN\b", sql), (
                f"una consulta de la pestaña filtra por la persona:\n{sql}"
            )
