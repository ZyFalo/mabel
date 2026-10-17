"""El administrador corrige el correo de una cuenta desde el panel.

Qué protege. Hasta el 2026-09-19 cambiar el correo de un participante era
una sentencia SQL escrita para la ocasión: sin validar el formato, sin
comprobar si otra cuenta ya lo usaba, y sin más rastro que el que quien la
escribiera decidiera añadir. Esta batería es la primera de
`AdminUsersService` — el servicio no tenía ninguna, aunque `support.py`
construyó `FakeAsyncSession` precisamente para él.

Las cinco cosas que vigila, por orden de gravedad:

0. **Solo el dominio institucional** (decisión 17b del PO, cambio
   `alcances-del-admin`, 2026-10-17). Hasta entonces el panel admitía
   cualquier dominio, y el administrador podía mover la cuenta de un
   estudiante a un buzón suyo y entrar con «¿Olvidaste tu contraseña?».
1. **El duplicado no llega a la base.** `users.email` es UNIQUE; sin la
   guarda, el fallo saldría como un 500 de integridad y no como un mensaje
   que el administrador pueda entender.
2. **Una cuenta de personal no se toca.** El administrador se siembra por
   variables de entorno (`scripts/seed_admin.py`); cambiarle el correo
   desde el panel lo dejaría fuera de su propia siembra.
3. **La bitácora guarda los correos ENMASCARADOS.** `audit_logs` sobrevive
   al borrado de la cuenta: lo que se escriba aquí queda para siempre.
4. **Si algo falla, no se escribe nada.** Ni el cambio ni la fila de
   auditoría: o queda constancia o no hay cambio (D-12).

Montaje, siguiendo la decisión de `conftest.py` —**sin base de datos**—:
el servicio es el real y la sesión es `FakeAsyncSession`, que desde hoy
sabe filtrar por correo. Antes no: un `select` por email no lleva ningún
UUID atado y el doble devolvía la tabla entera, así que la prueba del
duplicado habría dado positivo siempre. Una prueba que no puede fallar no
comprueba nada.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.database import get_db
from app.middleware.auth import require_admin
from app.routers.admin import users_router
from app.schemas.admin import ChangeUserEmailRequest
from app.services.admin.users_service import AdminUsersService
from tests.support import FakeAsyncSession, make_user

MOTIVO = "el estudiante cambió de dominio institucional"
ADMIN_ID = uuid.uuid4()


def montar(*usuarios):
    """Servicio real sobre una sesión falsa con esos usuarios dentro."""
    db = FakeAsyncSession(list(usuarios))
    return AdminUsersService(db), db


class TestElCambioOcurre:
    async def test_cambia_el_correo_y_devuelve_el_anterior(self):
        u = make_user(email="viejo@umb.edu.co")
        service, db = montar(u)

        usuario, anterior = await service.change_user_email(
            user_id=u.id,
            nuevo_email="nuevo@academia.umb.edu.co",
            reason=MOTIVO,
            admin_id=ADMIN_ID,
        )

        assert usuario.email == "nuevo@academia.umb.edu.co"
        assert anterior == "viejo@umb.edu.co", (
            "el correo anterior tiene que volver al router: lo necesita para "
            "avisar al buzón antiguo, y a esa altura ya no se puede leer del "
            "objeto porque viene modificado"
        )
        assert db.commit_count == 1

    async def test_el_correo_se_normaliza_a_minusculas(self):
        """`get_by_email` compara EXACTO, sin `lower()`. Una sola mayúscula
        guardada deja la cuenta sin poder iniciar sesión, y sin ningún
        mensaje que explique por qué."""
        u = make_user(email="viejo@umb.edu.co")
        service, _ = montar(u)

        usuario, _ = await service.change_user_email(
            user_id=u.id,
            nuevo_email="  Nueva.Persona@Academia.UMB.edu.co  ",
            reason=MOTIVO,
            admin_id=ADMIN_ID,
        )

        assert usuario.email == "nueva.persona@academia.umb.edu.co"



class TestSoloElDominioInstitucional:
    """Decisión 17b del PO: el correo nuevo tiene que ser del dominio institucional."""

    @pytest.mark.parametrize(
        "correo",
        ["persona@gmail.com", "ana.perez@umb.edu.co", "ana@academia.umb.edu.co.evil.com", "ana@xacademia.umb.edu.co"],
    )
    def test_el_esquema_rechaza_otro_dominio(self, correo):
        with pytest.raises(ValidationError, match="institucional"):
            ChangeUserEmailRequest(email=correo, reason=MOTIVO)

    def test_el_esquema_acepta_el_institucional(self):
        pedido = ChangeUserEmailRequest(email=" Ana.Perez@ACADEMIA.umb.edu.co ", reason=MOTIVO)

        assert pedido.email == "ana.perez@academia.umb.edu.co"

    async def test_la_ruta_responde_422_sin_cambiar_nada(self):
        u = make_user(email="viejo@academia.umb.edu.co")
        db = FakeAsyncSession([u])
        app = FastAPI()
        app.include_router(users_router.router, prefix="/api/v1")
        app.dependency_overrides[require_admin] = lambda: make_user("admin", user_id=ADMIN_ID)
        app.dependency_overrides[get_db] = lambda: db

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
            respuesta = await cliente.patch(
                f"/api/v1/admin/users/{u.id}/email", json={"email": "persona@gmail.com", "reason": MOTIVO}
            )

        assert respuesta.status_code == 422
        assert u.email == "viejo@academia.umb.edu.co"
        assert db.audit_rows == []
        assert db.commit_count == 0

    async def test_la_fila_ya_no_dice_si_es_institucional(self):
        """Ahora siempre lo es: un campo que vale siempre lo mismo no informa."""
        u = make_user(email="viejo@academia.umb.edu.co")
        service, db = montar(u)

        await service.change_user_email(
            user_id=u.id, nuevo_email="nuevo@academia.umb.edu.co", reason=MOTIVO, admin_id=ADMIN_ID
        )

        assert "institucional" not in db.audit_rows[0].detail


class TestLaBitacora:
    async def test_escribe_una_fila_con_los_correos_enmascarados(self):
        u = make_user(email="ana.perez@umb.edu.co")
        service, db = montar(u)

        await service.change_user_email(
            user_id=u.id,
            nuevo_email="ana.perez@academia.umb.edu.co",
            reason=MOTIVO,
            admin_id=ADMIN_ID,
        )

        assert db.audit_actions == ["profile_updated"]
        fila = db.audit_rows[0]
        assert fila.actor_id == ADMIN_ID
        assert fila.actor_role == "admin"
        assert fila.target_type == "user_email"
        assert fila.target_id == u.id
        assert fila.detail["reason"] == MOTIVO
        assert fila.detail["anterior_masked"] == "a***@umb.edu.co"
        assert fila.detail["nuevo_masked"] == "a***@academia.umb.edu.co"

    async def test_ninguna_direccion_legible_queda_en_la_bitacora(self):
        """`audit_logs` sobrevive al borrado de la cuenta. Lo que se escriba
        aquí es lo que queda para siempre, así que no puede ser una
        dirección que identifique a nadie."""
        u = make_user(email="ana.perez@umb.edu.co")
        service, db = montar(u)

        await service.change_user_email(
            user_id=u.id,
            nuevo_email="ana.perez@academia.umb.edu.co",
            reason=MOTIVO,
            admin_id=ADMIN_ID,
        )

        escrito = str(db.audit_rows[0].detail)
        assert "ana.perez@umb.edu.co" not in escrito, (
            "el correo anterior quedó legible en la bitácora"
        )
        assert "ana.perez@academia.umb.edu.co" not in escrito, (
            "el correo nuevo quedó legible en la bitácora"
        )


class TestLasGuardas:
    async def test_una_cuenta_que_no_existe(self):
        service, db = montar()

        with pytest.raises(ValueError, match="USER_NOT_FOUND"):
            await service.change_user_email(
                user_id=uuid.uuid4(),
                nuevo_email="x@academia.umb.edu.co",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )
        assert db.commit_count == 0

    async def test_una_cuenta_eliminada_se_trata_como_inexistente(self):
        u = make_user(email="ida@umb.edu.co", deleted_at=datetime.now(UTC))
        service, _ = montar(u)

        with pytest.raises(ValueError, match="USER_NOT_FOUND"):
            await service.change_user_email(
                user_id=u.id,
                nuevo_email="x@academia.umb.edu.co",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )

    @pytest.mark.parametrize("rol", ["admin", "clinical_reviewer"])
    async def test_una_cuenta_de_personal_no_se_toca(self, rol):
        """El administrador se siembra por variables de entorno; cambiarle
        el correo desde el panel lo dejaría fuera de su propia siembra."""
        u = make_user(rol, email="staff@umb.edu.co")
        service, db = montar(u)

        with pytest.raises(ValueError, match="CANNOT_CHANGE_EMAIL_ON_STAFF"):
            await service.change_user_email(
                user_id=u.id,
                nuevo_email="otro@academia.umb.edu.co",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )
        assert u.email == "staff@umb.edu.co"
        assert db.audit_rows == [], "se auditó un cambio que no ocurrió"

    async def test_el_mismo_correo_no_es_un_cambio(self):
        """Sin esta guarda quedaría una fila de auditoría que no corresponde
        a ninguna modificación, y quien lea la bitácora buscará un cambio
        que nunca existió."""
        u = make_user(email="igual@academia.umb.edu.co")
        service, db = montar(u)

        with pytest.raises(ValueError, match="EMAIL_UNCHANGED"):
            await service.change_user_email(
                user_id=u.id,
                nuevo_email="  IGUAL@Academia.UMB.edu.co  ",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )
        assert db.audit_rows == []

    async def test_el_correo_ya_pertenece_a_otra_cuenta(self):
        """`users.email` es UNIQUE: sin esta guarda el fallo saldría como un
        500 de integridad y el administrador no sabría qué pasó.

        Es la prueba que el doble de sesión no podía sostener hasta hoy: un
        `select` por correo no lleva UUID atado, y `FakeAsyncSession`
        devolvía la tabla entera, así que habría dado positivo siempre.
        """
        ocupante = make_user(email="ocupado@academia.umb.edu.co")
        u = make_user(email="libre@umb.edu.co")
        service, db = montar(ocupante, u)

        with pytest.raises(ValueError, match="EMAIL_ALREADY_EXISTS"):
            await service.change_user_email(
                user_id=u.id,
                nuevo_email="ocupado@academia.umb.edu.co",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )
        assert u.email == "libre@umb.edu.co"
        assert db.commit_count == 0
        assert db.audit_rows == []

    async def test_el_duplicado_se_detecta_ignorando_mayusculas(self):
        """Lo ya guardado en producción no pasó por el validador de hoy, así
        que puede tener mayúsculas. La comparación va en minúsculas por eso."""
        ocupante = make_user(email="Ocupado@Academia.UMB.edu.co")
        u = make_user(email="libre@umb.edu.co")
        service, _ = montar(ocupante, u)

        with pytest.raises(ValueError, match="EMAIL_ALREADY_EXISTS"):
            await service.change_user_email(
                user_id=u.id,
                nuevo_email="ocupado@academia.umb.edu.co",
                reason=MOTIVO,
                admin_id=ADMIN_ID,
            )
