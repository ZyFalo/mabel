"""Las rutas pequeñas declaran su contrato sin cambiar su respuesta (T-2b, cambio `contratos-en-las-fronteras`).

Qué protege. Trece rutas JSON no declaraban modelo: `/api/v1/health`, el contador
de la cola de crisis y diez rutas de acción (recuperar la contraseña, borrar la
cuenta, apagar y encender el historial, ocultar una conversación, borrar todas las
conversaciones, y deshabilitar, reactivar, borrar o cambiar de grupo a una cuenta
desde el panel). `/llm/health`, la decimotercera, tiene sus pruebas en
`test_llm_provider_hidden.py`. Sin contrato, el cliente las tiparía a mano.

El riesgo del arreglo es de bytes: una ruta sin anotación sale por el
`JSONResponse` de Starlette (`json.dumps`), y con modelo, por el serializador de
Pydantic. Para lo que devuelven estas rutas (textos, enteros, booleanos y UUID) los
bytes son los mismos, y aquí se comprueba con las formas exactas que devuelve cada
una: por la ruta real donde no hace falta una base (el sondeo de salud y el
contador), y por su modelo en las demás.
"""

from __future__ import annotations

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import TypeAdapter

from app.core.config import APP_VERSION
from app.core.database import get_db
from app.main import app as aplicacion
from app.middleware.auth import require_admin_or_reviewer
from app.routers.admin import safety_events_router
from app.schemas.admin import PendingCountResponse, UserCohortResponse, UserStatusChangeResponse
from app.schemas.auth import ResetPasswordResponse
from app.schemas.preferences import (
    DeleteAccountResponse,
    DeleteHistoryResponse,
    HideSessionResponse,
    HistoryToggleOffResponse,
    HistoryToggleOnResponse,
)
from app.schemas.salud import SaludDelServidor
from app.services.admin.safety_events_service import AdminSafetyEventsService
from tests.support import make_user

UN_ID = "3f2b6a8e-1c4d-4e5f-9a7b-0c1d2e3f4a5b"


def _como_sin_anotacion(datos: Any) -> bytes:
    """Lo que servía una ruta sin modelo ni anotación: el `JSONResponse` de Starlette."""
    return JSONResponse(content=jsonable_encoder(datos)).body


# (ruta, modelo, lo que devuelve la ruta) — las formas, tal cual están en cada router.
FORMAS = [
    pytest.param(
        "POST /api/v1/auth/reset-password",
        ResetPasswordResponse,
        {"message": "Contraseña actualizada exitosamente"},
        id="restablecer-contrasena",
    ),
    pytest.param(
        "DELETE /api/v1/users/me",
        DeleteAccountResponse,
        {"message": "Cuenta eliminada exitosamente"},
        id="borrar-la-cuenta",
    ),
    pytest.param(
        "POST /api/v1/users/me/history/toggle-off",
        HistoryToggleOffResponse,
        {"behavior": "hard_delete", "affected_sessions": 4, "deleted_messages": 31},
        id="apagar-el-historial-borrando",
    ),
    pytest.param(
        "POST /api/v1/users/me/history/toggle-off",
        HistoryToggleOffResponse,
        {"behavior": "soft_hide", "affected_sessions": 0, "deleted_messages": 0},
        id="apagar-el-historial-ocultando",
    ),
    pytest.param("POST /api/v1/users/me/history/toggle-on", HistoryToggleOnResponse, {"ok": True}, id="encender"),
    pytest.param(
        "PATCH /api/v1/sessions/{session_id}/hide",
        HideSessionResponse,
        {"ok": True, "changed": False},
        id="ocultar-una-conversacion",
    ),
    pytest.param(
        "DELETE /api/v1/users/me/messages",
        DeleteHistoryResponse,
        {"affected_sessions": 3, "deleted_messages": 7},
        id="borrar-todas-las-conversaciones",
    ),
    pytest.param(
        "DELETE /api/v1/admin/users/{user_id}",
        UserStatusChangeResponse,
        {"status": "deleted", "user_id": UN_ID},
        id="borrar-una-cuenta",
    ),
    pytest.param(
        "PATCH /api/v1/admin/users/{user_id}/disable",
        UserStatusChangeResponse,
        {"status": "disabled", "user_id": UN_ID},
        id="deshabilitar",
    ),
    pytest.param(
        "PATCH /api/v1/admin/users/{user_id}/enable",
        UserStatusChangeResponse,
        {"status": "enabled", "user_id": UN_ID},
        id="reactivar",
    ),
    pytest.param(
        "PATCH /api/v1/admin/users/{user_id}/cohort",
        UserCohortResponse,
        {"id": UN_ID, "cohort": "grupo-a"},
        id="poner-grupo",
    ),
    pytest.param(
        "PATCH /api/v1/admin/users/{user_id}/cohort",
        UserCohortResponse,
        {"id": UN_ID, "cohort": None},
        id="quitar-grupo",
    ),
]


@pytest.mark.parametrize(("ruta", "modelo", "datos"), FORMAS)
def test_cada_ruta_publica_su_modelo(ruta, modelo, datos):
    metodo, camino = ruta.split(" ", 1)
    respuesta = aplicacion.openapi()["paths"][camino][metodo.lower()]["responses"]["200"]
    assert respuesta["content"]["application/json"]["schema"] == {"$ref": f"#/components/schemas/{modelo.__name__}"}


@pytest.mark.parametrize(("ruta", "modelo", "datos"), FORMAS)
def test_con_su_modelo_cada_ruta_responde_los_mismos_bytes(ruta, modelo, datos):
    adaptador = TypeAdapter(modelo)
    con_modelo = adaptador.dump_json(adaptador.validate_python(datos))
    assert con_modelo == _como_sin_anotacion(datos), (
        f"{ruta}: con su modelo responde {con_modelo!r} y sin él respondía {_como_sin_anotacion(datos)!r}"
    )


async def test_el_sondeo_de_salud_responde_lo_de_siempre():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=aplicacion), base_url="http://prueba") as cliente:
        respuesta = await cliente.get("/api/v1/health")

    assert respuesta.status_code == 200
    assert respuesta.content == _como_sin_anotacion({"status": "ok", "version": APP_VERSION})
    esquema = aplicacion.openapi()["paths"]["/api/v1/health"]["get"]["responses"]["200"]
    assert esquema["content"]["application/json"]["schema"] == {
        "$ref": f"#/components/schemas/{SaludDelServidor.__name__}"
    }


async def test_el_contador_de_la_cola_responde_lo_de_siempre(monkeypatch):
    async def tres(self) -> int:
        return 3

    monkeypatch.setattr(AdminSafetyEventsService, "count_pending", tres)
    app = FastAPI()
    app.include_router(safety_events_router.router)
    app.dependency_overrides[require_admin_or_reviewer] = lambda: make_user("clinical_reviewer")
    app.dependency_overrides[get_db] = lambda: None

    antes = FastAPI()

    @antes.get("/antes")
    async def _ruta() -> dict[str, int]:
        return {"count": 3}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://prueba") as cliente:
        respuesta = await cliente.get("/admin/safety-events/pending-count")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=antes), base_url="http://prueba") as cliente:
        de_antes = await cliente.get("/antes")

    assert respuesta.status_code == 200
    assert respuesta.content == de_antes.content == b'{"count":3}'
    esquema = aplicacion.openapi()["paths"]["/api/v1/admin/safety-events/pending-count"]["get"]["responses"]["200"]
    assert esquema["content"]["application/json"]["schema"] == {
        "$ref": f"#/components/schemas/{PendingCountResponse.__name__}"
    }


def test_el_identificador_sale_como_salia():
    """`str(uuid)` y el UUID que serializa Pydantic son el mismo texto, en minúsculas y con guiones."""
    valor = uuid.UUID("3F2B6A8E-1C4D-4E5F-9A7B-0C1D2E3F4A5B")
    adaptador = TypeAdapter(UserCohortResponse)
    assert adaptador.dump_json(adaptador.validate_python({"id": str(valor), "cohort": None})) == (
        _como_sin_anotacion({"id": str(valor), "cohort": None})
    )
