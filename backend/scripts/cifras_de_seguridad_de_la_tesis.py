"""Las cifras de seguridad de la tesis, una sola vez, al cerrar el estudio.

Para qué existe
---------------
Desde el 2026-10-13 la pestaña Seguridad de Métricas y su CSV cuentan todos
los eventos (cambio `eventos-sueltos`, decisión 33 del PO). Antes solo
contaban los de quien entraba en la investigación, y el filtro se aplicaba a
los eventos de siempre: cuando alguien entraba o salía del conjunto, todos sus
eventos aparecían o desaparecían de golpe, y comparar dos lecturas decía
cuáles eran los suyos.

Las cifras de la tesis sí tienen que ser solo de quien aceptó la
investigación. Salen de aquí, y una sola vez, al cierre. Son las de la
pestaña, en totales del rango, más una que la pestaña no da a propósito
(cambio `eventos-sin-llaves`): cuántas personas tuvieron alguna detección.

**Antes de publicarlas.** Restadas de la pestaña Seguridad del panel, que
cuenta todos los eventos del mismo rango, dan los eventos de quien NO entra en
la investigación. Si esas personas son una o dos, la resta las señala, y el
administrador sabe en la ficha de cada cuenta qué alcance eligió. Por eso el
script no da series por día, y dice cuántas personas con detecciones quedan
fuera (`personas_con_alguna_deteccion_fuera_de_la_investigacion`): si son muy
pocas, publicar solo la tasa, o cifras redondeadas.

Qué hace
--------
Para un rango de fechas (días de Bogotá, los dos incluidos), y contando solo
los eventos y las respuestas de Mabel de quien entra en la investigación en el
momento de lanzarlo (`consent_eligibility.get_research_eligible_user_ids`):

- eventos por tipo, en totales del rango;
- la tasa de respuestas con señal de riesgo, sobre las conversaciones que
  guardan sus mensajes: en una conversación sin historial la detección queda
  registrada pero las respuestas de Mabel no, y contarla inflaría la tasa. Sin
  los saludos en el denominador, como la pestaña: el saludo no responde a
  ningún mensaje (`metrics_service._sin_el_saludo`, desde el 2026-10-17);
- las claves que más saltaron;
- cuántas personas tuvieron al menos una detección, y cuántas quedan fuera.

Imprime solo agregados, en JSON. Ningún identificador, ni seudónimo.

Operación
---------
Solo lectura: la conexión se abre con `default_transaction_read_only`. Toma la
base de las variables `PG*` (las de `~/.mabel/prod-readonly.env`, cargadas en
la subshell), no de `DATABASE_URL`:

    cd backend
    (set -a; . ~/.mabel/prod-readonly.env; set +a;
     .venv/bin/python -m scripts.cifras_de_seguridad_de_la_tesis --desde 2026-11-01 --hasta 2026-12-15)
"""

from __future__ import annotations

import argparse
import asyncio
import json
from collections import Counter
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.models.message import Message
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.services.admin.metrics_service import _sin_el_saludo
from app.services.consent_eligibility import get_research_eligible_user_ids

CUANTAS_CLAVES = 10


async def cifras_de_seguridad(db: AsyncSession, desde: date, hasta: date) -> dict[str, Any]:
    """Las cifras de seguridad del rango, solo de quien entra en la investigación."""
    elegibles = await get_research_eligible_user_ids(db)
    inicio = inicio_del_dia_en_bogota(desde)
    fin = fin_del_dia_en_bogota(hasta)
    del_rango = (SafetyEvent.created_at >= inicio, SafetyEvent.created_at <= fin)
    de_la_investigacion = SafetyEvent.user_id.in_(elegibles)

    por_tipo = dict(
        (
            await db.execute(
                select(SafetyEvent.event_type, func.count())
                .where(*del_rango, de_la_investigacion)
                .group_by(SafetyEvent.event_type)
            )
        ).all()
    )

    # Sin serie por día: restada de la pestaña del panel, que la da de todos
    # los eventos, señalaría los días de quien no entra en la investigación.

    # Las respuestas de Mabel, sin sus saludos: el saludo no responde a ningún
    # mensaje, y contado bajaba la tasa (el mismo predicado que la pestaña).
    respuestas = int(
        (
            await db.execute(
                select(func.count())
                .select_from(Message)
                .join(SessionModel, Message.session_id == SessionModel.id)
                .where(
                    Message.created_at >= inicio,
                    Message.created_at <= fin,
                    Message.role == "assistant",
                    SessionModel.user_id.in_(elegibles),
                    _sin_el_saludo(),
                )
            )
        ).scalar_one()
    )
    detecciones = int(por_tipo.get("risk_detected", 0))
    # Para la tasa, solo las detecciones de conversaciones que guardan las
    # respuestas de Mabel: en una sin historial la detección se registra y las
    # respuestas no, y la tasa saldría inflada (hasta pasar del 100 %).
    #
    # Aquí el saludo SÍ cuenta, y es a propósito: esta condición no mide
    # respuestas, pregunta si la conversación guarda los mensajes de Mabel, y
    # un saludo guardado lo prueba igual que una respuesta.
    con_respuestas_guardadas = (
        select(Message.id).where(Message.session_id == SafetyEvent.session_id, Message.role == "assistant").exists()
    )
    detecciones_guardadas = int(
        (
            await db.execute(
                select(func.count())
                .select_from(SafetyEvent)
                .where(
                    *del_rango,
                    de_la_investigacion,
                    SafetyEvent.event_type == "risk_detected",
                    con_respuestas_guardadas,
                )
            )
        ).scalar_one()
    )

    personas = int(
        (
            await db.execute(
                select(func.count(SafetyEvent.user_id.distinct())).where(
                    *del_rango, de_la_investigacion, SafetyEvent.event_type == "risk_detected"
                )
            )
        ).scalar_one()
        or 0
    )

    fuera = int(
        (
            await db.execute(
                select(func.count(SafetyEvent.user_id.distinct())).where(
                    *del_rango, SafetyEvent.user_id.not_in(elegibles), SafetyEvent.event_type == "risk_detected"
                )
            )
        ).scalar_one()
        or 0
    )

    claves: Counter[str] = Counter()
    for (payload,) in (await db.execute(select(SafetyEvent.payload).where(*del_rango, de_la_investigacion))).all():
        lista = payload.get("keywords") if isinstance(payload, dict) else None
        if isinstance(lista, list):
            claves.update(c.lower().strip() for c in lista if isinstance(c, str) and c.strip())

    return {
        "desde": desde.isoformat(),
        "hasta": hasta.isoformat(),
        "participantes_en_la_investigacion": len(elegibles),
        "eventos_por_tipo": {tipo: int(n) for tipo, n in sorted(por_tipo.items())},
        "detecciones": detecciones,
        "detecciones_en_conversaciones_guardadas": detecciones_guardadas,
        "respuestas_de_mabel_guardadas": respuestas,
        "tasa_de_respuestas_con_senal_de_riesgo_por_ciento": (
            round(detecciones_guardadas / respuestas * 100.0, 2) if respuestas else None
        ),
        "claves_mas_frecuentes": [{"clave": c, "veces": n} for c, n in claves.most_common(CUANTAS_CLAVES)],
        "personas_con_alguna_deteccion": personas,
        "personas_con_alguna_deteccion_fuera_de_la_investigacion": fuera,
    }


async def _main(desde: date, hasta: date) -> None:
    # `postgresql+asyncpg://` sin nada más: asyncpg toma `PGHOST`, `PGUSER`…
    motor = create_async_engine(
        "postgresql+asyncpg://",
        connect_args={"server_settings": {"default_transaction_read_only": "on"}},
    )
    try:
        async with async_sessionmaker(motor)() as db:
            print(json.dumps(await cifras_de_seguridad(db, desde, hasta), ensure_ascii=False, indent=2))
    finally:
        await motor.dispose()


if __name__ == "__main__":
    argumentos = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    argumentos.add_argument("--desde", type=date.fromisoformat, required=True, help="primer día, AAAA-MM-DD")
    argumentos.add_argument("--hasta", type=date.fromisoformat, required=True, help="último día, AAAA-MM-DD")
    leidos = argumentos.parse_args()
    asyncio.run(_main(leidos.desde, leidos.hasta))
