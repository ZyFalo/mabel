"""La pestaña Rendimiento (antes «Técnica»): la latencia y las fichas, sin el saludo.

Movida tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import Float, cast, func, select

from app.models.message import Message, no_es_un_saludo
from app.models.session import Session as SessionModel
from app.models.user import User
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _bogota_day_trunc,
    _date_range,
    _date_str,
    _to_dt,
)


class MetricasDeRendimiento(SuperficieDeMetricas):
    # -----------------------------------------------------------------------
    # Tab C — Tecnicas
    # -----------------------------------------------------------------------

    async def metrics_technical(
        self,
        from_date: date | None,
        to_date: date | None,
        cohort: str | None = None,
    ) -> dict[str, Any]:
        # RESEARCH SURFACE — latency percentiles + token usage are
        # thesis-tracked technical KPIs. We always join Message →
        # SessionModel so we can filter by SessionModel.user_id against
        # research-eligible ids (Message itself has no user_id column).
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        eligible_user_filter = await self.eligibility.research_user_id_filter(SessionModel.user_id)

        def _apply_msg_cohort(stmt):
            # ALWAYS join through SessionModel (required for the
            # eligibility filter) + apply the research scope. Adds the
            # optional cohort filter on top.
            stmt = stmt.join(SessionModel, Message.session_id == SessionModel.id).where(eligible_user_filter)
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
            return stmt

        # Latency percentiles per day (assistant messages, Bogotá-day buckets).
        # Sin el saludo, en los percentiles y en los dos recuentos de los
        # turnos bajo 20 s (`no_es_un_saludo`).
        day_col = _bogota_day_trunc(Message.created_at).label("day")
        latency_filter = (
            Message.role == "assistant",
            Message.latency_ms.is_not(None),
            Message.created_at >= from_dt,
            Message.created_at <= to_dt,
            no_es_un_saludo(),
        )
        latency_float = cast(Message.latency_ms, Float)
        p50 = func.percentile_cont(0.5).within_group(latency_float.asc()).label("p50")
        p95 = func.percentile_cont(0.95).within_group(latency_float.asc()).label("p95")
        p99 = func.percentile_cont(0.99).within_group(latency_float.asc()).label("p99")

        percentiles_stmt = select(day_col, p50, p95, p99).where(*latency_filter).group_by(day_col).order_by(day_col)
        percentiles_stmt = _apply_msg_cohort(percentiles_stmt)
        percentiles_result = await self.db.execute(percentiles_stmt)
        latency_percentiles_per_day = [
            {
                "date": _date_str(d),
                "p50": float(v50) if v50 is not None else None,
                "p95": float(v95) if v95 is not None else None,
                "p99": float(v99) if v99 is not None else None,
            }
            for d, v50, v95, v99 in percentiles_result.all()
        ]

        # Pct turns under 20s
        total_turns_stmt = select(func.count()).select_from(Message).where(*latency_filter)
        under_20s_stmt = select(func.count()).select_from(Message).where(*latency_filter, Message.latency_ms < 20000)
        total_turns_stmt = _apply_msg_cohort(total_turns_stmt)
        under_20s_stmt = _apply_msg_cohort(under_20s_stmt)
        total_turns = int((await self.db.execute(total_turns_stmt)).scalar_one())
        under_20s = int((await self.db.execute(under_20s_stmt)).scalar_one())
        pct_turns_under_20s = (under_20s / total_turns * 100.0) if total_turns > 0 else 0.0

        # Tokens per day (assistant messages — completion + matching prompt, Bogotá)
        token_day_col = _bogota_day_trunc(Message.created_at).label("day")
        tokens_stmt = (
            select(
                token_day_col,
                func.coalesce(func.sum(Message.tokens_prompt), 0).label("prompt_tokens"),
                func.coalesce(func.sum(Message.tokens_completion), 0).label("completion_tokens"),
            )
            .where(
                Message.created_at >= from_dt,
                Message.created_at <= to_dt,
            )
            .group_by(token_day_col)
            .order_by(token_day_col)
        )
        tokens_stmt = _apply_msg_cohort(tokens_stmt)
        tokens_result = await self.db.execute(tokens_stmt)
        tokens_per_day = []
        for d, p, c in tokens_result.all():
            tokens_per_day.append(
                {
                    "date": _date_str(d),
                    "prompt_tokens": int(p),
                    "completion_tokens": int(c),
                }
            )

        return {
            "latency_percentiles_per_day": latency_percentiles_per_day,
            "pct_turns_under_20s": round(pct_turns_under_20s, 2),
            "tokens_per_day": tokens_per_day,
        }
