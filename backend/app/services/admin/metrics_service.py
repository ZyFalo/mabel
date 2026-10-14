"""Admin Metrics service — Capability 4 (admin-metrics) + Fase 8.1 (research).

Aggregations for dashboard KPIs and 5 metrics tabs (Uso, Bienestar, Tecnicas,
Seguridad, Estudio). Implements D-11 (raw SQL aggregations, no caching),
D-03 (never serialize messages.content), D-08 (CSV anonymization).

Statistics computed with numpy + scipy (Fase 8.1). Per D-05, paired pre/post
comparisons use Shapiro-Wilk to decide between paired t-test
(``scipy.stats.ttest_rel``) and Wilcoxon signed-rank (``scipy.stats.wilcoxon``).
If ``n_paired < 10`` the inferential block is skipped and nulls are returned.

Per D-06, empathy_distribution and pct_empathy_4_or_above are sourced from
``empathy_ratings`` (NOT from survey_responses).
"""

from __future__ import annotations

import math
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, date, datetime, timedelta
from datetime import time as dtime
from typing import Any

import numpy as np
import scipy.stats as scipy_stats
from sqlalchemy import Float, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.anonimizacion import EVENTOS, INVESTIGACION, seudonimo
from app.core.fechas import BOGOTA, ZONA_DE_BOGOTA, dia_de_bogota, dia_de_bogota_sql
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.survey_response import SurveyResponse
from app.models.user import User
from app.repositories.empathy_rating_repository import EmpathyRatingRepository
from app.services.admin.safety_events_service import conversacion_para_el_administrador, extract_severity
from app.services.consent_eligibility import get_research_eligible_user_ids

# Pilot study runs in Bogotá. All admin "today / last 30 days / per-day bucket"
# semantics MUST be anchored to America/Bogota — anchoring to UTC produces a
# 5-hour cutoff bug: events created between 19:00–23:59 hora Bogotá (= 00:00–
# 04:59 UTC next day) get classified into the wrong day, and the "hoy" filter
# loses the last 5 hours of activity. Per the cohort coordinator decision
# this is the canonical timezone for every aggregation surfaced in the
# admin panel.
# La zona es una sola para todo el servidor y vive en `core/fechas.py`: con una
# copia en cada módulo, el día que se ve en la cola, el día que la ordena y el
# día que la filtra podían dejar de ser el mismo sin que nada fallara.
BOGOTA_TZ = BOGOTA
BOGOTA_TZ_NAME = ZONA_DE_BOGOTA




def _utc_now() -> datetime:
    return datetime.now(UTC)


def _bogota_today() -> date:
    """Calendar date 'today' in America/Bogota.

    Using `date.today()` would read the server clock in its local timezone
    (UTC inside Docker / Railway), which is wrong: a request issued at 21:00
    hora Bogotá would set `today` to the NEXT day, losing 5 hours of
    aggregated activity.
    """
    return datetime.now(BOGOTA_TZ).date()


def _date_range(from_date: date | None, to_date: date | None) -> tuple[date, date]:
    """Normalize from/to. Default last 30 days inclusive (Bogotá-anchored)."""
    today = _bogota_today()
    to_d = to_date or today
    from_d = from_date or (to_d - timedelta(days=30))
    if from_d > to_d:
        from_d, to_d = to_d, from_d
    return from_d, to_d


def _to_dt(d: date, end: bool = False) -> datetime:
    """Convert a calendar date to a Bogotá-aware bound for TIMESTAMPTZ queries.

    Before the TZ fix this anchored the bound to UTC, so the "to" bound for
    "today" was 23:59:59 UTC = 18:59:59 hora Bogotá: events between 19:00 and
    23:59 hora Bogotá were silently filtered out. We now anchor to
    `America/Bogota`; asyncpg converts to UTC at the wire boundary, so the
    SQL still compares offset-aware values correctly.

    End-of-day uses `time.max` (23:59:59.999999) in Bogotá, which is
    04:59:59.999999 UTC of the NEXT calendar day.
    """
    t = dtime.max if end else dtime.min
    return datetime.combine(d, t, tzinfo=BOGOTA_TZ)


def _bogota_day_trunc(col):
    """`date_trunc('day', col AT TIME ZONE 'America/Bogota')` for daily bucketing.

    Postgres `date_trunc('day', tstz_col)` truncates by UTC day. To get
    Bogotá-aligned daily buckets (so 21:00 hora Bogotá doesn't roll into the
    next day) we shift to local time first. The result is a naive timestamp
    representing the Bogotá-local start-of-day, which `_date_str` formats
    as YYYY-MM-DD without further conversion.

    La expresión vive en `core/fechas.py`: es la misma con la que el
    repositorio ordena la cola de eventos.
    """
    return dia_de_bogota_sql(col)


def _bogota_week_trunc(col):
    """Same as `_bogota_day_trunc` but truncates to ISO week (Mon)."""
    return func.date_trunc("week", func.timezone(BOGOTA_TZ_NAME, col))


def _bogota_date_of(col):
    """`(col AT TIME ZONE 'America/Bogota')::date` — for equality with a date.

    Used by KPIs that compare against `_bogota_today()` (e.g. "sessions today").
    Without this, `func.date(SessionModel.started_at)` would extract the UTC
    calendar date and mis-bucket evening Bogotá traffic into tomorrow.
    """
    return func.date(func.timezone(BOGOTA_TZ_NAME, col))


# ---------------------------------------------------------------------------
# Statistics helpers (numpy + scipy)
# ---------------------------------------------------------------------------


def _safe_mean(values: list[float]) -> float | None:
    if not values:
        return None
    return float(np.mean(values))


def _mood_0_10_to_1_5(value: float | None) -> float | None:
    """Mapea un mood persistido (escala 0-10 historica) a la escala
    1-5 del formulario actual de 5 caritas. Mapeo lineal:
        0 → 1   (Muy mal)
        2.5 → 2 (Mal)
        5 → 3   (Neutral)
        7.5 → 4 (Bien)
        10 → 5  (Excelente)

    Los 5 valores discretos del formulario actual (0/2/5/8/10) producen
    1/1.8/3/4.2/5 — no son enteros limpios, pero al promediar a nivel
    cohorte la curva es coherente. Para datos legacy del slider
    continuo, todos los valores caen naturalmente en el rango [1, 5].
    """
    if value is None:
        return None
    clamped = max(0.0, min(10.0, float(value)))
    return round(1 + (clamped / 10.0) * 4, 2)


def _safe_std(values: list[float]) -> float | None:
    if len(values) < 2:
        return None
    return float(np.std(values, ddof=1))


def _ci95(values: list[float]) -> tuple[float | None, float | None]:
    """95% CI for the mean using Student's t-distribution.

    The previous implementation used the normal approximation (z=1.96) which
    is only valid for large n (rule of thumb n >= 30). For the pilot dataset
    (typically n=3..15 check-ins per cohort), z-based CIs are artificially
    narrow and frequently produce values outside the possible range
    (e.g. mood 0-10 yielding "[-3.2, 9.9]"). Student's t with df=n-1 is the
    statistically correct choice for small samples drawn from a roughly
    normal distribution.
    """
    n = len(values)
    if n < 2:
        return None, None
    mean = float(np.mean(values))
    std = float(np.std(values, ddof=1))
    sem = std / math.sqrt(n)
    # Two-tailed 95% critical value, df = n-1.
    t_crit = float(scipy_stats.t.ppf(0.975, df=n - 1))
    return mean - t_crit * sem, mean + t_crit * sem


def _compute_paired_block(
    pairs: list[tuple[float, float]],
    n_excluded: int,
    group_label: str = "all",
) -> dict[str, Any] | None:
    """Compute the wellbeing pre/post comparison entry per D-05.

    Returns ``None`` if there is no data at all (no users with pre or post).
    Otherwise returns a dict with keys: group, n_paired, n_excluded, mean_pre,
    mean_post, diff, cohens_d, p_value, test_used, shapiro_p, test_skipped_reason.
    """
    n_paired = len(pairs)
    if n_paired == 0 and n_excluded == 0:
        return None

    base: dict[str, Any] = {
        "group": group_label,
        "n_paired": n_paired,
        "n_excluded": n_excluded,
        "mean_pre": None,
        "mean_post": None,
        "diff": None,
        "cohens_d": None,
        "p_value": None,
        "test_used": None,
        "shapiro_p": None,
        "test_skipped_reason": None,
    }

    if n_paired == 0:
        base["test_skipped_reason"] = "n_paired < 10"
        return base

    pre = np.array([p for p, _ in pairs], dtype=float)
    post = np.array([q for _, q in pairs], dtype=float)
    diffs = post - pre

    mean_pre = float(np.mean(pre))
    mean_post = float(np.mean(post))
    base["mean_pre"] = mean_pre
    base["mean_post"] = mean_post
    base["diff"] = float(mean_post - mean_pre)

    if n_paired < 10:
        base["test_skipped_reason"] = "n_paired < 10"
        return base

    # Shapiro-Wilk on diffs
    try:
        shapiro_res = scipy_stats.shapiro(diffs)
        shapiro_p = float(shapiro_res.pvalue)
    except Exception:
        shapiro_p = None
    base["shapiro_p"] = shapiro_p

    sd_diffs = float(np.std(diffs, ddof=1))
    if sd_diffs == 0.0:
        # All differences identical — neither test is meaningful.
        base["test_used"] = None
        base["test_skipped_reason"] = "zero_variance"
        return base

    cohens_d = float(np.mean(diffs) / sd_diffs)

    if shapiro_p is not None and shapiro_p < 0.05:
        test_used = "wilcoxon"
        try:
            wilcoxon_res = scipy_stats.wilcoxon(diffs)
            p_value = float(wilcoxon_res.pvalue)
        except ValueError:
            # scipy raises if all diffs are zero — guarded above, but keep safe.
            p_value = None
    else:
        test_used = "paired_t"
        try:
            ttest_res = scipy_stats.ttest_rel(post, pre)
            p_value = float(ttest_res.pvalue)
        except Exception:
            p_value = None

    base["cohens_d"] = cohens_d
    base["p_value"] = p_value
    base["test_used"] = test_used
    return base


def _bucket_score(values: list[float], edges: list[tuple[float, float]], labels: list[str]) -> list[dict]:
    """Bucket scores into [low, high) intervals (last bucket is inclusive)."""
    out = []
    for (lo, hi), label in zip(edges, labels, strict=False):
        count = sum(1 for v in values if (lo <= v < hi) or (label == labels[-1] and v == hi))
        out.append({"bucket": label, "count": count})
    return out


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


class AdminMetricsService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        # Lazy cache of research-eligible user_ids for the current request.
        # We resolve it once (single SQL roundtrip) and re-use across
        # every method that pulls research/analytics data, so a single
        # dashboard load doesn't fire 10× the same eligibility query.
        # ``None`` means "not yet loaded"; an empty list means "no
        # eligible users" and is intentionally distinct from "not yet
        # loaded" so we can short-circuit correctly.
        self._eligible_ids_cache: list[uuid.UUID] | None = None

    async def _research_eligible_ids(self) -> list[uuid.UUID]:
        """Lazy-load and cache the research-eligible user_id list."""
        if self._eligible_ids_cache is None:
            self._eligible_ids_cache = await get_research_eligible_user_ids(self.db)
        return self._eligible_ids_cache

    async def research_user_id_filter(self, user_id_col):
        """Return an ``in_`` predicate against any user_id column.

        Lets callers without a ``User`` join still apply the eligibility
        constraint (e.g. queries on ``SessionModel`` that only need
        ``SessionModel.user_id``). Same empty-list semantics.
        """
        ids = await self._research_eligible_ids()
        return user_id_col.in_(ids)

    # -----------------------------------------------------------------------
    # Dashboard
    # -----------------------------------------------------------------------

    async def dashboard_kpis(self, cohort: str | None = None) -> dict[str, Any]:
        now = _utc_now()
        today = _bogota_today()
        # Calendar-day windows (anchored to Bogotá midnight) for series
        # bucketed by `_bogota_day_trunc` — keeps the leftmost daily bar
        # full instead of partial.
        week_ago = _bogota_window_start(7)
        thirty_days_ago = _bogota_window_start(30)
        fourteen_days_ago = _bogota_window_start(14)

        # KPI: total active users
        total_users_stmt = select(func.count()).select_from(User).where(User.deleted_at.is_(None))
        if cohort is not None:
            total_users_stmt = total_users_stmt.where(User.cohort == cohort)
        total_users = await self._scalar(total_users_stmt)

        # KPI: new users this week
        new_week_stmt = (
            select(func.count()).select_from(User).where(User.deleted_at.is_(None), User.created_at >= week_ago)
        )
        if cohort is not None:
            new_week_stmt = new_week_stmt.where(User.cohort == cohort)
        users_new_this_week = await self._scalar(new_week_stmt)

        # KPI: sessions today (by Bogotá-local date of started_at)
        sessions_today_stmt = (
            select(func.count()).select_from(SessionModel).where(_bogota_date_of(SessionModel.started_at) == today)
        )
        if cohort is not None:
            sessions_today_stmt = sessions_today_stmt.join(User, SessionModel.user_id == User.id).where(
                User.cohort == cohort
            )
        sessions_today = await self._scalar(sessions_today_stmt)

        # Con grupo, las cifras de seguridad NO se calculan (R2-1, decisión del
        # PO del 2026-09-25). El grupo es texto libre que el administrador
        # asigna de uno en uno: con un grupo de una persona, estas cifras
        # decían qué eventos de riesgo tuvo ese estudiante, la identidad que
        # D-29 le reserva a la revisión clínica. No basta con no mostrarlas:
        # lo que no se consulta no se puede filtrar por descuido más adelante.
        # Las demás cifras sí se siguen filtrando por el grupo.
        safety_hidden = cohort is not None

        # KPI: eventos de seguridad de HOY, por día de Bogotá. Hasta el
        # 2026-10-13 era una ventana móvil de 24 horas (`safety_events_24h`), y
        # una ventana móvil es un reloj: cada evento sale de ella justo 24
        # horas después de ocurrir, así que bastaba volver a pedir el Resumen
        # al día siguiente para saber a qué hora había sido cada uno, la hora
        # que el administrador ya no recibe (cambio `eventos-sin-llaves`). Un
        # día de calendario se vacía entero a medianoche y no dice nada.
        safety_events_today: int | None = None
        # KPI: safety events still ACTIVE (unreviewed). Drives the sidebar
        # badge — must reflect "what needs my attention" not "what happened
        # in the last 24h". An event from 3 days ago that nobody triaged is
        # MORE urgent, not less, and should keep adding to the badge until
        # someone marks it reviewed.
        safety_events_active: int | None = None
        if not safety_hidden:
            # Como rango entre las dos medianoches de Bogotá: las cotas quedan
            # a la vista de la prueba que vigila que ninguna cifra de eventos
            # del Resumen empiece fuera de una medianoche.
            safety_events_today = await self._scalar(
                select(func.count())
                .select_from(SafetyEvent)
                .where(SafetyEvent.created_at >= _to_dt(today), SafetyEvent.created_at <= _to_dt(today, end=True))
            )
            safety_events_active = await self._scalar(
                select(func.count()).select_from(SafetyEvent).where(SafetyEvent.status == "active")
            )

        # KPI: open reports
        reports_pending_stmt = select(func.count()).select_from(MessageReport).where(MessageReport.status == "open")
        if cohort is not None:
            reports_pending_stmt = reports_pending_stmt.join(User, MessageReport.reporter_id == User.id).where(
                User.cohort == cohort
            )
        reports_pending = await self._scalar(reports_pending_stmt)

        # KPI: avg latency over last 30 days (assistant messages only)
        latency_avg_stmt = select(func.avg(Message.latency_ms)).where(
            Message.role == "assistant",
            Message.latency_ms.is_not(None),
            Message.created_at >= thirty_days_ago,
        )
        if cohort is not None:
            latency_avg_stmt = (
                latency_avg_stmt.join(SessionModel, Message.session_id == SessionModel.id)
                .join(User, SessionModel.user_id == User.id)
                .where(User.cohort == cohort)
            )
        latency_result = await self.db.execute(latency_avg_stmt)
        latency_raw = latency_result.scalar()
        latency_avg_ms = int(latency_raw) if latency_raw is not None else 0

        # KPI: SUS average
        sus_scores = await self._sus_scores(cohort=cohort)
        sus_avg = _safe_mean(sus_scores)

        # KPI: rating de corazones promedio (mig 011, 2026-05-23). Es
        # el indicador de satisfaccion subjetivo mas directo: el
        # estudiante mismo califica de 1 a 5 sus sesiones. Se incluye
        # en el dashboard para que el admin vea la salud UX agregada
        # sin tener que entrar al tab Bienestar.
        from app.models.session_rating import SessionRating

        eligible_rating_filter = await self.research_user_id_filter(
            SessionRating.user_id
        )
        rating_avg_stmt = select(
            func.avg(SessionRating.rating), func.count()
        ).where(
            SessionRating.created_at >= thirty_days_ago,
            SessionRating.created_at <= now,
            eligible_rating_filter,
        )
        if cohort is not None:
            rating_avg_stmt = rating_avg_stmt.join(
                User, SessionRating.user_id == User.id
            ).where(User.cohort == cohort)
        rating_row = (await self.db.execute(rating_avg_stmt)).one()
        rating_avg_30d = (
            float(rating_row[0]) if rating_row[0] is not None else None
        )
        rating_count_30d = int(rating_row[1] or 0)

        # Series: sessions per day (last 30d)
        sessions_per_day_30d = await self._sessions_per_day(thirty_days_ago, now, cohort=cohort)

        # Series: mood distribution (last 30d)
        mood_distribution_30d = await self._mood_distribution(thirty_days_ago, now, cohort=cohort)

        # Series: latency per day (last 30d)
        latency_per_day_30d = await self._latency_per_day(thirty_days_ago, now, cohort=cohort)

        # Series de seguridad: solo sin grupo (ver `safety_hidden` arriba).
        safety_events_by_type_30d: list[dict] | None = None
        guardrails_activations_14d: list[dict] | None = None
        last_5_safety_events: list[dict] | None = None
        if not safety_hidden:
            # Series: safety events by type (last 30d)
            safety_events_by_type_30d = await self._safety_events_by_type(thirty_days_ago, now)
            # Series: guardrails activations (last 14d) — event_type 'risk_detected'
            guardrails_activations_14d = await self._guardrails_per_day(
                fourteen_days_ago, now, event_type="risk_detected"
            )
            last_5_safety_events = await self._last_safety_events()

        kpis: dict[str, Any] = {
            "total_users": total_users,
            "users_new_this_week": users_new_this_week,
            "sessions_today": sessions_today,
            "safety_events_today": safety_events_today,
            "safety_events_active": safety_events_active,
            "reports_pending": reports_pending,
            "latency_avg_ms": latency_avg_ms,
            "sus_avg": sus_avg,
            # KPI nuevo 2026-05-23 (mig 011): rating de corazones agregado
            # de los ultimos 30d. None si nadie ha calificado todavia.
            "rating_avg_30d": rating_avg_30d,
            "rating_count_30d": rating_count_30d,
            "sessions_per_day_30d": sessions_per_day_30d,
            "mood_distribution_30d": mood_distribution_30d,
            "latency_per_day_30d": latency_per_day_30d,
            "safety_events_by_type_30d": safety_events_by_type_30d,
            "guardrails_activations_14d": guardrails_activations_14d,
            "last_5_safety_events": last_5_safety_events,
        }
        if safety_hidden:
            # Quien llame a la API con `cohort` sabe por qué llegan nulas.
            kpis["safety_hidden_for_cohort"] = True
        return kpis

    async def _last_safety_events(self) -> list[dict]:
        """Los últimos eventos de seguridad, para el widget del Resumen.

        Last N safety events. We pull 30 (not 5) so the dashboard widget
        has enough rows to group into 5 unique sessions client-side. The
        field name `last_5_safety_events` is preserved for backward compat
        with older frontends; the new "Últimas 5 sesiones" widget groups
        this array by session_id and takes the top 5 sessions by recency.
        Sin parámetro de grupo a propósito (R2-1).

        El Resumen es del administrador, así que cada evento sale como en su
        vista de la cola (cambio `eventos-sin-llaves`, 2026-10-13): el día y no
        la hora, sin conversación si nació de un reporte, y en un orden que
        dentro del día no sigue la hora.
        """
        dia = _bogota_day_trunc(SafetyEvent.created_at)
        last_5_result = await self.db.execute(select(SafetyEvent).order_by(dia.desc(), SafetyEvent.id.desc()).limit(30))
        last_5_safety_events = []
        for ev in last_5_result.scalars().all():
            # Seis campos, y cada uno se lee como en la vista del administrador
            # de la cola: con las mismas tres funciones, no con una lectura
            # propia. `test_el_widget_entrega_estos_seis_campos_y_ninguno_mas`
            # falla si aquí entra otro. `session_id_truncated` es lo que deja
            # agrupar los eventos por conversación en el widget.
            conversacion = conversacion_para_el_administrador(ev)
            dia_del_evento = dia_de_bogota(ev.created_at)
            last_5_safety_events.append(
                {
                    "id": str(ev.id),
                    "event_type": ev.event_type,
                    "severity": extract_severity(ev.payload),
                    "status": ev.status,
                    "created_on": dia_del_evento.isoformat() if dia_del_evento else None,
                    "session_id_truncated": str(conversacion)[:8] if conversacion else None,
                }
            )
        return last_5_safety_events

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
        # research-eligible users (see consent_eligibility.py).
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        eligible_user_filter = await self.research_user_id_filter(SessionModel.user_id)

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

    # -----------------------------------------------------------------------
    # Tab B — Bienestar
    # -----------------------------------------------------------------------

    async def metrics_wellbeing(
        self,
        from_date: date | None,
        to_date: date | None,
        cohort: str | None = None,
    ) -> dict[str, Any]:
        # RESEARCH SURFACE — check-in mood / sleep / focus are core
        # wellbeing variables of the thesis. Restrict every aggregate
        # to research-eligible users (see consent_eligibility.py).
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        eligible_user_filter = await self.research_user_id_filter(SessionModel.user_id)

        # Common filter: only sessions with completed check-in + research-eligible owner
        completed_filter = (
            SessionModel.checkin_completed_at.is_not(None),
            SessionModel.checkin_completed_at >= from_dt,
            SessionModel.checkin_completed_at <= to_dt,
            SessionModel.checkin_payload.is_not(None),
            eligible_user_filter,
        )

        def _apply_cohort(stmt):
            if cohort is None:
                return stmt
            return stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)

        mood_expr = cast(SessionModel.checkin_payload["mood"].astext, Float)
        sleep_expr = cast(SessionModel.checkin_payload["sleep"].astext, Float)
        # MIGRACION 2026-05-23: el formulario nuevo expone 5 caritas
        # (Muy mal/Mal/Neutral/Bien/Excelente). Persistimos 0-10 en BD
        # para compatibilidad con datos legacy del slider antiguo, pero
        # las metricas admin trabajan en escala 1-5 mapeada linealmente.
        # Ver _mood_0_10_to_1_5() abajo.
        # Campos nuevos del check-in 2026-05-23 (energy, stress,
        # loneliness 1-4 + sleep_quality categórico). Todos opcionales:
        # las sesiones legacy con solo {mood, sleep, focus, note} se
        # autoexcluyen porque cast("None".astext, Float) en JSONB no
        # retorna nada y AVG(NULL,...) los ignora limpiamente.
        energy_expr = cast(SessionModel.checkin_payload["energy"].astext, Float)
        stress_expr = cast(SessionModel.checkin_payload["stress"].astext, Float)
        loneliness_expr = cast(SessionModel.checkin_payload["loneliness"].astext, Float)
        sleep_quality_expr = SessionModel.checkin_payload["sleep_quality"].astext
        # `focus_raw` ahora trae el JSON crudo (string o array). El
        # flatten se hace en Python después del fetch porque PostgreSQL
        # jsonb_array_elements_text es set-returning y no compone con
        # CASE WHEN dentro de un SELECT escalar. Volumen esperado del
        # estudio: ~30 estudiantes × 50 sesiones = ~1.5k rows máximo —
        # el flatten in-Python es trivial a esta escala.
        focus_raw_expr = SessionModel.checkin_payload["focus"]

        # Mood per day (mean) — Bogotá-day buckets
        day_col = _bogota_day_trunc(SessionModel.checkin_completed_at).label("day")
        mood_stmt = (
            select(day_col, func.avg(mood_expr).label("mean"))
            .where(*completed_filter)
            .group_by(day_col)
            .order_by(day_col)
        )
        mood_stmt = _apply_cohort(mood_stmt)
        mood_result = await self.db.execute(mood_stmt)
        # Convertimos cada promedio 0-10 → 1-5 al envolver. Los datos
        # legacy y nuevos coexisten en BD; el cliente solo recibe la
        # escala unificada de caritas.
        mood_per_day = [
            {
                "date": _date_str(d),
                "mean": _mood_0_10_to_1_5(float(m)) if m is not None else None,
            }
            for d, m in mood_result.all()
        ]

        # Sleep per day (mean horas)
        sleep_stmt = (
            select(day_col, func.avg(sleep_expr).label("mean"))
            .where(*completed_filter)
            .group_by(day_col)
            .order_by(day_col)
        )
        sleep_stmt = _apply_cohort(sleep_stmt)
        sleep_result = await self.db.execute(sleep_stmt)
        sleep_per_day = [
            {"date": _date_str(d), "mean": float(m) if m is not None else None} for d, m in sleep_result.all()
        ]

        # Energy / Stress / Loneliness per day (mean 1-4) — mismo
        # patrón que mood. Si una serie está vacía (campo no completado
        # por nadie), retorna [] sin romper el dashboard.
        energy_per_day = await self._avg_per_day(
            energy_expr, day_col, completed_filter, _apply_cohort
        )
        stress_per_day = await self._avg_per_day(
            stress_expr, day_col, completed_filter, _apply_cohort
        )
        loneliness_per_day = await self._avg_per_day(
            loneliness_expr, day_col, completed_filter, _apply_cohort
        )

        # Sleep quality distribution (categórico: mal/regular/bien/muy_bien)
        sleep_quality_stmt = (
            select(sleep_quality_expr.label("quality"), func.count().label("count"))
            .where(*completed_filter, sleep_quality_expr.is_not(None))
            .group_by(sleep_quality_expr)
            .order_by(sleep_quality_expr)
        )
        sleep_quality_stmt = _apply_cohort(sleep_quality_stmt)
        sleep_quality_result = await self.db.execute(sleep_quality_stmt)
        sleep_quality_distribution = [
            {"quality": q, "count": int(c)} for q, c in sleep_quality_result.all() if q
        ]

        # Focus distribution per week (Bogotá ISO weeks) — FLATTEN.
        # Acepta sesiones con `focus` como string (legacy pre-2026-05-23
        # cuando era single-select) Y como array (formato actual con
        # multi-select). Cada categoría seleccionada cuenta una vez,
        # de modo que una sesión con focus=["Academico","Social"]
        # incrementa AMBAS categorías por separado en el chart — lo
        # cual es lo que queremos para entender qué áreas pesan más en
        # la cohorte, sin que combinaciones aparezcan como "categoría"
        # nueva (`'["A","B"]'` literal, bug pre-fix).
        week_col = _bogota_week_trunc(SessionModel.checkin_completed_at).label("week")
        focus_stmt = (
            select(week_col, focus_raw_expr.label("focus_raw"))
            .where(*completed_filter)
        )
        focus_stmt = _apply_cohort(focus_stmt)
        focus_result = await self.db.execute(focus_stmt)

        focus_counter: dict[tuple[Any, str], int] = {}
        for week, focus_value in focus_result.all():
            # Normalizar el JSON crudo a lista de items. NULL en BD
            # llega como None aquí (JSONB scalar null se traduce a
            # Python None vía SQLAlchemy + asyncpg).
            if focus_value is None:
                items = ["unknown"]
            elif isinstance(focus_value, list):
                items = [str(x) for x in focus_value if x] or ["unknown"]
            elif isinstance(focus_value, str) and focus_value:
                # Empty string from legacy bug / direct API hit cae a
                # "unknown" para no inflar el chart con una columna
                # sin label (code-review #5, 2026-05-23).
                items = [focus_value]
            else:
                items = ["unknown"]
            for item in items:
                key = (week, item)
                focus_counter[key] = focus_counter.get(key, 0) + 1

        focus_distribution_per_week = sorted(
            [
                {"week": _date_str(w), "focus_category": f, "count": c}
                for (w, f), c in focus_counter.items()
            ],
            key=lambda r: (r["week"], r["focus_category"]),
        )

        # Mood summary (numpy) — convertimos cada observacion a la
        # escala 1-5 ANTES de las estadisticas para que media,
        # mediana, std e IC tengan unidades coherentes con lo que ve
        # el admin (caritas). Si lo hicieramos despues, el cliente
        # tendria que re-interpretar y abriria ambiguedad (una media
        # de "5.5" entre escalas diferentes confunde mas que aclara).
        mood_values_stmt = select(mood_expr).where(*completed_filter)
        mood_values_stmt = _apply_cohort(mood_values_stmt)
        mood_values_result = await self.db.execute(mood_values_stmt)
        mood_values = [
            _mood_0_10_to_1_5(float(v))
            for v in mood_values_result.scalars().all()
            if v is not None
        ]
        # Filtramos None del helper (no deberia ocurrir, defensivo).
        mood_values = [v for v in mood_values if v is not None]
        if mood_values:
            ci_low, ci_high = _ci95(mood_values)
            mood_summary = {
                "mean": float(np.mean(mood_values)),
                "median": float(np.median(mood_values)),
                "std": _safe_std(mood_values),
                "ci95_low": ci_low,
                "ci95_high": ci_high,
                "min": float(np.min(mood_values)),
                "max": float(np.max(mood_values)),
            }
        else:
            mood_summary = {
                "mean": None,
                "median": None,
                "std": None,
                "ci95_low": None,
                "ci95_high": None,
                "min": None,
                "max": None,
            }

        return {
            "mood_per_day": mood_per_day,
            "focus_distribution_per_week": focus_distribution_per_week,
            "sleep_per_day": sleep_per_day,
            "mood_summary": mood_summary,
            # --- Campos nuevos del check-in extendido (2026-05-23) ---
            # Cuatro series añadidas para reflejar las dimensiones
            # nuevas del formulario (energy/stress/loneliness/sleep_quality).
            # El frontend admin puede renderearlas en una sub-tab
            # "Bienestar extendido" o tabs adicionales sin tocar los
            # campos existentes. Cuando no hay datos (campo no
            # completado por nadie), retornan [] — el dashboard debe
            # mostrar empty-state, no error.
            "energy_per_day": energy_per_day,
            "stress_per_day": stress_per_day,
            "loneliness_per_day": loneliness_per_day,
            "sleep_quality_distribution": sleep_quality_distribution,
            # Rating de corazones post-sesion (mig 011) — agregación
            # cohorte-wide. Devuelve None si nadie ha calificado en el
            # rango; el frontend debe mostrar empty-state apropiado.
            "session_rating_summary": await self._session_rating_summary(
                from_dt, to_dt, cohort
            ),
        }

    async def _session_rating_summary(
        self,
        from_dt,
        to_dt,
        cohort: str | None,
    ) -> dict:
        """Promedio + distribución de calificaciones de sesión (corazones 1-5)
        en el rango. Filtrado a usuarios research-eligibles igual que el
        resto de wellbeing — sesiones fuera del estudio no cuentan.

        Devuelve `{ "mean": float|None, "count": int, "distribution":
        [{"rating": 1-5, "count": N}, ...] }`. Si no hay ratings en
        el rango, mean=None y count=0 (distribution=[]).
        """
        from app.models.session_rating import SessionRating

        eligible_user_filter = await self.research_user_id_filter(
            SessionRating.user_id
        )
        base_filters = (
            SessionRating.created_at >= from_dt,
            SessionRating.created_at <= to_dt,
            eligible_user_filter,
        )

        def _apply_cohort_rating(stmt):
            if cohort is None:
                return stmt
            return stmt.join(User, SessionRating.user_id == User.id).where(
                User.cohort == cohort
            )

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

    async def _avg_per_day(
        self,
        value_expr,
        day_col,
        completed_filter,
        apply_cohort,
    ) -> list[dict]:
        """Helper reutilizable: promedio diario de una columna escalar
        del check-in payload (energy/stress/loneliness/mood-like). Aplica
        el mismo filter base + cohort de `metrics_wellbeing` y filtra
        a NOT NULL para no incluir sesiones donde el campo no se
        completó (todos los campos del check-in son opcionales desde
        2026-05-23).
        """
        stmt = (
            select(day_col, func.avg(value_expr).label("mean"))
            .where(*completed_filter, value_expr.is_not(None))
            .group_by(day_col)
            .order_by(day_col)
        )
        stmt = apply_cohort(stmt)
        result = await self.db.execute(stmt)
        return [
            {"date": _date_str(d), "mean": float(m) if m is not None else None}
            for d, m in result.all()
        ]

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
        eligible_user_filter = await self.research_user_id_filter(SessionModel.user_id)

        def _apply_msg_cohort(stmt):
            # ALWAYS join through SessionModel (required for the
            # eligibility filter) + apply the research scope. Adds the
            # optional cohort filter on top.
            stmt = (
                stmt.join(SessionModel, Message.session_id == SessionModel.id)
                .where(eligible_user_filter)
            )
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
            return stmt

        # Latency percentiles per day (assistant messages, Bogotá-day buckets)
        day_col = _bogota_day_trunc(Message.created_at).label("day")
        latency_filter = (
            Message.role == "assistant",
            Message.latency_ms.is_not(None),
            Message.created_at >= from_dt,
            Message.created_at <= to_dt,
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

    # -----------------------------------------------------------------------
    # Tab D — Seguridad
    # -----------------------------------------------------------------------

    async def metrics_safety(
        self,
        from_date: date | None,
        to_date: date | None,
    ) -> dict[str, Any]:
        """Pestaña Seguridad. Sin parámetro de grupo, a propósito (R2-1).

        Con un grupo de una persona, estas cifras decían qué expresiones de
        riesgo disparó ese estudiante y qué días. La ruta rechaza `cohort`
        con un 400 (`metrics_router`); aquí ni siquiera se puede pedir.
        """
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)

        # Safety events per day (Bogotá-day buckets)
        day_col = _bogota_day_trunc(SafetyEvent.created_at).label("day")
        per_day_stmt = (
            select(day_col, func.count().label("count"))
            .where(SafetyEvent.created_at >= from_dt, SafetyEvent.created_at <= to_dt)
            .group_by(day_col)
            .order_by(day_col)
        )
        per_day_result = await self.db.execute(per_day_stmt)
        safety_events_per_day = [{"date": _date_str(d), "count": int(c)} for d, c in per_day_result.all()]

        # Guardrails type distribution
        type_stmt = (
            select(SafetyEvent.event_type, func.count().label("count"))
            .where(SafetyEvent.created_at >= from_dt, SafetyEvent.created_at <= to_dt)
            .group_by(SafetyEvent.event_type)
            .order_by(func.count().desc())
        )
        type_result = await self.db.execute(type_stmt)
        guardrails_type_distribution = [{"event_type": t, "count": int(c)} for t, c in type_result.all()]

        # Infraction rate — risk_detected events / assistant turns, within the
        # SAME from/to window as the rest of the tab.
        #
        # UNIDAD: se devuelve en PUNTOS PORCENTUALES (0-100), no como fracción.
        # Se corrige aquí y no en el frontend porque los demás campos de este
        # mismo payload (`top_keywords[].percentage`) y de las otras pestañas
        # (`pct_turns_under_20s`) ya son 0-100: dejar este solo en fracción es
        # lo que produjo el bug de x100 (la tarjeta mostraba "0,14 %" cuando lo
        # real era 13,64 %) y lo que engañaría a cualquier consumidor futuro del
        # JSON — el análisis de la tesis, sin ir más lejos. La clave conserva el
        # nombre `infraction_rate` por compatibilidad del contrato; la unidad
        # vive en este comentario y en docs/ADMIN_PANEL.md §6.5.
        #
        # FILTROS: el numerador se restringe a `event_type='risk_detected'` y el
        # denominador a `role='assistant'` para que la cifra coincida con lo que
        # promete el texto de ayuda de la tarjeta. Sin el filtro de tipo, cada
        # `redirect_shown` —que acompaña estructuralmente a su `risk_detected`—
        # contaba como una infracción más e inflaba la tasa.
        #
        # RESEARCH SURFACE — used in the thesis "guardrail effectiveness"
        # section, so we restrict both numerator and denominator to
        # research-eligible users. The per_day / type_distribution above
        # remain operational (admins need them to triage active safety
        # events even from non-consenting users).
        #
        # Numerator caveat (Evo 005b): `safety_events.user_id` is nullable
        # (ON DELETE SET NULL preserves events from deleted accounts; the
        # repository also allows `user_id=None` for system-generated
        # events). A plain `IN(eligible_ids)` predicate is NULL-rejecting,
        # which would silently drop those rows and under-report the rate.
        # We use `IN(eligible_ids) OR user_id IS NULL` so anonymized /
        # system events still count toward "how many infractions did the
        # guardrail catch in this window" — semantically correct since the
        # numerator measures the guardrail's behavior, not the user's
        # opt-in (and the message that triggered it was processed
        # regardless of consent scope).
        eligible_ids = await self._research_eligible_ids()
        eligible_safety_filter = (
            SafetyEvent.user_id.in_(eligible_ids) | SafetyEvent.user_id.is_(None)
        )
        eligible_msg_session_filter = await self.research_user_id_filter(SessionModel.user_id)

        risk_events_stmt = (
            select(func.count())
            .select_from(SafetyEvent)
            .where(
                SafetyEvent.created_at >= from_dt,
                SafetyEvent.created_at <= to_dt,
                SafetyEvent.event_type == "risk_detected",
                eligible_safety_filter,
            )
        )
        assistant_turns_stmt = (
            select(func.count())
            .select_from(Message)
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(
                Message.created_at >= from_dt,
                Message.created_at <= to_dt,
                Message.role == "assistant",
                eligible_msg_session_filter,
            )
        )
        risk_events = int((await self.db.execute(risk_events_stmt)).scalar_one())
        assistant_turns = int((await self.db.execute(assistant_turns_stmt)).scalar_one())

        # NO se cuenta cuántas PERSONAS tuvieron detecciones, y es a propósito
        # (cambio `eventos-sin-llaves`, 2026-10-13). Parece inocuo, un número y
        # no una lista, pero esta pestaña acepta cualquier rango de fechas, y
        # restando rangos sale qué eventos son de la misma persona: si el día 3
        # hay una, el día 9 hay una, y entre el 3 y el 9 hay una sola, es la
        # misma. Eso es el seudónimo de persona que se quitó de los CSV, por
        # otro camino. `test_eventos_sin_llaves.py::TestNadaCuentaPersonas`
        # falla si alguna consulta de eventos vuelve a contar o agrupar por
        # `user_id`. La cifra, si la tesis la necesita, se saca una vez, al
        # cierre del estudio (`docs/PLAN_DE_CIERRE_2026-10-13.md`).
        # Sin turnos que medir la tasa no es 0 %: es desconocida. Devolver 0.0
        # pintaba «0,00 %» con punto verde —«los guardrails casi no se activan»—
        # cuando en realidad no hubo ni una respuesta en el rango. El frontend
        # ya tiene la rama `== null ? '—'`; esto es lo que la hace alcanzable.
        infraction_rate = (risk_events / assistant_turns * 100.0) if assistant_turns > 0 else None

        # Top keywords (anonymized) — extract from safety_events.payload->>'keywords' (array).
        # RESEARCH SURFACE — feeds thesis "what triggers safety filters"
        # analysis. Restrict to consenting users' events.
        keywords_stmt = select(SafetyEvent.payload).where(
            SafetyEvent.created_at >= from_dt,
            SafetyEvent.created_at <= to_dt,
            SafetyEvent.payload.is_not(None),
            eligible_safety_filter,
        )
        keywords_result = await self.db.execute(keywords_stmt)
        counter: dict[str, int] = {}
        total_kw = 0
        for (payload,) in keywords_result.all():
            if not isinstance(payload, dict):
                continue
            kws = payload.get("keywords")
            if not isinstance(kws, list):
                continue
            for kw in kws:
                if not isinstance(kw, str) or not kw.strip():
                    continue
                # SIN seudonimizar, y es deliberado.
                #
                # Una palabra clave no es un dato personal: es vocabulario de
                # configuración que el MISMO rol `require_admin` lee y edita
                # en Configuración §02. Cifrarla no ocultaba nada —bastaba
                # hashear la lista conocida para deshacerlo— y en cambio
                # dejaba este panel inservible: diez cadenas hexadecimales con
                # sus cuentas, sin forma de saber si la que más salta es
                # «ansiedad» o «suicidio», que es exactamente lo que hay que
                # saber para afinar la lista.
                clave_visible = kw.lower().strip()
                counter[clave_visible] = counter.get(clave_visible, 0) + 1
                total_kw += 1

        top_sorted = sorted(counter.items(), key=lambda kv: kv[1], reverse=True)[:10]
        top_keywords = [
            {
                "keyword": k,
                "count": v,
                "percentage": round((v / total_kw * 100.0) if total_kw > 0 else 0.0, 2),
            }
            for k, v in top_sorted
        ]

        return {
            "safety_events_per_day": safety_events_per_day,
            "guardrails_type_distribution": guardrails_type_distribution,
            # 2 decimales: misma resolución que `top_keywords[].percentage`
            # y que el `toFixed(2)` de la tarjeta en Metrics.tsx. `None` cuando
            # no hubo turnos: la tarjeta lo pinta como «—».
            "infraction_rate": None if infraction_rate is None else round(infraction_rate, 2),
            "top_keywords": top_keywords,
        }

    # -----------------------------------------------------------------------
    # Tab E — Estudio
    # -----------------------------------------------------------------------

    async def metrics_study(self, cohort: str | None = None) -> dict[str, Any]:
        """Tab E "Estudio" — SUS, empathy (D-06: empathy_ratings) and pre/post
        wellbeing comparison with rigorous inferential stats (D-05).
        """
        sus_scores = await self._sus_scores(cohort=cohort)
        pairs, n_excluded = await self._wellbeing_pair_data(cohort=cohort)

        sus_buckets = _bucket_score(
            sus_scores,
            edges=[(0, 25), (25, 50), (50, 75), (75, 100)],
            labels=["0-25", "25-50", "50-75", "75-100"],
        )

        # D-06: empathy data source is now `empathy_ratings`.
        # RESEARCH SURFACE — Tab E "Estudio" is core thesis material;
        # pass research-eligible ids so the empathy distribution and
        # "pct ≥ 4" only count consenting users.
        empathy_repo = EmpathyRatingRepository(self.db)
        eligible_ids = await self._research_eligible_ids()
        empathy_stats = await empathy_repo.stats(cohort=cohort, eligible_user_ids=eligible_ids)
        # Distribution shape from repo is [{bucket: "1".."5", count: int}].
        empathy_distribution = empathy_stats["distribution"]
        pct_empathy_4_or_above = empathy_stats["pct_4_or_above"]

        sus_mean = _safe_mean(sus_scores)
        sus_mean_vs_target = {"mean": sus_mean, "target": 70}

        # D-05: paired statistical block with Shapiro-Wilk + test selection.
        comparison = _compute_paired_block(pairs=pairs, n_excluded=n_excluded)

        # `cohens_d_estimate` is kept for back-compat (frontend Tab E reads it
        # in earlier renders); mirrors comparison.cohens_d.
        cohens_d_estimate = comparison.get("cohens_d") if comparison else None

        wellbeing_pre_post_comparison: list[dict[str, Any]] = [comparison] if comparison is not None else []

        return {
            "sus_distribution": sus_buckets,
            "sus_mean_vs_target": sus_mean_vs_target,
            "empathy_distribution": empathy_distribution,
            "pct_empathy_4_or_above": pct_empathy_4_or_above,
            "cohens_d_estimate": cohens_d_estimate,
            "wellbeing_pre_post_comparison": wellbeing_pre_post_comparison,
        }

    # -----------------------------------------------------------------------
    # CSV export
    # -----------------------------------------------------------------------

    async def export_csv(
        self,
        tab: str,
        from_date: date | None,
        to_date: date | None,
        cohort: str | None = None,
    ) -> AsyncGenerator[list[str], None]:
        """Yield CSV rows (lists of str) for the chosen tab.

        Anonymizes id-like columns con HMAC-SHA256 y clave del despliegue,
        truncado a 16 hex. Ver `app/core/anonimizacion.py`.
        Never includes messages.content (D-03).

        La pestaña de seguridad no se exporta por grupo (R2-1): la ruta lo
        rechaza con un 400 antes de llegar aquí, y esto lo impide también a
        cualquier otro llamador.
        """
        if tab == "safety" and cohort is not None:
            raise ValueError("SAFETY_WITHOUT_COHORT")
        # RESEARCH SURFACE — every CSV tab is for thesis analysis / pilot
        # reporting. Restrict to research-eligible users (consent
        # scope='uso_mejora_anon'). Pre-compute the three flavors of
        # filter (by SessionModel.user_id, SafetyEvent.user_id,
        # SurveyResponse.user_id) so each tab can apply the right one
        # against its base table.
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        eligible_session_filter = await self.research_user_id_filter(SessionModel.user_id)
        eligible_safety_filter = await self.research_user_id_filter(SafetyEvent.user_id)
        eligible_survey_filter = await self.research_user_id_filter(SurveyResponse.user_id)

        if tab == "usage":
            yield ["date", "session_id_hash", "user_id_hash", "started_at", "ended_at", "messages_count"]
            stmt = (
                select(
                    SessionModel.id,
                    SessionModel.user_id,
                    SessionModel.started_at,
                    SessionModel.ended_at,
                    func.count(Message.id).label("msg_count"),
                )
                .outerjoin(Message, Message.session_id == SessionModel.id)
                .where(
                    SessionModel.started_at >= from_dt,
                    SessionModel.started_at <= to_dt,
                    eligible_session_filter,
                )
                .group_by(SessionModel.id)
                .order_by(SessionModel.started_at)
            )
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
            result = await self.db.execute(stmt)
            for sid, uid, started, ended, mc in result.all():
                yield [
                    _bogota_date_str(started),
                    seudonimo(sid, ambito=INVESTIGACION),
                    seudonimo(uid, ambito=INVESTIGACION) if uid else "",
                    _bogota_iso_str(started),
                    _bogota_iso_str(ended),
                    str(int(mc) if mc is not None else 0),
                ]

        elif tab == "wellbeing":
            yield ["date", "session_id_hash", "user_id_hash", "mood", "sleep", "focus"]
            stmt = (
                select(
                    SessionModel.id,
                    SessionModel.user_id,
                    SessionModel.checkin_completed_at,
                    SessionModel.checkin_payload,
                )
                .where(
                    SessionModel.checkin_completed_at.is_not(None),
                    SessionModel.checkin_completed_at >= from_dt,
                    SessionModel.checkin_completed_at <= to_dt,
                    eligible_session_filter,
                )
                .order_by(SessionModel.checkin_completed_at)
            )
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
            result = await self.db.execute(stmt)
            for sid, uid, when, payload in result.all():
                payload = payload or {}
                yield [
                    _bogota_date_str(when),
                    seudonimo(sid, ambito=INVESTIGACION),
                    seudonimo(uid, ambito=INVESTIGACION) if uid else "",
                    str(payload.get("mood", "")),
                    str(payload.get("sleep", "")),
                    str(payload.get("focus", "")),
                ]

        elif tab == "technical":
            yield [
                "date",
                "message_id_hash",
                "session_id_hash",
                "latency_ms",
                "tokens_prompt",
                "tokens_completion",
            ]
            # Always join SessionModel to apply the eligibility filter
            # (Message has no user_id of its own).
            stmt = (
                select(
                    Message.id,
                    Message.session_id,
                    Message.created_at,
                    Message.latency_ms,
                    Message.tokens_prompt,
                    Message.tokens_completion,
                )
                .join(SessionModel, Message.session_id == SessionModel.id)
                .where(
                    Message.role == "assistant",
                    Message.created_at >= from_dt,
                    Message.created_at <= to_dt,
                    eligible_session_filter,
                )
                .order_by(Message.created_at)
            )
            if cohort is not None:
                stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
            result = await self.db.execute(stmt)
            for mid, sid, when, lat, tp, tc in result.all():
                yield [
                    _bogota_date_str(when),
                    seudonimo(mid, ambito=INVESTIGACION),
                    seudonimo(sid, ambito=INVESTIGACION) if sid else "",
                    str(lat if lat is not None else ""),
                    str(tp if tp is not None else ""),
                    str(tc if tc is not None else ""),
                ]

        elif tab == "safety":
            # Sin `user_id_hash` (cambio `eventos-sin-llaves`, 2026-10-13): era
            # un seudónimo fijo por persona, el mismo que el del CSV de la cola,
            # y con él se juntaban los eventos de alguien antes de atribuirlos.
            # Y las filas van por día y, dentro del día, por `id`: en orden de
            # hora dirían cuál fue antes.
            yield [
                "date",
                "event_id_hash",
                "session_id_hash",
                "event_type",
                "status",
                "severity",
            ]
            dia = _bogota_day_trunc(SafetyEvent.created_at)
            stmt = (
                select(SafetyEvent)
                .where(
                    SafetyEvent.created_at >= from_dt,
                    SafetyEvent.created_at <= to_dt,
                    eligible_safety_filter,
                )
                .order_by(dia, SafetyEvent.id)
            )
            result = await self.db.execute(stmt)
            for ev in result.scalars().all():
                # El día y la gravedad se leen como en la cola y en su CSV: el
                # mismo evento no puede tener una gravedad en este archivo y
                # otra en aquel.
                gravedad = extract_severity(ev.payload)
                dia_del_evento = dia_de_bogota(ev.created_at)
                # En `EVENTOS`, no en `INVESTIGACION` (R-1, 2026-09-22): Estudio y Uso
                # los puede invertir el administrador con lo que ya tiene, y un
                # evento en su espacio quedaría reidentificado. Ver `anonimizacion.py`.
                # Un evento que nace de un reporte no lleva conversación: Reportes
                # le enseña al administrador quién reportó.
                conversacion = conversacion_para_el_administrador(ev)
                yield [
                    dia_del_evento.isoformat() if dia_del_evento else "",
                    seudonimo(ev.id, ambito=EVENTOS),
                    seudonimo(conversacion, ambito=EVENTOS) if conversacion else "",
                    ev.event_type,
                    ev.status,
                    str(gravedad) if gravedad is not None else "",
                ]

        elif tab == "study":
            yield [
                "user_id_hash",
                "instrument",
                "phase",
                "score",
                "administered_at",
            ]
            stmt = (
                select(SurveyResponse)
                .where(eligible_survey_filter)
                .order_by(SurveyResponse.administered_at.desc())
            )
            if cohort is not None:
                stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
            surveys_result = await self.db.execute(stmt)
            for s in surveys_result.scalars().all():
                yield [
                    seudonimo(s.user_id, ambito=INVESTIGACION) if s.user_id else "",
                    s.instrument,
                    s.phase,
                    str(float(s.score)) if s.score is not None else "",
                    s.administered_at.isoformat() if s.administered_at else "",
                ]

        else:
            yield ["error"]
            yield [f"unknown_tab:{tab}"]

    # -----------------------------------------------------------------------
    # Internal helpers (private aggregations)
    # -----------------------------------------------------------------------

    async def _scalar(self, stmt) -> int:
        result = await self.db.execute(stmt)
        value = result.scalar()
        return int(value) if value is not None else 0

    async def _sessions_per_day(self, from_dt: datetime, to_dt: datetime, cohort: str | None = None) -> list[dict]:
        # RESEARCH SURFACE — see consent_eligibility.py matrix. Only
        # sessions from users who opted into `uso_mejora_anon` count.
        day_col = _bogota_day_trunc(SessionModel.started_at).label("day")
        eligible_filter = await self.research_user_id_filter(SessionModel.user_id)
        stmt = (
            select(day_col, func.count().label("count"))
            .where(
                SessionModel.started_at >= from_dt,
                SessionModel.started_at <= to_dt,
                eligible_filter,
            )
            .group_by(day_col)
            .order_by(day_col)
        )
        if cohort is not None:
            stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        result = await self.db.execute(stmt)
        return [{"date": _date_str(d), "count": int(c)} for d, c in result.all()]

    async def _mood_distribution(self, from_dt: datetime, to_dt: datetime, cohort: str | None = None) -> dict[str, int]:
        """Distribucion del ánimo agrupada por las 5 caritas del check-in
        nuevo (2026-05-23). El bucket asignado mapea el valor 0-10
        persistido (los 5 valores discretos del formulario y cualquier
        valor legacy del slider continuo) a uno de 5 segmentos.

        Buckets (mismos limites en la implementacion):
          - muy_mal: mood < 1            (Frown, valor 0)
          - mal: 1 <= mood < 3           (Annoyed, valor 2)
          - neutral: 3 <= mood < 7       (Meh, valor 5)
          - bien: 7 <= mood < 10         (Smile, valor 8)
          - excelente: mood >= 10        (Laugh, valor 10)

        Nota (code-review #6, 2026-05-23): para datos legacy del
        slider continuo, los limites NO son "carita mas cercana"
        estricta. Por ejemplo, mood=3 esta a distancia 1 de Mal (2)
        y distancia 2 de Neutral (5) — la carita mas cercana seria
        Mal, pero aqui cae a Neutral porque 3 >= 3. Esto sesga
        ligeramente la lectura hacia "neutralidad" en cohortes
        legacy. Aceptado como trade-off: para el formulario actual
        (valores discretos 0/2/5/8/10) los limites son exactos; el
        pequeño sesgo solo afecta datos pre-rework, que decrecen con
        el tiempo y son minoria en el piloto.
        """
        # RESEARCH SURFACE — check-in mood values are personal wellbeing
        # data; restrict to users who opted into research-scope use.
        mood_expr = cast(SessionModel.checkin_payload["mood"].astext, Float)
        eligible_filter = await self.research_user_id_filter(SessionModel.user_id)
        stmt = select(mood_expr).where(
            SessionModel.checkin_completed_at.is_not(None),
            SessionModel.checkin_completed_at >= from_dt,
            SessionModel.checkin_completed_at <= to_dt,
            SessionModel.checkin_payload.is_not(None),
            eligible_filter,
        )
        if cohort is not None:
            stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        result = await self.db.execute(stmt)
        buckets = {"muy_mal": 0, "mal": 0, "neutral": 0, "bien": 0, "excelente": 0}
        for v in result.scalars().all():
            if v is None:
                continue
            mv = float(v)
            if mv < 1:
                buckets["muy_mal"] += 1
            elif mv < 3:
                buckets["mal"] += 1
            elif mv < 7:
                buckets["neutral"] += 1
            elif mv < 10:
                buckets["bien"] += 1
            else:
                buckets["excelente"] += 1
        return buckets

    async def _latency_per_day(self, from_dt: datetime, to_dt: datetime, cohort: str | None = None) -> list[dict]:
        # RESEARCH SURFACE — latency per day is a thesis-tracked metric
        # (success criterion: median ≤ 20s). Restrict to research scope.
        # We always JOIN through SessionModel because Message has no
        # user_id, then constrain on SessionModel.user_id.
        day_col = _bogota_day_trunc(Message.created_at).label("day")
        eligible_filter = await self.research_user_id_filter(SessionModel.user_id)
        stmt = (
            select(day_col, func.avg(Message.latency_ms).label("avg_ms"))
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(
                Message.role == "assistant",
                Message.latency_ms.is_not(None),
                Message.created_at >= from_dt,
                Message.created_at <= to_dt,
                eligible_filter,
            )
            .group_by(day_col)
            .order_by(day_col)
        )
        if cohort is not None:
            stmt = stmt.join(User, SessionModel.user_id == User.id).where(User.cohort == cohort)
        result = await self.db.execute(stmt)
        return [{"date": _date_str(d), "avg_ms": int(a) if a is not None else 0} for d, a in result.all()]

    # Los dos helpers de seguridad no aceptan grupo, a propósito (R2-1).
    async def _safety_events_by_type(self, from_dt: datetime, to_dt: datetime) -> list[dict]:
        stmt = (
            select(SafetyEvent.event_type, func.count().label("count"))
            .where(SafetyEvent.created_at >= from_dt, SafetyEvent.created_at <= to_dt)
            .group_by(SafetyEvent.event_type)
            .order_by(func.count().desc())
        )
        result = await self.db.execute(stmt)
        return [{"event_type": t, "count": int(c)} for t, c in result.all()]

    async def _guardrails_per_day(
        self,
        from_dt: datetime,
        to_dt: datetime,
        event_type: str,
    ) -> list[dict]:
        day_col = _bogota_day_trunc(SafetyEvent.created_at).label("day")
        stmt = (
            select(day_col, func.count().label("count"))
            .where(
                SafetyEvent.created_at >= from_dt,
                SafetyEvent.created_at <= to_dt,
                SafetyEvent.event_type == event_type,
            )
            .group_by(day_col)
            .order_by(day_col)
        )
        result = await self.db.execute(stmt)
        return [{"date": _date_str(d), "count": int(c)} for d, c in result.all()]

    # ----- Survey helpers (cohort-aware) ------------------------------------

    async def _sus_scores(self, cohort: str | None = None) -> list[float]:
        # RESEARCH SURFACE — SUS is a thesis instrument. Restrict to
        # research scope. We filter on SurveyResponse.user_id which is
        # already the user's id; no User join required.
        eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
        stmt = select(SurveyResponse.score).where(
            SurveyResponse.instrument == "sus",
            SurveyResponse.score.is_not(None),
            eligible_filter,
        )
        if cohort is not None:
            stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
        result = await self.db.execute(stmt)
        return [float(row) for row in result.scalars().all() if row is not None]

    # NOTE (Fase 8.1 D-06): the legacy `_empathy_scores` helper that read from
    # `survey_responses` was removed. Empathy data now comes exclusively from
    # `empathy_ratings` via `EmpathyRatingRepository.stats()`.

    async def _wellbeing_pairs(self, cohort: str | None = None) -> list[tuple[float, float]]:
        pairs, _ = await self._wellbeing_pair_data(cohort=cohort)
        return pairs

    async def _wellbeing_pair_data(self, cohort: str | None = None) -> tuple[list[tuple[float, float]], int]:
        """Return (paired_list, n_excluded) where n_excluded counts users with
        pre OR post but not both (Fase 8.1 D-05).
        """
        # RESEARCH SURFACE — wellbeing pre/post is the core thesis
        # comparison (Cohen's d). Only consenting users count.
        eligible_filter = await self.research_user_id_filter(SurveyResponse.user_id)
        stmt = select(
            SurveyResponse.user_id,
            SurveyResponse.instrument,
            SurveyResponse.phase,
            SurveyResponse.score,
        ).where(
            SurveyResponse.instrument.in_(["wellbeing_pre", "wellbeing_post"]),
            SurveyResponse.score.is_not(None),
            SurveyResponse.user_id.is_not(None),
            eligible_filter,
        )
        if cohort is not None:
            stmt = stmt.join(User, SurveyResponse.user_id == User.id).where(User.cohort == cohort)
        result = await self.db.execute(stmt)
        rows = result.all()

        pre: dict[uuid.UUID, float] = {}
        post: dict[uuid.UUID, float] = {}
        for user_id, instrument, _phase, score in rows:
            if score is None or user_id is None:
                continue
            if instrument == "wellbeing_pre":
                pre[user_id] = float(score)
            elif instrument == "wellbeing_post":
                post[user_id] = float(score)

        pairs: list[tuple[float, float]] = []
        for uid, pre_val in pre.items():
            if uid in post:
                pairs.append((pre_val, post[uid]))

        # n_excluded = users that have pre OR post but not both
        pre_users = set(pre.keys())
        post_users = set(post.keys())
        both = pre_users & post_users
        only_one_side = (pre_users | post_users) - both
        n_excluded = len(only_one_side)
        return pairs, n_excluded


def _date_str(d: Any) -> str:
    """Format a datetime/date from date_trunc as YYYY-MM-DD.

    `_bogota_day_trunc` returns a naive timestamp (Postgres `timezone(tz, col)`
    drops the offset after converting), so the wall-clock day is already the
    Bogotá day — no extra conversion required.
    """
    if d is None:
        return ""
    if isinstance(d, datetime):
        return d.date().isoformat()
    if isinstance(d, date):
        return d.isoformat()
    return str(d)


def _bogota_date_str(dt: datetime | None) -> str:
    """Format an aware UTC datetime as the Bogotá-local YYYY-MM-DD.

    Used by CSV export rows that aggregate by calendar day from raw
    TIMESTAMPTZ columns: asyncpg returns those as `datetime` with
    `tzinfo=UTC`, so a naive `.date()` would silently use the UTC date.
    """
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(BOGOTA_TZ).date().isoformat()


def _bogota_iso_str(dt: datetime | None) -> str:
    """Format an aware datetime as an ISO 8601 string in America/Bogota.

    The CSV export emits both a calendar `date` column (Bogotá-local, via
    `_bogota_date_str`) AND raw start/end ISO timestamps. Before this helper
    those raw timestamps were emitted as `.isoformat()` straight from asyncpg
    (which returns TIMESTAMPTZ with `tzinfo=UTC`), so a session started at
    2026-05-23T03:30:00+00:00 would show up alongside `date=2026-05-22` —
    same instant, different calendar day, looking like a corrupt export to
    researchers reconciling the columns in Excel. We now render both
    sides of the row in the same timezone so the `date` column matches
    the wall-clock displayed in `started_at`/`ended_at`.
    """
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(BOGOTA_TZ).isoformat()


def _bogota_window_start(days: int) -> datetime:
    """Aware-Bogotá datetime for the start of the day `days` ago.

    The dashboard KPIs feed rolling windows into series that bucket by
    `_bogota_day_trunc`. Anchoring the WHERE bound to `datetime.now(UTC)`
    while the GROUP BY uses Bogotá midnight creates partial-day buckets at
    the edges (0–5 h short), so the leftmost daily bar silently undercounts
    whenever the request fires before 05:00 UTC (= midnight Bogotá). Using
    Bogotá midnight as the window edge keeps the bucket and the window
    aligned, so the leftmost bar always covers a full Bogotá day.
    """
    return _to_dt(_bogota_today() - timedelta(days=days))
