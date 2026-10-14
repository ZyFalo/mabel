"""Las salidas que tocan eventos de seguridad no se filtran por grupo (R2-1).

Qué protege. El grupo es texto libre que el administrador asigna a mano, de
uno en uno: nada impide un grupo con un solo estudiante. Con ese grupo, la
pestaña Seguridad de Métricas, su CSV y las cifras de seguridad del Resumen
decían qué expresiones de riesgo disparó esa persona y qué días. Era la
cuarta vía para saltarse D-29, y la encontró la segunda ronda de la
auditoría (R2-1, 2026-09-24). El PO decidió el 2026-09-25 quitar el filtro en
esas salidas, sin supresión por umbral.

- La pestaña y su CSV rechazan `cohort` con un 400 que lo explica, en vez
  de ignorarlo: una URL guardada con el grupo recibiría datos globales
  creyendo que eran del grupo.
- El CSV rechaza antes de exigir la clave y antes de escribir `export_data`:
  no se exportó nada, así que no hay nada que registrar.
- El Resumen con grupo sigue filtrando lo demás, pero no calcula las cinco
  cifras de seguridad: llegan nulas, con `safety_hidden_for_cohort`. Que no
  se calculen, y no solo que no se muestren, lo comprueba el registro de
  sentencias: ninguna toca `safety_events`.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import FastAPI, HTTPException
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.routers.admin import metrics_router
from app.services.admin.metrics_service import AdminMetricsService
from tests.support import FakeAsyncSession, make_user, peticion

GRUPO = "grupo-a"
CIFRAS_DE_SEGURIDAD = (
    "safety_events_today",
    "safety_events_active",
    "safety_events_by_type_30d",
    "guardrails_activations_14d",
    "last_5_safety_events",
)


class _Resultado:
    """Un resultado vacío que sirve a todas las formas de leer del servicio."""

    def scalar(self) -> int:
        return 0

    def scalar_one(self) -> int:
        return 0

    def one(self) -> tuple:
        return (None, 0)

    def all(self) -> list:
        return []

    def scalars(self) -> _Resultado:
        return self


class _SesionQueRegistra:
    """Doble de sesión que devuelve vacío y guarda el SQL de cada sentencia."""

    def __init__(self) -> None:
        self.sql: list[str] = []

    async def execute(self, stmt: Any) -> _Resultado:
        self.sql.append(str(stmt.compile(dialect=postgresql.dialect())))
        return _Resultado()

    @property
    def statements(self) -> list[str]:
        return self.sql


async def test_la_pestana_seguridad_rechaza_el_grupo():
    db = _SesionQueRegistra()

    with pytest.raises(HTTPException) as rechazo:
        await metrics_router.get_metrics_safety(
            from_date=None, to_date=None, cohort=GRUPO, current_user=make_user("admin"), db=db
        )

    assert rechazo.value.status_code == 400, "la pestaña Seguridad aceptó un grupo"
    assert "grupo" in rechazo.value.detail, "el 400 no explica por qué"
    assert not db.sql, "se consultó la base antes de rechazar el grupo"


async def test_sin_grupo_la_pestana_seguridad_responde():
    """La contraprueba: el rechazo es por el grupo, no por la pestaña."""
    db = _SesionQueRegistra()

    datos = await metrics_router.get_metrics_safety(
        from_date=None, to_date=None, cohort=None, current_user=make_user("admin"), db=db
    )

    assert "safety_events_per_day" in datos
    assert any("safety_events" in sql for sql in db.sql)


async def test_el_csv_de_seguridad_rechaza_el_grupo_sin_dejar_rastro(monkeypatch):
    # Sin clave de seudónimos: si el rechazo llegara después de exigirla, esto
    # acabaría en ClaveDeAnonimizacionAusente y no en el 400.
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
    monkeypatch.setattr(settings, "JWT_SECRET", "")
    db = FakeAsyncSession()

    with pytest.raises(HTTPException) as rechazo:
        await metrics_router.export_metrics_csv(
            request=peticion(),
            tab="safety",
            from_date=None,
            to_date=None,
            cohort=GRUPO,
            current_user=make_user("admin"),
            db=db,
        )

    assert rechazo.value.status_code == 400, "el CSV de Seguridad aceptó un grupo"
    assert db.audit_rows == [], "se registró una exportación que no se produjo"
    assert db.commit_count == 0
    assert not db.statements, "se consultó la base antes de rechazar el grupo"


async def test_las_demas_pestanas_siguen_exportandose_por_grupo(monkeypatch):
    """La contraprueba del CSV: el grupo solo se rechaza en Seguridad."""
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")
    db = FakeAsyncSession()

    respuesta = await metrics_router.export_metrics_csv(
        request=peticion(),
        tab="usage",
        from_date=None,
        to_date=None,
        cohort=GRUPO,
        current_user=make_user("admin"),
        db=db,
    )

    assert respuesta.media_type == "text/csv"
    assert [fila.detail["cohort"] for fila in db.audit_rows] == [GRUPO]


async def test_el_servicio_tampoco_exporta_seguridad_por_grupo():
    """Por si algún día otra ruta llama al servicio sin pasar por la del panel."""
    with pytest.raises(ValueError, match="SAFETY_WITHOUT_COHORT"):
        async for _ in AdminMetricsService(_SesionQueRegistra()).export_csv(
            tab="safety", from_date=None, to_date=None, cohort=GRUPO
        ):
            pass


async def test_el_resumen_con_grupo_no_calcula_cifras_de_seguridad():
    db = _SesionQueRegistra()

    kpis = await AdminMetricsService(db).dashboard_kpis(cohort=GRUPO)

    for campo in CIFRAS_DE_SEGURIDAD:
        assert kpis[campo] is None, f"el Resumen con grupo entregó {campo}"
    assert kpis["safety_hidden_for_cohort"] is True
    tocan = [sql for sql in db.sql if "safety_events" in sql]
    assert not tocan, f"con grupo se consultó safety_events: {tocan[0][:200]}"
    # Lo demás sigue filtrado por el grupo: el arreglo no puede quitarle el
    # filtro a las cifras que no son de seguridad.
    assert any("users.cohort" in sql for sql in db.sql), "las demás cifras dejaron de filtrarse por grupo"


async def test_sin_grupo_el_resumen_trae_sus_cifras_de_seguridad():
    db = _SesionQueRegistra()

    kpis = await AdminMetricsService(db).dashboard_kpis()

    assert "safety_hidden_for_cohort" not in kpis
    assert kpis["safety_events_today"] == 0
    assert kpis["safety_events_active"] == 0
    for campo in ("safety_events_by_type_30d", "guardrails_activations_14d", "last_5_safety_events"):
        assert kpis[campo] == [], f"{campo} dejó de calcularse sin grupo"
    assert any("safety_events" in sql for sql in db.sql)


@pytest.mark.parametrize("vacio", ["", "   "], ids=["vacío", "espacios"])
async def test_un_grupo_vacio_es_sin_grupo(vacio):
    """`?cohort=` llega como "", no como None: no es un grupo que rechazar."""
    datos = await metrics_router.get_metrics_safety(
        from_date=None, to_date=None, cohort=vacio, current_user=make_user("admin"), db=_SesionQueRegistra()
    )
    assert "safety_events_per_day" in datos

    db = _SesionQueRegistra()
    kpis = await metrics_router.get_dashboard(cohort=vacio, current_user=make_user("admin"), db=db)
    assert "safety_hidden_for_cohort" not in kpis
    assert not any("users.cohort" in sql for sql in db.sql), "se filtró por un grupo vacío"


def test_openapi_dice_que_seguridad_no_admite_grupo():
    """El contrato publicado no puede ofrecer `cohort` como un filtro más."""
    app = FastAPI()
    app.include_router(metrics_router.router)
    operacion = app.openapi()["paths"]["/admin/metrics/safety"]["get"]

    grupo = next(p for p in operacion["parameters"] if p["name"] == "cohort")
    assert grupo.get("deprecated") is True
    assert "400" in grupo.get("description", "")
    assert "400" in operacion["responses"]
