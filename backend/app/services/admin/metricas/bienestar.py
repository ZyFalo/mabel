"""La pestaña Bienestar: solo la Satisfacción (los corazones), sin el check-in (decisión 35).

Movida tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import func, select

from app.models.user import User
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _date_range,
    _to_dt,
)


class MetricasDeBienestar(SuperficieDeMetricas):
    # -----------------------------------------------------------------------
    # Tab B — Bienestar
    # -----------------------------------------------------------------------

    async def metrics_wellbeing(
        self,
        from_date: date | None,
        to_date: date | None,
        cohort: str | None = None,
    ) -> dict[str, Any]:
        """Pestaña Bienestar: solo la Satisfacción (los corazones).

        Hasta el 2026-10-17 traía además el check-in: medias por día del
        ánimo, la energía, el agobio, la compañía y el sueño, la calidad del
        sueño, las preocupaciones por semana y el resumen del ánimo. Con un
        grupo de una persona, o un día de un solo check-in, eran los valores
        de una persona con nombre, y el PO decidió sacarlo del panel (cambio
        `alcances-del-admin`, decisión 35). Ver el docstring del módulo.
        """
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        return {
            # Rating de corazones post-sesion (mig 011) — agregación
            # cohorte-wide. Devuelve None si nadie ha calificado en el
            # rango; el frontend debe mostrar empty-state apropiado.
            "session_rating_summary": await self._session_rating_summary(from_dt, to_dt, cohort),
        }

    async def _session_rating_summary(
        self,
        from_dt,
        to_dt,
        cohort: str | None,
    ) -> dict:
        """Promedio + distribución de calificaciones de sesión (corazones 1-5)
        en el rango. Filtrado a usuarios research-eligibles, como el resto
        de las métricas de investigación — sesiones fuera del estudio no
        cuentan.

        Devuelve `{ "mean": float|None, "count": int, "distribution":
        [{"rating": 1-5, "count": N}, ...] }`. Si no hay ratings en
        el rango, mean=None y count=0 (distribution=[]).
        """
        from app.models.session_rating import SessionRating

        eligible_user_filter = await self.eligibility.research_user_id_filter(SessionRating.user_id)
        base_filters = (
            SessionRating.created_at >= from_dt,
            SessionRating.created_at <= to_dt,
            eligible_user_filter,
        )

        def _apply_cohort_rating(stmt):
            if cohort is None:
                return stmt
            return stmt.join(User, SessionRating.user_id == User.id).where(User.cohort == cohort)

        # Promedio + count global
        agg_stmt = select(
            func.avg(SessionRating.rating).label("mean"),
            func.count().label("count"),
        ).where(*base_filters)
        agg_stmt = _apply_cohort_rating(agg_stmt)
        agg_row = (await self.db.execute(agg_stmt)).one()

        # Distribución por valor 1-5
        dist_stmt = (
            select(SessionRating.rating, func.count().label("count"))
            .where(*base_filters)
            .group_by(SessionRating.rating)
            .order_by(SessionRating.rating)
        )
        dist_stmt = _apply_cohort_rating(dist_stmt)
        dist_result = await self.db.execute(dist_stmt)
        distribution = [{"rating": int(r), "count": int(c)} for r, c in dist_result.all()]

        return {
            "mean": float(agg_row.mean) if agg_row.mean is not None else None,
            "count": int(agg_row.count or 0),
            "distribution": distribution,
        }
