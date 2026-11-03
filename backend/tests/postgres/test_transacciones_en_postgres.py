"""Cada escritura que orquesta un servicio persiste entera o no persiste, con filas de verdad (A-4).

Las pruebas sin base comprueban con dobles cuántas veces se confirma y en qué
orden. Lo que solo puede decir PostgreSQL es lo que queda al cerrar la sesión:
que la cuenta borrada ya no está y su bitácora quedó sin datos personales, que un
fallo a mitad del borrado no deja nada a medias, y que lo que se guarda se lee de
vuelta en otra conexión. Hasta el 2026-11-03 confirmaban los repositorios
(`UserRepository.delete`, `PasswordResetRepository.create` y
`PreferenceRepository`); desde entonces confirma el servicio, y estas pruebas
pasaban antes y pasan después (cambio `capas-y-transacciones`, decisión 8). La de
la recuperación de contraseña se completó el mismo día con la revisión de código
(hallazgo 3): el servicio escribe también la fila `password_reset_requested` y
confirma las dos cosas una sola vez, antes de enviar el correo.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import delete, func, or_, select

from app.models.audit_log import AuditLog
from app.models.password_reset_token import PasswordResetToken
from app.models.preference import Preference
from app.models.user import User
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.user_repository import UserRepository
from app.schemas.preferences import UpdatePreferencesRequest
from app.services import account_service, auth_service
from app.services.account_service import AccountService
from app.services.auth_service import AuthService
from app.services.preference_service import PreferenceService

pytestmark = pytest.mark.postgres


@pytest.fixture
async def estudiante(fabrica):
    """Una cuenta con una fila previa en la bitácora; se borra todo lo suyo al terminar."""
    uid = uuid.uuid4()
    correo = f"prueba{uid.hex[:10]}@academia.umb.edu.co"
    async with fabrica() as db:
        db.add(User(id=uid, email=correo, hashed_password="x", display_name="Ana Pérez", role="student"))
        await db.flush()
        db.add(
            AuditLog(
                actor_id=uid,
                actor_role="student",
                action="user_register",
                target_type="user",
                target_id=uid,
                detail={"email_masked": "a***@academia.umb.edu.co"},
                ip_address="190.0.0.7",
            )
        )
        await db.commit()
    yield uid, correo
    async with fabrica() as db:
        await db.execute(delete(AuditLog).where(or_(AuditLog.actor_id == uid, AuditLog.target_id == uid)))
        await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == uid))
        await db.execute(delete(Preference).where(Preference.user_id == uid))
        await db.execute(delete(User).where(User.id == uid))
        await db.commit()


async def _bitacora_de(fabrica, uid: uuid.UUID) -> list[AuditLog]:
    async with fabrica() as db:
        filas = await db.execute(select(AuditLog).where(AuditLog.target_id == uid).order_by(AuditLog.action))
        return list(filas.scalars().all())


async def _existe(fabrica, uid: uuid.UUID) -> bool:
    async with fabrica() as db:
        return (await db.scalar(select(func.count()).select_from(User).where(User.id == uid))) == 1


async def test_borrar_la_cuenta_persiste(fabrica, estudiante):
    uid, _ = estudiante

    async with fabrica() as db:
        await AccountService(UserRepository(db), db).delete_account(uid, "ELIMINAR")

    assert not await _existe(fabrica, uid), "la cuenta sigue ahí: el borrado no se confirmó"
    filas = await _bitacora_de(fabrica, uid)
    assert [f.action for f in filas] == ["user_delete", "user_register"]
    # La bitácora conserva qué pasó y cuándo, y deja de conservar quién.
    assert all(f.actor_id is None for f in filas)
    assert all(f.ip_address is None for f in filas)


async def test_un_fallo_a_mitad_no_deja_nada(fabrica, estudiante, monkeypatch):
    """La limpieza falla después de escribir `user_delete`: no queda ni la cuenta borrada ni la fila."""
    uid, _ = estudiante

    async def falla(db, *, user_id):
        raise RuntimeError("la limpieza de la bitácora falló")

    monkeypatch.setattr(account_service, "anonimizar_bitacora", falla)

    async with fabrica() as db:
        with pytest.raises(RuntimeError):
            await AccountService(UserRepository(db), db).delete_account(uid, "ELIMINAR")

    assert await _existe(fabrica, uid), "la cuenta se borró aunque la limpieza falló"
    filas = await _bitacora_de(fabrica, uid)
    assert [f.action for f in filas] == ["user_register"], "quedó una fila `user_delete` de un borrado que no ocurrió"
    (previa,) = filas
    assert previa.ip_address == "190.0.0.7" and previa.actor_id == uid, "la fila previa se tocó"


async def test_las_preferencias_persisten(fabrica, estudiante):
    uid, _ = estudiante

    async with fabrica() as db:
        await PreferenceService(PreferenceRepository(db)).upsert_preferences(
            uid, UpdatePreferencesRequest(save_history=True, preferred_chat_mode="avatar")
        )
    async with fabrica() as db:
        creada = (await db.execute(select(Preference).where(Preference.user_id == uid))).scalar_one()
        assert (creada.save_history, creada.preferred_chat_mode) == (True, "avatar")

    async with fabrica() as db:
        await PreferenceService(PreferenceRepository(db)).upsert_preferences(
            uid, UpdatePreferencesRequest(save_history=False)
        )
    async with fabrica() as db:
        cambiada = (await db.execute(select(Preference).where(Preference.user_id == uid))).scalar_one()
        assert (cambiada.save_history, cambiada.preferred_chat_mode) == (False, "avatar")


async def test_el_token_de_recuperacion_y_su_fila_de_bitacora_persisten_juntos(fabrica, estudiante):
    """El servicio escribe el token y `password_reset_requested` en UNA transacción (H3 de la revisión)."""
    uid, correo = estudiante

    async with fabrica() as db:
        respuesta = await AuthService(UserRepository(db), PasswordResetRepository(db)).forgot_password(
            correo, ip="190.0.0.7"
        )
    assert "recibirás instrucciones" in respuesta.message

    async with fabrica() as db:
        tokens = await db.scalar(
            select(func.count()).select_from(PasswordResetToken).where(PasswordResetToken.user_id == uid)
        )
    assert tokens == 1, "el enlace se envió con un token que no quedó guardado"
    solicitudes = [f for f in await _bitacora_de(fabrica, uid) if f.action == "password_reset_requested"]
    assert len(solicitudes) == 1, "el token quedó sin su fila de bitácora"
    (fila,) = solicitudes
    assert (fila.actor_id, fila.actor_role, fila.ip_address) == (uid, "student", "190.0.0.7")
    assert fila.detail["email_masked"].endswith("@academia.umb.edu.co") and correo not in str(fila.detail)


async def test_si_la_bitacora_falla_el_token_tampoco_persiste(fabrica, estudiante, monkeypatch):
    """Sin la fila no hay token: las dos escrituras se confirman juntas o no se confirma ninguna."""
    uid, correo = estudiante

    async def falla(db, **_):
        raise RuntimeError("la bitácora no se pudo escribir")

    monkeypatch.setattr(auth_service, "audit_log_action", falla)

    async with fabrica() as db:
        with pytest.raises(RuntimeError):
            await AuthService(UserRepository(db), PasswordResetRepository(db)).forgot_password(correo)

    async with fabrica() as db:
        tokens = await db.scalar(
            select(func.count()).select_from(PasswordResetToken).where(PasswordResetToken.user_id == uid)
        )
    assert tokens == 0, "quedó un token confirmado de una petición que no se registró"
