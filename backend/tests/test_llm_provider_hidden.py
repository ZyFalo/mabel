"""El nombre del motor no sale del servidor salvo para un administrador.

`CLAUDE.md` lo pide explícitamente: Mabel IA es la única identidad y la del
proveedor no se expone. `GET /api/v1/llm/health` devolvía
`{"status": "warm", "provider": "gemini"}` a cualquier estudiante
autenticado, y la cabecera del chat lo pintaba tal cual —«Motor activo:
Gemini (Google)»— en su desplegable de estado, además de dictarlo en el
`aria-label`. Detectado probando producción el 2026-09-15.

Esto no oculta nada que el estudiante no sepa: el consentimiento v3.0
declara por escrito la transferencia a un modelo operado por Google fuera de
Colombia. Separa el dato legal, que se firma una vez con su contexto, de una
marca de tercero asomando en la superficie de conversación.

Para el administrador sigue siendo información operativa legítima: es quien
cambia el motor en caliente desde el panel y necesita ver cuál está activo.
"""

import re

import pytest
from fastapi import HTTPException

from app.middleware.auth import require_admin
from app.models.user import User
from app.routers.llm_health_router import _visible_para
from tests.support import make_user

# Desde el cambio `motores-declarados`, la salud manda también el nombre que
# declara la ficha del motor (`provider_label`), y tampoco llega al estudiante.
PAYLOAD = {"status": "warm", "elapsed_ms": 121, "provider": "gemini", "provider_label": "Gemini"}


@pytest.mark.parametrize("role", ["student", "clinical_reviewer"])
def test_non_admins_never_see_the_engine_name(role):
    visible = _visible_para(make_user(role=role), PAYLOAD)

    assert "provider" not in visible
    assert "provider_label" not in visible, "el nombre de la ficha del motor llegó a quien no es administrador"
    assert "gemini" not in str(visible).lower(), "el nombre del motor se filtró por otra clave"
    # Lo demás sigue llegando: el chip necesita el estado para decir si
    # Mabel está lista o despertando.
    assert visible["status"] == "warm"
    assert visible["elapsed_ms"] == 121


def test_admin_still_sees_it():
    """El contrapunto. Sin esto, «borrarlo siempre» pasaría la prueba de
    arriba y dejaría al administrador sin saber qué motor está sirviendo."""
    visible = _visible_para(make_user(role="admin"), PAYLOAD)

    assert visible["provider"] == "gemini"
    assert visible == PAYLOAD


def test_the_cached_flag_survives_the_filter():
    """La respuesta cacheada añade `cached: True`; filtrar no puede perderlo."""
    visible = _visible_para(make_user(role="student"), {**PAYLOAD, "cached": True})

    assert visible["cached"] is True
    assert "provider" not in visible and "provider_label" not in visible


def test_a_down_payload_keeps_its_reason():
    """Cuando el motor está caído, el motivo es lo único que explica la
    pantalla al estudiante; no puede irse con el filtro."""
    visible = _visible_para(
        make_user(role="student"),
        {"status": "down", "reason": "timeout", "provider": "gemini", "provider_label": "Gemini"},
    )

    assert visible == {"status": "down", "reason": "timeout"}


def _roles_del_esquema() -> list[str]:
    """Los roles que admite `users.role`, leídos del CHECK del modelo."""
    for restriccion in User.__table__.constraints:
        if getattr(restriccion, "name", None) == "chk_users_role":
            return re.findall(r"'([a-z_]+)'", str(restriccion.sqltext))
    raise AssertionError("no se encontró chk_users_role en el modelo")


@pytest.mark.parametrize("role", _roles_del_esquema())
async def test_ve_el_motor_quien_pasa_la_guarda_de_administrador(role):
    """A-9, con la decisión del PO del 2026-09-26: «usar las guardas igualmente».

    `/llm/health` sigue abierta a los estudiantes, que la usan para despertar
    el modelo, así que no puede llevar `require_admin`. Pero decidir quién ve
    el motor es decidir quién es administrador, y esa definición tiene que ser
    la misma que la de la guarda: si mañana `require_admin` admite otro rol,
    o deja de admitir uno, este filtro no puede quedarse con su propia copia.
    Los roles salen del CHECK del modelo, así que uno nuevo entra solo.
    """
    usuario = make_user(role=role)
    try:
        await require_admin(current_user=usuario)
        pasa_la_guarda = True
    except HTTPException:
        pasa_la_guarda = False

    ve_el_motor = "provider" in _visible_para(usuario, PAYLOAD)

    assert ve_el_motor == pasa_la_guarda, (
        f"el rol «{role}» {'ve' if ve_el_motor else 'no ve'} el motor pero "
        f"{'pasa' if pasa_la_guarda else 'no pasa'} require_admin: las dos decisiones se separaron"
    )


# --- Por HTTP (cambio `contratos-en-las-fronteras`, T-2b) ---
#
# Lo de arriba prueba `_visible_para` como función. Con un modelo de respuesta, lo que
# puede romper la guarda es la serialización: un campo `provider: str | None = None`
# serializado entero le daría al estudiante `"provider": null` sin que cayera ninguna
# de las pruebas de arriba. Por eso la ruta declara `response_model_exclude_unset`, y
# esto lo mira donde importa, en lo que sale por la red, con la caché fresca y vencida.

# Las formas que devuelve `_do_ping`, una por camino.
FORMAS_DEL_SONDEO = {
    "caliente": {"status": "warm", "elapsed_ms": 121, "provider": "gemini", "provider_label": "Gemini"},
    "en-frio": {"status": "cold", "elapsed_ms": 2310, "provider": "gemini", "provider_label": "Gemini"},
    "caido-con-codigo": {
        "status": "down",
        "elapsed_ms": 87,
        "http_status": 502,
        "provider": "gemini",
        "provider_label": "Gemini",
    },
    "sin-respuesta": {"status": "down", "reason": "timeout", "provider": "gemini", "provider_label": "Gemini"},
    "con-excepcion": {
        "status": "down",
        "reason": "ConnectError",
        "detail": "All connection attempts failed",
        "provider": "gemini",
        "provider_label": "Gemini",
    },
    "sin-configurar": {
        "status": "down",
        "reason": "sin_configurar",
        "provider": "gemini",
        "provider_label": "Gemini",
    },
}


class _SesionQueConfirma:
    async def commit(self) -> None:
        return None


async def _pedir_la_salud(monkeypatch, rol: str, forma: str, cache: str):
    """`GET /llm/health` por HTTP, con el sondeo dando `forma` y la caché fresca o vencida."""
    import httpx
    from fastapi import FastAPI

    from app.core.database import get_db
    from app.middleware.auth import get_current_user
    from app.routers import llm_health_router as modulo

    async def el_motor_activo(db):
        return "gemini"

    async def sondear(provider):
        return dict(FORMAS_DEL_SONDEO[forma])

    monkeypatch.setattr(modulo, "resolve_active_provider", el_motor_activo)
    monkeypatch.setattr(modulo, "_do_ping", sondear)
    modulo._health_cache.clear()
    if cache == "fresca":
        # La entrada de otra petición de hace un instante: se sirve con `cached: True`.
        modulo._health_cache["gemini"] = {
            "payload": dict(FORMAS_DEL_SONDEO[forma]),
            "fetched_at": modulo.time.monotonic(),
        }

    app = FastAPI()
    app.include_router(modulo.router)
    app.dependency_overrides[get_current_user] = lambda: make_user(role=rol)
    app.dependency_overrides[get_db] = lambda: _SesionQueConfirma()
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://prueba") as cliente:
            return await cliente.get("/llm/health")
    finally:
        modulo._health_cache.clear()


async def _como_antes(datos: dict) -> bytes:
    """Lo que servía la ruta con su anotación de antes, `-> dict`."""
    import httpx
    from fastapi import FastAPI

    antes = FastAPI()

    @antes.get("/antes")
    async def _ruta() -> dict:
        return datos

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=antes), base_url="http://prueba") as cliente:
        return (await cliente.get("/antes")).content


@pytest.mark.parametrize("cache", ["fresca", "vencida"])
@pytest.mark.parametrize("role", ["student", "clinical_reviewer"])
async def test_por_http_quien_no_es_administrador_no_recibe_la_clave_provider(monkeypatch, role, cache):
    respuesta = await _pedir_la_salud(monkeypatch, role, "caliente", cache)

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert "provider" not in cuerpo, f"por HTTP, {role} recibe provider={cuerpo.get('provider')!r}"
    assert "provider_label" not in cuerpo, f"por HTTP, {role} recibe provider_label={cuerpo.get('provider_label')!r}"
    assert "gemini" not in respuesta.text.lower()
    assert cuerpo["status"] == "warm"


@pytest.mark.parametrize("cache", ["fresca", "vencida"])
async def test_por_http_el_administrador_recibe_el_motor(monkeypatch, cache):
    respuesta = await _pedir_la_salud(monkeypatch, "admin", "caliente", cache)

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["provider"] == "gemini"
    assert cuerpo["provider_label"] == "Gemini"
    assert cuerpo.get("cached") is (True if cache == "fresca" else None)


@pytest.mark.parametrize("cache", ["fresca", "vencida"])
@pytest.mark.parametrize("role", ["student", "admin"])
@pytest.mark.parametrize("forma", sorted(FORMAS_DEL_SONDEO))
async def test_por_http_cada_forma_del_sondeo_sale_como_antes(monkeypatch, forma, role, cache):
    """Con el contrato, cada forma del sondeo sale byte a byte como con `-> dict`: mismas claves, mismo orden."""
    respuesta = await _pedir_la_salud(monkeypatch, role, forma, cache)

    lo_que_salia = dict(FORMAS_DEL_SONDEO[forma])
    if cache == "fresca":
        lo_que_salia["cached"] = True
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.content == await _como_antes(_visible_para(make_user(role=role), lo_que_salia))
