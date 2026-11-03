"""Los CSV de Métricas, con los seudónimos de su espacio (R-1) y sin ningún texto de los mensajes (D-03).

Movida tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from datetime import date

from sqlalchemy import func, select

from app.core.anonimizacion import EVENTOS, INVESTIGACION, seudonimo
from app.core.fechas import dia_de_bogota
from app.models.message import Message, no_es_un_saludo
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.user import User
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _bogota_date_str,
    _bogota_day_trunc,
    _bogota_iso_str,
    _date_range,
    _to_dt,
)
from app.services.admin.safety_events_service import extract_severity


class ExportacionDeMetricas(SuperficieDeMetricas):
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
        # RESEARCH SURFACE — the Uso and Rendimiento CSVs are for thesis analysis
        # / pilot reporting. Restrict to research-eligible users (consent
        # scope='uso_mejora_anon').
        from_d, to_d = _date_range(from_date, to_date)
        from_dt, to_dt = _to_dt(from_d), _to_dt(to_d, end=True)
        # Sin filtro para la pestaña Seguridad (cambio `eventos-sueltos`): su
        # CSV es operativo, y nada de lo que exporta depende de quién entra en
        # la investigación.
        eligible_session_filter = await self.eligibility.research_user_id_filter(SessionModel.user_id)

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
            # (Message has no user_id of its own). Una fila por respuesta a
            # un mensaje: sin el saludo, como las cifras de su pestaña
            # (`no_es_un_saludo`), para que el CSV las reproduzca.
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
                    no_es_un_saludo(),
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
            #
            # Sin `session_id_hash` ni el filtro de la investigación (cambio
            # `eventos-sueltos`, decisiones 32 y 33): la conversación se vacía
            # cuando el estudiante la borra, y el conjunto de la investigación
            # cambia cuando alguien entra o sale; las dos cosas, comparando dos
            # exportaciones, decían de quién eran unos eventos. Este CSV es
            # operativo, como el de la cola: las cifras de la tesis salen de
            # `scripts/cifras_de_seguridad_de_la_tesis.py`.
            yield [
                "date",
                "event_id_hash",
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
                # En `EVENTOS`, no en `INVESTIGACION` (R-1, 2026-09-22): Uso (y, hasta
                # que se retiró, Estudio) lo puede invertir el administrador con lo que
                # ya tiene, y un evento en su espacio quedaría reidentificado. Ver
                # `anonimizacion.py`.
                yield [
                    dia_del_evento.isoformat() if dia_del_evento else "",
                    seudonimo(ev.id, ambito=EVENTOS),
                    ev.event_type,
                    ev.status,
                    str(gravedad) if gravedad is not None else "",
                ]

        else:
            yield ["error"]
            yield [f"unknown_tab:{tab}"]
