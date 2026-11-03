"""Lo que comparten el listado y la ficha de las cuentas del panel."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.session import Session as SessionModel
from app.repositories.consent_repository import LATEST_CONSENT_ORDER
from app.repositories.user_repository import UserRepository


class BaseDeUsuarios:
    def __init__(self, db: AsyncSession):
        self.db = db
        # Las búsquedas de cuentas por id o por correo (decisión 6 de `capas-y-transacciones`).
        self.user_repo = UserRepository(db)

    # ----- internal helpers -------------------------------------------------

    async def _get_active_version(self) -> ConsentVersion | None:
        result = await self.db.execute(select(ConsentVersion).where(ConsentVersion.status == "active"))
        return result.scalar_one_or_none()

    def _derive_consent_status(
        self,
        latest: Consent | None,
        active_version_id: uuid.UUID | None,
    ) -> str:
        if active_version_id is None:
            return "no_consent"
        if latest is None:
            return "no_consent"
        if latest.revoked_at is not None:
            return "revoked"
        if latest.consent_version_id != active_version_id:
            return "new_version_required"
        return "ok"

    async def _get_latest_consents(self, de_quienes) -> dict[uuid.UUID, Consent]:
        """El último consentimiento de cada usuario que cumple `de_quienes`, en UNA consulta.

        `de_quienes` es la condición sobre `Consent.user_id`: los ids de una página,
        o los usuarios que pasan los filtros del listado como subconsulta (y no como
        una lista de ids, que con muchos usuarios no cabe en una sentencia).

        La usan el listado, por lotes, y la ficha (`get_user_detail`), con un solo
        usuario. `DISTINCT ON (user_id)`, ordenado por usuario y después por la regla de
        «el último consentimiento» (`LATEST_CONSENT_ORDER`, en el repositorio de
        consentimientos: el más reciente y, si dos empatan, el de `id` mayor), se queda
        con uno por usuario, y sirve el índice `idx_consents_user_latest (user_id,
        accepted_at DESC)`. La regla es la misma que la del acceso del estudiante, la
        elegibilidad para la investigación, la exportación y el borrado del historial:
        con un empate, el panel enseña lo mismo que deciden ellos (tercera revisión de
        código, 2026-10-18). El orden TIENE que ser descendente: ascendente daría el más
        antiguo, y un estudiante que aceptó la versión vieja y después la nueva saldría
        como «nueva versión requerida».
        """
        result = await self.db.execute(
            select(Consent)
            .ext(distinct_on(Consent.user_id))
            .where(de_quienes)
            .order_by(Consent.user_id, *LATEST_CONSENT_ORDER)
        )
        return {c.user_id: c for c in result.scalars().all()}

    async def _get_session_stats(self, user_id: uuid.UUID) -> tuple[int, datetime | None]:
        result = await self.db.execute(
            select(
                func.count(SessionModel.id),
                func.max(SessionModel.started_at),
            ).where(SessionModel.user_id == user_id)
        )
        row = result.one()
        return int(row[0] or 0), row[1]

    async def _get_sessions_stats(self, user_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, tuple[int, datetime | None]]:
        """Cuántas conversaciones tiene cada usuario y cuándo empezó la última, en UNA consulta.

        La ficha de un usuario sigue con `_get_session_stats`; esta es la del
        listado. Un usuario sin conversaciones no sale en el resultado: quien
        llama lo toma por `(0, None)`. Sirve el índice `idx_sessions_user_time`.
        """
        result = await self.db.execute(
            select(
                SessionModel.user_id,
                func.count(SessionModel.id),
                func.max(SessionModel.started_at),
            )
            .where(SessionModel.user_id.in_(user_ids))
            .group_by(SessionModel.user_id)
        )
        return {row[0]: (int(row[1] or 0), row[2]) for row in result.all()}
