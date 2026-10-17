"""Usar un enlace para elegir contraseña cierra los demás de la cuenta, con filas de verdad.

Lo que la prueba sin base no puede ver: que el `UPDATE` de
`PasswordResetRepository.anular_los_abiertos` alcanza a los enlaces abiertos de
esa cuenta y a ninguno de otra. Desde el 2026-10-17 (cambio
`alcances-del-admin`) el alta de revisión clínica manda un enlace de 72 horas;
antes de esto seguía abriendo aunque la persona hubiera elegido su contraseña
con otro. Ver `tests/test_alta_de_revision_clinica.py`.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, select

from app.models.password_reset_token import PasswordResetToken
from app.models.user import User
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import ResetPasswordRequest
from app.services.auth_service import AuthService, nuevo_token_de_contrasena

pytestmark = pytest.mark.postgres


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="clinical_reviewer",
    )


async def test_usar_un_enlace_cierra_los_demas_de_la_cuenta(fabrica, monkeypatch):
    # bcrypt de verdad, pero rápido: lo que se prueba es qué enlaces quedan abiertos.
    monkeypatch.setattr(AuthService, "hash_password", staticmethod(lambda clave: "hash-de-prueba"))
    laura, otra = _persona(), _persona()
    (crudo_del_alta, hash_del_alta), (crudo_de_recuperacion, hash_de_recuperacion) = (
        nuevo_token_de_contrasena(),
        nuevo_token_de_contrasena(),
    )
    _, hash_de_otra = nuevo_token_de_contrasena()
    ahora = datetime.now(UTC)
    enlaces = [
        PasswordResetToken(user_id=laura.id, token_hash=hash_del_alta, expires_at=ahora + timedelta(hours=72)),
        PasswordResetToken(user_id=laura.id, token_hash=hash_de_recuperacion, expires_at=ahora + timedelta(hours=1)),
        PasswordResetToken(user_id=otra.id, token_hash=hash_de_otra, expires_at=ahora + timedelta(hours=1)),
    ]
    async with fabrica() as db:
        db.add_all([laura, otra])
        await db.flush()
        db.add_all(enlaces)
        await db.commit()

    try:
        async with fabrica() as db:
            servicio = AuthService(UserRepository(db), PasswordResetRepository(db))
            await servicio.reset_password(
                ResetPasswordRequest(token=crudo_de_recuperacion, new_password="Revisora#2026")
            )
            await db.commit()

        async with fabrica() as db:
            usados = {
                fila.token_hash: fila.used_at is not None
                for fila in (
                    await db.execute(
                        select(PasswordResetToken).where(PasswordResetToken.user_id.in_([laura.id, otra.id]))
                    )
                ).scalars()
            }
            # El del alta ya no abre: la recuperación da «Token inválido».
            validacion = await AuthService(UserRepository(db), PasswordResetRepository(db)).validate_reset_token(
                crudo_del_alta
            )
    finally:
        async with fabrica() as db:
            await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id.in_([laura.id, otra.id])))
            await db.execute(delete(User).where(User.id.in_([laura.id, otra.id])))
            await db.commit()

    assert usados[hash_de_otra] is False, "se cerró el enlace de otra cuenta"
    assert usados == {hash_de_recuperacion: True, hash_del_alta: True, hash_de_otra: False}
    assert validacion.valid is False
