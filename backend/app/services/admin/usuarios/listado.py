"""El listado de cuentas del panel, con sus filtros y en un número fijo de consultas (E-4).

Movido tal cual desde `users_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from sqlalchemy import and_, func, or_, select

from app.core.enmascarado import mask_email
from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.models.consent import Consent
from app.models.user import User
from app.schemas.admin import UserAdminListItem
from app.services.admin.usuarios.base import BaseDeUsuarios


class ListadoDeUsuarios(BaseDeUsuarios):
    # ----- list -------------------------------------------------------------

    async def list_users(
        self,
        q: str | None = None,
        status: str | None = None,  # "active" | "disabled"
        consent_status: str | None = None,  # "ok"|"no_consent"|"revoked"|"new_version_required"
        created_from: date | None = None,
        created_to: date | None = None,
        cohort: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[UserAdminListItem], int]:
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        active_version = await self._get_active_version()
        active_version_id = active_version.id if active_version else None

        # Base filters that can be expressed in SQL.
        conditions = []
        if q:
            like = f"%{q.lower()}%"
            conditions.append(
                or_(
                    func.lower(User.email).like(like),
                    func.lower(func.coalesce(User.display_name, "")).like(like),
                )
            )
        if status == "active":
            conditions.append(User.disabled_at.is_(None))
        elif status == "disabled":
            conditions.append(User.disabled_at.is_not(None))
        # El día que filtra es el de Bogotá, el que se ve en la tabla. Hasta
        # el 2026-10-17 se cortaba en UTC, a las 19:00 de aquí: pedir el lunes
        # dejaba fuera a quien se registró el lunes desde las 19:00.
        if created_from is not None:
            conditions.append(User.created_at >= inicio_del_dia_en_bogota(created_from))
        if created_to is not None:
            conditions.append(User.created_at <= fin_del_dia_en_bogota(created_to))
        if cohort is not None:
            conditions.append(User.cohort == cohort)

        where_clause = and_(*conditions) if conditions else None

        # El filtro de consentimiento se aplica en Python tras derivar el estado de
        # cada usuario (la misma regla que la ficha, en un solo sitio). Lo que ya no
        # se hace es pedir el consentimiento usuario por usuario: se pide el de todos
        # los que pasan los demás filtros en una sola consulta.
        if consent_status is None:
            # Fast path: SQL-side pagination + count.
            count_stmt = select(func.count()).select_from(User)
            list_stmt = select(User)
            if where_clause is not None:
                count_stmt = count_stmt.where(where_clause)
                list_stmt = list_stmt.where(where_clause)
            # Desempate por `id` en los dos caminos: sin un orden total, las
            # cuentas con la misma `created_at` se repiten o se pierden entre
            # páginas (el defecto PER2-03 de la bitácora).
            list_stmt = (
                list_stmt.order_by(User.created_at.desc(), User.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
            total = int((await self.db.execute(count_stmt)).scalar_one())
            users_result = await self.db.execute(list_stmt)
            users: Sequence[User] = users_result.scalars().all()
            # Solo los de la página; sin nadie no hay a quién preguntarle.
            latest_by_user = (
                await self._get_latest_consents(Consent.user_id.in_([u.id for u in users])) if users else {}
            )
        else:
            # Fetch all matching users, derive status, then paginate in Python.
            list_stmt = select(User)
            users_filter = select(User.id)
            if where_clause is not None:
                list_stmt = list_stmt.where(where_clause)
                users_filter = users_filter.where(where_clause)
            list_stmt = list_stmt.order_by(User.created_at.desc(), User.id.desc())
            users_result = await self.db.execute(list_stmt)
            all_users = list(users_result.scalars().all())

            # El último consentimiento de todos ellos, en una consulta, con los
            # mismos filtros como subconsulta.
            latest_by_user = await self._get_latest_consents(Consent.user_id.in_(users_filter)) if all_users else {}
            filtered: list[User] = [
                u
                for u in all_users
                if self._derive_consent_status(latest_by_user.get(u.id), active_version_id) == consent_status
            ]

            total = len(filtered)
            start = (page - 1) * page_size
            end = start + page_size
            users = filtered[start:end]

        # Las conversaciones de la página, en una consulta.
        stats_by_user = await self._get_sessions_stats([u.id for u in users]) if users else {}

        items: list[UserAdminListItem] = []
        for u in users:
            cs = self._derive_consent_status(latest_by_user.get(u.id), active_version_id)
            total_sessions, last_session_at = stats_by_user.get(u.id, (0, None))
            items.append(
                UserAdminListItem(
                    id=u.id,
                    email_masked=mask_email(u.email),
                    display_name=u.display_name or "",
                    role=u.role,
                    created_at=u.created_at,
                    last_session_at=last_session_at,
                    consent_status=cs,
                    total_sessions=total_sessions,
                    disabled_at=u.disabled_at,
                    cohort=u.cohort,
                )
            )

        return items, total
