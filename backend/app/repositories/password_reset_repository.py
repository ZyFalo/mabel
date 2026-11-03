import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.password_reset_token import PasswordResetToken


class PasswordResetRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, user_id: uuid.UUID, token_hash: str, expires_at: datetime) -> PasswordResetToken:
        """Guarda el enlace de recuperación. Sin commit (D-12, desde el 2026-11-03).

        `AuthService.forgot_password` lo confirma él mismo ANTES de enviar el
        correo, para que ningún enlace salga con un token que no existe. Hasta
        esa fecha confirmaba aquí, a escondidas del servicio (A-4).
        """
        token = PasswordResetToken(user_id=user_id, token_hash=token_hash, expires_at=expires_at)
        self.db.add(token)
        await self.db.flush()
        await self.db.refresh(token)
        return token

    async def get_by_token_hash(self, token_hash: str) -> PasswordResetToken | None:
        result = await self.db.execute(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == token_hash,
                PasswordResetToken.used_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def mark_used(self, token_id: uuid.UUID) -> None:
        # NO commit aquí (D-12 atomicity, 2026-05-24): el caller
        # (auth_router.reset_password) emite audit_log_action y hace commit
        # final para que el used_at update y el audit queden en la misma TX.
        # Antes commiteaba aquí y el audit quedaba en otra TX (no atómico).
        result = await self.db.execute(select(PasswordResetToken).where(PasswordResetToken.id == token_id))
        token = result.scalar_one_or_none()
        if token:
            token.used_at = datetime.now(UTC)
            await self.db.flush()

    async def anular_los_abiertos(self, user_id: uuid.UUID) -> None:
        """Da por usados todos los enlaces sin usar de una cuenta. Sin commit (D-12).

        Lo llaman `AuthService.reset_password`, cuando un enlace ya sirvió, y
        el cambio de rol, cuando se le retira la revisión clínica a una cuenta
        (cambio `alcances-del-admin`, 2026-10-17). Hasta entonces cada enlace
        valía por su cuenta hasta caducar: el de 72 horas del alta seguía
        abriendo después de que la persona eligiera su contraseña con otro
        enlace, o de que se le retirara el rol.
        """
        await self.db.execute(
            update(PasswordResetToken)
            .where(PasswordResetToken.user_id == user_id, PasswordResetToken.used_at.is_(None))
            .values(used_at=datetime.now(UTC))
        )
