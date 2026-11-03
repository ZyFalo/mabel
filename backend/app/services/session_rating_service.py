"""La valoración de una conversación (los corazones, 1 a 5): solo su dueño la ve y la escribe.

Hasta el 2026-11-03 esto vivía dentro de las rutas de `session_router.py`, con el
SQL y la comprobación de propiedad en el handler y sin ninguna prueba (A-3 del
cambio `capas-y-transacciones`). Las pruebas por HTTP de
`tests/test_valoracion_de_sesiones.py` se escribieron antes del traslado y
fijan el mismo comportamiento.

La valoración alimenta la Satisfacción del panel (Bienestar y el Resumen), que
solo cuenta a quien consintió la investigación.
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.centinelas import ACCESS_DENIED, SESSION_NOT_FOUND
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.repositories.session_rating_repository import SessionRatingRepository
from app.repositories.session_repository import SessionRepository
from app.services.audit_service import audit_log_action


class SessionRatingService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.session_repo = SessionRepository(db)
        self.rating_repo = SessionRatingRepository(db)

    async def get_rating(self, session_id: uuid.UUID, user_id: uuid.UUID) -> SessionRating | None:
        """La valoración de esta persona para su conversación, o `None` si nunca la valoró."""
        await self._sesion_propia(session_id, user_id)
        return await self.rating_repo.get_for_user(session_id, user_id)

    async def rate(self, session_id: uuid.UUID, user_id: uuid.UUID, rating: int, *, ip: str | None) -> SessionRating:
        """Crea la valoración o cambia su valor, y la confirma con su rastro en una sola transacción.

        Una sola fila por persona y conversación (`UNIQUE(session_id, user_id)`):
        la segunda vez cambia el valor sin duplicar. Funciona en conversaciones
        activas y terminadas, porque el estudiante puede ajustar su valoración al
        releer la conversación.

        La escritura es un `INSERT … ON CONFLICT DO UPDATE` (`SessionRatingRepository.upsert`),
        no «leer y, si no hay, insertar»: dos primeras valoraciones a la vez
        —un doble clic en los corazones— terminan las dos bien, con la última como
        valor, y no la segunda con un 500 (hallazgo 2 de la revisión de código de
        `capas-y-transacciones`, 2026-11-03). El valor anterior se lee antes, solo
        para la bitácora: si dos primeras valoraciones llegan juntas, la segunda no
        ve lo que escribió la primera y su fila dice `previous_rating: null`.

        La bitácora recibe `session_rated` con el valor anterior solo si el valor
        cambia: la interfaz puede repetir el `PUT` con el mismo número, y esas
        repeticiones no son acciones. La valoración y su fila se confirman con un
        único `commit()`, después de la bitácora (D-12).
        """
        await self._sesion_propia(session_id, user_id)
        existente = await self.rating_repo.get_for_user(session_id, user_id)
        # Antes del `upsert`: `populate_existing` actualiza esta misma fila en memoria.
        anterior = existente.rating if existente is not None else None
        fila = await self.rating_repo.upsert(session_id, user_id, rating)

        if anterior != rating:
            await audit_log_action(
                self.db,
                actor_id=user_id,
                actor_role="student",
                action="session_rated",
                target_type="session",
                target_id=session_id,
                details={"rating": rating, "previous_rating": anterior},
                ip=ip,
            )

        await self.db.commit()
        await self.db.refresh(fila)
        return fila

    async def _sesion_propia(self, session_id: uuid.UUID, user_id: uuid.UUID) -> Session:
        """La conversación, si es de esta persona. Una oculta también: se valora igual que una visible."""
        sesion = await self.session_repo.get_by_id(session_id, include_hidden=True)
        if sesion is None:
            raise ValueError(SESSION_NOT_FOUND)
        if sesion.user_id != user_id:
            raise ValueError(ACCESS_DENIED)
        return sesion
