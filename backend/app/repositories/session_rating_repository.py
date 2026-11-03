"""Acceso a `session_ratings`: la valoración de una conversación por su dueño (1 a 5 corazones)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.session_rating import SessionRating


class SessionRatingRepository:
    """Lee y escribe valoraciones. Ningún método confirma (D-12): lo hace `SessionRatingService`."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_for_user(self, session_id: uuid.UUID, user_id: uuid.UUID) -> SessionRating | None:
        """La valoración que esta persona dio a esta conversación, o `None` si nunca la valoró."""
        result = await self.db.execute(
            select(SessionRating).where(
                SessionRating.session_id == session_id,
                SessionRating.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def create(self, session_id: uuid.UUID, user_id: uuid.UUID, rating: int) -> SessionRating:
        """La primera valoración. Sin commit (D-12)."""
        fila = SessionRating(session_id=session_id, user_id=user_id, rating=rating)
        self.db.add(fila)
        await self.db.flush()
        return fila

    async def update_rating(self, fila: SessionRating, rating: int) -> SessionRating:
        """Cambia el valor y `updated_at`, también si el valor es el mismo (como siempre). Sin commit (D-12)."""
        fila.rating = rating
        fila.updated_at = datetime.now(UTC)
        await self.db.flush()
        return fila
