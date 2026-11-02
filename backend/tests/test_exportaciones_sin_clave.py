"""Ninguna exportación CSV empieza sin clave de seudónimos.

Qué protege. Las exportaciones CSV del panel (métricas, bitácora, cola de
crisis y reportes) firman sus identificadores con una clave del despliegue
(`app/core/anonimizacion.py`). Si falta, `exigir_clave()` tiene que fallar
ANTES de abrir el flujo de respuesta: dentro del generador llegaría tarde,
con las cabeceras enviadas, y el administrador recibiría un CSV truncado
bajo un HTTP 200.

`test_seudonimos_de_exportacion.py` prueba `exigir_clave()` como función
suelta, pero nada comprobaba que las rutas la LLAMAN: quitarla de cualquiera
pasaba la suite en verde (CAL2-05 de la auditoría del 2026-09-24). Esta
prueba atraviesa cada ruta real, y en métricas cada pestaña, porque la
comprobación podría acabar dentro de la rama de una sola.

Tres cosas más, tras la revisión del 2026-09-25:

- **Ninguna exportación queda fuera.** La lista de casos no la mantiene nadie
  a mano: `test_todas_las_exportaciones_csv_estan_cubiertas` recorre los
  routers y falla si aparece una ruta `…csv` que no está aquí.
- **Lo que vigila la aserción de la bitácora depende de la ruta.** Métricas y
  bitácora escriben su fila de auditoría en el cuerpo de la ruta, antes del
  flujo: ahí la aserción comprueba que se escribe DESPUÉS de exigir la
  clave. La cola de crisis y reportes la escriben dentro del generador, que
  sin clave no llega a existir: ahí solo vigila que nadie la adelante al
  cuerpo de la ruta.
- **La contraprueba**, con clave, demuestra que el fallo viene de la clave y
  no de otra cosa del montaje.
"""

from __future__ import annotations

import importlib
import pkgutil

import pytest

import app.routers
from app.core.anonimizacion import ClaveDeAnonimizacionAusente
from app.core.config import settings
from app.routers.admin import audit_logs_router, metrics_router, reports_router, safety_events_router
from tests.support import FakeAsyncSession, make_user, peticion

# Sin `wellbeing` desde el 2026-10-17 (el panel no lee el check-in, `alcances-del-admin`) ni `study`
# desde el 2026-10-18 (la pestaña «Estudio» se retiró, `retiro-del-estudio`).
PESTANAS = ("usage", "technical", "safety")


def _metricas(pestana: str):
    return lambda db, u: metrics_router.export_metrics_csv(
        request=peticion(), tab=pestana, from_date=None, to_date=None, cohort=None, current_user=u, db=db
    )


# nombre del caso → (función de la ruta, cómo llamarla)
CASOS = {
    **{f"métricas · {p}": (metrics_router.export_metrics_csv, _metricas(p)) for p in PESTANAS},
    "bitácora": (
        audit_logs_router.export_admin_logs_csv,
        lambda db, u: audit_logs_router.export_admin_logs_csv(
            request=peticion(), actor_id=None, actor_role=None, action=None, from_=None, to=None, current_user=u, db=db
        ),
    ),
    "cola de crisis": (
        safety_events_router.export_safety_events_csv,
        lambda db, u: safety_events_router.export_safety_events_csv(
            request=peticion(),
            event_type=None,
            severity=None,
            status_filter=None,
            from_=None,
            to=None,
            current_user=u,
            db=db,
        ),
    ),
    "reportes": (
        reports_router.export_reports_csv,
        lambda db, u: reports_router.export_reports_csv(
            request=peticion(),
            reason=None,
            severity=None,
            status_filter=None,
            from_=None,
            to=None,
            current_user=u,
            db=db,
        ),
    ),
}


@pytest.mark.parametrize("caso", CASOS)
async def test_ninguna_exportacion_empieza_sin_clave(monkeypatch, caso):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
    monkeypatch.setattr(settings, "JWT_SECRET", "")
    db = FakeAsyncSession()
    _, llamar = CASOS[caso]

    try:
        await llamar(db, make_user("admin"))
    except ClaveDeAnonimizacionAusente:
        pass
    else:
        pytest.fail(f"la exportación de {caso} empezó sin clave de seudónimos")

    assert db.audit_rows == [], f"se registró una exportación de {caso} que no llegó a producirse"


@pytest.mark.parametrize("caso", CASOS)
async def test_con_clave_la_exportacion_arranca(monkeypatch, caso):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")
    _, llamar = CASOS[caso]

    respuesta = await llamar(FakeAsyncSession(), make_user("admin"))

    assert respuesta.media_type == "text/csv"


def test_todas_las_exportaciones_csv_estan_cubiertas():
    exportaciones = set()
    for modulo_info in pkgutil.walk_packages(app.routers.__path__, "app.routers."):
        router = getattr(importlib.import_module(modulo_info.name), "router", None)
        for ruta in getattr(router, "routes", []):
            if getattr(ruta, "path", "").endswith(".csv"):
                exportaciones.add(ruta.endpoint)

    assert exportaciones, "no se encontró ninguna exportación CSV: el recorrido de los routers está roto"
    cubiertas = {funcion for funcion, _ in CASOS.values()}
    sin_cubrir = sorted(f"{f.__module__}.{f.__name__}" for f in exportaciones - cubiertas)
    assert not sin_cubrir, f"exportaciones CSV sin la prueba de la clave: {sin_cubrir}"
