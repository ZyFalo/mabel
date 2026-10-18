"""El servidor ya no guarda ni lee los instrumentos del estudio.

Qué protege (cambio `retiro-del-estudio`, decisión 63 del PO). Los cuestionarios
del estudio se hacen y se analizan fuera de la aplicación, en Google Forms. Hasta
el 2026-10-18 el servidor tenía todo lo que hacía falta para cargar sus
resultados y calcular las cifras de la tesis: una ruta de importación de CSV, la
pestaña «Estudio» de Métricas, el SUS del Resumen, la estadística pre/post y dos
tablas (`survey_responses` y `empathy_ratings`) que solo eso escribía y leía. Sin
dueño, cada pieza era código que proteger, explicar y limpiar a mano.

Las pruebas miran el código y la API, no solo el comportamiento: una pieza que
vuelva por otro camino (otro módulo que nombre las tablas, otra ruta, el SUS en
el Resumen) cae aquí aunque nadie se acuerde de añadirle una prueba.

Se quedan, y no son instrumentos del estudio: los grupos de cuentas, la
valoración al terminar una sesión (la Satisfacción) y el bloqueo del estudio.
`TestLoQueSeQueda` lo fija para que el retiro no se lleve más de lo que debe.
"""

from __future__ import annotations

import ast
import importlib.util
import pathlib
import typing

import httpx
import pytest
from fastapi import FastAPI

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.middleware.auth import require_admin
from app.routers.admin import metrics_router
from app.services import audit_service
from app.services.admin import metrics_service
from app.services.admin.metrics_service import AdminMetricsService
from tests.support import FakeAsyncSession, make_user
from tests.test_checkin_fuera_del_panel import _SesionQueGuardaTodo

BACKEND = pathlib.Path(__file__).resolve().parents[1]
APP = BACKEND / "app"
API = "/api/v1"


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


def _montar_metricas() -> tuple[FastAPI, FakeAsyncSession]:
    """Solo el router de Métricas, con un administrador y una base de mentira."""
    db = FakeAsyncSession()
    aplicacion = FastAPI()
    aplicacion.include_router(metrics_router.router, prefix=API)
    aplicacion.dependency_overrides[require_admin] = lambda: make_user("admin")
    aplicacion.dependency_overrides[get_db] = lambda: db
    return aplicacion, db


async def _pedir(aplicacion: FastAPI, ruta: str, **parametros) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=aplicacion), base_url="http://test") as cliente:
        return await cliente.get(f"{API}{ruta}", params=parametros)


# --- La importación -----------------------------------------------------------------------------------------


class TestLaImportacion:
    def test_ninguna_ruta_de_la_api_empieza_por_la_importacion(self):
        rutas = [ruta for ruta in app.openapi()["paths"] if ruta.startswith(f"{API}/admin/study-imports")]

        assert rutas == [], f"la API vuelve a ofrecer la importación de instrumentos: {rutas}"

    @pytest.mark.parametrize(
        "modulo",
        [
            "app.routers.admin.study_imports_router",
            "app.services.admin.study_import_service",
            "app.repositories.empathy_rating_repository",
        ],
    )
    def test_los_modulos_de_la_importacion_ya_no_existen(self, modulo):
        assert importlib.util.find_spec(modulo) is None, f"{modulo} vuelve a existir"

    def test_la_bitacora_no_ofrece_la_accion_de_la_importacion(self):
        assert "study_import" not in audit_service.ALLOWED_ACTIONS

    def test_el_tope_del_cuerpo_ya_no_nombra_la_importacion(self):
        from app.main import TOPES_DEL_CUERPO

        hacia_la_importacion = [t for t in TOPES_DEL_CUERPO if t.patron.search(f"{API}/admin/study-imports")]

        assert hacia_la_importacion == [], "queda un tope de cuerpo para una ruta que ya no existe"


# --- La pestaña «Estudio» ------------------------------------------------------------------------------------


class TestLaPestanaEstudio:
    def test_la_ruta_json_ya_no_esta_en_la_api(self):
        assert f"{API}/admin/metrics/study" not in app.openapi()["paths"]

    async def test_la_ruta_json_ya_no_existe(self):
        aplicacion, db = _montar_metricas()

        respuesta = await _pedir(aplicacion, "/admin/metrics/study")

        assert respuesta.status_code == 404
        assert db.audit_rows == []

    def test_el_servicio_ya_no_tiene_la_pestana(self):
        assert not hasattr(AdminMetricsService, "metrics_study")


class TestElCsvDeEstudio:
    async def test_tab_study_da_422_y_no_deja_fila_de_exportacion(self):
        aplicacion, db = _montar_metricas()

        respuesta = await _pedir(aplicacion, "/admin/metrics/export.csv", tab="study")

        assert respuesta.status_code == 422
        assert db.audit_rows == [], "se registró una exportación que no ocurrió"

    def test_las_pestanas_con_csv_son_tres(self):
        # `get_type_hints` y no la anotación a secas: el módulo del router usa `from __future__ import annotations`.
        anotacion = typing.get_type_hints(metrics_router.export_metrics_csv)["tab"]

        assert typing.get_args(anotacion) == ("usage", "technical", "safety")

    async def test_el_servicio_tampoco_exporta_estudio(self, monkeypatch):
        # Una pestaña que el `Literal` de la ruta ya no deja pasar no puede tener filas en el servicio: si alguien
        # abriera el `Literal`, `unknown_tab` es lo que tiene que contestar, no los instrumentos.
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
        servicio = AdminMetricsService(_SesionQueGuardaTodo())

        filas = [fila async for fila in servicio.export_csv("study", None, None)]

        assert filas == [["error"], ["unknown_tab:study"]]


# --- El Resumen ----------------------------------------------------------------------------------------------


class TestElResumen:
    async def test_no_lleva_sus_avg_ni_lee_los_instrumentos(self, monkeypatch):
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)
        db = _SesionQueGuardaTodo()

        resumen = await AdminMetricsService(db).dashboard_kpis()

        assert "sus_avg" not in resumen
        assert len(db.sentencias) > 10, "la premisa falló: el Resumen apenas consultó nada"
        for sql in db.sentencias:
            assert "survey_responses" not in sql and "empathy_ratings" not in sql, sql

    async def test_con_grupo_tampoco(self, monkeypatch):
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)

        resumen = await AdminMetricsService(_SesionQueGuardaTodo()).dashboard_kpis(cohort="un-grupo")

        assert "sus_avg" not in resumen


# --- El código ------------------------------------------------------------------------------------------------

# Lo que `backend/app/` ya no puede nombrar, como subcadena de un identificador, de una importación o de una
# cadena. Los comentarios y los docstrings no cuentan: así se puede explicar por qué ya no están.
RETIRADOS = (
    "StudyImport",
    "study_import",
    "study-import",
    "metrics_study",
    "sus_avg",
    "_sus_scores",
    "_wellbeing_pair",
    "_compute_paired_block",
    "_bucket_score",
)
# Los modelos y las tablas se retiran en el segundo paso (el esquema): hasta entonces los nombran `app/models/` y
# quien los importa. Ver `TestElEsquema`.
ESQUEMA_TODAVIA = ()
EXTENSIONES_RETIRADAS = ("scipy",)


def _textos_del_codigo(ruta: pathlib.Path) -> set[str]:
    """Nombres, importaciones y cadenas del módulo, sin comentarios ni docstrings."""
    arbol = ast.parse(ruta.read_text(encoding="utf-8"))
    sueltas = {id(n.value) for n in ast.walk(arbol) if isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)}
    textos: set[str] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.Name):
            textos.add(nodo.id)
        elif isinstance(nodo, ast.Attribute):
            textos.add(nodo.attr)
        elif isinstance(nodo, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            textos.add(nodo.name)
        elif isinstance(nodo, ast.alias):
            textos.update({nodo.name, nodo.asname or ""})
        elif isinstance(nodo, ast.ImportFrom):
            textos.add(nodo.module or "")
        elif isinstance(nodo, ast.arg):
            textos.add(nodo.arg)
        elif isinstance(nodo, ast.keyword):
            textos.add(nodo.arg or "")
        elif isinstance(nodo, ast.Constant) and isinstance(nodo.value, str) and id(nodo) not in sueltas:
            textos.add(nodo.value)
    return textos


def _modulos_de_app() -> list[pathlib.Path]:
    modulos = sorted(APP.rglob("*.py"))
    assert len(modulos) > 80, "la premisa falló: no se encontraron los módulos de app/"
    return modulos


class TestLoQueYaNoExiste:
    def test_ningun_modulo_de_app_nombra_lo_retirado(self):
        nombres = RETIRADOS + ESQUEMA_TODAVIA
        hallazgos = [
            f"{modulo.relative_to(BACKEND).as_posix()} nombra «{retirado}» en «{texto[:60]}»"
            for modulo in _modulos_de_app()
            for texto in sorted(_textos_del_codigo(modulo))
            for retirado in nombres
            if retirado in texto
        ]

        assert hallazgos == [], "\n".join(hallazgos)

    def test_ningun_modulo_de_app_importa_scipy(self):
        importan = [
            modulo.relative_to(BACKEND).as_posix()
            for modulo in _modulos_de_app()
            for texto in _textos_del_codigo(modulo)
            for extension in EXTENSIONES_RETIRADAS
            if texto == extension or texto.startswith(f"{extension}.")
        ]

        assert importan == [], f"vuelve una dependencia que solo usaba la estadística del estudio: {importan}"

    def test_los_ayudantes_estadisticos_ya_no_estan_en_el_servicio_de_metricas(self):
        for nombre in ("_safe_mean", "_compute_paired_block", "_bucket_score", "scipy_stats"):
            assert not hasattr(metrics_service, nombre), f"metrics_service vuelve a tener {nombre}"


# --- Lo que se queda -----------------------------------------------------------------------------------------


class TestLoQueSeQueda:
    """El retiro no se lleva los grupos de cuentas, la Satisfacción ni el bloqueo del estudio."""

    def test_los_grupos_de_cuentas_siguen(self):
        from app.models.user import User

        assert "cohort" in User.__table__.columns

    def test_la_satisfaccion_sigue(self):
        from app.models.session_rating import SessionRating

        assert SessionRating.__tablename__ == "session_ratings"
        assert hasattr(AdminMetricsService, "metrics_wellbeing")

    async def test_el_resumen_conserva_la_satisfaccion(self, monkeypatch):
        async def conjunto(db):
            return []

        monkeypatch.setattr(metrics_service, "get_research_eligible_user_ids", conjunto)

        resumen = await AdminMetricsService(_SesionQueGuardaTodo()).dashboard_kpis()

        assert {"rating_avg_30d", "rating_count_30d", "latency_avg_ms", "total_users"} <= set(resumen)

    def test_el_bloqueo_del_estudio_sigue(self):
        from app.routers.admin.config_router import STUDY_LOCKED_KEYS

        assert "safety_keywords" in STUDY_LOCKED_KEYS

    def test_las_otras_pestanas_de_metricas_siguen(self):
        rutas = app.openapi()["paths"]

        for pestana in ("usage", "wellbeing", "technical", "safety"):
            assert f"{API}/admin/metrics/{pestana}" in rutas, f"falta la pestaña {pestana}"
