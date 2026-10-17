"""Ninguna salida del administrador lee el check-in.

Qué protege. El check-in es lo que el estudiante responde antes de conversar:
ánimo, energía, agobio, compañía, sueño y preocupaciones. Hasta el 2026-10-17
el administrador llegaba al de un estudiante con nombre por tres caminos
(cambio `alcances-del-admin`, decisión 35 del PO):

- ponía a esa persona sola en un grupo y filtraba por él la pestaña Bienestar
  o su CSV;
- el CSV de Bienestar firmaba a la persona en el mismo espacio de seudónimos
  que el de Uso, cuyas horas casan con la «última sesión» de Usuarios;
- un día con un solo check-in daba en su media el valor de esa persona.

El PO decidió sacar el check-in del panel. Bienestar se queda con la
Satisfacción, y los check-ins de la tesis salen al cierre de
`scripts/checkins_de_la_tesis.py`.

Las pruebas no miran campos sino las consultas: ninguna sentencia de una
salida del administrador nombra las columnas del check-in, y ningún módulo del
panel las nombra en su código. Una salida nueva que vuelva a leerlo cae aquí
aunque nadie se acuerde de añadirle una prueba.
"""

from __future__ import annotations

import io
import pathlib
import tokenize
import uuid

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.core.database import get_db
from app.middleware.auth import require_admin
from app.routers.admin import metrics_router
from app.services.admin import metrics_service
from app.services.admin.metrics_service import AdminMetricsService
from tests.support import FakeAsyncSession, make_user
from tests.test_eventos_sin_llaves import _ResultadoVacio

COLUMNAS_DEL_CHECKIN = ("checkin_payload", "checkin_completed_at")
PESTANAS_CON_CSV = ("usage", "technical", "safety", "study")
APP = pathlib.Path(__file__).resolve().parents[1] / "app"


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


class _FilaVacia:
    """Una fila de agregados vacía, que se lee por posición o por nombre.

    `_ResultadoVacio.one()` devuelve una tupla, y la Satisfacción lee sus
    agregados por nombre (`fila.mean`, `fila.count`).
    """

    def __getitem__(self, posicion):
        return (None, 0)[posicion]

    def __iter__(self):
        return iter((None, 0))

    def __getattr__(self, nombre):
        return None


class _Vacio(_ResultadoVacio):
    def one(self):
        return _FilaVacia()


class _SesionQueGuardaTodo:
    def __init__(self) -> None:
        self.sentencias: list[str] = []

    async def execute(self, stmt):
        self.sentencias.append(str(stmt.compile(dialect=postgresql.dialect())))
        return _Vacio()


async def _todo_lo_que_pregunta_el_panel(monkeypatch) -> list[str]:
    """Las sentencias del Resumen, las cinco pestañas y los cuatro CSV."""

    async def conjunto(db):
        return [uuid.uuid4()]

    monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
    db = _SesionQueGuardaTodo()
    servicio = AdminMetricsService(db)
    await servicio.dashboard_kpis()
    await servicio.metrics_usage(None, None)
    await servicio.metrics_wellbeing(None, None)
    await servicio.metrics_technical(None, None)
    await servicio.metrics_safety(None, None)
    await servicio.metrics_study()
    for pestana in PESTANAS_CON_CSV:
        _ = [fila async for fila in servicio.export_csv(pestana, None, None)]
    return db.sentencias


class TestNingunaConsultaLeeElCheckin:
    async def test_ninguna_sentencia_nombra_el_checkin(self, monkeypatch):
        sentencias = await _todo_lo_que_pregunta_el_panel(monkeypatch)

        assert len(sentencias) > 20, "la premisa falló: el panel apenas consultó nada"
        for sql in sentencias:
            for columna in COLUMNAS_DEL_CHECKIN:
                assert columna not in sql, f"una salida del administrador lee el check-in ({columna}):\n{sql}"

    async def test_con_grupo_tampoco(self, monkeypatch):
        """El grupo era el camino más directo: una persona sola en él."""

        async def conjunto(db):
            return [uuid.uuid4()]

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
        db = _SesionQueGuardaTodo()
        servicio = AdminMetricsService(db)
        await servicio.dashboard_kpis(cohort="una-persona")
        await servicio.metrics_wellbeing(None, None, cohort="una-persona")
        for pestana in ("usage", "technical", "study"):
            _ = [fila async for fila in servicio.export_csv(pestana, None, None, cohort="una-persona")]

        assert db.sentencias, "la premisa falló: no hubo consultas"
        for sql in db.sentencias:
            for columna in COLUMNAS_DEL_CHECKIN:
                assert columna not in sql, f"con un grupo, una salida lee el check-in ({columna}):\n{sql}"


def _nombres_del_codigo(ruta: pathlib.Path) -> set[str]:
    """Nombres y cadenas del módulo, sin los comentarios.

    Las cadenas cuentan: una consulta en SQL crudo nombraría la columna dentro
    de una. Los comentarios no, para que se pueda explicar por qué no se lee.
    """
    vistos: set[str] = set()
    for token in tokenize.generate_tokens(io.StringIO(ruta.read_text()).readline):
        if token.type in (tokenize.NAME, tokenize.STRING):
            vistos.add(token.string)
    return vistos


def test_el_codigo_del_panel_no_nombra_el_checkin():
    modulos = sorted((APP / "services" / "admin").glob("*.py")) + sorted((APP / "routers" / "admin").glob("*.py"))
    assert len(modulos) > 10, "la premisa falló: no se encontraron los módulos del panel"

    for modulo in modulos:
        for token in _nombres_del_codigo(modulo):
            for columna in COLUMNAS_DEL_CHECKIN:
                assert columna not in token, f"{modulo.relative_to(APP.parent)} nombra {columna}"


class TestLoQueQueda:
    async def test_bienestar_trae_solo_la_satisfaccion(self, monkeypatch):
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
        respuesta = await AdminMetricsService(_SesionQueGuardaTodo()).metrics_wellbeing(None, None)

        assert set(respuesta) == {"session_rating_summary"}

    async def test_el_resumen_no_lleva_el_animo(self, monkeypatch):
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
        respuesta = await AdminMetricsService(_SesionQueGuardaTodo()).dashboard_kpis()

        assert "mood_distribution_30d" not in respuesta

    async def test_el_csv_de_bienestar_ya_no_existe(self):
        db = FakeAsyncSession()
        app = FastAPI()
        app.include_router(metrics_router.router, prefix="/api/v1")
        app.dependency_overrides[require_admin] = lambda: make_user("admin")
        app.dependency_overrides[get_db] = lambda: db

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
            respuesta = await cliente.get("/api/v1/admin/metrics/export.csv", params={"tab": "wellbeing"})

        assert respuesta.status_code == 422
        assert db.audit_rows == [], "se registró una exportación que no ocurrió"
