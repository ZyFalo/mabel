import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog


class AuditLogRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(
        self,
        actor_id: uuid.UUID | None,
        action: str,
        actor_role: str = "admin",
        target_type: str | None = None,
        target_id: uuid.UUID | None = None,
        details: dict | None = None,
        ip: str | None = None,
    ) -> AuditLog:
        """Insert an audit_logs row. Does NOT commit (per D-12)."""
        log = AuditLog(
            actor_id=actor_id,
            actor_role=actor_role,
            action=action,
            target_type=target_type,
            target_id=target_id,
            detail=details,
            ip_address=ip,
        )
        self.db.add(log)
        await self.db.flush()
        await self.db.refresh(log)
        return log

    async def list_with_filters(
        self,
        actor_ids: list[uuid.UUID] | None = None,
        actor_role: str | None = None,
        action: str | None = None,
        from_date: datetime | None = None,
        to_date: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[AuditLog], int]:
        """Return (items, total_count) ordered by created_at DESC with filters."""
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        stmt = select(AuditLog)
        count_stmt = select(func.count()).select_from(AuditLog)

        # Lista y no un id suelto: el filtro del panel acepta también un
        # correo, y un fragmento de correo puede casar con varias personas.
        # Una lista vacía significa «se buscó y no hay nadie que encaje», que
        # es distinto de `None` («no se filtró por actor»): sin distinguirlo,
        # buscar un correo inexistente devolvía la bitácora entera.
        if actor_ids is not None:
            stmt = stmt.where(AuditLog.actor_id.in_(actor_ids))
            count_stmt = count_stmt.where(AuditLog.actor_id.in_(actor_ids))
        if actor_role is not None:
            stmt = stmt.where(AuditLog.actor_role == actor_role)
            count_stmt = count_stmt.where(AuditLog.actor_role == actor_role)
        if action is not None:
            stmt = stmt.where(AuditLog.action == action)
            count_stmt = count_stmt.where(AuditLog.action == action)
        if from_date is not None:
            stmt = stmt.where(AuditLog.created_at >= from_date)
            count_stmt = count_stmt.where(AuditLog.created_at >= from_date)
        if to_date is not None:
            stmt = stmt.where(AuditLog.created_at <= to_date)
            count_stmt = count_stmt.where(AuditLog.created_at <= to_date)

        # Desempate por `id` (PER2-03): muchas filas comparten `created_at`
        # —todas las de una acción en bloque, porque `now()` en PostgreSQL es
        # la hora de inicio de la transacción— y sin un orden total OFFSET
        # repetía unas y perdía otras entre páginas. La exportación CSV, que
        # recorre la bitácora de 100 en 100, llegó a perder 116 de 250 filas
        # en la reproducción del 2026-09-26.
        stmt = (
            stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )

        items_result = await self.db.execute(stmt)
        items = list(items_result.scalars().all())

        total_result = await self.db.execute(count_stmt)
        total = int(total_result.scalar_one())

        return items, total
