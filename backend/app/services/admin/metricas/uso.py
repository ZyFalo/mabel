"""La pestaña Uso: la participación, solo de quien entra en la tesis.

Movida tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np
from sqlalchemy import func, select

from app.models.message import Message
from app.models.session import Session as SessionModel
from app.models.user import User
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _bogota_day_trunc,
    _date_range,
    _date_str,
    _to_dt,
)


class MetricasDeUso(SuperficieDeMetricas):
    # -----------------------------------------------------------------------
    # Tab A — Uso
    # -----------------------------------------------------------------------

    async def metrics_usage(
        self,
        from_date: date | None,
        to_date: date | None,
        cohort: str | None = None,
    ) -> dict[str, Any]:
        # RESEARCH SURFACE — Tab A "Uso" describes participation patterns
        # used in the thesis chapter. All four sub-aggregates restrict to
        # research-eligible users (see research_eligibility_repository.py).
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        eligible_user_filter = await self.eligibility.research_user_id_filter(SessionModel.user_id)

        # Active users per day (distinct user_id in sessions, Bogotá-day buckets)
        day_col = _bogota_day_trunc(SessionModel.started_at).label("day")
        active_users_stmt = (
            select(day_col, func.count(func.distinct(SessionModel.user_id)).label("count"))
            .where(
                SessionModel.started_at >= from_dt,
                SessionModel.started_at <= to_dt,
                eligible_user_filter,
            )
            .group_by(day_col)
            .order_by(day_col)
        )
        if cohort is not None:
            active_users_stmt = active_users_stmt.join(User, SessionModel.user_id == User.id).where(
                User.cohort == cohort
            )
        active_users_result = await self.db.execute(active_users_stmt)
        active_users_per_day = [{"date": _date_str(d), "count": int(c)} for d, c in active_users_result.all()]

        # Sessions per user distribution
        per_user_stmt = (
            select(SessionModel.user_id, func.count().label("count"))
            .where(
                SessionModel.started_at >= from_dt,
                SessionModel.started_at <= to_dt,
                eligible_user_filter,
            )
            .group_by(SessionModel.user_id)
        )
        if cohort is not None:
            per_user_stmt = per_user_stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        per_user_result = await self.db.execute(per_user_stmt)
        buckets = {"1-2": 0, "3-5": 0, "6-10": 0, "10+": 0}
        for _, count in per_user_result.all():
            c = int(count)
            if c <= 2:
                buckets["1-2"] += 1
            elif c <= 5:
                buckets["3-5"] += 1
            elif c <= 10:
                buckets["6-10"] += 1
            else:
                buckets["10+"] += 1

        # Avg messages per session
        msg_stmt = (
            select(func.count().label("c"))
            .select_from(Message)
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(
                SessionModel.started_at >= from_dt,
                SessionModel.started_at <= to_dt,
                eligible_user_filter,
            )
            .group_by(Message.session_id)
        )
        if cohort is not None:
            msg_stmt = msg_stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        msg_result = await self.db.execute(msg_stmt)
        counts = [int(c) for (c,) in msg_result.all()]
        avg_messages_per_session = float(np.mean(counts)) if counts else 0.0

        # Avg session duration (only ended sessions)
        duration_stmt = select(
            func.avg(func.extract("epoch", SessionModel.ended_at - SessionModel.started_at) / 60.0)
        ).where(
            SessionModel.started_at >= from_dt,
            SessionModel.started_at <= to_dt,
            SessionModel.ended_at.is_not(None),
            eligible_user_filter,
        )
        if cohort is not None:
            duration_stmt = duration_stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        duration_result = await self.db.execute(duration_stmt)
        duration_raw = duration_result.scalar()
        avg_session_duration_minutes = float(duration_raw) if duration_raw is not None else 0.0

        # Serialise `buckets` (dict) into the contract the frontend expects:
        # a list of {bucket, count} ordered as defined above. Frontend calls
        # `.map(...)` on it; passing the dict caused
        # "data.sessions_per_user_distribution.map is not a function".
        # Order is preserved by iterating the original dict (Python 3.7+
        # preserves insertion order).
        sessions_per_user_distribution = [{"bucket": bucket, "count": count} for bucket, count in buckets.items()]

        return {
            "active_users_per_day": active_users_per_day,
            "sessions_per_user_distribution": sessions_per_user_distribution,
            "avg_messages_per_session": round(avg_messages_per_session, 2),
            "avg_session_duration_minutes": round(avg_session_duration_minutes, 2),
        }
