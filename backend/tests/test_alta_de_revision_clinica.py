"""La persona de revisión clínica se da de alta desde el panel.

Qué protege. Hasta el 2026-10-17 el rol clínico solo se le daba a una cuenta
que ya existiera, y solo se registran correos del dominio de los estudiantes.
Si el correo de la persona de Bienestar era de otro dominio, había que abrir
el registro a ese dominio, y con él a cualquiera que tuviera uno. El PO decidió
un alta desde el panel (decisión 36, cambio `alcances-del-admin`):

- la cuenta nace con el rol y sin una contraseña que alguien conozca;
- queda `grant_clinical_reviewer` en la bitácora, con el motivo y `new_account`;
- a la persona le llega un enlace que dura 72 horas para elegir la suya, y con
  ese enlace entra;
- un correo que ya tiene cuenta no crea nada: a esa se le da el rol desde su
  ficha, y si dos altas del mismo correo llegan a la vez, la segunda también
  recibe el 409;
- el enlace deja de servir cuando ya sirvió otro de la misma cuenta, o cuando
  se le retira el rol;
- solo lo hace el administrador.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import bcrypt
import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.database import get_db
from app.middleware.auth import get_current_user, require_admin
from app.models.password_reset_token import PasswordResetToken
from app.routers.admin import users_router
from app.schemas.auth import ResetPasswordRequest
from app.services.admin.users_service import HORAS_DEL_ENLACE_DE_ALTA, AdminUsersService
from app.services.auth_service import AuthService
from tests.support import FakeAsyncSession, make_user

ADMIN_ID = uuid.uuid4()
CORREO = "laura.gomez@umb.edu.co"
MOTIVO = "Psicóloga de Bienestar asignada al piloto (oficio BU-2026-114)"


class _Correo:
    enviados: list[dict] = []
    respuesta: str | None = "id-de-prueba"

    async def send(self, *, to, subject, html, text):
        _Correo.enviados.append({"to": to, "subject": subject, "html": html, "text": text})
        return _Correo.respuesta


@pytest.fixture(autouse=True)
def _sin_red(monkeypatch):
    _Correo.enviados = []
    _Correo.respuesta = "id-de-prueba"
    monkeypatch.setattr(users_router, "EmailService", _Correo)
    # bcrypt de 4 rondas: lo que se prueba es qué contraseña verifica, no el coste.
    monkeypatch.setattr(AuthService, "hash_password", staticmethod(_hash_rapido))


def _hash_rapido(clave: str) -> str:
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(rounds=4)).decode()


def _app(db: FakeAsyncSession, quien=None) -> FastAPI:
    app = FastAPI()
    app.include_router(users_router.router, prefix="/api/v1")
    if quien is None:
        app.dependency_overrides[require_admin] = lambda: make_user("admin", user_id=ADMIN_ID)
    else:
        app.dependency_overrides[get_current_user] = lambda: quien
    app.dependency_overrides[get_db] = lambda: db
    return app


async def _dar_de_alta(db: FakeAsyncSession, quien=None, **cuerpo) -> httpx.Response:
    datos = {"email": CORREO, "display_name": "Laura Gómez", "reason": MOTIVO} | cuerpo
    transporte = httpx.ASGITransport(app=_app(db, quien))
    async with httpx.AsyncClient(transport=transporte, base_url="http://test") as cliente:
        return await cliente.post("/api/v1/admin/users/clinical-reviewers", json=datos)


def _creada(db: FakeAsyncSession):
    (cuenta,) = [obj for obj in db.added if getattr(obj, "email", None) == CORREO]
    return cuenta


class TestElAlta:
    async def test_crea_la_cuenta_con_el_rol_y_su_fila(self):
        db = FakeAsyncSession()

        respuesta = await _dar_de_alta(db, email=" Laura.Gomez@UMB.edu.co ")

        assert respuesta.status_code == 201
        cuenta = _creada(db)
        assert respuesta.json() == {"id": str(cuenta.id), "invitation_sent": True}
        assert (cuenta.role, cuenta.display_name) == ("clinical_reviewer", "Laura Gómez")
        assert db.audit_actions == ["grant_clinical_reviewer"]
        fila = db.audit_rows[0]
        assert (fila.actor_id, fila.actor_role, fila.target_id) == (ADMIN_ID, "admin", cuenta.id)
        assert fila.detail == {"reason": MOTIVO, "previous_role": None, "new_account": True}
        assert db.commit_count == 1, "la cuenta, su fila y su enlace no van en la misma transacción"

    async def test_nadie_conoce_su_contrasena(self):
        db = FakeAsyncSession()

        await _dar_de_alta(db)

        cuenta = _creada(db)
        assert cuenta.hashed_password.startswith("$2"), "la contraseña no es un hash de bcrypt"
        for adivinanza in ("", CORREO, "Laura Gómez", MOTIVO):
            assert not bcrypt.checkpw(adivinanza.encode(), cuenta.hashed_password.encode())

    async def test_el_enlace_dura_72_horas_y_le_llega_a_la_persona(self):
        db = FakeAsyncSession()

        await _dar_de_alta(db)

        cuenta = _creada(db)
        (enlace,) = [obj for obj in db.added if isinstance(obj, PasswordResetToken)]
        assert enlace.user_id == cuenta.id
        restante = enlace.expires_at - datetime.now(UTC)
        assert timedelta(hours=HORAS_DEL_ENLACE_DE_ALTA - 1) < restante <= timedelta(hours=HORAS_DEL_ENLACE_DE_ALTA)
        assert HORAS_DEL_ENLACE_DE_ALTA == 72

        (correo,) = _Correo.enviados
        assert correo["to"] == CORREO
        assert correo["subject"] == "Te dieron acceso de revisión clínica en Mabel"
        crudo = correo["text"].split("/reset-password/")[1].split()[0]
        assert hashlib.sha256(crudo.encode()).hexdigest() == enlace.token_hash, "el enlace del correo no abre"
        assert "72 horas" in correo["text"]
        assert MOTIVO not in correo["text"] + correo["html"], "el correo lleva el motivo de la bitácora"

    async def test_el_enlace_sirve_para_elegir_la_contrasena(self, monkeypatch):
        # El inicio de sesión firma un JWT: con un secreto propio, sin depender del `.env`.
        monkeypatch.setattr(settings, "JWT_SECRET", "secreto-de-prueba-con-mas-de-32-bytes")
        db = FakeAsyncSession()
        await _dar_de_alta(db)
        cuenta = _creada(db)
        (enlace,) = [obj for obj in db.added if isinstance(obj, PasswordResetToken)]
        crudo = _Correo.enviados[0]["text"].split("/reset-password/")[1].split()[0]
        anulados: list[uuid.UUID] = []

        class Enlaces:
            async def get_by_token_hash(self, token_hash):
                return (
                    SimpleNamespace(id=uuid.uuid4(), user_id=cuenta.id, expires_at=enlace.expires_at)
                    if token_hash == enlace.token_hash
                    else None
                )

            async def mark_used(self, token_id):
                return None

            async def anular_los_abiertos(self, user_id):
                anulados.append(user_id)

        class Usuarios:
            async def update_password(self, user_id, hashed_password):
                # Como el real: escribe el hash y sube la versión de sesión. La
                # cuenta no llegó a la base, así que le falta el 0 que pondría
                # el INSERT.
                cuenta.hashed_password = hashed_password
                cuenta.token_version = (cuenta.token_version or 0) + 1
                return cuenta.token_version

            async def get_by_id(self, user_id):
                return cuenta

            async def get_by_email(self, email):
                return cuenta if email == CORREO else None

        servicio = AuthService(Usuarios(), Enlaces())
        await servicio.reset_password(ResetPasswordRequest(token=crudo, new_password="Revisora#2026"))

        sesion = await servicio.login(CORREO, "Revisora#2026")

        assert sesion.user.role == "clinical_reviewer"
        assert anulados == [cuenta.id], "los demás enlaces de la cuenta siguen abriendo"

    async def test_un_correo_que_no_sale_se_dice(self):
        _Correo.respuesta = None
        db = FakeAsyncSession()

        respuesta = await _dar_de_alta(db)

        assert respuesta.status_code == 201
        assert respuesta.json()["invitation_sent"] is False
        assert _creada(db).role == "clinical_reviewer", "sin correo, la cuenta tiene que existir igual"


class TestLasGuardas:
    @pytest.mark.parametrize("correo", [CORREO, "LAURA.GOMEZ@umb.edu.co"])
    async def test_un_correo_que_ya_tiene_cuenta(self, correo):
        existente = make_user("student", email=correo)
        db = FakeAsyncSession([existente])

        respuesta = await _dar_de_alta(db)

        assert respuesta.status_code == 409
        # El texto del Manual de Usuario (§17.1, 2026-12-02); el manual explica que
        # entonces se le da el rol desde su ficha.
        assert respuesta.json()["detail"] == "Ese correo ya tiene cuenta."
        assert db.added == [] and db.commit_count == 0
        assert _Correo.enviados == []
        assert existente.role == "student"

    @pytest.mark.parametrize("rol", ["student", "clinical_reviewer"])
    async def test_solo_el_administrador(self, rol):
        db = FakeAsyncSession()

        respuesta = await _dar_de_alta(db, quien=make_user(rol))

        assert respuesta.status_code == 403
        assert db.added == [] and _Correo.enviados == []

    @pytest.mark.parametrize(
        "cuerpo",
        [
            {"email": "no-es-un-correo"},
            {"email": "a" * 65 + "@umb.edu.co"},
            {"display_name": " L "},
            {"reason": "corto"},
        ],
    )
    async def test_lo_que_recibe_se_valida(self, cuerpo):
        db = FakeAsyncSession()

        respuesta = await _dar_de_alta(db, **cuerpo)

        assert respuesta.status_code == 422
        assert db.added == []

    async def test_admite_cualquier_dominio(self):
        db = FakeAsyncSession()

        respuesta = await _dar_de_alta(db, email="laura@bienestar.example.org")

        assert respuesta.status_code == 201


async def test_el_servicio_devuelve_el_token_del_enlace():
    db = FakeAsyncSession()

    cuenta, crudo = await AdminUsersService(db).create_clinical_reviewer(
        email=CORREO, display_name="Laura", reason=MOTIVO, admin_id=ADMIN_ID
    )

    (enlace,) = [obj for obj in db.added if isinstance(obj, PasswordResetToken)]
    assert hashlib.sha256(crudo.encode()).hexdigest() == enlace.token_hash
    assert enlace.user_id == cuenta.id


class _DosAltasALaVez(FakeAsyncSession):
    """La base rechaza el INSERT: otra alta del mismo correo se guardó antes."""

    async def flush(self) -> None:
        raise IntegrityError("INSERT INTO users", {}, Exception("duplicate key value violates uq_users_email"))


class TestLasCarreras:
    async def test_dos_altas_del_mismo_correo_a_la_vez(self):
        db = _DosAltasALaVez()

        respuesta = await _dar_de_alta(db)

        assert respuesta.status_code == 409, "la segunda alta recibe un 500 en vez del 409"
        assert db.commit_count == 0
        assert _Correo.enviados == []


class TestElEnlaceDejaDeServir:
    @staticmethod
    def _anulaciones(db: FakeAsyncSession, cuenta_id: uuid.UUID) -> list[str]:
        sentencias = [s.compile(dialect=postgresql.dialect()) for s in db.statements]
        return [
            str(c)
            for c in sentencias
            if str(c).startswith("UPDATE password_reset_tokens") and cuenta_id in c.params.values()
        ]

    async def test_retirar_el_rol_cierra_los_enlaces_abiertos(self):
        revisora = make_user("clinical_reviewer", email=CORREO)
        db = FakeAsyncSession([revisora])

        await AdminUsersService(db).change_user_role(
            user_id=revisora.id, new_role="student", reason=MOTIVO, admin_id=ADMIN_ID
        )

        assert self._anulaciones(db, revisora.id), "el enlace del alta sigue abriendo tras retirar el rol"
        assert db.commit_count == 1

    async def test_conceder_el_rol_no_toca_los_enlaces(self):
        estudiante = make_user("student", email="ana.perez@academia.umb.edu.co")
        db = FakeAsyncSession([estudiante])

        await AdminUsersService(db).change_user_role(
            user_id=estudiante.id, new_role="clinical_reviewer", reason=MOTIVO, admin_id=ADMIN_ID
        )

        assert self._anulaciones(db, estudiante.id) == []
