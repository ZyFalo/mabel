"""Acceso a `session_ratings`: la valoración de una conversación por su dueño (1 a 5 corazones)."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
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

    async def upsert(self, session_id: uuid.UUID, user_id: uuid.UUID, rating: int) -> SessionRating:
        """Crea la valoración o cambia su valor, en UNA sentencia. Sin commit (D-12).

        `INSERT … ON CONFLICT (session_id, user_id) DO UPDATE … RETURNING`: la
        primera vez inserta; las siguientes cambian `rating` y `updated_at` de la
        misma fila (`updated_at` se mueve también si el valor es el mismo, como
        siempre). Antes eran dos pasos, «leer y, si no hay, insertar», y dos
        primeras valoraciones a la vez —un doble clic en los corazones, o dos
        pestañas— leían ambas «no hay», y la segunda chocaba con
        `uq_session_ratings_session_user`: un 500 (hallazgo 2 de la revisión de
        código de `capas-y-transacciones`, 2026-11-03). `populate_existing`: si la
        fila ya estaba cargada en la sesión (`get_for_user`), se refresca con lo que
        devuelve la base, sin crear un segundo objeto.
        """
        insercion = pg_insert(SessionRating).values(session_id=session_id, user_id=user_id, rating=rating)
        sentencia = (
            insercion.on_conflict_do_update(
                index_elements=[SessionRating.session_id, SessionRating.user_id],
                set_={"rating": insercion.excluded.rating, "updated_at": func.now()},
            )
            .returning(SessionRating)
            .execution_options(populate_existing=True)
        )
        resultado = await self.db.execute(sentencia)
        return resultado.scalar_one()
