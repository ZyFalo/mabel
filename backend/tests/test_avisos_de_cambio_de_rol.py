"""Cada cambio de rol se le avisa por correo a la persona afectada, y solo a ella.

Qué protege. Hasta el 2026-10-17 conceder o retirar el rol clínico dejaba su
fila en la bitácora y no avisaba a nadie: una cuenta podía ganar acceso a la
identidad de los estudiantes en crisis sin que su dueña lo supiera. El PO
decidió que cada cambio de rol le llegue a la cuenta afectada (17c, cambio
`alcances-del-admin`). El aviso:

- va a la dirección de esa cuenta y a ninguna otra;
- sale después de guardar el cambio, y si no sale, el cambio queda igual;
- no lleva el motivo, que es la justificación para la bitácora y puede
  contener datos internos.

Lo del seed, que avisa al crear o ascender a un administrador, está en
`test_seed_admin.py`; lo del alta de revisión clínica, en
`test_alta_de_revision_clinica.py`.

Además, todas las plantillas escapan lo que interpolan: con el alta, el nombre
lo escribe el administrador y el correo lo recibe otra persona.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI

from app.core.database import get_db
from app.middleware.auth import require_admin
from app.routers.admin import users_router
from app.schemas.admin import UserAdminDetail
from app.services import email_templates
from app.services.admin.users_service import AdminUsersService
from tests.support import FakeAsyncSession, make_user

ADMIN_ID = uuid.uuid4()
MOTIVO = "Oficio BU-2026-114: psicóloga asignada al piloto"


class _Correo:
    enviados: list[dict] = []
    respuesta: str | None = "id-de-prueba"
    sesion: FakeAsyncSession | None = None

    async def send(self, *, to, subject, html, text):
        commits = _Correo.sesion.commit_count if _Correo.sesion else None
        _Correo.enviados.append({"to": to, "subject": subject, "html": html, "text": text, "commits": commits})
        return _Correo.respuesta


@pytest.fixture(autouse=True)
def _sin_red(monkeypatch):
    _Correo.enviados = []
    _Correo.respuesta = "id-de-prueba"
    _Correo.sesion = None
    monkeypatch.setattr(users_router, "EmailService", _Correo)

    async def ficha(self, user_id, admin_id, actor_role, ip=None):
        return UserAdminDetail(
            id=user_id,
            email_masked="a***@academia.umb.edu.co",
            display_name="Ana",
            role="student",
            created_at=datetime.now(UTC),
            consent_status="ok",
        )

    # La ficha que devuelve la ruta no es lo que se prueba aquí.
    monkeypatch.setattr(AdminUsersService, "get_user_detail", ficha)


async def _cambiar_rol(cuenta, rol: str) -> tuple[httpx.Response, FakeAsyncSession]:
    db = FakeAsyncSession([cuenta, make_user("student", email="otra.persona@academia.umb.edu.co")])
    _Correo.sesion = db
    app = FastAPI()
    app.include_router(users_router.router, prefix="/api/v1")
    app.dependency_overrides[require_admin] = lambda: make_user("admin", user_id=ADMIN_ID)
    app.dependency_overrides[get_db] = lambda: db
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        respuesta = await cliente.patch(f"/api/v1/admin/users/{cuenta.id}/role", json={"role": rol, "reason": MOTIVO})
    return respuesta, db


class TestDesdeElPanel:
    async def test_conceder_avisa_a_la_cuenta_y_solo_a_ella(self):
        ana = make_user("student", email="ana.perez@academia.umb.edu.co", display_name="Ana")

        respuesta, _ = await _cambiar_rol(ana, "clinical_reviewer")

        assert respuesta.status_code == 200
        (aviso,) = _Correo.enviados
        assert aviso["to"] == "ana.perez@academia.umb.edu.co"
        assert aviso["subject"] == "Ahora tienes acceso de revisión clínica en Mabel"
        assert aviso["commits"] == 1, "el aviso salió antes de guardar el cambio"

    async def test_retirar_avisa_a_la_cuenta(self):
        revisora = make_user("clinical_reviewer", email="laura@umb.edu.co", display_name="Laura")

        respuesta, _ = await _cambiar_rol(revisora, "student")

        assert respuesta.status_code == 200
        (aviso,) = _Correo.enviados
        assert (aviso["to"], aviso["subject"]) == (
            "laura@umb.edu.co",
            "Ya no tienes acceso de revisión clínica en Mabel",
        )

    async def test_el_aviso_no_lleva_el_motivo(self):
        ana = make_user("student", email="ana.perez@academia.umb.edu.co")

        await _cambiar_rol(ana, "clinical_reviewer")

        (aviso,) = _Correo.enviados
        for parte in ("BU-2026-114", "psicóloga asignada"):
            assert parte not in aviso["text"], "el aviso lleva el motivo de la bitácora"
            assert parte not in aviso["html"], "el aviso lleva el motivo de la bitácora"

    async def test_un_correo_que_no_sale_no_deshace_nada(self):
        _Correo.respuesta = None
        ana = make_user("student", email="ana.perez@academia.umb.edu.co")

        respuesta, db = await _cambiar_rol(ana, "clinical_reviewer")

        assert respuesta.status_code == 200
        assert ana.role == "clinical_reviewer"
        assert db.audit_actions[:1] == ["grant_clinical_reviewer"]
        assert len(_Correo.enviados) == 1

    async def test_un_cambio_que_no_ocurre_no_se_avisa(self):
        revisora = make_user("clinical_reviewer", email="laura@umb.edu.co")

        respuesta, _ = await _cambiar_rol(revisora, "clinical_reviewer")

        assert respuesta.status_code == 409
        assert _Correo.enviados == []


NOMBRE_PELIGROSO = '<a href="https://otro.example">Pulsa</a> & "Ana"'


def _todas_las_plantillas(nombre: str) -> dict[str, str]:
    """El HTML de cada plantilla, con ese nombre y valores de fuera en todo lo que interpolan."""
    html: dict[str, str] = {
        "recuperacion": email_templates.recuperacion_de_contrasena(
            nombre=nombre, enlace='https://soymabel.com/reset-password/abc"x'
        )[1],
        "alta": email_templates.alta_de_revision_clinica(
            nombre=nombre, enlace='https://soymabel.com/reset-password/abc"x', caduca_en_horas=72
        )[1],
    }
    for para in ("nuevo", "anterior"):
        html[f"correo-{para}"] = email_templates.aviso_de_cambio_de_correo(
            nombre=nombre, correo_nuevo="<b>n@x.co</b>", correo_anterior="<b>a@x.co</b>", para=para
        )[1]
    for cambio in email_templates._CAMBIOS_DE_ROL:
        html[f"rol-{cambio}"] = email_templates.aviso_de_cambio_de_rol(nombre=nombre, cambio=cambio)[1]
    return html


def test_las_plantillas_escapan_lo_que_interpolan():
    for plantilla, html in _todas_las_plantillas(NOMBRE_PELIGROSO).items():
        assert '<a href="https://otro.example">' not in html, f"«{plantilla}» mete el nombre sin escapar"
        assert "<b>n@x.co</b>" not in html and "<b>a@x.co</b>" not in html, f"«{plantilla}» mete el correo sin escapar"
        assert 'abc"x' not in html, f"«{plantilla}» mete el enlace sin escapar"


def test_cada_aviso_de_rol_saluda_por_su_nombre():
    for cambio in email_templates._CAMBIOS_DE_ROL:
        _, html, texto = email_templates.aviso_de_cambio_de_rol(nombre="Andrés", cambio=cambio)

        assert texto.startswith("Hola, Andrés:")
        assert "Andr&#233;s" in html
