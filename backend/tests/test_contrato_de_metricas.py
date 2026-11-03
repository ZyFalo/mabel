"""Las rutas de métricas declaran su contrato sin cambiar su respuesta (T-2, cambio `contratos-en-las-fronteras`).

Qué protege. El Resumen y las cuatro pestañas de Métricas devolvían
`dict[str, Any]`: el contrato publicaba un objeto cualquiera y la forma real vivía
en el servicio y en las interfaces escritas a mano del panel, que divergieron más
de una vez. Ahora cada ruta declara su modelo (`app/schemas/metricas.py`), y eso no
puede cambiar ni un byte de lo que recibe el panel, porque de ahí salen cifras de
la tesis.

Cómo lo mira. «Lo de antes» no es una captura: es lo que sirve una ruta anotada
`-> dict[str, Any]`, como lo eran las cinco, con los mismos datos. Cada caso sirve
un diccionario por la ruta real y exige esos mismos bytes. Los diccionarios tienen
las formas exactas que arma `services/admin/metrics_service.py` (los recuentos
pasan por `int()`, las medias y los porcentajes por `float()` o `round()`), y una
parte los produce el propio servicio sobre una sesión que no devuelve filas. Lo
mismo con filas de verdad, en `tests/postgres/test_contrato_de_metricas_en_postgres.py`.

Y por HTTP, que es donde un contrato mal ajustado rompería R2-1: el Resumen sin
grupo no trae `safety_hidden_for_cohort`, y con grupo trae nulas, presentes, sus
cinco cifras de seguridad.
"""

from __future__ import annotations

import math
from collections import namedtuple
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.exceptions import ResponseValidationError

from app.core.database import get_db
from app.main import app as aplicacion
from app.middleware.auth import require_admin
from app.routers.admin import metrics_router
from app.services.admin.metrics_service import AdminMetricsService
from tests.support import make_user

PREFIJO = "/api/v1"

# ruta → (método del servicio, modelo que publica)
RUTAS = {
    "/admin/dashboard": ("dashboard_kpis", "ResumenDelPanel"),
    "/admin/metrics/usage": ("metrics_usage", "MetricasDeUso"),
    "/admin/metrics/wellbeing": ("metrics_wellbeing", "MetricasDeBienestar"),
    "/admin/metrics/technical": ("metrics_technical", "MetricasTecnicas"),
    "/admin/metrics/safety": ("metrics_safety", "MetricasDeSeguridad"),
}

CIFRAS_DE_SEGURIDAD = (
    "safety_events_today",
    "safety_events_active",
    "safety_events_by_type_30d",
    "guardrails_activations_14d",
    "last_5_safety_events",
)

# --- Los datos: las formas que arma el servicio ---

RESUMEN = {
    "total_users": 42,
    "users_new_this_week": 3,
    "sessions_today": 5,
    "safety_events_today": 1,
    "safety_events_active": 2,
    "reports_pending": 1,
    "latency_avg_ms": 8123,
    "rating_avg_30d": 4.333333333333333,
    "rating_count_30d": 3,
    "sessions_per_day_30d": [{"date": "2026-11-01", "count": 2}, {"date": "2026-11-02", "count": 3}],
    "latency_per_day_30d": [{"date": "2026-11-01", "avg_ms": 7000}, {"date": "2026-11-02", "avg_ms": 9246}],
    "safety_events_by_type_30d": [
        {"event_type": "risk_detected", "count": 2},
        {"event_type": "redirect_shown", "count": 1},
    ],
    "guardrails_activations_14d": [{"date": "2026-11-02", "count": 2}],
    "last_5_safety_events": [
        {
            "id": "3f2b6a8e-1c4d-4e5f-9a7b-0c1d2e3f4a5b",
            "event_type": "risk_detected",
            "severity": 5,
            "status": "active",
            "created_on": "2026-11-02",
        },
        {
            "id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
            "event_type": "user_report",
            "severity": None,
            "status": "reviewed",
            "created_on": None,
        },
    ],
}

RESUMEN_CON_GRUPO = {
    **RESUMEN,
    **dict.fromkeys(CIFRAS_DE_SEGURIDAD),
    "safety_hidden_for_cohort": True,
}

USO = {
    "active_users_per_day": [{"date": "2026-11-01", "count": 4}, {"date": "2026-11-02", "count": 6}],
    "sessions_per_user_distribution": [
        {"bucket": "1-2", "count": 3},
        {"bucket": "3-5", "count": 2},
        {"bucket": "6-10", "count": 1},
        {"bucket": "10+", "count": 0},
    ],
    "avg_messages_per_session": 7.67,
    "avg_session_duration_minutes": 12.05,
}

BIENESTAR = {
    "session_rating_summary": {
        "mean": 4.5,
        "count": 2,
        "distribution": [{"rating": 4, "count": 1}, {"rating": 5, "count": 1}],
    }
}

TECNICAS = {
    "latency_percentiles_per_day": [
        {"date": "2026-11-01", "p50": 7000.0, "p95": 15000.5, "p99": 19876.25},
        {"date": "2026-11-02", "p50": 6500.0, "p95": None, "p99": None},
    ],
    "pct_turns_under_20s": 87.5,
    "tokens_per_day": [{"date": "2026-11-02", "prompt_tokens": 1200, "completion_tokens": 300}],
}

SEGURIDAD = {
    "safety_events_per_day": [{"date": "2026-11-02", "count": 3}],
    "guardrails_type_distribution": [
        {"event_type": "risk_detected", "count": 2},
        {"event_type": "redirect_shown", "count": 1},
    ],
    "infraction_rate": 13.64,
    "top_keywords": [
        {"keyword": "no puedo más", "count": 3, "percentage": 60.0},
        {"keyword": "suicidio", "count": 2, "percentage": 40.0},
    ],
}

SEGURIDAD_SIN_TURNOS = {
    "safety_events_per_day": [],
    "guardrails_type_distribution": [],
    "infraction_rate": None,
    "top_keywords": [],
}

CASOS = [
    pytest.param("/admin/dashboard", "", RESUMEN, id="resumen"),
    pytest.param("/admin/dashboard", "?cohort=grupo-a", RESUMEN_CON_GRUPO, id="resumen-con-grupo"),
    pytest.param("/admin/metrics/usage", "", USO, id="uso"),
    pytest.param("/admin/metrics/wellbeing", "", BIENESTAR, id="bienestar"),
    pytest.param("/admin/metrics/technical", "", TECNICAS, id="rendimiento"),
    pytest.param("/admin/metrics/safety", "", SEGURIDAD, id="seguridad"),
    pytest.param("/admin/metrics/safety", "", SEGURIDAD_SIN_TURNOS, id="seguridad-sin-turnos"),
]


# --- El montaje ---


# La fila de un agregado sin filas: se lee por posición (el Resumen) y por nombre (Bienestar).
_Agregado = namedtuple("_Agregado", "mean count")


class _Vacio:
    """Un resultado sin filas que sirve a todas las formas de leer del servicio."""

    def scalar(self) -> None:
        return None

    def scalar_one(self) -> int:
        return 0

    def one(self) -> _Agregado:
        return _Agregado(None, 0)

    def all(self) -> list:
        return []

    def scalars(self) -> _Vacio:
        return self


class _SesionSinFilas:
    async def execute(self, stmt: Any) -> _Vacio:
        return _Vacio()


def _app(db: Any = None) -> FastAPI:
    app = FastAPI()
    app.include_router(metrics_router.router, prefix=PREFIJO)
    app.dependency_overrides[require_admin] = lambda: make_user("admin")
    app.dependency_overrides[get_db] = lambda: db if db is not None else _SesionSinFilas()
    return app


async def _pedir(app: FastAPI, ruta: str) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://prueba") as cliente:
        return await cliente.get(PREFIJO + ruta)


async def _como_antes(datos: dict[str, Any]) -> bytes:
    """Lo que servía una ruta anotada `-> dict[str, Any]`, como las cinco antes del contrato."""
    antes = FastAPI()

    @antes.get("/antes")
    async def _ruta() -> dict[str, Any]:
        return datos

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=antes), base_url="http://prueba") as cliente:
        respuesta = await cliente.get("/antes")
    assert respuesta.status_code == 200
    return respuesta.content


def _servir(monkeypatch, ruta: str, datos: dict[str, Any]) -> None:
    metodo = RUTAS[ruta.split("?")[0]][0]

    async def devolver(self, *args, **kwargs):
        return datos

    monkeypatch.setattr(AdminMetricsService, metodo, devolver)


# --- Las pruebas ---


@pytest.mark.parametrize("ruta", sorted(RUTAS))
def test_cada_ruta_de_metricas_publica_su_modelo(ruta):
    respuesta = aplicacion.openapi()["paths"][PREFIJO + ruta]["get"]["responses"]["200"]
    esquema = respuesta["content"]["application/json"]["schema"]
    assert esquema == {"$ref": f"#/components/schemas/{RUTAS[ruta][1]}"}, (
        f"{ruta} no publica su modelo ({esquema}): declara response_model con el de app/schemas/metricas.py"
    )


@pytest.mark.parametrize(("ruta", "consulta", "datos"), CASOS)
async def test_la_respuesta_no_cambia_con_el_contrato(monkeypatch, ruta, consulta, datos):
    _servir(monkeypatch, ruta, datos)

    respuesta = await _pedir(_app(), ruta + consulta)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.content == await _como_antes(datos), (
        f"{ruta}{consulta} ya no responde lo mismo que antes del contrato: el modelo reordena, convierte o "
        f"quita algo.\nantes:   {(await _como_antes(datos))[:300]!r}\nahora:   {respuesta.content[:300]!r}"
    )


@pytest.mark.parametrize("ruta", sorted(RUTAS))
async def test_con_el_servicio_de_verdad_y_sin_filas_la_respuesta_no_cambia(ruta):
    """Lo que arma el propio servicio, sin filas: los ceros, las listas vacías y los nulos de cada pestaña."""
    metodo = RUTAS[ruta][0]
    argumentos = () if metodo == "dashboard_kpis" else (None, None)
    datos = await getattr(AdminMetricsService(_SesionSinFilas()), metodo)(*argumentos)

    respuesta = await _pedir(_app(_SesionSinFilas()), ruta)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.content == await _como_antes(datos)


@pytest.mark.parametrize("ruta", sorted(RUTAS))
async def test_una_clave_nueva_del_servicio_hace_fallar_la_respuesta(monkeypatch, ruta):
    """Una clave que el servicio añada sin declararla no desaparece en silencio: la respuesta falla."""
    base = {
        "/admin/dashboard": RESUMEN,
        "/admin/metrics/usage": USO,
        "/admin/metrics/wellbeing": BIENESTAR,
        "/admin/metrics/technical": TECNICAS,
        "/admin/metrics/safety": SEGURIDAD,
    }[ruta]
    _servir(monkeypatch, ruta, {**base, "clave_sin_contrato": 1})

    with pytest.raises(ResponseValidationError, match="clave_sin_contrato"):
        await _pedir(_app(), ruta)


async def test_un_nan_sigue_saliendo_como_null(monkeypatch):
    """Antes del contrato un `NaN` ya salía como `null`, con 200; con él, igual."""
    datos = {**USO, "avg_messages_per_session": math.nan}
    _servir(monkeypatch, "/admin/metrics/usage", datos)

    respuesta = await _pedir(_app(), "/admin/metrics/usage")

    assert respuesta.status_code == 200
    assert b'"avg_messages_per_session":null' in respuesta.content
    assert respuesta.content == await _como_antes(datos)


async def test_el_resumen_sin_grupo_no_trae_por_http_la_marca():
    """Sin grupo, `safety_hidden_for_cohort` no viaja (R2-1): ni `false` ni `null`."""
    respuesta = await _pedir(_app(_SesionSinFilas()), "/admin/dashboard")

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert "safety_hidden_for_cohort" not in cuerpo, (
        f"el Resumen sin grupo trae safety_hidden_for_cohort={cuerpo.get('safety_hidden_for_cohort')!r}: "
        "la ruta tiene que serializar con response_model_exclude_unset"
    )
    for campo in CIFRAS_DE_SEGURIDAD:
        assert cuerpo[campo] is not None, f"sin grupo, {campo} llega nulo"


async def test_el_resumen_con_grupo_trae_por_http_las_cifras_de_seguridad_nulas():
    """Con grupo, las cinco cifras de seguridad llegan presentes y nulas, con la marca (R2-1)."""
    respuesta = await _pedir(_app(_SesionSinFilas()), "/admin/dashboard?cohort=grupo-a")

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    for campo in CIFRAS_DE_SEGURIDAD:
        assert campo in cuerpo, f"el Resumen con grupo no trae {campo}: el contrato no puede quitar los nulos"
        assert cuerpo[campo] is None, f"el Resumen con grupo entregó {campo}={cuerpo[campo]!r}"
    assert cuerpo["safety_hidden_for_cohort"] is True
