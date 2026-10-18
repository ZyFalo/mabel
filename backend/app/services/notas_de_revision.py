"""Retirar las notas de revisión clínica de una cuenta que se borra (SEG-09b, 2026-10-17).

Una nota de revisión clínica nombra a la persona: quien la escribe la atiende.
Hasta esta fecha, borrar una cuenta dejaba sus eventos sin estudiante (`ON
DELETE SET NULL`, D-14) pero con sus notas enteras, en sus dos copias. El PO
decidió que se retiren al borrar la cuenta, por los dos caminos (decisión 18,
2026-10-13), igual que la limpieza de la bitácora: `AccountService.delete_account`
y `AdminUsersService.delete_user` y el borrado masivo, antes del DELETE y en la
misma transacción que `audit_service.anonimizar_bitacora`.

Qué es retirar una nota lo define `app/core/notas_de_revision.py`, que comparte
con el cron de los 180 días: sin el texto, con la fecha, el estado, el rol y el
autor, y con la marca de la retirada.

**Solo las de revisión clínica**, con una sola regla para las dos copias
(`core.notas_de_revision.es_de_revision_clinica`). Las que escribió un
administrador esperan a su plazo, y también las anteriores a la migración 014,
que son suyas: antes no existía otro rol. El administrador lee el texto de las
suyas en la bitácora (y en la cola, las que llevan su rol); si desapareciera al
borrar una cuenta, comparar dos lecturas le diría de quién era el evento, que es
lo que `eventos-sueltos` cerró (decisiones 32 y 33 del PO, 2026-10-13). Y esa
nota no puede nombrar al estudiante: el administrador no sabe quién es (D-29).

Con pocos eventos por cuenta, basta el ORM.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notas_de_revision import (
    detalle_sin_texto,
    entrada_con_texto,
    entrada_sin_texto,
    es_de_revision_clinica,
    sello,
    tiene_texto,
)
from app.models.audit_log import AuditLog
from app.models.safety_event import SafetyEvent


async def retirar_notas_clinicas(db: AsyncSession, *, user_id: uuid.UUID) -> None:
    """Quita el texto de las notas clínicas de los eventos de la cuenta, en sus dos copias.

    Va ANTES del DELETE: después, `safety_events.user_id` ya es NULL y no habría
    forma de saber qué eventos eran de la cuenta. No hace commit (D-12).
    """
    eventos = list((await db.execute(select(SafetyEvent).where(SafetyEvent.user_id == user_id))).scalars().all())
    if not eventos:
        return
    cuando = sello(datetime.now(UTC))

    for evento in eventos:
        payload = evento.payload
        if not isinstance(payload, dict) or not isinstance(payload.get("admin_notes"), list):
            continue
        entradas = [
            entrada_sin_texto(nota, cuando)
            if entrada_con_texto(nota) and es_de_revision_clinica(nota.get("by_role"))
            else nota
            for nota in payload["admin_notes"]
        ]
        if entradas != payload["admin_notes"]:
            # Se reasigna en vez de mutar en el sitio: SQLAlchemy no ve los
            # cambios hechos dentro de un JSONB.
            evento.payload = {**payload, "admin_notes": entradas}

    # La copia de la bitácora: la fila de cada revisión de estos eventos, con la
    # MISMA regla que la entrada (`es_de_revision_clinica`), aplicada a quien la
    # escribió. Con dos reglas, una nota anterior a la migración 014 perdía el
    # texto en una copia y lo conservaba en la otra.
    filas = (
        await db.execute(
            select(AuditLog).where(
                AuditLog.action == "review_safety_event",
                AuditLog.target_id.in_([evento.id for evento in eventos]),
            )
        )
    ).scalars()
    for fila in filas.all():
        if (
            es_de_revision_clinica(fila.actor_role)
            and isinstance(fila.detail, dict)
            and tiene_texto(fila.detail.get("notes"))
        ):
            fila.detail = detalle_sin_texto(fila.detail, cuando)
    await db.flush()
