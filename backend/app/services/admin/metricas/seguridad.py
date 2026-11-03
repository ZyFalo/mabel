"""La pestaña Seguridad: operativa, sin grupo (R2-1) ni filtro de la investigación (decisión 33).

Movida tal cual desde `metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import func, select

from app.models.message import Message, no_es_un_saludo
from app.models.safety_event import SafetyEvent
from app.services.admin.metricas.base import SuperficieDeMetricas
from app.services.admin.metricas.fechas import (
    _bogota_day_trunc,
    _date_range,
    _date_str,
    _to_dt,
)


class MetricasDeSeguridad(SuperficieDeMetricas):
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
        # SIN EL SALUDO en el denominador (`no_es_un_saludo`, 2026-10-17): el
        # saludo con que Mabel abre la conversación es un mensaje `assistant`
        # pero no responde a nada, y con historial se guarda uno por
        # conversación. Contado, una conversación con un saludo y una
        # respuesta con detección daba el 50 % y no el 100 %. El numerador no
        # cambia. Lo vigila `tests/test_tasa_sin_saludos.py`.
        #
        # OPERATIVA, sin el filtro de la investigación (cambio
        # `eventos-sueltos`, decisión 33 del PO, 2026-10-13). Hasta entonces el
        # numerador y el denominador solo contaban a quien entraba en la
        # investigación, y el filtro se aplicaba a los eventos de siempre:
        # cuando alguien entraba o salía del conjunto (un cambio de
        # consentimiento, una cuenta borrada, un rol clínico concedido por el
        # administrador), todos sus eventos aparecían o desaparecían de golpe,
        # y comparar dos lecturas decía cuáles eran los suyos. Lo que no se
        # filtra por persona no se puede restar. Las cifras de la tesis, que sí
        # filtran, salen una vez al cierre:
        # `scripts/cifras_de_seguridad_de_la_tesis.py`.
        risk_events_stmt = (
            select(func.count())
            .select_from(SafetyEvent)
            .where(
                SafetyEvent.created_at >= from_dt,
                SafetyEvent.created_at <= to_dt,
                SafetyEvent.event_type == "risk_detected",
            )
        )
        assistant_turns_stmt = (
            select(func.count())
            .select_from(Message)
            .where(
                Message.created_at >= from_dt,
                Message.created_at <= to_dt,
                Message.role == "assistant",
                no_es_un_saludo(),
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

        # Top keywords — extract from safety_events.payload->>'keywords' (array).
        # De todos los eventos, como la tasa (ver arriba).
        keywords_stmt = select(SafetyEvent.payload).where(
            SafetyEvent.created_at >= from_dt,
            SafetyEvent.created_at <= to_dt,
            SafetyEvent.payload.is_not(None),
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
