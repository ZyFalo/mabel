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
