"""Repositorio de valoraciones de empatía — fase 8.1, capacidad 3 (research-analytics-backend).

Agregados de `empathy_ratings` para la pestaña «Estudio» de Métricas. Por
D-06, la empatía vive en `empathy_ratings` (una fila por mensaje y
evaluador), no en `survey_responses`.

Solo queda `stats()`, que exige la lista de ids elegibles para
investigación. La cola de valoración y sus cinco métodos (`create`,
`list_unrated_messages`, `count_unrated_messages`, `list_by_filters` y
`get_by_id`) se retiraron el 2026-09-26 (cambio `limpieza-previa`): no los
llamaba nadie desde que se retiró la cola (2026-09-13), y dos consultaban sin
el filtro de elegibilidad. Las filas las escribe la importación de
instrumentos (`study_import_service.py`) con el modelo, y
`tests/test_datos_de_investigacion.py` falla si una lectura nueva de esta
tabla no aplica el filtro.

Los métodos son asíncronos y NO hacen commit (D-12): la transacción la
maneja quien llama.
"""

from __future__ import annotations

import uuid

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.empathy_rating import EmpathyRating
from app.models.message import Message
from app.models.session import Session as SessionModel
from app.models.user import User


class EmpathyRatingRepository:
    """Data access for the `empathy_ratings` table."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    # -------------------------------------------------------------------- stats
    async def stats(
        self,
        *,
        eligible_user_ids: list[uuid.UUID],
        cohort: str | None = None,
    ) -> dict:
        """Aggregate stats over all ratings.

        Returns shape:
            {
              "n": int,
              "mean": float | None,
              "distribution": [{"bucket": "1".."5", "count": int}],
              "pct_4_or_above": float | None,
            }

        ``eligible_user_ids`` is REQUIRED (fail-secure). ``cohort`` is
        optional. Both filter the message author via the JOIN chain
        ``empathy_ratings → messages → sessions → users``.
        """
        # Eligibility is always applied → always join the chain.
        def _attach_chain(stmt):
            """Apply the join chain + filters once for any aggregate."""
            stmt = (
                stmt.join(Message, EmpathyRating.message_id == Message.id)
                .join(SessionModel, Message.session_id == SessionModel.id)
                .where(SessionModel.user_id.in_(eligible_user_ids))
            )
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(
                    User.cohort == cohort
                )
            return stmt

        # Aggregate: n, mean, count(score>=4)
        agg_stmt = select(
            func.count(EmpathyRating.id).label("n"),
            func.avg(EmpathyRating.score).label("mean"),
            func.sum(case((EmpathyRating.score >= 4, 1), else_=0)).label("ge4"),
        )
        agg_stmt = _attach_chain(agg_stmt)

        agg_row = (await self.db.execute(agg_stmt)).one()
        n = int(agg_row.n or 0)
        mean_raw = agg_row.mean
        ge4 = int(agg_row.ge4 or 0)

        # Distribution per score 1..5
        dist_stmt = select(EmpathyRating.score, func.count(EmpathyRating.id))
        dist_stmt = _attach_chain(dist_stmt)
        dist_stmt = dist_stmt.group_by(EmpathyRating.score)

        dist_rows = (await self.db.execute(dist_stmt)).all()
        counts_by_score: dict[int, int] = {int(s): int(c) for s, c in dist_rows}
        distribution = [
            {"bucket": str(score), "count": counts_by_score.get(score, 0)}
            for score in range(1, 6)
        ]

        if n == 0:
            return {
                "n": 0,
                "mean": None,
                "distribution": distribution,
                "pct_4_or_above": None,
            }

        mean = float(mean_raw) if mean_raw is not None else None
        pct_4_or_above = round((ge4 / n) * 100.0, 2)

        return {
            "n": n,
            "mean": mean,
            "distribution": distribution,
            "pct_4_or_above": pct_4_or_above,
        }
