"""El Resumen del panel: las cifras y las series del inicio, y los últimos eventos de seguridad.

Movido tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import func, select

from app.core.fechas import dia_de_bogota
from app.models.message import Message, no_es_un_saludo
from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.user import User
from app.services.admin.metricas import fechas
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _bogota_date_of,
    _bogota_day_trunc,
    _bogota_window_start,
    _date_str,
    _to_dt,
)
from app.services.admin.safety_events_service import extract_severity


class MetricasDelResumen(SuperficieDeMetricas):
    # -----------------------------------------------------------------------
    # Dashboard
    # -----------------------------------------------------------------------

    async def dashboard_kpis(self, cohort: str | None = None) -> dict[str, Any]:
        # El reloj se lee por su módulo: las pruebas lo paran sustituyéndolo en `fechas`.
        now = fechas._utc_now()
        today = fechas._bogota_today()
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

        # KPI: avg latency over last 30 days (assistant messages only, sin el
        # saludo: `no_es_un_saludo`)
        latency_avg_stmt = select(func.avg(Message.latency_ms)).where(
            Message.role == "assistant",
            Message.latency_ms.is_not(None),
            Message.created_at >= thirty_days_ago,
            no_es_un_saludo(),
        )
        if cohort is not None:
            latency_avg_stmt = (
                latency_avg_stmt.join(SessionModel, Message.session_id == SessionModel.id)
                .join(User, SessionModel.user_id == User.id)
                .where(User.cohort == cohort)
            )
        latency_result = await self.db.execute(latency_avg_stmt)
        latency_raw = latency_result.scalar()
        # Sin respuestas medidas no hay media: nula, no 0. Con 0 el panel pintaba
        # «0,00 s» con el punto verde del objetivo (2026-12-02); su cliente ya
        # esperaba la nula y dice «Aún no hay respuestas medidas».
        latency_avg_ms = int(latency_raw) if latency_raw is not None else None

        # KPI: rating de corazones promedio (mig 011, 2026-05-23). Es
        # el indicador de satisfaccion subjetivo mas directo: el
        # estudiante mismo califica de 1 a 5 sus sesiones. Se incluye
        # en el dashboard para que el admin vea la salud UX agregada
        # sin tener que entrar al tab Bienestar.
        from app.models.session_rating import SessionRating

        eligible_rating_filter = await self.eligibility.research_user_id_filter(SessionRating.user_id)
        rating_avg_stmt = select(func.avg(SessionRating.rating), func.count()).where(
            SessionRating.created_at >= thirty_days_ago,
            SessionRating.created_at <= now,
            eligible_rating_filter,
        )
        if cohort is not None:
            rating_avg_stmt = rating_avg_stmt.join(User, SessionRating.user_id == User.id).where(User.cohort == cohort)
        rating_row = (await self.db.execute(rating_avg_stmt)).one()
        rating_avg_30d = float(rating_row[0]) if rating_row[0] is not None else None
        rating_count_30d = int(rating_row[1] or 0)

        # Series: sessions per day (last 30d)
        sessions_per_day_30d = await self._sessions_per_day(thirty_days_ago, now, cohort=cohort)

        # Sin «Cómo se sienten» (cambio `alcances-del-admin`): era el check-in
        # de 30 días, y con un grupo de una persona, el de esa persona.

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
            # KPI nuevo 2026-05-23 (mig 011): rating de corazones agregado
            # de los ultimos 30d. None si nadie ha calificado todavia.
            "rating_avg_30d": rating_avg_30d,
            "rating_count_30d": rating_count_30d,
            "sessions_per_day_30d": sessions_per_day_30d,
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

        Los cinco últimos, uno por fila. Hasta el 2026-10-13 se pedían treinta
        para que el panel los agrupara en cinco conversaciones; ya no hay
        conversación que agrupar (cambio `eventos-sueltos`), y el nombre
        `last_5_safety_events` vuelve a decir la verdad. Sin parámetro de
        grupo a propósito (R2-1).

        El Resumen es del administrador, así que cada evento sale como en su
        vista de la cola: el día y no la hora, sin conversación, y en un orden
        que dentro del día no sigue la hora.
        """
        dia = _bogota_day_trunc(SafetyEvent.created_at)
        last_5_result = await self.db.execute(select(SafetyEvent).order_by(dia.desc(), SafetyEvent.id.desc()).limit(5))
        last_5_safety_events = []
        for ev in last_5_result.scalars().all():
            # Cinco campos, y cada uno se lee como en la vista del
            # administrador de la cola, con las mismas funciones.
            # `test_el_widget_entrega_estos_cinco_campos_y_ninguno_mas` falla si
            # aquí entra otro. Sin la conversación: se vacía cuando el
            # estudiante la borra, y eso decía de quién era el evento (cambio
            # `eventos-sueltos`).
            dia_del_evento = dia_de_bogota(ev.created_at)
            last_5_safety_events.append(
                {
                    "id": str(ev.id),
                    "event_type": ev.event_type,
                    "severity": extract_severity(ev.payload),
                    "status": ev.status,
                    "created_on": dia_del_evento.isoformat() if dia_del_evento else None,
                }
            )
        return last_5_safety_events

    # -----------------------------------------------------------------------
    # Internal helpers (private aggregations)
    # -----------------------------------------------------------------------

    async def _scalar(self, stmt) -> int:
        result = await self.db.execute(stmt)
        value = result.scalar()
        return int(value) if value is not None else 0

    async def _sessions_per_day(self, from_dt: datetime, to_dt: datetime, cohort: str | None = None) -> list[dict]:
        # RESEARCH SURFACE — see the matrix in research_eligibility_repository.py. Only
        # sessions from users who opted into `uso_mejora_anon` count.
        day_col = _bogota_day_trunc(SessionModel.started_at).label("day")
        eligible_filter = await self.eligibility.research_user_id_filter(SessionModel.user_id)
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

    async def _latency_per_day(self, from_dt: datetime, to_dt: datetime, cohort: str | None = None) -> list[dict]:
        # RESEARCH SURFACE — latency per day is a thesis-tracked metric
        # (success criterion: median ≤ 20s). Restrict to research scope.
        # We always JOIN through SessionModel because Message has no
        # user_id, then constrain on SessionModel.user_id. Sin el saludo
        # (`no_es_un_saludo`).
        day_col = _bogota_day_trunc(Message.created_at).label("day")
        eligible_filter = await self.eligibility.research_user_id_filter(SessionModel.user_id)
        stmt = (
            select(day_col, func.avg(Message.latency_ms).label("avg_ms"))
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(
                Message.role == "assistant",
                Message.latency_ms.is_not(None),
                Message.created_at >= from_dt,
                Message.created_at <= to_dt,
                eligible_filter,
                no_es_un_saludo(),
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
